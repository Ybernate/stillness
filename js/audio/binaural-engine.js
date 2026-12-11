/**
 * BinauralEngine - the binaural-beat layer with TRUE channel isolation.
 *
 * Math (carried over from the original prototype):
 *   left  ear = carrier               (f1)
 *   right ear = carrier + beat        (f2 = f1 + beat)
 * The perceived "beat" is |f2 - f1| = beat Hz.
 *
 * CHANNEL-ISOLATION FIX (the headline requirement)
 * ------------------------------------------------
 * The original used two StereoPannerNodes panned hard left/right. A StereoPanner
 * applies a pan law to a (mono-summed) input; it does NOT guarantee that the
 * left tone is absent from the right channel across browsers, so the two tones
 * can leak into each other and the binaural effect degrades.
 *
 * Here each oscillator is routed through its own gain into a dedicated input of
 * a ChannelMergerNode:
 *     oscL -> gainL -> merger input 0   (becomes the LEFT output channel)
 *     oscR -> gainR -> merger input 1   (becomes the RIGHT output channel)
 * A ChannelMergerNode places each mono input into a distinct output channel, so
 * the left tone physically cannot appear in the right channel and vice versa.
 * Leakage is impossible BY CONSTRUCTION, and the channel-isolation unit test
 * proves exactly that from the recorded graph.
 *
 * Frequency changes use setTargetAtTime for click-free glides. Defaults are
 * deliberately conservative/comfortable.
 */

import { clamp, smoothSet, volumeToGain } from './audio-utils.js';

// Safe ranges (match the prototype / audit).
export const BEAT_MIN = 0.5;
export const BEAT_MAX = 40;
export const CARRIER_MIN = 100;
export const CARRIER_MAX = 700;

// Conservative, comfortable defaults: an alpha-range beat on a gentle carrier.
const DEFAULT_BEAT = 10;
const DEFAULT_CARRIER = 250;
const DEFAULT_VOLUME = 15; // 0-100 UI scale; quiet by design.

const LEFT_INPUT = 0;
const RIGHT_INPUT = 1;

export class BinauralEngine {
  /**
   * @param {AudioContext} context     the shared context
   * @param {AudioNode}    destination the mixer's binaural layer input
   */
  constructor(context, destination) {
    this.context = context;
    this._destination = destination;

    this.beat = DEFAULT_BEAT;
    this.carrier = DEFAULT_CARRIER;
    this._volume = DEFAULT_VOLUME;

    this._enabled = false;
    this._playing = false;

    // Persistent nodes (created once; oscillators are recreated per start).
    this.gainL = context.createGain();
    this.gainR = context.createGain();
    this.layerGain = context.createGain(); // this layer's own output level
    this.merger = context.createChannelMerger(2);

    this.oscL = null;
    this.oscR = null;

    // Static routing that never changes: gains -> merger inputs -> layer gain.
    // Left tone goes ONLY to channel 0, right tone ONLY to channel 1.
    this.gainL.connect(this.merger, 0, LEFT_INPUT);
    this.gainR.connect(this.merger, 0, RIGHT_INPUT);
    this.merger.connect(this.layerGain);
    this.layerGain.connect(this._destination);

    this.gainL.gain.value = 1;
    this.gainR.gain.value = 1;
    this.layerGain.gain.value = volumeToGain(this._volume);
  }

  get isPlaying() {
    return this._playing;
  }

  get enabled() {
    return this._enabled;
  }

  /** Enable (true) or disable (false) the layer. Disabling stops oscillators. */
  setEnabled(enabled) {
    this._enabled = Boolean(enabled);
    if (!this._enabled) this.stop();
  }

  /** Start both oscillators and route them through the merger. Idempotent. */
  start() {
    if (this._playing) return; // guard against duplicate oscillators
    this._enabled = true;

    this.oscL = this.context.createOscillator();
    this.oscR = this.context.createOscillator();
    this.oscL.type = 'sine';
    this.oscR.type = 'sine';
    this.oscL.frequency.value = this.carrier;
    this.oscR.frequency.value = this.carrier + this.beat;

    // Each oscillator feeds only its own channel gain.
    this.oscL.connect(this.gainL);
    this.oscR.connect(this.gainR);

    this.oscL.start();
    this.oscR.start();
    this._playing = true;
  }

  /** Stop oscillators and disconnect them; keep persistent nodes reusable. */
  stop() {
    if (this.oscL) {
      try {
        this.oscL.stop();
      } catch {
        /* not started */
      }
      this.oscL.disconnect();
      this.oscL = null;
    }
    if (this.oscR) {
      try {
        this.oscR.stop();
      } catch {
        /* not started */
      }
      this.oscR.disconnect();
      this.oscR = null;
    }
    this._playing = false;
  }

  /** Smoothly glide the beat frequency (click-free). Clamped to safe range. */
  setBeat(beat) {
    this.beat = clamp(beat, BEAT_MIN, BEAT_MAX);
    if (this.oscR) {
      smoothSet(this.oscR.frequency, this.carrier + this.beat, this.context, 0.1);
    }
  }

  /** Smoothly glide the carrier (updates both ears so the beat is preserved). */
  setCarrier(carrier) {
    this.carrier = clamp(carrier, CARRIER_MIN, CARRIER_MAX);
    if (this.oscL) {
      smoothSet(this.oscL.frequency, this.carrier, this.context, 0.1);
    }
    if (this.oscR) {
      smoothSet(this.oscR.frequency, this.carrier + this.beat, this.context, 0.1);
    }
  }

  /** Set the layer volume on the 0-100 UI scale (smooth). */
  setVolume(volume) {
    this._volume = clamp(volume, 0, 100);
    smoothSet(this.layerGain.gain, volumeToGain(this._volume), this.context, 0.1);
  }

  get volume() {
    return this._volume;
  }

  /** Full teardown: stop oscillators and disconnect persistent nodes. */
  teardown() {
    this.stop();
    for (const node of [this.gainL, this.gainR, this.merger, this.layerGain]) {
      try {
        node.disconnect();
      } catch {
        /* already disconnected */
      }
    }
  }
}
