# Stillness Studio

A calm, mobile-first soundscape and meditation studio built as an offline-first
Progressive Web App with vanilla HTML, CSS, and JavaScript (ES modules). No
framework, no bundler, and zero runtime dependencies: `index.html` loads
`js/app.js` as a single ES module and the browser resolves the rest of the
graph.

Stillness Studio grew out of a single-file "Binaural Beats Studio" prototype.
That original prototype is preserved verbatim at
[`docs/original-prototype.html`](docs/original-prototype.html) as the reference
for the reusable logic (binaural math, click-free gain fades, the three
canvases, and its honest, evidence-cautious framing).

## What it does

- **Soundscapes.** Layered scenes that combine an optional natural-sound layer,
  an optional binaural-beat layer, and a procedurally-synthesised atmosphere
  layer. Each layer has an independent volume.
- **Binaural beats with true channel isolation.** Two sine oscillators
  (`carrier` in the left ear, `carrier + beat` in the right) are routed through
  a `ChannelMergerNode` so the two tones physically cannot leak between
  channels. Stereo headphones are required for the effect.
- **A studio mixer.** Per-layer volumes, carrier/beat controls, a session
  timer with fades, and selectable visualizations.
- **Meditation.** A slow breathing guide and optional intentional sessions that
  run on the same shared audio engine, with private on-device reflection notes.
- **Offline-first PWA.** Installable, with an app shell that works offline after
  the first visit and a verify-before-offline download manager for recordings.

## Honesty and scientific integrity

This app deliberately avoids overclaiming:

- Research on binaural beats is treated as **mixed and limited**. Presets are
  labelled by brainwave band (with approximate ranges) or as **symbolic**
  ("solfeggio"-style) cues; the app states plainly that there is no scientific
  evidence a specific frequency produces love, gratitude, or healing.
- The output limiter is **peak protection, not a hearing-safety guarantee**.
  The app repeatedly asks users to keep the volume low.
- Natural-sound recordings are **never fabricated or synthesised and passed off
  as real**. Every library slot whose per-file license could not be genuinely
  verified is left in an honest "not yet available" state with no invented
  metadata. See the catalogue below.
- A safety and listening-comfort note is shown in-app on the Home view.

## Running it

There is no build step. Serve the repository root over HTTP and open
`index.html`:

```sh
npx http-server .      # or: python3 -m http.server
```

A service worker and ES modules need an HTTP origin, so opening the file
directly with `file://` will not work. See
[`docs/USER_GUIDE.md`](docs/USER_GUIDE.md) for installing the PWA, downloading
audio, offline playback, and using the studio, breathing, and meditation
features.

## Testing and validation

```sh
npm install
npm test               # vitest run (jsdom + a hand-written Web Audio mock)
npm run validate-assets # node scripts/validate-sound-library.mjs
```

All automated tests run under jsdom against mocks. **No real-device or
real-browser testing has been performed.** See
[`docs/TESTING.md`](docs/TESTING.md) for the full, honest test report with real
pass/fail counts.

## Documentation

- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) - audio signal flow, binaural
  routing, sound-library, visualization, meditation, storage, and offline
  architecture.
- [`docs/USER_GUIDE.md`](docs/USER_GUIDE.md) - how to use the app end to end.
- [`docs/TESTING.md`](docs/TESTING.md) - tests implemented and actually
  executed, with real results and known limitations.
- [`docs/ENGINEERING_SUMMARY.md`](docs/ENGINEERING_SUMMARY.md) - what was built,
  preserved, improved, and what remains incomplete.
- [`docs/sound-asset-catalogue.md`](docs/sound-asset-catalogue.md) - slot-by-slot
  status of the natural-sound library.
- [`docs/ATTRIBUTION.md`](docs/ATTRIBUTION.md) - attribution for bundled
  recordings (currently none).
- [`docs/pwa-platform-limitations.md`](docs/pwa-platform-limitations.md) -
  reasoned PWA/offline platform constraints.
- [`docs/AUDIT.md`](docs/AUDIT.md) - Phase 0 audit of the original prototype.
- [`docs/original-prototype.html`](docs/original-prototype.html) - the original
  single-file prototype, preserved for reference.

## Project layout

```
index.html              app shell
manifest.json           PWA manifest
service-worker.js       offline app-shell + segregated audio-download caching
css/                    base, layout, components, player, visualizations, responsive
js/
  app.js                entry point + wiring (the only place that talks to audio)
  data-loader.js        loads the JSON catalogues
  state/                app-state store
  audio/                engine, mixer, binaural, nature, atmosphere, session
  meditation/           breathing engine + guide, meditation timer + sessions
  visuals/              read-only visual manager + renderers
  storage/              preferences, presets, reflection notes, audio downloads
  ui/                   navigation, soundscapes, player, controls, meditation, downloads
data/                   sound-library, soundscapes, presets, meditation-sessions (JSON)
assets/                 icons, images, audio/<category> (download targets)
tests/                  vitest suites + Web Audio / Cache / IndexedDB fakes
scripts/                validate-sound-library.mjs
docs/                   documentation (this folder)
```
