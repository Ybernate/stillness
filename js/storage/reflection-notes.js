/**
 * reflection-notes.js - optional, local-only reflection notes for meditation.
 *
 * After an intentional session a user MAY jot a short private note. Journaling
 * is never required (spec Section 8): the app works fully without it, and notes
 * are purely opt-in. Each note is tiny text tied to a session id + timestamp.
 *
 * Storage choice, documented honestly:
 *   - Notes are small text records, so they live in localStorage as a single
 *     JSON array under one key, mirroring preferences.js. No audio, no large
 *     blobs - this store actively refuses binary/audio payloads.
 *   - When localStorage is unavailable (jsdom/tests, privacy mode) it falls back
 *     to an in-memory store so the API always works and tests stay deterministic.
 *   - A clear DELETE is a first-class operation (delete one, or clear all), so a
 *     user can always remove what they wrote.
 *
 * Nothing here is shared, uploaded, or analyzed. It stays on the device.
 */

const KEY = 'stillness.reflectionNotes';

/** Reject binary/audio payloads sneaking into a note. */
function assertPlainText(value) {
  const isBinary =
    value instanceof ArrayBuffer ||
    (typeof Blob !== 'undefined' && value instanceof Blob) ||
    ArrayBuffer.isView(value) ||
    (typeof AudioBuffer !== 'undefined' && value instanceof AudioBuffer);
  if (isBinary) {
    throw new Error('Reflection notes store plain text only, never binary/audio data.');
  }
}

/** A minimal in-memory stand-in with the subset of the Storage API we use. */
function createMemoryBackend() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    _isMemory: true,
  };
}

function pickBackend() {
  try {
    if (typeof localStorage === 'undefined') return createMemoryBackend();
    const probe = `${KEY}.__probe__`;
    localStorage.setItem(probe, '1');
    localStorage.removeItem(probe);
    return localStorage;
  } catch {
    return createMemoryBackend();
  }
}

function randomId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `note-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export class ReflectionNotes {
  /**
   * @param {object} [options]
   * @param {Storage} [options.backend] inject a backend (defaults to
   *        localStorage, falling back to an in-memory store).
   * @param {() => number} [options.now] clock (ms) for timestamps (tests).
   */
  constructor(options = {}) {
    this._backend = options.backend || pickBackend();
    this._now = typeof options.now === 'function' ? options.now : () => Date.now();
  }

  /** True when running against the in-memory fallback (no real persistence). */
  get isMemoryOnly() {
    return Boolean(this._backend._isMemory);
  }

  /** @returns {object[]} all notes (newest first), or [] when none/corrupt. */
  list() {
    const raw = this._backend.getItem(KEY);
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  /** Notes for a single session id (newest first). */
  listForSession(sessionId) {
    return this.list().filter((n) => n.sessionId === sessionId);
  }

  /**
   * Add a note. Journaling is optional, so an empty/whitespace-only note is a
   * no-op that returns null (nothing is forced or stored).
   * @param {string} sessionId  the session this note belongs to
   * @param {string} text       the note body (plain text)
   * @returns {object|null} the stored note, or null when nothing was written.
   */
  add(sessionId, text) {
    assertPlainText(text);
    const body = typeof text === 'string' ? text.trim() : '';
    if (!body) return null;
    const note = {
      id: randomId(),
      sessionId: sessionId || null,
      text: body,
      createdAt: this._now(),
    };
    const next = [note, ...this.list()];
    this._write(next);
    return note;
  }

  /** Delete one note by id. Returns true if something was removed. */
  delete(id) {
    const current = this.list();
    const next = current.filter((n) => n.id !== id);
    if (next.length === current.length) return false;
    this._write(next);
    return true;
  }

  /** Remove every note. */
  clear() {
    this._backend.removeItem(KEY);
  }

  _write(notes) {
    this._backend.setItem(KEY, JSON.stringify(notes));
  }
}

export { assertPlainText };
