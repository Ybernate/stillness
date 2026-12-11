/**
 * Mixer - central bus for the three audio layers.
 *
 * Signal flow:
 *   layer source -> layer input gain -> master gain -> limiter -> destination
 *
 * Each layer (binaural / nature / atmosphere) gets its own input GainNode so
 * volumes are independent: muting one layer never touches the others. The
 * master gain sits above them with conservative headroom so summed layers do
 * not clip the bus.
 *
 * The limiter is a DynamicsCompressorNode configured as a brickwall-ish peak
 * limiter. It exists ONLY to stop digital clipping / nasty peaks from reaching
 * the output. It is PEAK PROTECTION, NOT A HEARING-SAFETY GUARANTEE: it does
 * not cap loudness at a safe listening level and must never be described to the
 * user as making any volume "safe". Users must still keep the volume low.
 *
 * All gain changes are scheduled (smoothSet / fadeParam), never written
 * abruptly, to avoid clicks.
 */

import { clamp, smoothSet } from './audio-utils.js';

const LAYERS = ['binaural', 'nature', 'atmosphere'];

// Conservative headroom: leave room below 0 dBFS so three summed layers have
// space before the limiter has to engage. 0.7 ~= -3 dB.
const DEFAULT_MASTER_GAIN = 0.7;

export class Mixer {
  /**
   * @param {AudioContext} context      the single shared context
   * @param {AudioNode}    destination  where the limiter feeds (usually
   *                                     context.destination)
   */
  constructor(context, destination = context.destination) {
    this.context = context;
    this._muted = false;
    this._masterGainValue = DEFAULT_MASTER_GAIN;

    // Per-layer input gains.
    this.layerGains = {};
    for (const name of LAYERS) {
      const gain = context.createGain();
      gain.gain.value = 1;
      this.layerGains[name] = gain;
    }

    // Master gain with conservative headroom.
    this.masterGain = context.createGain();
    this.masterGain.gain.value = this._masterGainValue;

    // Output protection: peak limiter (NOT a hearing-safety guarantee).
    this.limiter = context.createDynamicsCompressor();
    this._configureLimiter();

    // Wire the fixed bus: every layer -> master -> limiter -> destination.
    for (const name of LAYERS) {
      this.layerGains[name].connect(this.masterGain);
    }
    this.masterGain.connect(this.limiter);
    this.limiter.connect(destination);

    // Lazily-created read-only analyser tap (see tapAnalyser()).
    this._analyser = null;
  }

  /**
   * Return an AnalyserNode connected in PARALLEL off the master bus for visuals.
   *
   * This is a READ-ONLY measurement tap: the analyser is a passthrough that we
   * never connect to any destination, so it cannot alter the audible signal or
   * the existing routing (layers -> master -> limiter -> destination stays
   * exactly as built). The visual layer reads frequency/time-domain data from
   * it; it must never call any control method on the mixer or session. The tap
   * is created once and reused.
   *
   * @param {object} [opts]
   * @param {number} [opts.fftSize=2048]
   * @param {number} [opts.smoothingTimeConstant=0.8]
   * @returns {AnalyserNode}
   */
  tapAnalyser({ fftSize = 2048, smoothingTimeConstant = 0.8 } = {}) {
    if (this._analyser) return this._analyser;
    const analyser = this.context.createAnalyser();
    if ('fftSize' in analyser) analyser.fftSize = fftSize;
    if ('smoothingTimeConstant' in analyser) {
      analyser.smoothingTimeConstant = smoothingTimeConstant;
    }
    // Parallel tap off the master gain: the main master -> limiter -> output
    // path is untouched; the analyser is a dead-end sink used only to measure.
    this.masterGain.connect(analyser);
    this._analyser = analyser;
    return analyser;
  }

  /** The input node a layer should connect its output into. */
  layerInput(name) {
    const node = this.layerGains[name];
    if (!node) throw new Error(`Unknown mixer layer: ${name}`);
    return node;
  }

  /** Smoothly set a layer's volume (0..1). Does not affect other layers. */
  setLayerGain(name, value, timeConstant = 0.08) {
    const node = this.layerInput(name);
    smoothSet(node.gain, clamp(value, 0, 1), this.context, timeConstant);
  }

  /** Mute/unmute a single layer smoothly, leaving the others untouched. */
  setLayerMuted(name, muted, timeConstant = 0.05) {
    const node = this.layerInput(name);
    smoothSet(node.gain, muted ? 0 : 1, this.context, timeConstant);
  }

  /** Smoothly set the master gain (0..1), respecting the current mute state. */
  setMasterGain(value, timeConstant = 0.08) {
    this._masterGainValue = clamp(value, 0, 1);
    if (!this._muted) {
      smoothSet(this.masterGain.gain, this._masterGainValue, this.context, timeConstant);
    }
  }

  /** Mute/unmute the whole bus smoothly; remembers the pre-mute level. */
  setMuted(muted, timeConstant = 0.05) {
    this._muted = Boolean(muted);
    const target = this._muted ? 0 : this._masterGainValue;
    smoothSet(this.masterGain.gain, target, this.context, timeConstant);
  }

  get muted() {
    return this._muted;
  }

  /** Disconnect the whole bus and drop references. */
  teardown() {
    for (const name of LAYERS) {
      try {
        this.layerGains[name].disconnect();
      } catch {
        /* already disconnected */
      }
    }
    try {
      this.masterGain.disconnect();
    } catch {
      /* already disconnected */
    }
    try {
      this.limiter.disconnect();
    } catch {
      /* already disconnected */
    }
    if (this._analyser) {
      try {
        this._analyser.disconnect();
      } catch {
        /* already disconnected */
      }
      this._analyser = null;
    }
  }

  _configureLimiter() {
    // High ratio + high threshold + fast attack => behaves as a peak limiter
    // that only clamps the loudest transients, protecting the output stage.
    const c = this.limiter;
    if (c.threshold) c.threshold.value = -3; // dB: catch peaks near full scale
    if (c.knee) c.knee.value = 0; // hard knee for brickwall-style behaviour
    if (c.ratio) c.ratio.value = 20; // strong limiting above threshold
    if (c.attack) c.attack.value = 0.003; // fast enough to catch transients
    if (c.release) c.release.value = 0.25;
  }
}

export { LAYERS, DEFAULT_MASTER_GAIN };
