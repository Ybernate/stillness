/**
 * meditation-timer.js - an accurate FOREGROUND countdown for a meditation sit.
 *
 * Like the session/sleep timer, this records an absolute end time and recomputes
 * the remaining seconds from the wall clock on each tick, so a throttled or
 * briefly paused interval self-corrects when the tab wakes. Pause remembers the
 * remaining time; resume restarts from there; complete fires once at zero.
 *
 * HONEST LIMITATION (documented, not papered over): phone browsers throttle or
 * suspend JavaScript timers (and audio) when a tab is backgrounded or the screen
 * locks. A meditation countdown is therefore only reliable in the FOREGROUND. In
 * the background it may tick late or stall; this controller degrades gracefully
 * by recomputing from the clock whenever it next runs, and it never claims to
 * guarantee background accuracy. It is a gentle guide, not a precise instrument.
 *
 * The timer is a pure clock: it owns no audio and draws nothing. Callers wire
 * onTick/onComplete to update the UI or trigger a quiet completion state.
 */

export class MeditationTimer {
  /**
   * @param {object} opts
   * @param {number} [opts.durationSeconds] total length; null/0 => no countdown
   * @param {() => number} [opts.now]        clock (ms); default Date.now
   * @param {(remaining:number|null)=>void} [opts.onTick]
   * @param {()=>void} [opts.onComplete]
   * @param {number} [opts.intervalMs]       tick interval (default 500)
   * @param {Function} [opts.setTimer]       setInterval-like (default global)
   * @param {Function} [opts.clearTimer]     clearInterval-like (default global)
   */
  constructor({
    durationSeconds = null,
    now,
    onTick,
    onComplete,
    intervalMs = 500,
    setTimer,
    clearTimer,
  } = {}) {
    this._now = typeof now === 'function' ? now : () => Date.now();
    this._onTick = typeof onTick === 'function' ? onTick : () => {};
    this._onComplete = typeof onComplete === 'function' ? onComplete : () => {};
    this._intervalMs = intervalMs;
    this._setTimer =
      typeof setTimer === 'function'
        ? setTimer
        : (fn, ms) => (typeof setInterval === 'function' ? setInterval(fn, ms) : null);
    this._clearTimer =
      typeof clearTimer === 'function'
        ? clearTimer
        : (h) => (typeof clearInterval === 'function' ? clearInterval(h) : undefined);

    this._durationSeconds = sanitize(durationSeconds);
    this._endAt = 0;
    this._pausedRemainingMs = 0;
    this._handle = null;
    this._state = 'idle'; // idle | running | paused | complete
    this._completed = false;
  }

  get state() {
    return this._state;
  }

  get running() {
    return this._state === 'running';
  }

  get durationSeconds() {
    return this._durationSeconds;
  }

  /** Remaining whole seconds; null when there is no active countdown. */
  get remainingSeconds() {
    if (this._state === 'running') {
      return Math.max(0, Math.ceil((this._endAt - this._now()) / 1000));
    }
    if (this._state === 'paused') {
      return Math.max(0, Math.ceil(this._pausedRemainingMs / 1000));
    }
    // A completed countdown rests at zero (not null) so the UI can show 0:00.
    if (this._state === 'complete') return 0;
    return null;
  }

  /**
   * Start (or restart) the countdown. A null/0 duration means "no limit": the
   * timer does not run and remaining stays null (an open-ended sit).
   */
  start(durationSeconds = this._durationSeconds) {
    this.stop();
    this._durationSeconds = sanitize(durationSeconds);
    this._completed = false;
    if (!this._durationSeconds) {
      this._state = 'idle';
      this._onTick(null);
      return;
    }
    this._endAt = this._now() + this._durationSeconds * 1000;
    this._state = 'running';
    this._onTick(this.remainingSeconds);
    this._handle = this._setTimer(() => this._tick(), this._intervalMs);
  }

  /** Pause the countdown, remembering the remaining time. */
  pause() {
    if (this._state !== 'running') return;
    this._pausedRemainingMs = Math.max(0, this._endAt - this._now());
    this._clearHandle();
    this._state = 'paused';
    this._onTick(this.remainingSeconds);
  }

  /** Resume from the remembered remaining time. */
  resume() {
    if (this._state !== 'paused') return;
    this._endAt = this._now() + this._pausedRemainingMs;
    this._state = 'running';
    this._onTick(this.remainingSeconds);
    this._handle = this._setTimer(() => this._tick(), this._intervalMs);
  }

  /** Stop without firing onComplete (a cancellation). */
  stop() {
    this._clearHandle();
    if (this._state !== 'complete') this._state = 'idle';
  }

  _tick() {
    const remaining = this.remainingSeconds;
    this._onTick(remaining);
    if (remaining !== null && remaining <= 0) {
      this._clearHandle();
      this._state = 'complete';
      if (!this._completed) {
        this._completed = true;
        this._onComplete();
      }
    }
  }

  _clearHandle() {
    if (this._handle != null) {
      this._clearTimer(this._handle);
      this._handle = null;
    }
  }
}

function sanitize(seconds) {
  const n = Number(seconds);
  if (!Number.isFinite(n) || n <= 0) return null;
  return n;
}
