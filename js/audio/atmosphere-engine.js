/**
 * AtmosphereEngine - OPTIONAL procedurally-generated textures (Layer C).
 *
 * Unlike the nature layer, these sounds are synthesised in real time with
 * oscillators and filters. That is allowed here BECAUSE they are abstract
 * musical/ambient textures, never a stand-in for a real recording.
 *
 * HARD RULE: these textures must NOT imitate rain, ocean, forest, wind, fire,
 * or any natural environment, and must never be labelled or presented as a
 * natural recording. They are drones, pads, chimes and singing-bowl-inspired
 * tones only. Anything that would read as "nature" belongs in NatureEngine with
 * a genuinely licensed file, or stays in the missing-asset state.
 *
 * Each texture has independent volume + mute and routes through one layer gain.
 */

import { clamp, smoothSet, volumeToGain } from './audio-utils.js';

// The allowed abstract textures. None describes a natural environment.
export const TEXTURES = ['drone', 'pad', 'chime', 'bowl'];

export class AtmosphereEngine {
  /**
   * @param {AudioContext} context     shared context
   * @param {AudioNode}    destination the mixer's atmosphere layer input
   */
  constructor(context, destination) {
    this.context = context;
    this._destination = destination;

    this.layerGain = context.createGain();
    this.layerGain.gain.value = volumeToGain(60);
    this.layerGain.connect(this._destination);

    this._volume = 60;
    this._muted = false;
    this._texture = null;
    this._playing = false;

    // Voices created for the active texture (oscillators/gains/filter).
    this._voices = [];
    this._voiceGain = null;
  }

  get isPlaying() {
    return this._playing;
  }

  get texture() {
    return this._texture;
  }

  get volume() {
    return this._volume;
  }

  get muted() {
    return this._muted;
  }

  /**
   * Start a procedural texture by name. Idempotent per texture: starting the
   * same texture while playing is a no-op (no duplicate voices). Starting a
   * different texture swaps cleanly.
   */
  start(texture = 'drone') {
    if (!TEXTURES.includes(texture)) {
      throw new Error(`Unknown atmosphere texture: ${texture}`);
    }
    if (this._playing && this._texture === texture) return; // duplicate guard
    this.stop();

    this._voiceGain = this.context.createGain();
    this._voiceGain.gain.value = 1;
    this._voiceGain.connect(this.layerGain);

    switch (texture) {
      case 'drone':
        this._buildDrone();
        break;
      case 'pad':
        this._buildPad();
        break;
      case 'chime':
        this._buildChime();
        break;
      case 'bowl':
        this._buildBowl();
        break;
      default:
        break;
    }

    for (const voice of this._voices) {
      if (typeof voice.start === 'function') voice.start();
    }
    this._texture = texture;
    this._playing = true;
  }

  /** Stop the active texture and release its voices. */
  stop() {
    for (const voice of this._voices) {
      try {
        if (typeof voice.stop === 'function') voice.stop();
      } catch {
        /* not started */
      }
      try {
        voice.disconnect();
      } catch {
        /* already disconnected */
      }
    }
    this._voices = [];
    if (this._voiceGain) {
      try {
        this._voiceGain.disconnect();
      } catch {
        /* already disconnected */
      }
      this._voiceGain = null;
    }
    this._playing = false;
    this._texture = null;
  }

  /** Set atmosphere volume (0-100) smoothly; respects mute. */
  setVolume(volume) {
    this._volume = clamp(volume, 0, 100);
    if (!this._muted) {
      smoothSet(this.layerGain.gain, volumeToGain(this._volume), this.context, 0.1);
    }
  }

  /** Mute/unmute this layer smoothly. */
  setMuted(muted) {
    this._muted = Boolean(muted);
    const target = this._muted ? 0 : volumeToGain(this._volume);
    smoothSet(this.layerGain.gain, target, this.context, 0.05);
  }

  teardown() {
    this.stop();
    try {
      this.layerGain.disconnect();
    } catch {
      /* already disconnected */
    }
  }

  // --- Procedural texture builders (abstract tones only) -------------------

  _addOscillator(type, freq, gainValue) {
    const osc = this.context.createOscillator();
    osc.type = type;
    osc.frequency.value = freq;
    const g = this.context.createGain();
    g.gain.value = gainValue;
    osc.connect(g);
    g.connect(this._voiceGain);
    this._voices.push(osc, g);
    return osc;
  }

  _buildDrone() {
    // Low, slow sine stack: a steady musical drone.
    this._addOscillator('sine', 110, 0.5);
    this._addOscillator('sine', 110 * 1.5, 0.2); // a fifth above
  }

  _buildPad() {
    // Warm triangle pad: root + major third + fifth.
    this._addOscillator('triangle', 220, 0.3);
    this._addOscillator('triangle', 220 * 1.25, 0.2);
    this._addOscillator('triangle', 220 * 1.5, 0.2);
  }

  _buildChime() {
    // Sparse high partials: a subtle bell-like shimmer (not nature).
    this._addOscillator('sine', 880, 0.15);
    this._addOscillator('sine', 880 * 2.76, 0.08); // inharmonic bell partial
  }

  _buildBowl() {
    // Singing-bowl-inspired: fundamental plus inharmonic overtone.
    this._addOscillator('sine', 196, 0.35);
    this._addOscillator('sine', 196 * 2.4, 0.12);
  }
}
