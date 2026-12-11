/**
 * breathing-engine.js - a gentle, fully adjustable guided-breathing state machine.
 *
 * The engine walks a four-phase cycle: inhale -> (optional) hold -> exhale ->
 * (optional) rest, then repeats. Every phase duration is adjustable, holds and
 * rests are OPTIONAL (a zero duration removes the phase entirely), and the whole
 * session can run open-ended or for a fixed number of seconds.
 *
 * DESIGN RULES (spec Section 8):
 *   - Never force uncomfortable holds. Holds/rests default to off where the
 *     preset does not ask for them, and a phase with duration 0 is skipped.
 *   - The engine emits 'phase-change' events for the visual guide and optional
 *     gentle sound cues. It is purely a clock + event emitter: it does NOT draw
 *     anything and it NEVER touches the audio engine. Callers decide whether a
 *     cue makes a sound, and the visual layer only reads from it.
 *   - Time is driven by an injectable clock + timer so tests can use fake timers
 *     and so timing is computed from the wall clock (self-correcting) rather
 *     than by trusting that every tick fired on schedule.
 *
 * Nothing here is a medical instrument or a treatment. It is a pacing aid.
 */

/** The ordered phases of one breath cycle. */
export const BREATH_PHASES = Object.freeze(['inhale', 'hold', 'exhale', 'rest']);

/**
 * Built-in presets (durations in seconds). Holds/rests are omitted (0) unless
 * the pattern genuinely calls for them, honoring "no forced holds":
 *   - gentle:          4s inhale / 6s exhale (a soft, longer exhale)
 *   - box:             4 / 4 / 4 / 4 (equal, with a comfortable hold + rest)
 *   - extended-exhale: 4 inhale / 6 exhale (longer exhale, no holds)
 */
export const BREATHING_PRESETS = Object.freeze({
  gentle: Object.freeze({
    id: 'gentle',
    name: 'Gentle (4 in / 6 out)',
    phases: Object.freeze({ inhale: 4, hold: 0, exhale: 6, rest: 0 }),
  }),
  box: Object.freeze({
    id: 'box',
    name: 'Box (4 / 4 / 4 / 4)',
    phases: Object.freeze({ inhale: 4, hold: 4, exhale: 4, rest: 4 }),
  }),
  'extended-exhale': Object.freeze({
    id: 'extended-exhale',
    name: 'Extended exhale (4 in / 6 out)',
    phases: Object.freeze({ inhale: 4, hold: 0, exhale: 6, rest: 0 }),
  }),
});

/** Human-readable instruction for each phase (used by UI/cue consumers). */
export const PHASE_LABELS = Object.freeze({
  inhale: 'Breathe in',
  hold: 'Hold',
  exhale: 'Breathe out',
  rest: 'Rest',
});

const DEFAULT_PHASES = Object.freeze({ inhale: 4, hold: 0, exhale: 6, rest: 0 });

function sanitizeSeconds(value, fallback = 0) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return n;
}

/** Normalize a phase-duration map, dropping anything non-finite/negative. */
function normalizePhases(phases) {
  const src = phases || {};
  return {
    inhale: sanitizeSeconds(src.inhale, DEFAULT_PHASES.inhale),
    hold: sanitizeSeconds(src.hold, 0),
    exhale: sanitizeSeconds(src.exhale, DEFAULT_PHASES.exhale),
    rest: sanitizeSeconds(src.rest, 0),
  };
}

export class BreathingEngine {
  /**
   * @param {object} [opts]
   * @param {object} [opts.phases]   per-phase durations in seconds
   * @param {number} [opts.sessionSeconds] total length; null/0 => open-ended
   * @param {() => number} [opts.now]     clock in ms (default Date.now)
   * @param {Function} [opts.setTimer]    setTimeout-like (default global)
   * @param {Function} [opts.clearTimer]  clearTimeout-like (default global)
   */
  constructor(opts = {}) {
    this._now = typeof opts.now === 'function' ? opts.now : () => Date.now();
    this._setTimer =
      typeof opts.setTimer === 'function'
        ? opts.setTimer
        : (fn, ms) => (typeof setTimeout === 'function' ? setTimeout(fn, ms) : null);
    this._clearTimer =
      typeof opts.clearTimer === 'function'
        ? opts.clearTimer
        : (h) => (typeof clearTimeout === 'function' ? clearTimeout(h) : undefined);

    this._phases = normalizePhases(opts.phases);
    this._sessionSeconds = sanitizeSeconds(opts.sessionSeconds, 0) || null;

    this._listeners = new Set();
    this._state = 'idle'; // idle | running | paused | ended
    this._handle = null;

    this._order = []; // active (non-zero) phases, in cycle order
    this._index = -1; // index into _order of the current phase
    this._phaseStartedAt = 0; // wall-clock ms the current phase began
    this._phaseDurationMs = 0; // current phase length in ms
    this._pausedRemainingMs = 0; // remaining ms in phase when paused
    this._sessionStartedAt = 0; // wall-clock ms the session began
    this._elapsedBeforePauseMs = 0; // accumulated run time across pauses
    this._cycleCount = 0; // completed full cycles
  }

  get state() {
    return this._state;
  }

  get isRunning() {
    return this._state === 'running';
  }

  /** The current phase name, or null before start / after end. */
  get phase() {
    if (this._index < 0 || this._index >= this._order.length) return null;
    return this._order[this._index];
  }

  /** Number of full cycles completed so far. */
  get cycleCount() {
    return this._cycleCount;
  }

  /** The active (non-zero) phase order for the configured pattern. */
  get activePhases() {
    return [...this._buildOrder()];
  }

  /** Configured per-phase durations (seconds). */
  get phases() {
    return { ...this._phases };
  }

  /** Total configured session length in seconds, or null if open-ended. */
  get sessionSeconds() {
    return this._sessionSeconds;
  }

  /** Subscribe to engine events; returns an unsubscribe function. */
  on(listener) {
    if (typeof listener !== 'function') throw new Error('on expects a function');
    this._listeners.add(listener);
    return () => this._listeners.delete(listener);
  }

  /**
   * Replace the per-phase durations. Allowed while idle or running; a running
   * change takes effect from the NEXT phase (never cuts the current breath).
   */
  setPhaseDurations(phases) {
    this._phases = normalizePhases(phases);
    return this.phases;
  }

  /** Apply a built-in preset by id (gentle | box | extended-exhale). */
  applyPreset(id) {
    const preset = BREATHING_PRESETS[id];
    if (!preset) throw new Error(`Unknown breathing preset: ${id}`);
    this.setPhaseDurations(preset.phases);
    return preset;
  }

  /** Set the total session length in seconds (null/0 => open-ended). */
  setSessionSeconds(seconds) {
    this._sessionSeconds = sanitizeSeconds(seconds, 0) || null;
    return this._sessionSeconds;
  }

  /**
   * Elapsed run time in whole seconds (excludes paused time). Useful for a
   * progress read-out alongside the meditation timer.
   */
  get elapsedSeconds() {
    return Math.floor(this._elapsedMs() / 1000);
  }

  /** Remaining whole seconds in the current phase, or null when not running. */
  phaseRemainingSeconds() {
    if (this._state === 'running') {
      const left = this._phaseStartedAt + this._phaseDurationMs - this._now();
      return Math.max(0, Math.ceil(left / 1000));
    }
    if (this._state === 'paused') {
      return Math.max(0, Math.ceil(this._pausedRemainingMs / 1000));
    }
    return null;
  }

  /** Start (or restart) the breathing cycle from the first active phase. */
  start() {
    if (this._state === 'running') return;
    this._order = this._buildOrder();
    if (this._order.length === 0) {
      // No positive-duration phases: nothing to pace. End quietly.
      this._state = 'ended';
      this._emit({ type: 'end', reason: 'empty' });
      return;
    }
    this._state = 'running';
    this._index = -1;
    this._cycleCount = 0;
    this._elapsedBeforePauseMs = 0;
    this._sessionStartedAt = this._now();
    this._advance(true);
  }

  /** Pause: freeze the current phase, remembering how much of it remains. */
  pause() {
    if (this._state !== 'running') return;
    this._clearHandle();
    const remaining = this._phaseStartedAt + this._phaseDurationMs - this._now();
    this._pausedRemainingMs = Math.max(0, remaining);
    this._elapsedBeforePauseMs = this._elapsedMs();
    this._state = 'paused';
    this._emit({ type: 'pause', phase: this.phase });
  }

  /** Resume a paused cycle, continuing the current phase where it left off. */
  resume() {
    if (this._state !== 'paused') return;
    this._state = 'running';
    const nowMs = this._now();
    this._sessionStartedAt = nowMs - this._elapsedBeforePauseMs;
    this._phaseStartedAt = nowMs;
    this._phaseDurationMs = this._pausedRemainingMs;
    this._emit({ type: 'resume', phase: this.phase });
    this._schedulePhaseEnd();
  }

  /** End the session now. Idempotent; emits a single 'end' with reason 'ended'. */
  end() {
    if (this._state === 'ended' || this._state === 'idle') {
      this._state = 'ended';
      return;
    }
    this._clearHandle();
    this._state = 'ended';
    this._emit({ type: 'end', reason: 'ended' });
  }

  // --- internals ----------------------------------------------------------

  _buildOrder() {
    return BREATH_PHASES.filter((name) => this._phases[name] > 0);
  }

  _elapsedMs() {
    if (this._state === 'running') return this._now() - this._sessionStartedAt;
    if (this._state === 'paused') return this._elapsedBeforePauseMs;
    return this._elapsedBeforePauseMs;
  }

  /** Move to the next active phase (or the first, when `first` is true). */
  _advance(first) {
    // Session-length guard: stop cleanly once the total time is reached.
    if (this._sessionSeconds && this._elapsedMs() >= this._sessionSeconds * 1000) {
      this._clearHandle();
      this._state = 'ended';
      this._emit({ type: 'complete', reason: 'session-complete' });
      return;
    }

    if (first) {
      this._index = 0;
    } else {
      this._index += 1;
      if (this._index >= this._order.length) {
        this._index = 0;
        this._cycleCount += 1;
        this._emit({ type: 'cycle', cycle: this._cycleCount });
        // Re-check the session guard at the cycle boundary too.
        if (this._sessionSeconds && this._elapsedMs() >= this._sessionSeconds * 1000) {
          this._clearHandle();
          this._state = 'ended';
          this._emit({ type: 'complete', reason: 'session-complete' });
          return;
        }
      }
    }

    const name = this._order[this._index];
    const durationMs = this._phases[name] * 1000;
    this._phaseStartedAt = this._now();
    this._phaseDurationMs = durationMs;

    this._emit({
      type: 'phase-change',
      phase: name,
      label: PHASE_LABELS[name],
      durationSeconds: this._phases[name],
      cycle: this._cycleCount,
    });

    this._schedulePhaseEnd();
  }

  _schedulePhaseEnd() {
    this._clearHandle();
    const delay = Math.max(0, this._phaseStartedAt + this._phaseDurationMs - this._now());
    this._handle = this._setTimer(() => {
      this._handle = null;
      if (this._state !== 'running') return;
      this._advance(false);
    }, delay);
  }

  _clearHandle() {
    if (this._handle != null) {
      this._clearTimer(this._handle);
      this._handle = null;
    }
  }

  _emit(event) {
    for (const fn of this._listeners) {
      try {
        fn(event);
      } catch {
        /* a listener throwing must not break the cycle or other listeners */
      }
    }
  }
}

export { normalizePhases };
