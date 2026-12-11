/*
 * service-worker.js - Stillness Studio offline app shell + safe cache lifecycle.
 *
 * Caching architecture (Dev Rule 15 - segregation is the critical invariant):
 *
 *   stillness-shell-<vN>  - the app shell: HTML/CSS/JS/manifest/icons. This is
 *                           what makes the app load offline after first visit.
 *                           It is VERSIONED: bumping SHELL_VERSION creates a new
 *                           cache and the old one is deleted on activate.
 *
 *   stillness-audio-v1    - user-downloaded recordings only. It is DELIBERATELY
 *                           on its own, UNVERSIONED name so a shell update can
 *                           NEVER evict a download. activate() cleanup only ever
 *                           removes OLD stillness-shell-* caches and must leave
 *                           this one (and anything not a shell cache) untouched.
 *
 * Request strategy:
 *   - Navigations + shell assets: cache-first with a network fallback, and an
 *     offline fallback to the cached shell so the app opens with no network.
 *   - Downloaded audio (the audio cache): cache-first; if absent we let the
 *     request hit the network (it will fail honestly when offline - we never
 *     fabricate a response).
 *   - Everything else: network-first, falling back to any cached copy.
 *
 * Update handling: the worker waits (no automatic skipWaiting) unless the page
 * explicitly posts {type:'SKIP_WAITING'}, so an update never interrupts audio
 * mid-session; it claims clients on activate so a controlled page is offline-
 * ready immediately after the update is applied.
 *
 * This file is exercised in jsdom via tests/integration/pwa.test.js, which
 * imports the pure handlers below with faked Cache Storage. jsdom has no real
 * service worker runtime, so the event-listener wiring is guarded and the logic
 * lives in exported, independently testable functions.
 */

const SHELL_VERSION = 'v1';
const SHELL_CACHE = `stillness-shell-${SHELL_VERSION}`;

// Intentionally NOT suffixed with SHELL_VERSION: user downloads live here and
// survive every shell update. Changing this name would strand old downloads,
// so treat it as stable.
const AUDIO_CACHE = 'stillness-audio-v1';

// The precached app shell. Paths are scope-relative (served from the repo root).
//
// Rule 15 / "works offline after first setup": index.html loads js/app.js as a
// single ES module, and app.js statically imports the rest of js/** (its import
// graph). A browser only caches a sub-module opportunistically on first fetch,
// so precaching js/app.js alone does NOT guarantee the app boots with no
// network. To make the offline guarantee real we precache the WHOLE core module
// graph that app.js pulls in, plus the data/*.json catalogues the app loads at
// startup. Keep this list in sync with the import graph; the pwa integration
// test asserts it covers every core module + startup data file.
const APP_MODULES = [
  './js/app.js',
  './js/data-loader.js',
  './js/state/app-state.js',
  './js/audio/audio-utils.js',
  './js/audio/audio-engine.js',
  './js/audio/mixer.js',
  './js/audio/binaural-engine.js',
  './js/audio/nature-engine.js',
  './js/audio/atmosphere-engine.js',
  './js/audio/audio-session.js',
  './js/meditation/breathing-engine.js',
  './js/meditation/breathing-guide.js',
  './js/meditation/meditation-timer.js',
  './js/meditation/meditation-sessions.js',
  './js/visuals/visual-manager.js',
  './js/visuals/atmosphere-visual.js',
  './js/visuals/cymatic-visual.js',
  './js/visuals/nature-visual.js',
  './js/visuals/audio-visualizer.js',
  './js/storage/preferences.js',
  './js/storage/preset-storage.js',
  './js/storage/reflection-notes.js',
  './js/storage/audio-library-storage.js',
  './js/ui/navigation.js',
  './js/ui/soundscapes.js',
  './js/ui/player.js',
  './js/ui/controls.js',
  './js/ui/session-timer.js',
  './js/ui/meditation-view.js',
  './js/ui/downloads.js',
];

// JSON catalogues the app fetches during startup (createApp -> data-loader).
// These must be cached for the first offline boot to succeed.
const STARTUP_DATA = [
  './data/sound-library.json',
  './data/soundscapes.json',
  './data/presets.json',
  './data/meditation-sessions.json',
];

const APP_SHELL = [
  './',
  './index.html',
  './manifest.json',
  './css/base.css',
  './css/layout.css',
  './css/components.css',
  './css/player.css',
  './css/visualizations.css',
  './css/responsive.css',
  ...APP_MODULES,
  ...STARTUP_DATA,
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
];

const OFFLINE_FALLBACK = './index.html';

/**
 * Is this one of OUR shell caches? Only names starting with the shell prefix
 * count - the audio cache and any unrelated cache are explicitly excluded so
 * cleanup can never touch them.
 */
function isShellCache(name) {
  return typeof name === 'string' && name.startsWith('stillness-shell-');
}

/**
 * Decide which caches activate() should delete: ONLY shell caches whose name is
 * not the current version. The audio-download cache and everything else are
 * preserved. This is the function the "update never evicts downloads" test
 * asserts on.
 * @param {string[]} cacheNames existing cache keys
 * @param {string}   current    the current shell cache name
 * @returns {string[]} names safe to delete
 */
function cachesToDelete(cacheNames, current = SHELL_CACHE) {
  return cacheNames.filter((name) => isShellCache(name) && name !== current);
}

/** Precache the shell. Best-effort per-asset so one 404 cannot wedge install. */
async function precacheShell(cacheStorage = caches) {
  const cache = await cacheStorage.open(SHELL_CACHE);
  await Promise.all(
    APP_SHELL.map(async (url) => {
      try {
        // Prefer a reload-bypassing Request so install always fetches fresh
        // bytes; fall back to the raw URL where Request can't be constructed
        // (e.g. a relative URL with no base, as in the jsdom test harness).
        let request = url;
        try {
          request = new Request(url, { cache: 'reload' });
        } catch {
          request = url;
        }
        await cache.add(request);
      } catch {
        // A single asset failing to precache must not fail the whole install;
        // it will be fetched (and cached) on first successful request instead.
      }
    }),
  );
  return cache;
}

/** Delete only stale shell caches; never the audio cache. */
async function cleanupOldCaches(cacheStorage = caches, current = SHELL_CACHE) {
  const names = await cacheStorage.keys();
  const stale = cachesToDelete(names, current);
  await Promise.all(stale.map((name) => cacheStorage.delete(name)));
  return stale;
}

/** True for same-origin GET requests that belong to the app shell strategy. */
function isShellRequest(request, url) {
  if (request.method !== 'GET') return false;
  if (request.mode === 'navigate') return true;
  return /\.(?:html|css|js|json|png|svg|webmanifest)$/.test(url.pathname);
}

/** True when the URL points inside the downloaded-audio area. */
function isAudioRequest(url) {
  return /\/assets\/audio\//.test(url.pathname);
}

/**
 * Core fetch strategy, written as a pure async function so tests can drive it
 * with fakes. Returns a Response or throws (the caller turns a throw into the
 * offline fallback).
 * @param {Request} request
 * @param {object} deps { cacheStorage, fetchImpl }
 */
async function handleFetch(request, deps = {}) {
  const cacheStorage = deps.cacheStorage || caches;
  const fetchImpl = deps.fetchImpl || fetch;
  const url = new URL(request.url, self.location ? self.location.href : 'http://localhost/');

  // 1. Downloaded audio: cache-first against the segregated audio cache. If the
  //    file was never downloaded we fall through to the network (honest
  //    failure when offline - we never synthesise a fake success).
  if (isAudioRequest(url)) {
    const audio = await cacheStorage.open(AUDIO_CACHE);
    const hit = await audio.match(request);
    if (hit) return hit;
    return fetchImpl(request);
  }

  // 2. App shell: cache-first with a network fallback, then the offline shell.
  if (isShellRequest(request, url)) {
    const shell = await cacheStorage.open(SHELL_CACHE);
    const hit = await shell.match(request, { ignoreSearch: true });
    if (hit) return hit;
    try {
      const response = await fetchImpl(request);
      if (response && response.ok) {
        // Populate the shell cache so the asset is available offline next time.
        try {
          await shell.put(request, response.clone());
        } catch {
          /* opaque/partial responses can't be cloned/stored - ignore */
        }
      }
      return response;
    } catch (err) {
      if (request.mode === 'navigate') {
        const fallback = await shell.match(OFFLINE_FALLBACK);
        if (fallback) return fallback;
      }
      throw err;
    }
  }

  // 3. Everything else: network-first, falling back to any cached copy.
  try {
    return await fetchImpl(request);
  } catch (err) {
    const shell = await cacheStorage.open(SHELL_CACHE);
    const hit = await shell.match(request);
    if (hit) return hit;
    throw err;
  }
}

// --- Service worker event wiring (guarded for non-SW/jsdom contexts) --------

const isServiceWorker =
  typeof self !== 'undefined' &&
  typeof self.addEventListener === 'function' &&
  typeof ServiceWorkerGlobalScope !== 'undefined' &&
  self instanceof ServiceWorkerGlobalScope;

if (isServiceWorker) {
  self.addEventListener('install', (event) => {
    // Do NOT skipWaiting automatically: wait until the page asks, so an update
    // never cuts off a playing session.
    event.waitUntil(precacheShell());
  });

  self.addEventListener('activate', (event) => {
    event.waitUntil(
      (async () => {
        await cleanupOldCaches();
        // Take control of open pages so they are offline-ready immediately.
        if (self.clients && self.clients.claim) await self.clients.claim();
      })(),
    );
  });

  self.addEventListener('fetch', (event) => {
    // Only GET is cacheable; let the browser handle the rest normally.
    if (event.request.method !== 'GET') return;
    event.respondWith(
      handleFetch(event.request).catch(() => Response.error()),
    );
  });

  self.addEventListener('message', (event) => {
    // The page can opt-in to an immediate update after warning/finishing audio.
    if (event.data && event.data.type === 'SKIP_WAITING' && self.skipWaiting) {
      self.skipWaiting();
    }
  });
}

export {
  SHELL_VERSION,
  SHELL_CACHE,
  AUDIO_CACHE,
  APP_SHELL,
  APP_MODULES,
  STARTUP_DATA,
  OFFLINE_FALLBACK,
  isShellCache,
  cachesToDelete,
  precacheShell,
  cleanupOldCaches,
  isShellRequest,
  isAudioRequest,
  handleFetch,
};
