/**
 * breathing-guide.js - a slow, easy-to-follow VISUAL breathing guide.
 *
 * A small, self-contained DOM widget: an expanding/contracting circle plus a
 * short instruction ("Breathe in", "Hold", "Breathe out", "Rest") and a phase
 * countdown. It is driven entirely by BreathingEngine's 'phase-change' events -
 * it SUBSCRIBES to the engine and renders; it never advances the clock itself.
 *
 * AUDIO SEPARATION (hard rule): this guide is part of the visual layer and has
 * NO reference to the audio engine or session. It cannot start, stop or retune
 * a tone. It only reflects breathing phases visually. Optional gentle sound
 * cues are the UI/controller's job, wired from the same engine events, not here.
 *
 * Motion is slow by design and honors prefers-reduced-motion: with reduced
 * motion the circle snaps to its target size (no animated scaling) and only the
 * text/label changes, so there is no vestibular trigger.
 */

import { PHASE_LABELS } from './breathing-engine.js';

/** Target scale per phase: larger on the in-breath, smaller on the out-breath. */
const PHASE_SCALE = Object.freeze({
  inhale: 1,
  hold: 1,
  exhale: 0.45,
  rest: 0.45,
});

export class BreathingGuide {
  /**
   * @param {object} opts
   * @param {HTMLElement} opts.container  where the guide mounts
   * @param {MediaQueryList} [opts.reducedMotionQuery] injectable media query
   * @param {Document} [opts.document] injectable document (tests)
   */
  constructor({ container, reducedMotionQuery, document: doc } = {}) {
    this._container = container;
    this._doc = doc || (typeof document !== 'undefined' ? document : null);
    this._reducedMotionQuery =
      reducedMotionQuery !== undefined
        ? reducedMotionQuery
        : typeof window !== 'undefined' && typeof window.matchMedia === 'function'
          ? window.matchMedia('(prefers-reduced-motion: reduce)')
          : null;
    this._els = {};
    this._unsubscribe = null;
  }

  get prefersReducedMotion() {
    return Boolean(this._reducedMotionQuery && this._reducedMotionQuery.matches);
  }

  /** Build the widget DOM. Safe to call once. */
  mount() {
    if (!this._container || !this._doc) return;
    this._container.replaceChildren();
    this._container.classList.add('breathing-guide');

    const stage = this._doc.createElement('div');
    stage.className = 'breathing-guide__stage';

    const circle = this._doc.createElement('div');
    circle.className = 'breathing-guide__circle';
    circle.setAttribute('aria-hidden', 'true');
    circle.style.transform = `scale(${PHASE_SCALE.exhale})`;

    const label = this._doc.createElement('div');
    label.className = 'breathing-guide__label';
    label.setAttribute('role', 'status');
    label.setAttribute('aria-live', 'polite');
    label.textContent = 'Ready when you are';

    const count = this._doc.createElement('div');
    count.className = 'breathing-guide__count';
    count.setAttribute('aria-hidden', 'true');
    count.textContent = '';

    stage.append(circle, label, count);
    this._container.append(stage);

    this._els = { stage, circle, label, count };
  }

  /**
   * Subscribe this guide to a BreathingEngine. Returns an unsubscribe fn and
   * keeps it so destroy() can detach. The guide only READS engine events.
   */
  connect(engine) {
    if (!engine || typeof engine.on !== 'function') return () => {};
    this.disconnect();
    this._unsubscribe = engine.on((event) => this._onEvent(event));
    return () => this.disconnect();
  }

  disconnect() {
    if (this._unsubscribe) {
      this._unsubscribe();
      this._unsubscribe = null;
    }
  }

  /** The instruction currently shown (handy for tests). */
  get currentLabel() {
    return this._els.label ? this._els.label.textContent : '';
  }

  _onEvent(event) {
    if (!event) return;
    switch (event.type) {
      case 'phase-change':
        this._renderPhase(event.phase, event.durationSeconds);
        break;
      case 'complete':
      case 'end':
        this._renderClosed();
        break;
      case 'pause':
        if (this._els.label) this._els.label.textContent = 'Paused';
        break;
      case 'resume':
        if (event.phase) this._renderPhase(event.phase);
        break;
      default:
        break;
    }
  }

  _renderPhase(phase, durationSeconds) {
    if (!this._els.circle) return;
    const scale = PHASE_SCALE[phase] ?? 1;
    const circle = this._els.circle;

    if (this.prefersReducedMotion) {
      // No animated scaling under reduced motion: snap, keep the label only.
      circle.style.transition = 'none';
      circle.style.transform = `scale(${scale})`;
    } else {
      // Slow, phase-length transition so the circle paces the breath itself.
      const seconds = typeof durationSeconds === 'number' && durationSeconds > 0 ? durationSeconds : 4;
      circle.style.transition = `transform ${seconds}s ease-in-out`;
      circle.style.transform = `scale(${scale})`;
    }

    if (this._els.label) this._els.label.textContent = PHASE_LABELS[phase] || '';
    if (this._els.count && typeof durationSeconds === 'number') {
      this._els.count.textContent = `${Math.round(durationSeconds)}s`;
    }
  }

  _renderClosed() {
    if (this._els.label) this._els.label.textContent = 'Well done';
    if (this._els.count) this._els.count.textContent = '';
    if (this._els.circle) {
      this._els.circle.style.transition = this.prefersReducedMotion
        ? 'none'
        : 'transform 2s ease-in-out';
      this._els.circle.style.transform = `scale(${PHASE_SCALE.exhale})`;
    }
  }

  /** Tear down: detach from the engine and clear DOM. Never touches audio. */
  destroy() {
    this.disconnect();
    if (this._container) this._container.replaceChildren();
    this._els = {};
  }
}

export { PHASE_SCALE };
