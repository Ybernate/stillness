/**
 * VisualManager - owns the SINGLE requestAnimationFrame loop for all visuals.
 *
 * Design rules (from the spec, Sections 7 and 13.2):
 *   - There is exactly one rAF loop for the whole app. Switching modes swaps
 *     the active visual object; it never starts a second loop and never touches
 *     the audio engine.
 *   - The visuals are strictly READ-ONLY with respect to audio. This class is
 *     given a state-reader and (optionally) a read-only AnalyserNode. It has no
 *     reference to the audio session's control methods and can never start,
 *     stop, pause or retarget a tone. Disabling visuals leaves audio untouched.
 *   - prefers-reduced-motion: render a SINGLE static frame and do NOT schedule
 *     the loop. This is both a vestibular-safety and a battery choice.
 *   - Backgrounding: when document.hidden (visibilitychange) the loop stops; it
 *     resumes on return to the foreground (unless reduced-motion/none).
 *   - Low-power toggle: reduce the frame rate (and visuals may reduce their own
 *     complexity via the shared render context's lowPower flag).
 *
 * The manager is deliberately framework-free and injection-friendly so tests
 * can supply fake canvases, a fake rAF and a controllable reduced-motion query.
 */

import { AtmosphereVisual } from './atmosphere-visual.js';
import { CymaticVisual } from './cymatic-visual.js';
import { NatureVisual } from './nature-visual.js';
import { AudioVisualizer } from './audio-visualizer.js';

/** Factory map: visualization mode id -> visual constructor. */
const VISUAL_FACTORIES = Object.freeze({
  atmosphere: (ctx) => new AtmosphereVisual(ctx),
  cymatic: (ctx) => new CymaticVisual(ctx),
  nature: (ctx) => new NatureVisual(ctx),
  'audio-reactive': (ctx) => new AudioVisualizer(ctx),
});

/** Frame interval (ms) for the low-power path: roughly 20 fps. */
const LOW_POWER_FRAME_MS = 50;

export class VisualManager {
  /**
   * @param {object} opts
   * @param {HTMLCanvasElement} opts.canvas          target canvas
   * @param {() => object}      opts.getState        reads app-state (read-only)
   * @param {() => (AnalyserNode|null)} [opts.getAnalyser]
   *        returns the read-only analyser for the audio-reactive mode, or null.
   *        The manager only ever READS from the returned node.
   * @param {object}  [opts.window]       injectable window (for tests)
   * @param {object}  [opts.document]     injectable document (for tests)
   * @param {Function}[opts.requestFrame] injectable requestAnimationFrame
   * @param {Function}[opts.cancelFrame]  injectable cancelAnimationFrame
   * @param {MediaQueryList} [opts.reducedMotionQuery] injectable media query
   */
  constructor(opts = {}) {
    this._canvas = opts.canvas || null;
    this._getState = typeof opts.getState === 'function' ? opts.getState : () => ({});
    this._getAnalyser = typeof opts.getAnalyser === 'function' ? opts.getAnalyser : () => null;

    this._win = opts.window || (typeof window !== 'undefined' ? window : undefined);
    this._doc = opts.document || (typeof document !== 'undefined' ? document : undefined);

    this._raf =
      opts.requestFrame ||
      (this._win && this._win.requestAnimationFrame
        ? this._win.requestAnimationFrame.bind(this._win)
        : null);
    this._caf =
      opts.cancelFrame ||
      (this._win && this._win.cancelAnimationFrame
        ? this._win.cancelAnimationFrame.bind(this._win)
        : null);

    this._reducedMotionQuery =
      opts.reducedMotionQuery !== undefined
        ? opts.reducedMotionQuery
        : this._win && typeof this._win.matchMedia === 'function'
          ? this._win.matchMedia('(prefers-reduced-motion: reduce)')
          : null;

    this._mode = 'none';
    this._visual = null;
    this._frameId = null;
    this._running = false; // is the rAF loop currently scheduled?
    this._lowPower = false;
    this._lastFrameTime = 0;

    this._onVisibilityChange = () => this._handleVisibilityChange();
    if (this._doc && typeof this._doc.addEventListener === 'function') {
      this._doc.addEventListener('visibilitychange', this._onVisibilityChange);
    }
  }

  /** The current visualization mode id. */
  get mode() {
    return this._mode;
  }

  /** True while the animation loop is scheduled. */
  get isAnimating() {
    return this._running;
  }

  /** True when prefers-reduced-motion is active (static single-frame path). */
  get prefersReducedMotion() {
    return Boolean(this._reducedMotionQuery && this._reducedMotionQuery.matches);
  }

  /**
   * Switch to a visualization mode. Modes:
   *   'none'            -> no visual, loop stopped, canvas cleared.
   *   'atmosphere'      -> calm flowing gradients (default).
   *   'cymatic'         -> Chladni-style nodal pattern (illustrative).
   *   'nature'          -> procedurally drawn environment scene.
   *   'audio-reactive'  -> analyser-driven spectrum/waveform (illustrative).
   *
   * Switching NEVER calls into the audio engine. An unknown mode falls back to
   * 'none'. This is the only method the UI/app needs to call on mode change.
   */
  setMode(mode) {
    const next = VISUAL_FACTORIES[mode] ? mode : 'none';
    if (next === this._mode && this._visual) return;

    if (this._visual && typeof this._visual.dispose === 'function') {
      this._visual.dispose();
    }
    this._visual = null;
    this._mode = next;

    if (next === 'none') {
      this._stopLoop();
      this._clearCanvas();
      return;
    }

    this._visual = VISUAL_FACTORIES[next](this._renderContext());
    if (typeof this._visual.resize === 'function') this._visual.resize(this._size());
    this._render(this._now(), true);

    // Reduced-motion: draw exactly one static frame and never schedule a loop.
    if (this.prefersReducedMotion) {
      this._stopLoop();
      return;
    }
    this._startLoop();
  }

  /**
   * Toggle low-power rendering: the loop keeps running but at a reduced frame
   * rate, and visuals may drop their own complexity via ctx.lowPower.
   */
  setLowPower(enabled) {
    this._lowPower = Boolean(enabled);
  }

  get lowPower() {
    return this._lowPower;
  }

  /** Re-measure the canvas and tell the active visual to resize. */
  resize() {
    if (this._visual && typeof this._visual.resize === 'function') {
      this._visual.resize(this._size());
    }
    // Static modes need an explicit repaint since no loop is running.
    if (this._visual && !this._running) this._render(this._now(), true);
  }

  /**
   * Stop the loop and release listeners. Does NOT touch audio. Safe to call
   * more than once.
   */
  destroy() {
    this._stopLoop();
    if (this._visual && typeof this._visual.dispose === 'function') this._visual.dispose();
    this._visual = null;
    this._mode = 'none';
    if (this._doc && typeof this._doc.removeEventListener === 'function') {
      this._doc.removeEventListener('visibilitychange', this._onVisibilityChange);
    }
  }

  // --- internal -----------------------------------------------------------

  _startLoop() {
    if (this._running || !this._raf) return;
    if (this._isHidden()) return; // never run while backgrounded
    this._running = true;
    this._lastFrameTime = -Infinity;
    const tick = (t) => {
      if (!this._running) return;
      this._maybeRender(t);
      this._frameId = this._raf(tick);
    };
    this._frameId = this._raf(tick);
  }

  _stopLoop() {
    this._running = false;
    if (this._frameId != null && this._caf) this._caf(this._frameId);
    this._frameId = null;
  }

  _maybeRender(t) {
    // Low-power: throttle to ~20fps by skipping frames between intervals. The
    // first frame (lastFrameTime = -Infinity) always renders.
    if (this._lowPower) {
      if (t - this._lastFrameTime < LOW_POWER_FRAME_MS) return;
      this._lastFrameTime = t;
    }
    this._render(t, false);
  }

  _render(t, isStatic) {
    if (!this._visual || typeof this._visual.render !== 'function') return;
    this._visual.render(t, { static: isStatic, lowPower: this._lowPower });
  }

  _handleVisibilityChange() {
    if (this._isHidden()) {
      // Backgrounded: halt the loop so we burn no battery and fire no frames.
      this._stopLoop();
      return;
    }
    // Foregrounded again: resume only if an animated mode is selected and
    // reduced-motion is not requested.
    if (this._mode !== 'none' && !this.prefersReducedMotion) {
      this._startLoop();
    }
  }

  _isHidden() {
    return Boolean(this._doc && this._doc.hidden);
  }

  _clearCanvas() {
    const context2d = this._context2d();
    if (!context2d) return;
    const { width, height } = this._size();
    context2d.clearRect(0, 0, width, height);
  }

  _context2d() {
    if (!this._canvas || typeof this._canvas.getContext !== 'function') return null;
    return this._canvas.getContext('2d');
  }

  _size() {
    const c = this._canvas || {};
    return { width: c.width || 0, height: c.height || 0 };
  }

  _now() {
    if (this._win && this._win.performance && typeof this._win.performance.now === 'function') {
      return this._win.performance.now();
    }
    return Date.now();
  }

  /** Build the shared render context handed to each visual. */
  _renderContext() {
    return {
      ctx: this._context2d(),
      canvas: this._canvas,
      getState: this._getState,
      getAnalyser: this._getAnalyser,
      size: () => this._size(),
    };
  }
}

export { VISUAL_FACTORIES, LOW_POWER_FRAME_MS };
