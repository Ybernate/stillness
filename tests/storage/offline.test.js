/**
 * offline.test.js - the offline audio download manager (AudioLibraryStorage)
 * wired to a faked Cache Storage + fetch.
 *
 * These are jsdom tests with an in-memory Cache Storage fake (see
 * tests/setup/cache-storage-fake.js); they are NOT device-verified. They cover
 * the honest-availability contract: verify-before-offline, retry after failure,
 * removal, storage-usage reporting, offline startup reconciliation, and graceful
 * storage-failure handling.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import {
  AudioLibraryStorage,
  CacheAudioStore,
  DownloadStatus,
} from '../../js/storage/audio-library-storage.js';
import { FakeCacheStorage, makeFetch, FakeResponse } from '../setup/cache-storage-fake.js';

/** A catalogue entry that HAS a real downloadable source file. */
function downloadableEntry(id = 'rain-minimal') {
  return {
    id,
    file: `assets/audio/rain/${id}.ogg`,
    format: 'ogg',
    offline_available: true,
  };
}

/** A catalogue entry with NO bundled/acquirable file (pending-acquisition). */
function missingEntry(id = 'ocean-rich') {
  return { id, file: `assets/audio/ocean/${id}.ogg`, offline_available: false };
}

function makeStorage({ routes = {}, prefs } = {}) {
  const caches = new FakeCacheStorage();
  const fetch = makeFetch(routes);
  const store = new CacheAudioStore({ caches, fetch });
  const storage = new AudioLibraryStorage({ store, preferences: prefs });
  return { storage, store, caches, fetch };
}

/** A simple in-memory preference stub matching the get/set contract. */
function memPrefs() {
  const map = new Map();
  return { get: (k) => (map.has(k) ? map.get(k) : null), set: (k, v) => map.set(k, v), _map: map };
}

describe('AudioLibraryStorage initial status', () => {
  it('starts an unbundled slot as MISSING and refuses to download it', async () => {
    const { storage } = makeStorage();
    storage.registerAll([missingEntry()]);
    expect(storage.getStatus('ocean-rich')).toBe(DownloadStatus.MISSING);
    await expect(storage.download('ocean-rich')).rejects.toThrow(/no bundled|cannot download/i);
  });

  it('starts a bundled slot as ONLINE', () => {
    const { storage } = makeStorage();
    storage.registerAll([downloadableEntry()]);
    expect(storage.getStatus('rain-minimal')).toBe(DownloadStatus.ONLINE);
  });
});

describe('download status transitions with verify-before-offline', () => {
  const file = 'assets/audio/rain/rain-minimal.ogg';

  it('ONLINE -> DOWNLOADING -> OFFLINE only after the bytes verify', async () => {
    const { storage, caches } = makeStorage({
      routes: { [file]: new Uint8Array([1, 2, 3, 4]) },
    });
    storage.registerAll([downloadableEntry()]);

    const seen = [];
    storage._onChange = (evt) => seen.push(evt.status);

    const result = await storage.download('rain-minimal');
    expect(result).toBe(DownloadStatus.OFFLINE);
    expect(seen).toEqual([DownloadStatus.DOWNLOADING, DownloadStatus.OFFLINE]);

    // The bytes really are in the segregated audio cache.
    const cache = await caches.open('stillness-audio-v1');
    const hit = await cache.match(file);
    expect(hit).toBeTruthy();
    const buf = await hit.arrayBuffer();
    expect(buf.byteLength).toBe(4);
  });

  it('does NOT mark OFFLINE when stored bytes fail to verify (honest failure)', async () => {
    const { storage } = makeStorage({ routes: { [file]: new Uint8Array([9]) } });
    storage.registerAll([downloadableEntry()]);

    // Force verification to report the bytes are missing/unreadable.
    const result = await storage.download('rain-minimal', {
      verify: async () => ({ ok: false, size: 0 }),
    });
    expect(result).toBe(DownloadStatus.FAILED);
    expect(storage.getStatus('rain-minimal')).toBe(DownloadStatus.FAILED);
    expect(storage.getError('rain-minimal')).toMatch(/verif/i);
  });

  it('fails honestly when the source returns a non-OK response', async () => {
    // No route for the file -> fetch returns 404.
    const { storage } = makeStorage({ routes: {} });
    storage.registerAll([downloadableEntry()]);
    const result = await storage.download('rain-minimal');
    expect(result).toBe(DownloadStatus.FAILED);
    expect(storage.getError('rain-minimal')).toMatch(/could not download|404/i);
  });
});

describe('retry after failure', () => {
  const file = 'assets/audio/rain/rain-minimal.ogg';

  it('retries a FAILED slot and succeeds when the source recovers', async () => {
    const routes = {}; // first attempt 404s
    const { storage } = makeStorage({ routes });
    storage.registerAll([downloadableEntry()]);

    expect(await storage.download('rain-minimal')).toBe(DownloadStatus.FAILED);

    // "Fix" the source, then retry.
    routes[file] = new Uint8Array([1, 2, 3]);
    expect(await storage.retry('rain-minimal')).toBe(DownloadStatus.OFFLINE);
    expect(storage.getStatus('rain-minimal')).toBe(DownloadStatus.OFFLINE);
  });

  it('retry is a no-op unless the slot is FAILED', async () => {
    const { storage } = makeStorage();
    storage.registerAll([downloadableEntry()]);
    expect(await storage.retry('rain-minimal')).toBe(DownloadStatus.ONLINE);
  });
});

describe('removal', () => {
  const file = 'assets/audio/rain/rain-minimal.ogg';

  it('removes stored bytes and returns the slot to ONLINE', async () => {
    const { storage, caches } = makeStorage({ routes: { [file]: new Uint8Array([1, 2]) } });
    storage.registerAll([downloadableEntry()]);
    await storage.download('rain-minimal');
    expect(storage.getStatus('rain-minimal')).toBe(DownloadStatus.OFFLINE);

    expect(await storage.remove('rain-minimal')).toBe(DownloadStatus.ONLINE);
    const cache = await caches.open('stillness-audio-v1');
    expect(await cache.match(file)).toBeUndefined();
  });
});

describe('storage usage reporting', () => {
  it('reports count + bytes of verified offline downloads', async () => {
    const f1 = 'assets/audio/rain/rain-minimal.ogg';
    const f2 = 'assets/audio/rain/rain-rich.ogg';
    const { storage } = makeStorage({
      routes: { [f1]: new Uint8Array(10), [f2]: new Uint8Array(20) },
    });
    storage.registerAll([downloadableEntry('rain-minimal'), downloadableEntry('rain-rich')]);
    await storage.download('rain-minimal');
    await storage.download('rain-rich');

    const usage = await storage.storageUsage();
    expect(usage.downloads).toBe(2);
    expect(usage.bytes).toBe(30);
  });
});

describe('offline startup path (reconcile)', () => {
  const file = 'assets/audio/rain/rain-minimal.ogg';

  it('restores OFFLINE on reload only after re-verifying the cached bytes', async () => {
    const prefs = memPrefs();
    const caches = new FakeCacheStorage();

    // Session 1: download + keep offline.
    const store1 = new CacheAudioStore({ caches, fetch: makeFetch({ [file]: new Uint8Array([7, 7]) }) });
    const s1 = new AudioLibraryStorage({ store: store1, preferences: prefs });
    s1.registerAll([downloadableEntry()]);
    await s1.download('rain-minimal');
    expect(prefs.get('stillness.offlineSlots')).toContain('rain-minimal');

    // Session 2: new instance, SAME cache + prefs. Reconcile must verify.
    const store2 = new CacheAudioStore({ caches, fetch: makeFetch({}) });
    const s2 = new AudioLibraryStorage({ store: store2, preferences: prefs });
    s2.registerAll([downloadableEntry()]);
    expect(s2.getStatus('rain-minimal')).toBe(DownloadStatus.ONLINE); // not trusted yet
    await s2.reconcile();
    expect(s2.getStatus('rain-minimal')).toBe(DownloadStatus.OFFLINE); // verified present
  });

  it('falls back to ONLINE (and forgets) when remembered bytes were evicted', async () => {
    const prefs = memPrefs();
    prefs.set('stillness.offlineSlots', ['rain-minimal']); // remembered, but...

    const emptyCaches = new FakeCacheStorage(); // ...nothing actually stored
    const store = new CacheAudioStore({ caches: emptyCaches, fetch: makeFetch({}) });
    const storage = new AudioLibraryStorage({ store, preferences: prefs });
    storage.registerAll([downloadableEntry()]);
    await storage.reconcile();

    expect(storage.getStatus('rain-minimal')).toBe(DownloadStatus.ONLINE);
    expect(prefs.get('stillness.offlineSlots')).not.toContain('rain-minimal');
  });
});

describe('offline playback retrieval from cache', () => {
  it('serves downloaded bytes back from the audio cache without a network', async () => {
    const file = 'assets/audio/rain/rain-minimal.ogg';
    const { storage, caches } = makeStorage({ routes: { [file]: new Uint8Array([5, 6, 7]) } });
    storage.registerAll([downloadableEntry()]);
    await storage.download('rain-minimal');

    // Simulate the service worker's cache-first read (no fetch involved).
    const cache = await caches.open('stillness-audio-v1');
    const hit = await cache.match(file);
    expect(hit).toBeInstanceOf(FakeResponse);
    expect((await hit.arrayBuffer()).byteLength).toBe(3);
  });
});

describe('graceful storage-failure handling', () => {
  const file = 'assets/audio/rain/rain-minimal.ogg';

  it('records a FAILED state with a clear message when the cache put() throws (quota)', async () => {
    const caches = new FakeCacheStorage();
    // Make put() reject like a QuotaExceededError.
    const cache = await caches.open('stillness-audio-v1');
    cache.put = async () => {
      const err = new Error('quota');
      err.name = 'QuotaExceededError';
      throw err;
    };
    const store = new CacheAudioStore({ caches, fetch: makeFetch({ [file]: new Uint8Array(4) }) });
    const storage = new AudioLibraryStorage({ store });
    storage.registerAll([downloadableEntry()]);

    const result = await storage.download('rain-minimal');
    expect(result).toBe(DownloadStatus.FAILED);
    expect(storage.getError('rain-minimal')).toMatch(/not enough storage/i);
  });

  it('does not throw to the caller when storage is entirely unavailable', async () => {
    // No store configured -> default downloader fails loudly but is caught.
    const storage = new AudioLibraryStorage({ store: null });
    storage.registerAll([downloadableEntry()]);
    const result = await storage.download('rain-minimal');
    expect(result).toBe(DownloadStatus.FAILED);
  });
});
