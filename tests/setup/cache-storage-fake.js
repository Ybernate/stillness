/**
 * cache-storage-fake.js - a tiny in-memory Cache Storage stand-in for jsdom.
 *
 * jsdom implements neither the Cache Storage API nor a real service worker, so
 * these tests use this faithful-enough fake instead of adding a runtime
 * dependency. It models the slice of the API the app touches:
 *   caches.open(name) / caches.keys() / caches.delete(name)
 *   cache.put(request, response) / cache.match(request, opts)
 *   cache.add(request) / cache.delete(request)
 *
 * Requests are keyed by URL string (a Request-like object or a plain string).
 * Responses are the lightweight FakeResponse below, which exposes the bits the
 * code reads: ok, status, clone(), and arrayBuffer().
 *
 * This is a behavioural stub for graph/lifecycle assertions, not a real cache,
 * and is NOT a substitute for real-device verification.
 */

export class FakeResponse {
  constructor(body = new Uint8Array(0), init = {}) {
    // Accept any typed-array/byte view (jsdom may hand us a cross-realm
    // Uint8Array, so avoid a strict `instanceof` check); otherwise stringify.
    this._body = ArrayBuffer.isView(body)
      ? new Uint8Array(body.buffer, body.byteOffset, body.byteLength)
      : new TextEncoder().encode(String(body));
    this.status = init.status ?? 200;
    this.ok = this.status >= 200 && this.status < 300;
    this.headers = init.headers || {};
  }

  clone() {
    const copy = new FakeResponse(this._body.slice(), { status: this.status });
    return copy;
  }

  async arrayBuffer() {
    // Return a real ArrayBuffer so byteLength works as the code expects.
    return this._body.buffer.slice(
      this._body.byteOffset,
      this._body.byteOffset + this._body.byteLength,
    );
  }

  async text() {
    return new TextDecoder().decode(this._body);
  }
}

function keyOf(request) {
  if (typeof request === 'string') return request;
  if (request && typeof request.url === 'string') return request.url;
  return String(request);
}

class FakeCache {
  constructor() {
    this._map = new Map();
  }

  async put(request, response) {
    this._map.set(keyOf(request), response);
  }

  async match(request) {
    const res = this._map.get(keyOf(request));
    return res ? res.clone() : undefined;
  }

  async add(request) {
    // In real life this fetches; our fake just records an empty 200 so the
    // precache path has something to find. Tests that care about bytes use put.
    this._map.set(keyOf(request), new FakeResponse(new Uint8Array([1])));
  }

  async delete(request) {
    return this._map.delete(keyOf(request));
  }

  async keys() {
    return [...this._map.keys()];
  }
}

export class FakeCacheStorage {
  constructor() {
    this._caches = new Map();
  }

  async open(name) {
    if (!this._caches.has(name)) this._caches.set(name, new FakeCache());
    return this._caches.get(name);
  }

  async keys() {
    return [...this._caches.keys()];
  }

  async delete(name) {
    return this._caches.delete(name);
  }

  async has(name) {
    return this._caches.has(name);
  }
}

/** Build a fetch() stub that returns given bytes for matching URLs. */
export function makeFetch(routes = {}) {
  return async function fakeFetch(request) {
    const url = keyOf(request);
    const entry = routes[url];
    if (entry === undefined) {
      // Default: a 404 so "no source file" downloads fail honestly.
      return new FakeResponse(new Uint8Array(0), { status: 404 });
    }
    if (entry instanceof Error) throw entry;
    if (typeof entry === 'number') return new FakeResponse(new Uint8Array(0), { status: entry });
    const bytes = entry instanceof Uint8Array ? entry : new TextEncoder().encode(String(entry));
    return new FakeResponse(bytes, { status: 200 });
  };
}
