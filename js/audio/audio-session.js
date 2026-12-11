/**
 * AudioSession - top-level orchestrator for the three layers + mixer.
 *
 * Wires AudioEngine (single context) -> Mixer (layer gains, master, limiter)
 * and the three layer engines (binaural, nature, atmosphere), then exposes a
 * simple lifecycle: start / pause / resume / stop.
 *
 * Responsibilities:
 *   - Lazily initialise the context on the first start() (user gesture).
 *   - Prevent duplicate playback (start() while playing is a no-op).
 *   - Apply a scheduled fade-in on start and fade-out on stop (no abrupt gain).
 *   - Clean up timers and nodes on stop AND on AudioContext interruption so the
 *     graph/state never leaks and stays consistent after the OS reclaims audio.
 */

import { AudioEngine } from './audio-engine.js';
import { Mixer } from './mixer.js';
import { BinauralEngine } from './binaural-engine.js';
import { NatureEngine } from './nature-engine.js';
import { AtmosphereEngine } from './atmosphere-engine.js';
import { fadeParam } from './audio-utils.js';

export class AudioSession {
  /**
   * @param {object} [options]
   * @param {AudioEngine} [options.engine]        inject a custom engine
   * @param {number}      [options.fadeIn]        fade-in seconds (default 1.5)
   * @param {number}      [options.fadeOut]       fade-out seconds (default 1.5)
   * @param {object}      [options.natureOptions] passed to NatureEngine
   */
  constructor(options = {}) {
    this.engine = options.engine || new AudioEngine();
    this._fadeIn = options.fadeIn ?? 1.5;
    this._fadeOut = options.fadeOut ?? 1.5;
    this._natureOptions = options.natureOptions || {};

    this.mixer = null;
    this.binaural = null;
    this.nature = null;
    this.atmosphere = null;

    this._state = 'idle'; // idle | running | paused | stopped
    this._timers = new Set();
    this._removeInterruptionListener = null;
  }

  get state() {
    return this._state;
  }

  get isRunning() {
    return this._state === 'running';
  }

  /**
   * A read-only AnalyserNode tapped off the mixer master bus, for the visual
   * layer. Returns null until the graph exists (i.e. before the first start).
   * Handing out the analyser does NOT give the visuals any control over audio:
   * the node is a parallel measurement sink, and the visual layer only ever
   * reads data from it.
   */
  getAnalyser(opts) {
    if (!this.mixer) return null;
    return this.mixer.tapAnalyser(opts);
  }

  /**
   * Build the graph (once) and start playback with a scheduled fade-in.
   * No-op if already running (duplicate-playback guard).
   */
  async start() {
    if (this._state === 'running') return; // duplicate-playback guard

    await this.engine.init();
    if (!this.mixer) this._buildGraph();

    // Pause cleanly if the OS interrupts the audio session.
    if (!this._removeInterruptionListener) {
      this._removeInterruptionListener = this.engine.onInterruption(() =>
        this._onInterruption(),
      );
    }

    // Fade the master gain up from 0 using a scheduled ramp (no abrupt set).
    const masterParam = this.mixer.masterGain.gain;
    const target = this.mixer.muted ? 0 : 0.7;
    fadeParam(masterParam, target, this.engine.context, this._fadeIn);

    this._state = 'running';
  }

  /** Pause: fade out, then suspend the context. Keeps the graph intact. */
  async pause() {
    if (this._state !== 'running') return;
    this._fadeOutMaster();
    await this.engine.suspend();
    this._state = 'paused';
  }

  /** Resume a paused session with a fade-in. */
  async resume() {
    if (this._state !== 'paused') return;
    await this.engine.resume();
    const target = this.mixer.muted ? 0 : 0.7;
    fadeParam(this.mixer.masterGain.gain, target, this.engine.context, this._fadeIn);
    this._state = 'running';
  }

  /**
   * Stop everything: scheduled fade-out, then (after the fade) stop oscillators
   * / sources, disconnect nodes, clear timers. Leaves the context alive so a
   * later start() can reuse it; call teardown() to release the context too.
   */
  stop() {
    if (this._state === 'idle' || this._state === 'stopped') return;
    this._fadeOutMaster();

    const finalize = () => {
      if (this.binaural) this.binaural.stop();
      if (this.nature) this.nature.stopAll();
      if (this.atmosphere) this.atmosphere.stop();
    };

    // Defer hard teardown until the fade has audibly completed.
    if (typeof setTimeout === 'function') {
      const timer = setTimeout(() => {
        finalize();
        this._timers.delete(timer);
      }, Math.ceil(this._fadeOut * 1000));
      this._timers.add(timer);
    } else {
      finalize();
    }

    this._state = 'stopped';
  }

  /** Full teardown: stop, clear timers, dispose layers, close the context. */
  async teardown() {
    this._clearTimers();
    if (this._removeInterruptionListener) {
      this._removeInterruptionListener();
      this._removeInterruptionListener = null;
    }
    if (this.binaural) this.binaural.teardown();
    if (this.nature) this.nature.teardown();
    if (this.atmosphere) this.atmosphere.teardown();
    if (this.mixer) this.mixer.teardown();
    await this.engine.teardown();
    this.mixer = null;
    this.binaural = null;
    this.nature = null;
    this.atmosphere = null;
    this._state = 'idle';
  }

  _buildGraph() {
    const ctx = this.engine.context;
    // Master input (owned by the engine) feeds the destination directly; the
    // mixer limiter is the real output stage, so route the mixer there.
    this.mixer = new Mixer(ctx, ctx.destination);
    this.binaural = new BinauralEngine(ctx, this.mixer.layerInput('binaural'));
    this.nature = new NatureEngine(ctx, this.mixer.layerInput('nature'), this._natureOptions);
    this.atmosphere = new AtmosphereEngine(ctx, this.mixer.layerInput('atmosphere'));
  }

  _fadeOutMaster() {
    if (!this.mixer || !this.engine.context) return;
    fadeParam(this.mixer.masterGain.gain, 0, this.engine.context, this._fadeOut);
  }

  _onInterruption() {
    // OS reclaimed audio: stop sources and clear timers so nothing dangles,
    // but keep the graph so we can resume. State becomes 'paused'.
    this._clearTimers();
    if (this.binaural) this.binaural.stop();
    if (this.nature) this.nature.stopAll();
    if (this.atmosphere) this.atmosphere.stop();
    this._state = 'paused';
  }

  _clearTimers() {
    for (const timer of this._timers) {
      clearTimeout(timer);
    }
    this._timers.clear();
  }
}
