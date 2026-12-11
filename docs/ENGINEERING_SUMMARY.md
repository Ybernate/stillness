# Engineering summary

Final summary of Stillness Studio: what was built, what was preserved from the
original prototype, what was improved, the real test results, what remains
incomplete, platform limitations, and recommended next steps.

## What was implemented

An offline-first PWA (vanilla ES modules, no framework, no bundler, zero runtime
dependencies) comprising:

- **A modular Web Audio engine.** A single `AudioContext` created only on a user
  gesture, a three-layer mixer (nature / binaural / atmosphere) with independent
  per-layer gains, a master gain with conservative headroom, and a peak limiter,
  wired as `layer → layer gain → master → limiter → destination`. Click-free,
  scheduled gain/frequency changes throughout. (`js/audio/`.)
- **Binaural beats with true channel isolation** via a `ChannelMergerNode`
  (`left = carrier`, `right = carrier + beat`), replacing the prototype's
  leak-prone dual stereo panners. (`js/audio/binaural-engine.js`.)
- **A natural-sound library system**: a 14-slot catalogue with a strict schema,
  an engine that plays verified files and gracefully surfaces a `missing` state
  for pending slots, and a validator that makes fabricated provenance impossible
  to ship. (`data/sound-library.json`, `js/audio/nature-engine.js`,
  `scripts/validate-sound-library.mjs`.)
- **A procedural atmosphere layer** (drones/pads/chimes), presented as synthesis,
  never as a real recording. (`js/audio/atmosphere-engine.js`.)
- **A mobile-first UI + state store + persistence**: navigation, soundscape
  catalogue, minimal player, expandable studio mixer, favorites, timers and
  fades, with preferences and custom presets persisted locally.
  (`js/ui/`, `js/state/`, `js/storage/`.)
- **Selectable visualizations** behind a single read-only visual manager (one
  rAF loop, reduced-motion and visibility aware). (`js/visuals/`.)
- **Guided breathing and intentional meditation** on the shared engine, with
  optional-only binaural and private on-device reflection notes.
  (`js/meditation/`, `data/meditation-sessions.json`.)
- **PWA + offline**: installable manifest, a service worker with segregated
  shell/audio caches, and a verify-before-offline download manager.
  (`manifest.json`, `service-worker.js`, `js/storage/audio-library-storage.js`.)

See [`ARCHITECTURE.md`](./ARCHITECTURE.md) for the full design.

## What was preserved from the original prototype

The original single-file "Binaural Beats Studio" is kept verbatim at
[`original-prototype.html`](./original-prototype.html) and audited in
[`AUDIT.md`](./AUDIT.md). Carried forward:

- The **binaural math** (`left = carrier`, `right = carrier + beat`).
- **Click-free gain fades** (`setTargetAtTime`-style ramps).
- The **three-canvas visual lineage** (waveform / Lissajous / Chladni), now
  generalised into selectable visual modes.
- The prototype's **honest, evidence-cautious framing**: band vs symbolic preset
  disclaimers, the "research is mixed" stance, and the symbolic-preset honesty
  ("no scientific evidence a specific frequency produces love/gratitude/
  healing").

## What was improved

- **Channel isolation fixed.** The dual `StereoPannerNode` approach (which does
  not guarantee channel isolation across browsers) was replaced with a
  `ChannelMergerNode`, so cross-channel leakage is impossible by construction.
- **Modularised** from one HTML file into a tested, layered module set with a
  single audio owner, read-only visuals, and seed-from-preferences state.
- **Honest asset system** added: schema + validator that reject fabricated
  license/creator/source_url/attribution and any `offline_available: true` slot
  whose file is missing/empty/mismatched.
- **Offline made real.** The service worker precaches the **entire `js/app.js`
  import graph** plus the startup JSON catalogues, not just `app.js`, so the
  first offline boot cannot fail on an un-cached statically-imported module. A
  test walks the real on-disk import graph and asserts the precache covers it.
- **Download safety.** Verify-before-offline, segregated audio cache (a shell
  update never evicts downloads), and graceful quota-error handling.
- **Accessibility/comfort.** Reduced-motion static-frame path, non-flashing slow
  animations, an in-app safety note, and no-forced-holds breathing.

## Which tests passed (real results)

Final executed runs (full detail and per-file table in
[`TESTING.md`](./TESTING.md)):

- `npm test` (vitest run, jsdom): **21 files passed, 182 tests passed.**
- `npm run validate-assets`: **PASSED** - 14 slots, 0 filled, 14 pending, all
  internally consistent and honestly declared.

All automated tests run under jsdom against hand-written Web Audio / Cache /
IndexedDB mocks. **No real-device or real-browser testing was performed.** The
binaural isolation test proves correct **graph construction**, not hardware
stereo output.

## What remains incomplete

- **Nature audio: 0 of 14 slots filled.** Every slot is `pending-acquisition`
  because per-file licenses could not be genuinely verified in this environment.
  The library system is complete and tested; no recordings are bundled. See
  "Assets excluded for licensing reasons" below.
- **No device verification.** iOS/Android/desktop-browser behaviour is reasoned,
  not measured.
- **No long-session soak test.** Multi-hour and background-playback behaviour is
  reasoned about and coded defensively, not measured.

## Browser and platform limitations

Reasoned from the APIs used and published platform behaviour, not device-tested
(full detail in [`pwa-platform-limitations.md`](./pwa-platform-limitations.md)):

- **First visit needs a network** to install the shell; offline works after.
- **Background audio is not guaranteed.** Mobile OSes may suspend a backgrounded
  `AudioContext`; the app does not promise gapless background playback.
- **iOS specifics:** install is via "Add to Home Screen" (no install prompt);
  site storage can be evicted after prolonged non-use, so downloads are not
  guaranteed permanent; audio requires a user gesture (enforced in `app.js`).
- **Storage quotas** are enforced per origin; exceeding them yields a clear
  failed-download state, not a crash.
- A failed service-worker registration leaves the app fully working online.

## Assets excluded for licensing reasons

All **14** natural-sound slots are excluded from bundling and left pending,
because a legally-bundleable, per-file-verified license (exact license + creator
+ source URL + confirmed redistribution permission) could not be established in
this environment:

`rain-minimal`, `rain-rich`, `ocean-minimal`, `ocean-rich`, `forest-minimal`,
`forest-rich`, `water-minimal`, `water-rich`, `wind-minimal`, `wind-rich`,
`night-minimal`, `night-rich`, `fire-minimal`, `fire-rich`.

No metadata was invented for them; each is honestly `pending-acquisition` with
`offline_available: false`. See [`sound-asset-catalogue.md`](./sound-asset-catalogue.md)
and [`ATTRIBUTION.md`](./ATTRIBUTION.md) (which currently lists no bundled
recordings).

## Recommended future improvements

- **Acquire and verify real recordings** for the 14 slots (e.g. CC0/CC-BY from a
  verifiable source), fill real metadata, set `offline_available: true`, add
  attribution rows, and re-run `npm run validate-assets` + `npm test`.
- **Real-device testing** on iOS Safari and Android Chromium: installability,
  background/lock-screen audio behaviour, storage eviction, and actual stereo
  output to empirically confirm the binaural channel isolation.
- **Long-session soak testing** (multi-hour playback, sleep timers) to validate
  stability and timer accuracy over time.
- **Audio quality passes**: seamless loop points for bundled recordings and an
  optional loudness-normalisation step.
- **Expand presets/soundscapes/sessions** once real assets exist, keeping the
  honest framing intact.
