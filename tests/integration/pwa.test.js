/**
 * pwa.test.js - service worker cache lifecycle + fetch strategy.
 *
 * jsdom has no real service worker runtime, so service-worker.js exports its
 * logic as pure functions that these tests drive with a faked Cache Storage +
 * fetch. The event-listener wiring is guarded and only runs inside a real
 * ServiceWorkerGlobalScope, so importing the module here is side-effect free.
 *
 * These tests are jsdom-based and are NOT a substitute for real-device
 * verification. The one invariant they most carefully guard is Rule 15: an
 * app-shell update must NEVER evict the user's downloaded-audio cache.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import {
  SHELL_CACHE,
  AUDIO_CACHE,
  APP_SHELL,
  APP_MODULES,
  STARTUP_DATA,
  cachesToDelete,
  cleanupOldCaches,
  precacheShell,
  isAudioRequest,
  isShellRequest,
  handleFetch,
} from '../../service-worker.js';
import { FakeCacheStorage, makeFetch, FakeResponse } from '../setup/cache-storage-fake.js';

describe('manifest.json integrity', () => {
  it('declares an installable manifest with real icon references', async () => {
    const fs = await import('node:fs');
    const url = await import('node:url');
    const path = await import('node:path');
    const root = path.resolve(url.fileURLToPath(import.meta.url), '..', '..', '..');
    const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));

    expect(manifest.name).toBe('Stillness Studio');
    expect(manifest.short_name).toBeTruthy();
    expect(manifest.display).toBe('standalone');
    expect(manifest.start_url).toBeTruthy();
    expect(manifest.background_color).toBe('#f4f1ec');
    expect(manifest.theme_color).toBe('#5a7d5a');
    expect(Array.isArray(manifest.icons) && manifest.icons.length).toBeGreaterThan(0);

    // Every referenced icon file must actually exist and be non-empty.
    for (const icon of manifest.icons) {
      const p = path.join(root, icon.src);
      expect(fs.existsSync(p), `${icon.src} exists`).toBe(true);
      expect(fs.statSync(p).size, `${icon.src} non-empty`).toBeGreaterThan(0);
    }
    // At least one maskable icon for a good installed appearance.
    expect(manifest.icons.some((i) => i.purpose === 'maskable')).toBe(true);
  });
});

describe('cache versioning + cleanup segregation (Rule 15)', () => {
  it('cachesToDelete removes only OLD shell caches', () => {
    const names = [
      'stillness-shell-v1',
      'stillness-shell-v2',
      AUDIO_CACHE,
      'some-unrelated-cache',
    ];
    const toDelete = cachesToDelete(names, 'stillness-shell-v2');
    expect(toDelete).toEqual(['stillness-shell-v1']);
  });

  it('NEVER deletes the audio-download cache, even across a version bump', () => {
    const names = ['stillness-shell-v1', AUDIO_CACHE];
    // Current version is now v2 (the old v1 shell is stale).
    const toDelete = cachesToDelete(names, 'stillness-shell-v2');
    expect(toDelete).toContain('stillness-shell-v1');
    expect(toDelete).not.toContain(AUDIO_CACHE);
  });

  it('cleanupOldCaches preserves downloaded audio through a shell update', async () => {
    const caches = new FakeCacheStorage();
    // Simulate an installed previous version + a user download.
    const oldShell = await caches.open('stillness-shell-v0');
    await oldShell.put('./index.html', new FakeResponse('old'));
    const audio = await caches.open(AUDIO_CACHE);
    await audio.put('assets/audio/rain/rain-minimal.ogg', new FakeResponse(new Uint8Array([1, 2])));
    // The new version's shell cache already opened.
    await caches.open(SHELL_CACHE);

    const deleted = await cleanupOldCaches(caches, SHELL_CACHE);

    expect(deleted).toContain('stillness-shell-v0');
    // The audio cache and its contents survive.
    expect(await caches.has(AUDIO_CACHE)).toBe(true);
    const survived = await (await caches.open(AUDIO_CACHE)).match(
      'assets/audio/rain/rain-minimal.ogg',
    );
    expect(survived).toBeTruthy();
    expect((await survived.arrayBuffer()).byteLength).toBe(2);
  });
});

describe('precache the app shell', () => {
  it('populates the shell cache so the app can start offline', async () => {
    const caches = new FakeCacheStorage();
    await precacheShell(caches);
    const shell = await caches.open(SHELL_CACHE);
    const keys = await shell.keys();
    // One cached entry per declared shell asset (keys are resolved request
    // URLs, so assert the count rather than the exact string form).
    expect(keys.length).toBe(APP_SHELL.length);
    // The shell includes the navigable entry points and the main script.
    expect(keys.some((k) => k.endsWith('index.html'))).toBe(true);
    expect(keys.some((k) => k.endsWith('js/app.js'))).toBe(true);
  });
});

/**
 * The "works offline after first setup" guarantee only holds if the precache
 * list covers the ENTIRE ES-module graph that index.html -> js/app.js pulls in
 * (a browser caches a sub-module only opportunistically on first fetch, so the
 * first offline boot would otherwise fail on an un-cached import). These tests
 * walk the real import graph on disk and assert APP_SHELL covers every module
 * plus the startup data catalogues, so adding a new module without precaching
 * it fails here instead of silently breaking offline.
 */
describe('precache covers the full startup module graph', () => {
  let fs;
  let path;
  let root;

  beforeEach(async () => {
    fs = await import('node:fs');
    path = await import('node:path');
    const url = await import('node:url');
    root = path.resolve(url.fileURLToPath(import.meta.url), '..', '..', '..');
  });

  /** Walk js/app.js's static import graph on disk and return workspace-relative paths. */
  function collectModuleGraph() {
    const importRe = /\bfrom\s+'(\.[^']+)'/g;
    const seen = new Set();
    const toVisit = [path.join(root, 'js', 'app.js')];
    while (toVisit.length) {
      const file = toVisit.pop();
      if (seen.has(file)) continue;
      seen.add(file);
      const src = fs.readFileSync(file, 'utf8');
      let m;
      while ((m = importRe.exec(src)) !== null) {
        const resolved = path.resolve(path.dirname(file), m[1]);
        if (!seen.has(resolved)) toVisit.push(resolved);
      }
    }
    return [...seen].map((abs) => './' + path.relative(root, abs).split(path.sep).join('/'));
  }

  it('APP_SHELL precaches every module in app.js\'s import graph', () => {
    const graph = collectModuleGraph();
    // Sanity: the graph is non-trivial and starts from app.js.
    expect(graph).toContain('./js/app.js');
    expect(graph.length).toBeGreaterThan(10);
    const shell = new Set(APP_SHELL);
    const missing = graph.filter((p) => !shell.has(p));
    expect(missing, `modules in the graph but missing from APP_SHELL: ${missing.join(', ')}`).toEqual(
      [],
    );
  });

  it('APP_MODULES matches the on-disk import graph exactly (no drift)', () => {
    const graph = collectModuleGraph().sort();
    expect([...APP_MODULES].sort()).toEqual(graph);
  });

  it('precaches every startup data catalogue the app loads at boot', () => {
    const shell = new Set(APP_SHELL);
    for (const data of STARTUP_DATA) {
      expect(shell.has(data), `${data} is precached`).toBe(true);
      // The declared catalogue must actually exist on disk.
      const p = path.join(root, data);
      expect(fs.existsSync(p), `${data} exists`).toBe(true);
    }
  });

  it('every precached module and data file actually exists on disk', () => {
    for (const asset of [...APP_MODULES, ...STARTUP_DATA]) {
      const p = path.join(root, asset);
      expect(fs.existsSync(p), `${asset} exists`).toBe(true);
    }
  });
});

describe('request classification', () => {
  it('identifies audio requests vs shell requests', () => {
    const audioUrl = new URL('http://localhost/assets/audio/rain/rain-minimal.ogg');
    const cssUrl = new URL('http://localhost/css/base.css');
    expect(isAudioRequest(audioUrl)).toBe(true);
    expect(isAudioRequest(cssUrl)).toBe(false);
    expect(isShellRequest({ method: 'GET', mode: 'cors' }, cssUrl)).toBe(true);
    expect(isShellRequest({ method: 'GET', mode: 'navigate' }, new URL('http://localhost/'))).toBe(
      true,
    );
    expect(isShellRequest({ method: 'POST', mode: 'cors' }, cssUrl)).toBe(false);
  });
});

describe('fetch strategy', () => {
  const nav = { url: 'http://localhost/', method: 'GET', mode: 'navigate' };
  const cssReq = { url: 'http://localhost/css/base.css', method: 'GET', mode: 'cors' };
  const audioReq = {
    url: 'http://localhost/assets/audio/rain/rain-minimal.ogg',
    method: 'GET',
    mode: 'cors',
  };

  let caches;
  beforeEach(() => {
    caches = new FakeCacheStorage();
  });

  it('serves the shell cache-first (no network when cached)', async () => {
    const shell = await caches.open(SHELL_CACHE);
    await shell.put('http://localhost/css/base.css', new FakeResponse('cached-css'));
    let fetched = false;
    const fetchImpl = async () => {
      fetched = true;
      return new FakeResponse('network-css');
    };
    const res = await handleFetch(cssReq, { cacheStorage: caches, fetchImpl });
    expect(await res.text()).toBe('cached-css');
    expect(fetched).toBe(false);
  });

  it('falls back to the cached index.html for navigations when offline', async () => {
    const shell = await caches.open(SHELL_CACHE);
    await shell.put('./index.html', new FakeResponse('offline-shell'));
    const fetchImpl = async () => {
      throw new Error('offline');
    };
    const res = await handleFetch(nav, { cacheStorage: caches, fetchImpl });
    expect(await res.text()).toBe('offline-shell');
  });

  it('serves downloaded audio from the audio cache without touching the network', async () => {
    const audio = await caches.open(AUDIO_CACHE);
    await audio.put(audioReq.url, new FakeResponse(new Uint8Array([3, 3, 3])));
    let fetched = false;
    const fetchImpl = async () => {
      fetched = true;
      return new FakeResponse(new Uint8Array(0));
    };
    const res = await handleFetch(audioReq, { cacheStorage: caches, fetchImpl });
    expect((await res.arrayBuffer()).byteLength).toBe(3);
    expect(fetched).toBe(false);
  });

  it('lets an un-downloaded audio request hit the network (honest, may fail offline)', async () => {
    let fetched = false;
    const fetchImpl = async () => {
      fetched = true;
      return new FakeResponse(new Uint8Array(0), { status: 404 });
    };
    const res = await handleFetch(audioReq, { cacheStorage: caches, fetchImpl });
    expect(fetched).toBe(true);
    expect(res.status).toBe(404);
  });

  it('caches a shell asset fetched from the network for next time', async () => {
    const fetchImpl = async () => new FakeResponse('fresh-css');
    await handleFetch(cssReq, { cacheStorage: caches, fetchImpl });
    const shell = await caches.open(SHELL_CACHE);
    const stored = await shell.match(cssReq.url, { ignoreSearch: true });
    expect(stored).toBeTruthy();
    expect(await stored.text()).toBe('fresh-css');
  });
});
