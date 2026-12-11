/**
 * preferences.js - local persistence for small user preferences + favorites.
 *
 * What is stored here: small scalar/JSON preferences only - favorites (an array
 * of soundscape ids), the preferred visualization mode, preferred frequency
 * preset id, last master volume, and similar lightweight values.
 *
 * Storage choice, documented honestly:
 *   - Small scalars and short arrays live in localStorage. It is synchronous,
 *     universally available, and these values are tiny.
 *   - IndexedDB is PREFERRED for anything larger (custom mixes live in
 *     preset-storage.js, which uses IndexedDB). It is async and better suited to
 *     structured/larger data.
 *   - AUDIO DATA IS NEVER STORED HERE. localStorage must never hold audio bytes
 *     (Dev Rule: no large audio in localStorage). This module actively refuses
 *     to persist anything that looks like audio (ArrayBuffer/Blob/typed arrays)
 *     and throws, so a regression cannot silently stuff audio into localStorage.
 *
 * The store works without a browser: when localStorage is unavailable (e.g. the
 * jsdom/test environment or a privacy mode that throws) it falls back to an
 * in-memory Map so the API is always usable and tests are deterministic.
 */

const PREFIX = 'stillness.';

/** Reject values that look like audio/binary payloads. */
function assertNotAudio(key, value) {
  const isBinary =
    value instanceof ArrayBuffer ||
    (typeof Blob !== 'undefined' && value instanceof Blob) ||
    ArrayBuffer.isView(value) || // typed arrays / DataView
    (typeof AudioBuffer !== 'undefined' && value instanceof AudioBuffer);
  if (isBinary) {
    throw new Error(
      `Refusing to store binary/audio data in preferences ("${key}"). ` +
        'Audio bytes belong in Cache Storage / IndexedDB, never in localStorage.',
    );
  }
}

/** A minimal in-memory stand-in with the subset of the Storage API we use. */
function createMemoryBackend() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    clear: () => map.clear(),
    _isMemory: true,
  };
}

/** Pick a working backend: real localStorage if usable, else in-memory. */
function pickBackend() {
  try {
    if (typeof localStorage === 'undefined') return createMemoryBackend();
    const probe = `${PREFIX}__probe__`;
    localStorage.setItem(probe, '1');
    localStorage.removeItem(probe);
    return localStorage;
  } catch {
    // Private mode / disabled storage throws on access or setItem.
    return createMemoryBackend();
  }
}

export class Preferences {
  /**
   * @param {object} [options]
   * @param {Storage} [options.backend] inject a backend (defaults to
   *        localStorage, falling back to an in-memory store).
   */
  constructor(options = {}) {
    this._backend = options.backend || pickBackend();
  }

  /** True when running against the in-memory fallback (no real persistence). */
  get isMemoryOnly() {
    return Boolean(this._backend._isMemory);
  }

  /** Read a JSON-decoded preference, or `fallback` if absent/corrupt. */
  get(key, fallback = null) {
    const raw = this._backend.getItem(PREFIX + key);
    if (raw === null || raw === undefined) return fallback;
    try {
      return JSON.parse(raw);
    } catch {
      return fallback;
    }
  }

  /** Persist a JSON-serialisable preference. Refuses audio/binary payloads. */
  set(key, value) {
    assertNotAudio(key, value);
    this._backend.setItem(PREFIX + key, JSON.stringify(value));
    return value;
  }

  remove(key) {
    this._backend.removeItem(PREFIX + key);
  }

  // --- Convenience accessors for the app's known preferences --------------

  getFavorites() {
    const v = this.get('favorites', []);
    return Array.isArray(v) ? v : [];
  }

  setFavorites(ids) {
    return this.set('favorites', Array.isArray(ids) ? ids : []);
  }

  toggleFavorite(id) {
    const set = new Set(this.getFavorites());
    if (set.has(id)) set.delete(id);
    else set.add(id);
    this.setFavorites([...set]);
    return set.has(id);
  }

  getVisualization(fallback = 'none') {
    return this.get('visualization', fallback);
  }

  setVisualization(mode) {
    return this.set('visualization', mode);
  }

  getPreferredPresetId(fallback = null) {
    return this.get('preferredPresetId', fallback);
  }

  setPreferredPresetId(id) {
    return this.set('preferredPresetId', id);
  }

  getMasterVolume(fallback = 70) {
    const v = this.get('masterVolume', fallback);
    return typeof v === 'number' ? v : fallback;
  }

  setMasterVolume(volume) {
    return this.set('masterVolume', volume);
  }
}

export { assertNotAudio };
