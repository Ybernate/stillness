# PWA and offline platform limitations

This document records the known platform constraints that shape Stillness
Studio's offline and installability behaviour. Everything here is **reasoned
from published platform behaviour, not device-tested**: this project is built
and verified in a jsdom/Node sandbox with no real iOS or Android devices, so
treat every claim below as "expected behaviour to code defensively around",
never as a measured result.

## What actually works offline

- **First visit requires a network.** The app shell (HTML, CSS, JS, JSON
  catalogues, icons) is precached by the service worker on install. Until that
  install completes on a first online visit, nothing is cached and the app
  cannot load offline.
- **After install, the app shell works offline.** Subsequent loads are served
  cache-first from the `stillness-shell-v*` cache with a network fallback, and
  navigations fall back to the cached `index.html`.
- **Downloaded recordings work offline, once verified.** A recording is only
  marked "available offline" after its bytes are stored in the dedicated
  `stillness-audio-v1` cache **and** read back successfully (verify-before
  -offline). A recording that was never downloaded, or whose cache entry was
  evicted, is reported honestly as online/unavailable, not offline.
- **Not all content is offline.** Most sound-library slots ship with no bundled
  recording (no verified licence), so they are shown as "Not yet available" and
  cannot be downloaded. The binaural and atmosphere layers are synthesised at
  runtime by the Web Audio API and do not depend on downloads.

## iOS / iPadOS Safari constraints (reasoned, not device-tested)

- **No reliable uninterrupted background audio.** iOS aggressively suspends the
  `AudioContext` of a backgrounded or screen-locked web app. A long meditation
  or sleep timer may be paused by the OS when the app loses foreground. We do
  not promise gapless background playback and the timer logic should not assume
  it keeps running at full fidelity in the background.
- **Audio needs a user gesture.** The `AudioContext` is created and resumed only
  on an explicit tap (the first "Start"), never at load. This is enforced in
  `js/app.js`.
- **Add to Home Screen, not a true install.** Installability on iOS is via
  Safari's "Add to Home Screen". There is no `beforeinstallprompt`. The manifest
  (`display: standalone`, icons, theme/background colour) drives the home-screen
  launch appearance.
- **Storage can be evicted.** Safari may clear site storage (Cache Storage and
  IndexedDB) after a period of non-use (historically on the order of weeks).
  Downloads are therefore never guaranteed permanent; the app re-verifies on
  startup and falls back gracefully when bytes are gone.
- **`navigator.storage.persist()` support is limited.** The persistent-storage
  request is best-effort; where it is unavailable or denied, downloads remain
  subject to normal eviction.

## Android / Chromium constraints (reasoned, not device-tested)

- **Fuller PWA support.** `beforeinstallprompt`, maskable icons, and persistent
  storage are generally available, but still subject to per-origin quota.
- **Background audio is still not guaranteed.** The OS may stop or throttle a
  backgrounded tab's audio; a installed standalone PWA fares better but we make
  no guarantee.

## Storage quotas and eviction

- Browsers enforce a per-origin storage quota (commonly a fraction of free disk;
  exact figures vary by browser and device and are not something we measure
  here). Downloading more than the quota allows triggers a `QuotaExceededError`.
- The download manager catches quota and other storage errors and surfaces a
  clear **failed** state with an understandable message ("Not enough storage to
  keep ... offline"), rather than crashing or silently dropping the download.
- Audio bytes are stored **only** in Cache Storage, never in `localStorage`.
  Preferences, presets, reflection notes, and download metadata use
  `localStorage`/IndexedDB for small structured values only.

## Cache segregation (why a shell update never deletes downloads)

- The app shell lives in a **versioned** cache (`stillness-shell-v1`,
  `stillness-shell-v2`, ...). Bumping the version creates a new shell cache; the
  service worker's `activate` handler deletes **only** old `stillness-shell-*`
  caches.
- User downloads live in a separate, **unversioned** cache
  (`stillness-audio-v1`). The cleanup routine explicitly never deletes it (or
  any non-shell cache), so shipping a new app version cannot evict a user's
  downloaded recordings. This invariant is covered by
  `tests/integration/pwa.test.js`.

## Updates

- The service worker does **not** call `skipWaiting()` automatically, so an
  update never cuts off audio mid-session. A waiting worker activates on the
  next full reload, or when the page explicitly posts a `SKIP_WAITING` message.
- On activation it calls `clients.claim()` so a controlled page becomes
  offline-ready immediately after the update applies.
