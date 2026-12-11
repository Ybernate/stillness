/**
 * AudioLibraryStorage - download/offline state model for nature-sound assets.
 *
 * This is the SCAFFOLDING the UI/PWA phase will build on. It owns the
 * per-track download/offline *state machine* and the API the UI calls, but it
 * does NOT yet persist bytes: the real Cache Storage + IndexedDB wiring lands
 * in the PWA phase. For now state is held in memory and (optionally) mirrored
 * to an injected preference store so a page reload can restore which slots the
 * user has chosen to keep offline.
 *
 * Honest-asset contract (Dev Rules 6/16): a slot is only ever reported as
 * `OFFLINE` if a real, verified file is present. A catalogue entry with
 * `offline_available:false` has no bundled file, so it starts as `MISSING` and
 * can never be marked offline until an actual file is acquired. Nothing here
 * fabricates availability.
 *
 * Status enum (per spec): online | downloading | offline | failed | missing.
 *   - missing:     catalogue slot has no bundled/acquirable file yet.
 *   - online:      a file exists/streams but is not stored for offline use.
 *   - downloading: an offline download is in progress.
 *   - offline:     the file is stored and available without a network.
 *   - failed:      the last download attempt failed (retryable).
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
   */
  constructor(options = {}) {
    this._prefs = options.preferences || null;
    this._prefKey = options.prefKey || 'stillness.offlineSlots';
    this._onChange = typeof options.onChange === 'function' ? options.onChange : () => {};

    /** @type {Map<string, {entry:object, status:string, error:Error|null}>} */
    this._slots = new Map();
    /** @type {Map<string, Promise<string>>} in-flight downloads by id */
    this._inflight = new Map();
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
      // Restore a user's prior offline choice only when a real file backs it.
      if (status === DownloadStatus.ONLINE && remembered.has(entry.id)) {
        status = DownloadStatus.OFFLINE;
      }
      this._slots.set(entry.id, { entry, status, error: null });
    }
    return this;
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

  /** @returns {Array<{id:string, status:string, offlineAvailable:boolean}>} */
  list() {
    return [...this._slots.entries()].map(([id, slot]) => ({
      id,
      status: slot.status,
      offlineAvailable: slot.entry.offline_available === true,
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

    const downloader = opts.downloader || defaultDownloader;
    this._set(id, DownloadStatus.DOWNLOADING);

    const promise = (async () => {
      try {
        await downloader(slot.entry);
        this._set(id, DownloadStatus.OFFLINE);
        this._rememberOffline(id, true);
        return DownloadStatus.OFFLINE;
      } catch (error) {
        this._set(id, DownloadStatus.FAILED, error);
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

    const remover = opts.remover || (async () => {});
    await remover(slot.entry);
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
 * Placeholder byte transfer. The PWA phase will replace this with real Cache
 * Storage + IndexedDB logic. It intentionally fails loudly so nothing silently
 * reports an asset as offline without actually storing it.
 */
async function defaultDownloader() {
  throw new Error(
    'No downloader provided: offline storage (Cache/IndexedDB) is wired in the PWA phase.',
  );
}
