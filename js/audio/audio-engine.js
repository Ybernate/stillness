/**
 * AudioEngine - single AudioContext manager for Stillness Studio.
 *
 * Owns exactly one AudioContext for the whole app. The context is created
 * lazily and only on an explicit user gesture (browsers require a gesture to
 * start audio), never at module load. Callers resume/suspend/teardown through
 * this one object so we never leak duplicate contexts.
 *
 * Context state is modelled explicitly:
 *   - 'suspended'   : created or paused; needs resume() (a user gesture).
 *   - 'running'     : producing audio.
 *   - 'interrupted' : OS took the audio session (e.g. a phone call on iOS).
 *                     Surfaced via onInterruption so the session can pause.
 *   - 'closed'      : torn down; a fresh init() builds a new context.
 */

export class AudioEngine {
  constructor() {
    this._ctx = null;
    this._masterInput = null; // Single node everything upstream connects into.
    this._interruptionListeners = new Set();
    this._stateListeners = new Set();
    this._interrupted = false;
  }

  /** The live AudioContext, or null before init() / after teardown. */
  get context() {
    return this._ctx;
  }

  /** Reported context state, or 'closed' when no context exists. */
  get state() {
    if (!this._ctx) return 'closed';
    if (this._interrupted) return 'interrupted';
    return this._ctx.state;
  }

  /** True once a context exists and has not been closed. */
  get isActive() {
    return Boolean(this._ctx) && this._ctx.state !== 'closed';
  }

  /**
   * The master input node (a GainNode). Upstream layers connect here; the
   * mixer wires this through to the destination. Created with the context.
   */
  get masterInput() {
    return this._masterInput;
  }

  /**
   * Lazily create the single AudioContext and resume it. MUST be called from a
   * user-gesture handler. Calling again when a running context already exists
   * is a no-op (no duplicate contexts). If the context was closed, a new one
   * is built.
   */
  async init() {
    if (this._ctx && this._ctx.state !== 'closed') {
      await this.resume();
      return this._ctx;
    }
    const Ctor = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!Ctor) {
      throw new Error('Web Audio API is not available in this environment.');
    }
    this._ctx = new Ctor();
    this._interrupted = false;
    this._masterInput = this._ctx.createGain();
    this._masterInput.gain.value = 1;
    this._attachStateHandler();
    await this.resume();
    return this._ctx;
  }

  /**
   * Resume a suspended/interrupted context (needs a user gesture on most
   * browsers). Safe to call when already running. Clears the interrupted flag.
   */
  async resume() {
    if (!this._ctx) return;
    this._interrupted = false;
    if (this._ctx.state === 'suspended' || this._ctx.state === 'interrupted') {
      await this._ctx.resume();
    }
    this._emitState();
  }

  /** Suspend the context without tearing down the graph. */
  async suspend() {
    if (!this._ctx) return;
    if (this._ctx.state === 'running') {
      await this._ctx.suspend();
    }
    this._emitState();
  }

  /**
   * Mark the session as interrupted (OS reclaimed audio). Keeps the context so
   * we can resume, and notifies listeners so the session can pause cleanly.
   */
  notifyInterruption() {
    this._interrupted = true;
    for (const fn of this._interruptionListeners) {
      try {
        fn();
      } catch {
        /* a listener failing must not break interruption handling */
      }
    }
    this._emitState();
  }

  /** Subscribe to interruption events. Returns an unsubscribe function. */
  onInterruption(fn) {
    this._interruptionListeners.add(fn);
    return () => this._interruptionListeners.delete(fn);
  }

  /** Subscribe to context-state changes. Returns an unsubscribe function. */
  onStateChange(fn) {
    this._stateListeners.add(fn);
    return () => this._stateListeners.delete(fn);
  }

  /**
   * Tear down: disconnect the master input, close the context, release
   * references. After teardown init() builds a fresh context. Idempotent.
   */
  async teardown() {
    if (this._masterInput) {
      try {
        this._masterInput.disconnect();
      } catch {
        /* already disconnected */
      }
      this._masterInput = null;
    }
    if (this._ctx && this._ctx.state !== 'closed') {
      try {
        await this._ctx.close();
      } catch {
        /* already closed */
      }
    }
    this._ctx = null;
    this._interrupted = false;
    this._emitState();
  }

  _attachStateHandler() {
    if (!this._ctx) return;
    // statechange is the standard signal; iOS also fires it on interruption.
    this._ctx.onstatechange = () => this._emitState();
  }

  _emitState() {
    const state = this.state;
    for (const fn of this._stateListeners) {
      try {
        fn(state);
      } catch {
        /* a listener failing must not break state propagation */
      }
    }
  }
}
