/**
 * preset-storage.js - persistence for user-saved custom mixes.
 *
 * A "custom mix" is a small JSON record describing a saved studio setup:
 * soundscape id, per-layer volumes/enables, binaural carrier/beat, and a name.
 * It contains NO audio bytes - only numbers, strings and booleans.
 *
 * Storage choice:
 *   - IndexedDB is PREFERRED (the spec says so) because custom mixes are
 *     structured records that can grow in number; IndexedDB is the right async,
 *     structured store and keeps them out of localStorage.
 *   - When IndexedDB is unavailable (jsdom/tests, or a browser that blocks it)
 *     we fall back to an in-memory store so the API always works and tests are
 *     deterministic. The fallback is clearly flagged via `isMemoryOnly`.
 *
 * Audio safety: save() validates that a mix carries no binary/audio payload and
 * refuses it otherwise, so a regression cannot persist audio through this path.
 */

const DB_NAME = 'stillness-studio';
const DB_VERSION = 1;
const STORE = 'customPresets';

/** Reject anything that smells like audio/binary inside a preset record. */
function assertNoAudio(preset) {
  const walk = (value) => {
    if (
      value instanceof ArrayBuffer ||
      ArrayBuffer.isView(value) ||
      (typeof Blob !== 'undefined' && value instanceof Blob) ||
      (typeof AudioBuffer !== 'undefined' && value instanceof AudioBuffer)
    ) {
      throw new Error('Refusing to store audio/binary data in a custom preset.');
    }
    if (value && typeof value === 'object') {
      for (const v of Object.values(value)) walk(v);
    }
  };
  walk(preset);
}

function randomId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `preset-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/** In-memory backend used whenever IndexedDB is not available. */
class MemoryBackend {
  constructor() {
    this._map = new Map();
    this.isMemoryOnly = true;
  }

  async getAll() {
    return [...this._map.values()];
  }

  async get(id) {
    return this._map.get(id) ?? null;
  }

  async put(record) {
    this._map.set(record.id, record);
    return record;
  }

  async delete(id) {
    this._map.delete(id);
  }

  async clear() {
    this._map.clear();
  }
}

/** IndexedDB backend. Only constructed when `indexedDB` is present. */
class IndexedDbBackend {
  constructor(idbFactory) {
    this._idb = idbFactory;
    this._dbPromise = null;
    this.isMemoryOnly = false;
  }

  _open() {
    if (this._dbPromise) return this._dbPromise;
    this._dbPromise = new Promise((resolve, reject) => {
      const req = this._idb.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) {
          db.createObjectStore(STORE, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return this._dbPromise;
  }

  async _tx(mode, fn) {
    const db = await this._open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const store = tx.objectStore(STORE);
      const result = fn(store);
      tx.oncomplete = () => resolve(result._value);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  }

  getAll() {
    return this._tx('readonly', (store) => {
      const holder = { _value: [] };
      const req = store.getAll();
      req.onsuccess = () => {
        holder._value = req.result || [];
      };
      return holder;
    });
  }

  get(id) {
    return this._tx('readonly', (store) => {
      const holder = { _value: null };
      const req = store.get(id);
      req.onsuccess = () => {
        holder._value = req.result ?? null;
      };
      return holder;
    });
  }

  put(record) {
    return this._tx('readwrite', (store) => {
      store.put(record);
      return { _value: record };
    });
  }

  delete(id) {
    return this._tx('readwrite', (store) => {
      store.delete(id);
      return { _value: undefined };
    });
  }

  clear() {
    return this._tx('readwrite', (store) => {
      store.clear();
      return { _value: undefined };
    });
  }
}

function pickBackend(injected) {
  if (injected) return injected;
  if (typeof indexedDB !== 'undefined' && indexedDB) {
    try {
      return new IndexedDbBackend(indexedDB);
    } catch {
      return new MemoryBackend();
    }
  }
  return new MemoryBackend();
}

export class PresetStorage {
  /**
   * @param {object} [options]
   * @param {object} [options.backend] inject a backend (for tests). Must expose
   *        async getAll/get/put/delete/clear and an isMemoryOnly flag.
   */
  constructor(options = {}) {
    this._backend = pickBackend(options.backend);
  }

  get isMemoryOnly() {
    return Boolean(this._backend.isMemoryOnly);
  }

  /** @returns {Promise<object[]>} all saved custom mixes. */
  list() {
    return this._backend.getAll();
  }

  /** @returns {Promise<object|null>} one mix by id. */
  get(id) {
    return this._backend.get(id);
  }

  /**
   * Save (create or update) a custom mix. Assigns an id + createdAt when new.
   * Refuses any mix that carries audio/binary data.
   * @param {object} mix { id?, name, soundscapeId?, layers?, carrier?, beat?, masterVolume? }
   * @returns {Promise<object>} the stored record.
   */
  async save(mix) {
    if (!mix || typeof mix !== 'object') throw new Error('save expects a mix object');
    if (!mix.name || typeof mix.name !== 'string') {
      throw new Error('A custom mix needs a name.');
    }
    assertNoAudio(mix);
    const record = {
      id: mix.id || randomId(),
      name: mix.name,
      soundscapeId: mix.soundscapeId ?? null,
      layers: mix.layers ?? {},
      carrier: typeof mix.carrier === 'number' ? mix.carrier : null,
      beat: typeof mix.beat === 'number' ? mix.beat : null,
      masterVolume: typeof mix.masterVolume === 'number' ? mix.masterVolume : null,
      visualization: mix.visualization ?? null,
      createdAt: mix.createdAt || Date.now(),
      updatedAt: Date.now(),
    };
    await this._backend.put(record);
    return record;
  }

  /** Remove a custom mix by id. */
  delete(id) {
    return this._backend.delete(id);
  }

  /** Remove every custom mix. */
  clear() {
    return this._backend.clear();
  }
}

export { assertNoAudio, MemoryBackend, IndexedDbBackend };
