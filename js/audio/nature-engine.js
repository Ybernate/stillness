/**
 * NatureEngine - playback for REAL natural recordings (Layer B).
 *
 * This engine plays genuine recorded audio files. It never synthesises or
 * fabricates natural sound: if a track has no bundled/reachable file it stays
 * in an explicit `missing` state and is surfaced to the UI as unavailable,
 * never faked.
 *
 * Node choice: AudioBufferSourceNode (Web Audio) vs HTMLAudioElement.
 * ------------------------------------------------------------------
 * We use AudioBufferSourceNode. Trade-off, documented honestly:
 *   + Sample-accurate, gapless looping with explicit loopStart/loopEnd, which
 *     HTMLAudioElement cannot do reliably (its `loop` leaves an audible gap).
 *   + Lives inside the Web Audio graph, so it routes through the mixer, master
 *     gain and limiter like every other layer and can be crossfaded.
 *   - The whole file must be decoded into memory as a PCM AudioBuffer. For long
 *     tracks on memory-constrained mobile devices (and iOS Safari in
 *     particular, which is strict about memory and needs a user gesture to
 *     unlock audio) this costs more RAM than streaming an <audio> element.
 * We mitigate the memory cost by LAZY-LOADING: nothing is fetched or decoded at
 * startup. A track's bytes are fetched and decoded only when it is first
 * loaded/played, and the decoded buffer is cached so repeat plays are cheap.
 * (A future enhancement could switch very long ambiences to a streaming
 * HTMLAudioElement + MediaElementSourceNode; the public API here stays the
 * same.)
 *
 * States per track, reported via the onState callback:
 *   'idle' | 'loading' | 'ready' | 'playing' | 'paused' | 'stopped'
 *   | 'error' (fetch/decode failed) | 'missing' (no file / 404).
 */

import { clamp, volumeToGain, equalPowerCrossfade } from './audio-utils.js';

export class NatureEngine {
  /**
   * @param {AudioContext} context     shared context
   * @param {AudioNode}    destination the mixer's nature layer input
   * @param {object}       [options]
   * @param {(url:string)=>Promise<ArrayBuffer>} [options.fetchAudio]
   *        Injectable fetcher (defaults to window.fetch). Lets tests drive the
   *        loading/error/missing paths deterministically.
   * @param {(evt:{trackId:string,state:string,error?:Error})=>void} [options.onState]
   */
  constructor(context, destination, options = {}) {
    this.context = context;
    this._destination = destination;
    this._onState = typeof options.onState === 'function' ? options.onState : () => {};
    this._fetchAudio = options.fetchAudio || defaultFetchAudio;

    // Per-track runtime: { meta, state, buffer, source, gain, volume }.
    this._tracks = new Map();
    // In-flight decode promises so concurrent loads don't double-fetch.
    this._loading = new Map();
  }

  /**
   * Register a track's metadata WITHOUT loading it (no startup decode).
   * `meta` = { id, url, offlineAvailable, loop, loopStart, loopEnd, volume }.
   * A track with offlineAvailable === false (or no url) is registered directly
   * as `missing` and can never be played until a real file is provided.
   */
  register(meta) {
    if (!meta || !meta.id) throw new Error('Track metadata requires an id.');
    const missing = meta.offlineAvailable === false || !meta.url;
    const entry = {
      meta,
      state: missing ? 'missing' : 'idle',
      buffer: null,
      source: null,
      gain: null,
      volume: typeof meta.volume === 'number' ? meta.volume : 70,
    };
    this._tracks.set(meta.id, entry);
    this._setState(meta.id, entry.state);
    return entry.state;
  }

  getState(trackId) {
    const entry = this._tracks.get(trackId);
    return entry ? entry.state : undefined;
  }

  /**
   * Fetch + decode a registered track on demand (lazy). Caches the buffer.
   * Resolves to the decoded buffer, or null if the track is missing/errored.
   * Never throws for a missing file or a failed fetch: it surfaces an explicit
   * state instead so callers get an error STATE rather than an exception.
   */
  async load(trackId) {
    const entry = this._tracks.get(trackId);
    if (!entry) return null;
    if (entry.state === 'missing') return null; // no real file to load
    if (entry.buffer) return entry.buffer;
    if (this._loading.has(trackId)) return this._loading.get(trackId);

    const promise = (async () => {
      this._setState(trackId, 'loading');
      try {
        const data = await this._fetchAudio(entry.meta.url);
        const buffer = await this.context.decodeAudioData(data);
        entry.buffer = buffer;
        entry.state = 'ready';
        this._setState(trackId, 'ready');
        return buffer;
      } catch (error) {
        // Distinguish a genuinely absent file from other failures so the UI can
        // say "unavailable" vs "something went wrong".
        entry.state = isMissingError(error) ? 'missing' : 'error';
        this._setState(trackId, entry.state, error);
        return null;
      } finally {
        this._loading.delete(trackId);
      }
    })();

    this._loading.set(trackId, promise);
    return promise;
  }

  /**
   * Play a track, lazy-loading it first if needed. Guards against duplicate
   * sources: if the track is already playing, this is a no-op (repeated
   * play/pause never stacks sources).
   */
  async play(trackId) {
    const entry = this._tracks.get(trackId);
    if (!entry) return false;
    if (entry.state === 'playing') return true; // duplicate-source guard

    const buffer = await this.load(trackId);
    if (!buffer) return false; // missing/error already surfaced

    // Never leave a stray source around.
    this._disposeSource(entry);

    const source = this.context.createBufferSource();
    source.buffer = buffer;

    const loop = entry.meta.loop !== false;
    source.loop = loop;
    if (loop) {
      // Seamless loop using metadata loop points when provided.
      source.loopStart = clamp(entry.meta.loopStart ?? 0, 0, buffer.duration);
      source.loopEnd = clamp(entry.meta.loopEnd ?? buffer.duration, 0, buffer.duration);
    }

    const gain = entry.gain || this.context.createGain();
    gain.gain.value = volumeToGain(entry.volume);
    source.connect(gain);
    gain.connect(this._destination);

    source.onended = () => {
      if (entry.source === source && !source.loop) {
        entry.state = 'stopped';
        this._setState(trackId, 'stopped');
      }
    };

    source.start();
    entry.source = source;
    entry.gain = gain;
    entry.state = 'playing';
    this._setState(trackId, 'playing');
    return true;
  }

  /**
   * Pause a track. AudioBufferSourceNode cannot resume after stop, so pause
   * disposes the source and marks state 'paused'; play() starts a fresh source
   * (still guarded against duplicates). No duplicate sources are created.
   */
  pause(trackId) {
    const entry = this._tracks.get(trackId);
    if (!entry || entry.state !== 'playing') return;
    this._disposeSource(entry);
    entry.state = 'paused';
    this._setState(trackId, 'paused');
  }

  /** Stop a track and dispose its source. */
  stop(trackId) {
    const entry = this._tracks.get(trackId);
    if (!entry) return;
    this._disposeSource(entry);
    if (entry.state !== 'missing') {
      entry.state = entry.buffer ? 'ready' : 'idle';
      this._setState(trackId, entry.state);
    }
  }

  /** Set a track's volume (0-100), smoothly if it is playing. */
  setVolume(trackId, volume) {
    const entry = this._tracks.get(trackId);
    if (!entry) return;
    entry.volume = clamp(volume, 0, 100);
    if (entry.gain) {
      const now = this.context.currentTime;
      entry.gain.gain.setValueAtTime(entry.gain.gain.value, now);
      entry.gain.gain.setTargetAtTime(volumeToGain(entry.volume), now, 0.08);
    }
  }

  /** Crossfade from one playing track to another (equal-power). */
  async crossfade(fromId, toId, duration = 2) {
    const from = this._tracks.get(fromId);
    await this.play(toId);
    const to = this._tracks.get(toId);
    if (from && from.gain && to && to.gain) {
      equalPowerCrossfade(from.gain.gain, to.gain.gain, this.context, duration);
    }
  }

  /** Stop all tracks and release their sources. */
  stopAll() {
    for (const id of this._tracks.keys()) this.stop(id);
  }

  teardown() {
    for (const entry of this._tracks.values()) {
      this._disposeSource(entry);
      if (entry.gain) {
        try {
          entry.gain.disconnect();
        } catch {
          /* already disconnected */
        }
      }
    }
    this._tracks.clear();
    this._loading.clear();
  }

  _disposeSource(entry) {
    if (entry.source) {
      try {
        entry.source.stop();
      } catch {
        /* not started */
      }
      try {
        entry.source.disconnect();
      } catch {
        /* already disconnected */
      }
      entry.source.onended = null;
      entry.source = null;
    }
  }

  _setState(trackId, state, error) {
    this._onState({ trackId, state, error });
  }
}

/** Default fetcher: HTTP GET -> ArrayBuffer, with a clear missing-file error. */
async function defaultFetchAudio(url) {
  const res = await fetch(url);
  if (!res.ok) {
    const err = new Error(`Failed to load audio: ${res.status} ${url}`);
    err.status = res.status;
    throw err;
  }
  return res.arrayBuffer();
}

/** A 404 (or an error tagged as missing) means the file is absent, not broken. */
function isMissingError(error) {
  return Boolean(error) && (error.status === 404 || error.missing === true);
}
