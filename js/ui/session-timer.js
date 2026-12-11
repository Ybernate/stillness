/**
 * session-timer.js - a countdown tied to the audio session lifecycle.
 *
 * Drives the session/sleep timer. On start it records an absolute end time and
 * ticks a setInterval (500 ms) that recomputes the remaining seconds from the
 * wall clock (NOT by decrementing a counter) so a throttled/paused interval
 * self-corrects when the tab wakes. When it reaches zero it asks the owner to
 * fade out and stop.
 *
 * HONEST LIMITATION: mobile browsers throttle or suspend timers (and audio)
 * when a tab is backgrounded or the screen locks. A sleep timer may therefore
 * fire late, and background audio may pause. This controller degrades
 * gracefully - it recomputes from the clock and stops cleanly - but it does NOT
 * and cannot promise uninterrupted background playback.
 */

export class SessionTimer {
  /**
   * @param {object} opts
   * @param {() => number} [opts.now]  clock source (ms); defaults to Date.now
   * @param {(remaining:number)=>void} [opts.onTick]
   * @param {()=>void} [opts.onComplete]
   * @param {number} [opts.intervalMs] tick interval (default 500)
   */
  constructor({ now, onTick, onComplete, intervalMs = 500 } = {}) {
    this._now = typeof now === 'function' ? now : () => Date.now();
    this._onTick = typeof onTick === 'function' ? onTick : () => {};
    this._onComplete = typeof onComplete === 'function' ? onComplete : () => {};
    this._intervalMs = intervalMs;
    this._endAt = 0;
    this._handle = null;
    this._running = false;
  }

  get running() {
    return this._running;
  }

  /** Remaining whole seconds, or null when not running. */
  get remainingSeconds() {
    if (!this._running) return null;
    return Math.max(0, Math.ceil((this._endAt - this._now()) / 1000));
  }

  /**
   * Start (or restart) the countdown for `durationSeconds`. A duration of 0 or
   * null means "no limit": the timer does not run and remaining is null.
   */
  start(durationSeconds) {
    this.stop();
    if (!durationSeconds || durationSeconds <= 0) {
      this._running = false;
      this._onTick(null);
      return;
    }
    this._endAt = this._now() + durationSeconds * 1000;
    this._running = true;
    this._onTick(this.remainingSeconds);
    if (typeof setInterval === 'function') {
      this._handle = setInterval(() => this._tick(), this._intervalMs);
    }
  }

  _tick() {
    const remaining = this.remainingSeconds;
    this._onTick(remaining);
    if (remaining !== null && remaining <= 0) {
      this.stop();
      this._onComplete();
    }
  }

  /** Stop the countdown without firing onComplete. */
  stop() {
    if (this._handle != null && typeof clearInterval === 'function') {
      clearInterval(this._handle);
    }
    this._handle = null;
    this._running = false;
  }
}
