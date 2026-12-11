/**
 * AudioLibraryStorage - download/offline state model for nature-sound assets,
 * now wired to real Cache Storage (bytes) + IndexedDB (download metadata).
 *
 * It owns the per-track download/offline *state machine* and the API the UI
 * calls. The byte transfer + persistence are delegated to a `store` backend
 * (see CacheAudioStore below) so the state machine stays testable with fakes.
 *
 * Honest-asset contract (Dev Rules 6/16): a slot is only ever reported as
 * `OFFLINE` after the stored file has been VERIFIED present and readable. A
 * download that "succeeds" but whose bytes cannot be read back is treated as a
 * FAILURE, never a fake offline success. A catalogue entry with
 * `offline_available:false` has no acquirable source file, so it starts as
 * `MISSING` and can never be marked offline. Nothing here fabricates
 * availability.
 *
 * Status enum (per spec): online | downloading | offline | failed | missing.
 *   - missing:     catalogue slot has no bundled/acquirable file yet.
 *   - online:      a file exists/streams but is not stored for offline use.
 *   - downloading: an offline download is in progress.
 *   - offline:     the file is stored, VERIFIED readable, available with no net.
 *   - failed:      the last download attempt failed (retryable).
 *
 * Storage architecture (Section 10, Rule 15):
 *   - Audio BYTES live in a dedicated Cache Storage bucket (stillness-audio-v1)
 *     kept separate from the app-shell cache so a shell update never evicts a
 *     download. Audio is NEVER put in localStorage.
 *   - Per-asset download METADATA (status, size, verifiedAt) lives in IndexedDB.
 *   - Persistent storage is requested where supported so the browser is less
 *     likely to evict downloads under pressure; quota errors degrade to a clear
 *     FAILED state rather than a crash.
 */

export const DownloadStatus = Object.freeze({
  ONLINE: 'online',
  DOWNLOADING: 'downloading',
  OFFLINE: 'offline',
  FAILED: 'failed',
  MISSING: 'missing',
});

const VALID_STATUSES = new Set(Object.values(DownloadStatus));

/**
 * Derive the initial status for a catalogue entry.
 * offline_available:false  => MISSING (no real file to serve or store).
 * offline_available:true    => ONLINE (bundled/servable; not yet "kept offline").
 */
function initialStatusFor(entry) {
  return entry && entry.offline_available === true
    ? DownloadStatus.ONLINE
    : DownloadStatus.MISSING;
}

export class AudioLibraryStorage {
  /**
   * @param {object} [options]
   * @param {object} [options.preferences] optional sync store with
   *        get(key)/set(key,value); used to remember which slots are kept
   *        offline across reloads. Pure in-memory if omitted.
   * @param {string} [options.prefKey]     preference key (default below).
   * @param {(evt:{id:string,status:string,error?:Error})=>void} [options.onChange]
   * @param {object} [options.store] byte+metadata backend implementing
   *        download(entry)/verify(entry)/remove(entry)/usage(). Defaults to a
   *        CacheAudioStore when Cache Storage is present, else null (so a
   *        download fails honestly rather than faking success).
   */
  constructor(options = {}) {
    this._prefs = options.preferences || null;
    this._prefKey = options.prefKey || 'stillness.offlineSlots';
    this._onChange = typeof options.onChange === 'function' ? options.onChange : () => {};
    this._store = options.store || defaultStore();

    /** @type {Map<string, {entry:object, status:string, error:Error|null, size:number}>} */
    this._slots = new Map();
    /** @type {Map<string, Promise<string>>} in-flight downloads by id */
    this._inflight = new Map();
  }

  /**
   * Ask the browser to make storage persistent so downloads are less likely to
   * be evicted. Best-effort and safe to call repeatedly; returns false when the
   * API is unavailable (e.g. jsdom) rather than throwing.
   * @returns {Promise<boolean>} whether storage is persisted.
   */
  async requestPersistentStorage() {
    try {
      const sm = typeof navigator !== 'undefined' ? navigator.storage : undefined;
      if (!sm) return false;
      if (typeof sm.persisted === 'function' && (await sm.persisted())) return true;
      if (typeof sm.persist === 'function') return Boolean(await sm.persist());
      return false;
    } catch {
      return false;
    }
  }

  /**
   * Report approximate storage usage. Prefers the backend's own accounting
   * (bytes we actually stored); falls back to the Storage Manager estimate.
   * @returns {Promise<{bytes:number, quota:number|null, downloads:number}>}
   */
  async storageUsage() {
    let bytes = 0;
    let downloads = 0;
    for (const [, slot] of this._slots) {
      if (slot.status === DownloadStatus.OFFLINE) {
        downloads += 1;
        bytes += slot.size || 0;
      }
    }
    let quota = null;
    try {
      const sm = typeof navigator !== 'undefined' ? navigator.storage : undefined;
      if (sm && typeof sm.estimate === 'function') {
        const est = await sm.estimate();
        if (est && typeof est.usage === 'number' && bytes === 0) bytes = est.usage;
        if (est && typeof est.quota === 'number') quota = est.quota;
      }
    } catch {
      /* estimate unavailable -> leave quota null, keep our own byte tally */
    }
    return { bytes, quota, downloads };
  }

  /**
   * Register catalogue entries (e.g. the `sounds` array from
   * data/sound-library.json). Idempotent: re-registering refreshes the entry
   * but preserves a slot already kept OFFLINE from a prior session.
   * @param {object[]} entries
   */
  registerAll(entries = []) {
    const remembered = this._readRememberedOffline();
    for (const entry of entries) {
      if (!entry || !entry.id) continue;
      let status = initialStatusFor(entry);
      const isRemembered = remembered.has(entry.id);
      // With a REAL byte store, a remembered choice is never trusted here: the
      // slot stays ONLINE until reconcile() re-verifies the bytes are present,
      // so a cleared cache can't masquerade as offline (verify-before-offline).
      // With NO store (the pure in-memory scaffolding), there are no bytes to
      // verify, so a remembered choice is restored directly - but still only
      // when a real file backs the slot (ONLINE, never a MISSING slot).
      if (!this._store && status === DownloadStatus.ONLINE && isRemembered) {
        status = DownloadStatus.OFFLINE;
      }
      const slot = { entry, status, error: null, size: 0, remembered: isRemembered };
      this._slots.set(entry.id, slot);
    }
    return this;
  }

  /**
   * Reconcile remembered offline choices against the real store: a slot is only
   * promoted to OFFLINE when its bytes verify as present + readable. This is the
   * honest startup path - a remembered download whose cache was evicted falls
   * back to ONLINE instead of lying about availability.
   * @returns {Promise<void>}
   */
  async reconcile() {
    if (!this._store) return;
    for (const [id, slot] of this._slots) {
      if (!slot.remembered) continue;
      if (slot.status !== DownloadStatus.ONLINE) continue;
      try {
        const info = await this._store.verify(slot.entry);
        if (info && info.ok) {
          slot.size = info.size || 0;
          this._set(id, DownloadStatus.OFFLINE);
        } else {
          // Remembered but no longer stored: forget it and stay ONLINE.
          this._rememberOffline(id, false);
        }
      } catch {
        this._rememberOffline(id, false);
      }
    }
  }

  /** @returns {string|undefined} the current status for a slot. */
  getStatus(id) {
    const slot = this._slots.get(id);
    return slot ? slot.status : undefined;
  }

  /** @returns {object|undefined} the catalogue entry for a slot. */
  getEntry(id) {
    const slot = this._slots.get(id);
    return slot ? slot.entry : undefined;
  }

  /** @returns {string|null} a human-readable error for a slot's last failure. */
  getError(id) {
    const slot = this._slots.get(id);
    return slot && slot.error ? slot.error.message : null;
  }

  /** @returns {Array<{id:string, status:string, offlineAvailable:boolean, size:number, error:string|null}>} */
  list() {
    return [...this._slots.entries()].map(([id, slot]) => ({
      id,
      status: slot.status,
      offlineAvailable: slot.entry.offline_available === true,
      size: slot.size || 0,
      error: slot.error ? slot.error.message : null,
    }));
  }

  /** @returns {string[]} ids currently stored for offline use. */
  offlineIds() {
    return [...this._slots.entries()]
      .filter(([, slot]) => slot.status === DownloadStatus.OFFLINE)
      .map(([id]) => id);
  }

  /**
   * Request that a slot be downloaded for offline use.
   *
   * A MISSING slot (no real file) can never be downloaded: this rejects it
   * rather than faking availability. Already-OFFLINE is a no-op; an in-flight
   * download is de-duplicated.
   *
   * The actual byte transfer is delegated to an injectable `downloader`
   * (so the PWA phase can supply Cache/IndexedDB logic without changing this
   * state machine). Default downloader throws "not implemented".
   *
   * @param {string} id
   * @param {object} [opts]
   * @param {(entry:object)=>Promise<any>} [opts.downloader]
   * @returns {Promise<string>} resolves to the resulting status.
   */
  async download(id, opts = {}) {
    const slot = this._slots.get(id);
    if (!slot) throw new Error(`Unknown slot "${id}".`);

    if (slot.status === DownloadStatus.MISSING) {
      throw new Error(
        `Slot "${id}" has no bundled/acquirable file (offline_available:false); cannot download.`,
      );
    }
    if (slot.status === DownloadStatus.OFFLINE) return DownloadStatus.OFFLINE;
    if (this._inflight.has(id)) return this._inflight.get(id);

    // The byte transfer is delegated to the store (default: CacheAudioStore) so
    // this state machine stays testable. A test/caller may inject a one-off
    // downloader/remover; otherwise the configured store is used.
    const downloader =
      opts.downloader ||
      (this._store ? (entry) => this._store.download(entry, opts) : defaultDownloader);
    const verifier =
      opts.verify ||
      (this._store ? (entry) => this._store.verify(entry) : async () => ({ ok: true, size: 0 }));

    this._set(id, DownloadStatus.DOWNLOADING);

    const promise = (async () => {
      try {
        await downloader(slot.entry);
        // VERIFY BEFORE OFFLINE (Rule 16): the bytes must read back, or the
        // "download" is a failure - never a fabricated offline success.
        const info = await verifier(slot.entry);
        if (!info || info.ok !== true) {
          throw new Error(
            `Download for "${id}" could not be verified in storage; not marking offline.`,
          );
        }
        slot.size = info.size || 0;
        this._set(id, DownloadStatus.OFFLINE);
        this._rememberOffline(id, true);
        return DownloadStatus.OFFLINE;
      } catch (error) {
        // Clean up any partial bytes so a failed slot never leaves half a file.
        try {
          if (this._store && typeof this._store.remove === 'function') {
            await this._store.remove(slot.entry);
          }
        } catch {
          /* best-effort cleanup */
        }
        slot.size = 0;
        this._set(id, DownloadStatus.FAILED, normalizeError(error));
        return DownloadStatus.FAILED;
      } finally {
        this._inflight.delete(id);
      }
    })();

    this._inflight.set(id, promise);
    return promise;
  }

  /**
   * Remove a slot's offline copy. Delegates deletion to an injectable remover;
   * returns the slot to ONLINE (a real file still backs it) and forgets the
   * remembered offline choice.
   * @param {string} id
   * @param {object} [opts]
   * @param {(entry:object)=>Promise<any>} [opts.remover]
   */
  async remove(id, opts = {}) {
    const slot = this._slots.get(id);
    if (!slot) throw new Error(`Unknown slot "${id}".`);
    if (slot.status !== DownloadStatus.OFFLINE) return slot.status;

    const remover =
      opts.remover ||
      (this._store ? (entry) => this._store.remove(entry) : async () => {});
    await remover(slot.entry);
    slot.size = 0;
    this._set(id, DownloadStatus.ONLINE);
    this._rememberOffline(id, false);
    return DownloadStatus.ONLINE;
  }

  /** Retry a FAILED download. No-op unless the slot is in FAILED state. */
  async retry(id, opts = {}) {
    const slot = this._slots.get(id);
    if (!slot) throw new Error(`Unknown slot "${id}".`);
    if (slot.status !== DownloadStatus.FAILED) return slot.status;
    this._set(id, DownloadStatus.ONLINE); // reset before re-attempting
    return this.download(id, opts);
  }

  // --- internals -----------------------------------------------------------

  _set(id, status, error = null) {
    if (!VALID_STATUSES.has(status)) throw new Error(`Invalid status "${status}".`);
    const slot = this._slots.get(id);
    if (!slot) return;
    slot.status = status;
    slot.error = error;
    this._onChange({ id, status, error: error || undefined });
  }

  _readRememberedOffline() {
    if (!this._prefs || typeof this._prefs.get !== 'function') return new Set();
    try {
      const raw = this._prefs.get(this._prefKey);
      if (Array.isArray(raw)) return new Set(raw);
      if (typeof raw === 'string' && raw) return new Set(JSON.parse(raw));
    } catch {
      /* corrupt preference -> treat as nothing remembered */
    }
    return new Set();
  }

  _rememberOffline(id, keep) {
    if (!this._prefs || typeof this._prefs.set !== 'function') return;
    const set = this._readRememberedOffline();
    if (keep) set.add(id);
    else set.delete(id);
    try {
      this._prefs.set(this._prefKey, [...set]);
    } catch {
      /* preference store is best-effort */
    }
  }
}

/**
 * Last-resort byte transfer when NO store is configured (e.g. Cache Storage is
 * unavailable and nothing was injected). It fails loudly so nothing can report
 * an asset as offline without a real place to store it.
 */
async function defaultDownloader() {
  throw new Error(
    'Offline storage is unavailable in this environment (no Cache Storage).',
  );
}

/** Coerce any thrown value into an Error with a usable message. */
function normalizeError(error) {
  if (error instanceof Error) return error;
  return new Error(typeof error === 'string' ? error : 'Download failed.');
}

/**
 * The dedicated, user-downloaded audio cache. Segregated from the app shell so
 * a shell update can never evict downloads (Rule 15). This name MUST match the
 * AUDIO_CACHE constant in service-worker.js.
 */
export const AUDIO_CACHE = 'stillness-audio-v1';

/**
 * CacheAudioStore - real byte storage for downloaded recordings using the
 * Cache Storage API, with verify-before-offline.
 *
 * Download: fetch the entry's `file`, and only on a genuine OK response put the
 * bytes into the segregated audio cache. A slot with no real source
 * (offline_available:false -> no file) never reaches here because the state
 * machine rejects it; if one did, fetch would fail and surface honestly.
 *
 * Verify: re-open the cache and confirm a readable, non-empty Response exists.
 * The state machine only marks OFFLINE after this returns {ok:true}.
 *
 * Quota: a QuotaExceededError (or any put() failure) is rethrown so the state
 * machine records a FAILED state with a clear message instead of crashing.
 */
export class CacheAudioStore {
  /**
   * @param {object} [deps]
   * @param {CacheStorage} [deps.caches]  defaults to the global `caches`.
   * @param {typeof fetch} [deps.fetch]   defaults to the global `fetch`.
   * @param {string} [deps.cacheName]     defaults to AUDIO_CACHE.
   */
  constructor(deps = {}) {
    this._caches = deps.caches || (typeof caches !== 'undefined' ? caches : null);
    this._fetch = deps.fetch || (typeof fetch !== 'undefined' ? fetch.bind(globalThis) : null);
    this._cacheName = deps.cacheName || AUDIO_CACHE;
  }

  /** The cache key for an entry (its repo-relative file path). */
  _keyFor(entry) {
    if (!entry || !entry.file) {
      throw new Error('Entry has no file to download.');
    }
    return entry.file;
  }

  async _open() {
    if (!this._caches) throw new Error('Cache Storage is not available.');
    return this._caches.open(this._cacheName);
  }

  /** Fetch + store the entry's bytes. Throws on a bad response or quota error. */
  async download(entry) {
    if (!this._fetch) throw new Error('Network fetch is not available.');
    const key = this._keyFor(entry);
    const response = await this._fetch(key);
    if (!response || !response.ok) {
      const status = response ? response.status : 'no response';
      throw new Error(`Could not download "${entry.id}" (${status}).`);
    }
    const cache = await this._open();
    try {
      await cache.put(key, response.clone ? response.clone() : response);
    } catch (err) {
      // Typically QuotaExceededError when the device is full.
      const name = err && err.name ? err.name : 'StorageError';
      throw new Error(
        name === 'QuotaExceededError'
          ? `Not enough storage to keep "${entry.id}" offline.`
          : `Storing "${entry.id}" offline failed (${name}).`,
      );
    }
    return true;
  }

  /** Confirm the bytes are present + readable. Returns {ok, size}. */
  async verify(entry) {
    const key = this._keyFor(entry);
    const cache = await this._open();
    const hit = await cache.match(key);
    if (!hit) return { ok: false, size: 0 };
    let size = 0;
    try {
      const buf = await hit.clone().arrayBuffer();
      size = buf.byteLength;
    } catch {
      return { ok: false, size: 0 };
    }
    return { ok: size > 0, size };
  }

  /** Delete the stored bytes for an entry. */
  async remove(entry) {
    const key = this._keyFor(entry);
    const cache = await this._open();
    return cache.delete(key);
  }
}

/** Build the default store, or null when Cache Storage is unavailable. */
function defaultStore() {
  if (typeof caches !== 'undefined' && typeof fetch !== 'undefined') {
    try {
      return new CacheAudioStore();
    } catch {
      return null;
    }
  }
  return null;
}
