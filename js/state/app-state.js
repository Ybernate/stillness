/**
 * AppState - the single source of truth for Stillness Studio.
 *
 * One plain-object store plus a subscribe/notify pattern. Everything the UI and
 * the visual systems need to render lives here: playback status, the active
 * soundscape, per-layer enable/volume, binaural carrier/beat, the session timer,
 * the visualization mode, favorites and custom presets.
 *
 * DIRECTION OF CONTROL (a hard rule from the spec):
 *   UI gesture -> dispatch(action) -> state changes -> notify() -> UI/visuals re-read.
 * The visual systems READ this state; they never drive the audio engine. The UI
 * layer is the only thing that calls into the audio session, and it does so in
 * response to state it has already committed here. Keeping audio control out of
 * the visuals means a paused/stopped visualization can never start a tone.
 *
 * The store is deliberately framework-free and synchronous: setState shallow-
 * merges a patch, bumps a revision, and notifies subscribers with the new state.
 * Nested slices (layers, timer, favorites) are replaced immutably by the action
 * helpers so subscribers can cheaply detect what changed by reference.
 */

/** The three independent audio layers (matches the mixer + engines). */
export const LAYER_NAMES = Object.freeze(['nature', 'binaural', 'atmosphere']);

/** Playback lifecycle, mirroring AudioSession's own states. */
export const PLAYBACK = Object.freeze({
  IDLE: 'idle',
  PLAYING: 'playing',
  PAUSED: 'paused',
  STOPPED: 'stopped',
});

/**
 * Visualization modes the visual-manager renders (read-only here). Selecting a
 * mode only flips this field; it never touches the audio engine. 'atmosphere'
 * is the calm default; 'audio-reactive' is optional and taps the mixer output
 * through a read-only AnalyserNode.
 */
export const VIZ_MODES = Object.freeze([
  'none',
  'atmosphere',
  'cymatic',
  'nature',
  'audio-reactive',
]);

function makeLayer(overrides = {}) {
  return {
    enabled: false,
    volume: 70, // 0-100 UI scale
    // For the nature layer this is the sound-library track id; null otherwise.
    trackId: null,
    ...overrides,
  };
}

/** The initial, honest default state (quiet binaural, nothing playing). */
export function createInitialState() {
  return {
    playback: PLAYBACK.IDLE,
    // The id of the active soundscape from data/soundscapes.json, or null.
    activeSoundscapeId: null,
    layers: {
      nature: makeLayer({ volume: 70 }),
      // Binaural starts quiet and is NEVER forced on (opt-in only).
      binaural: makeLayer({ enabled: false, volume: 15 }),
      atmosphere: makeLayer({ volume: 60, texture: null }),
    },
    masterVolume: 70,
    // Binaural tone parameters (safe prototype defaults).
    carrier: 250,
    beat: 10,
    // Session timing (all in seconds; null = no limit).
    timer: {
      durationSeconds: null, // total session length, null = open-ended
      remainingSeconds: null,
      sleepTimer: false, // true when the timer is being used as a sleep timer
      fadeInSeconds: 1.5,
      fadeOutSeconds: 1.5,
      running: false,
    },
    visualization: 'none',
    favorites: [], // array of soundscape ids
    customPresets: [], // array of saved custom mixes (see preset-storage)
    // The id of the currently-applied frequency preset, or null for a free mix.
    activePresetId: null,
    revision: 0,
  };
}

export class AppState {
  /** @param {object} [initial] optional initial state (merged over defaults). */
  constructor(initial) {
    this._state = { ...createInitialState(), ...(initial || {}) };
    this._subscribers = new Set();
  }

  /** @returns {object} the current state (treat as read-only). */
  getState() {
    return this._state;
  }

  /**
   * Subscribe to state changes. The callback runs on every notify with the
   * current state. Returns an unsubscribe function.
   */
  subscribe(fn) {
    if (typeof fn !== 'function') throw new Error('subscribe expects a function');
    this._subscribers.add(fn);
    return () => this._subscribers.delete(fn);
  }

  /**
   * Shallow-merge a patch into the state, bump the revision and notify.
   * Prefer the named action helpers below; use this only for ad-hoc patches.
   */
  setState(patch) {
    this._state = { ...this._state, ...patch, revision: this._state.revision + 1 };
    this._notify();
    return this._state;
  }

  _notify() {
    for (const fn of this._subscribers) {
      try {
        fn(this._state);
      } catch {
        /* a subscriber throwing must not break the others */
      }
    }
  }

  // --- Playback -----------------------------------------------------------

  setPlayback(playback) {
    if (!Object.values(PLAYBACK).includes(playback)) {
      throw new Error(`Unknown playback state: ${playback}`);
    }
    return this.setState({ playback });
  }

  // --- Soundscape selection ----------------------------------------------

  /**
   * Apply a soundscape's layer configuration WITHOUT touching unrelated
   * settings (master volume, timer, visualization, favorites, custom presets
   * all survive). `config` is the normalized shape produced by the soundscape
   * loader: { id, layers: { nature?, binaural?, atmosphere? } }.
   *
   * Binaural is only enabled if the soundscape explicitly asks for it; it is
   * never forced on.
   */
  applySoundscape(config) {
    if (!config || !config.id) throw new Error('applySoundscape needs a config with an id');
    const layers = { ...this._state.layers };
    const incoming = config.layers || {};

    // Nature layer: set the track id + enable when provided.
    if (incoming.nature) {
      layers.nature = makeLayer({
        ...layers.nature,
        enabled: incoming.nature.enabled !== false,
        trackId: incoming.nature.trackId ?? null,
        volume: incoming.nature.volume ?? layers.nature.volume,
      });
    } else {
      layers.nature = makeLayer({ ...layers.nature, enabled: false, trackId: null });
    }

    // Binaural: opt-in only. Absent => disabled.
    if (incoming.binaural) {
      layers.binaural = makeLayer({
        ...layers.binaural,
        enabled: incoming.binaural.enabled === true,
        volume: incoming.binaural.volume ?? layers.binaural.volume,
      });
    } else {
      layers.binaural = makeLayer({ ...layers.binaural, enabled: false });
    }

    // Atmosphere: optional procedural texture.
    if (incoming.atmosphere) {
      layers.atmosphere = makeLayer({
        ...layers.atmosphere,
        enabled: incoming.atmosphere.enabled !== false,
        texture: incoming.atmosphere.texture ?? null,
        volume: incoming.atmosphere.volume ?? layers.atmosphere.volume,
      });
    } else {
      layers.atmosphere = makeLayer({ ...layers.atmosphere, enabled: false, texture: null });
    }

    const patch = { activeSoundscapeId: config.id, layers };
    // Only override carrier/beat if the soundscape specifies binaural params;
    // otherwise keep whatever the user had (do not reset unrelated settings).
    if (incoming.binaural && typeof incoming.binaural.carrier === 'number') {
      patch.carrier = incoming.binaural.carrier;
    }
    if (incoming.binaural && typeof incoming.binaural.beat === 'number') {
      patch.beat = incoming.binaural.beat;
    }
    return this.setState(patch);
  }

  // --- Per-layer controls -------------------------------------------------

  setLayerEnabled(name, enabled) {
    this._assertLayer(name);
    const layers = { ...this._state.layers };
    layers[name] = { ...layers[name], enabled: Boolean(enabled) };
    return this.setState({ layers });
  }

  setLayerVolume(name, volume) {
    this._assertLayer(name);
    const layers = { ...this._state.layers };
    layers[name] = { ...layers[name], volume: clampVolume(volume) };
    return this.setState({ layers });
  }

  setMasterVolume(volume) {
    return this.setState({ masterVolume: clampVolume(volume) });
  }

  // --- Binaural parameters -----------------------------------------------

  setCarrier(carrier) {
    return this.setState({ carrier });
  }

  setBeat(beat) {
    return this.setState({ beat });
  }

  /** Apply a frequency preset's carrier/beat and record which preset it was. */
  applyPreset(preset) {
    if (!preset) return this._state;
    return this.setState({
      carrier: typeof preset.carrier === 'number' ? preset.carrier : this._state.carrier,
      beat: typeof preset.beat === 'number' ? preset.beat : this._state.beat,
      activePresetId: preset.id ?? null,
    });
  }

  // --- Timer --------------------------------------------------------------

  setTimer(patch) {
    return this.setState({ timer: { ...this._state.timer, ...patch } });
  }

  // --- Visualization ------------------------------------------------------

  setVisualization(mode) {
    if (!VIZ_MODES.includes(mode)) throw new Error(`Unknown visualization: ${mode}`);
    return this.setState({ visualization: mode });
  }

  // --- Favorites ----------------------------------------------------------

  isFavorite(soundscapeId) {
    return this._state.favorites.includes(soundscapeId);
  }

  toggleFavorite(soundscapeId) {
    const set = new Set(this._state.favorites);
    if (set.has(soundscapeId)) set.delete(soundscapeId);
    else set.add(soundscapeId);
    return this.setState({ favorites: [...set] });
  }

  setFavorites(favorites) {
    return this.setState({ favorites: Array.isArray(favorites) ? [...favorites] : [] });
  }

  // --- Custom presets -----------------------------------------------------

  setCustomPresets(presets) {
    return this.setState({ customPresets: Array.isArray(presets) ? [...presets] : [] });
  }

  _assertLayer(name) {
    if (!LAYER_NAMES.includes(name)) throw new Error(`Unknown layer: ${name}`);
  }
}

function clampVolume(v) {
  const n = Number(v);
  if (Number.isNaN(n)) return 0;
  return Math.min(100, Math.max(0, n));
}

export { makeLayer };
