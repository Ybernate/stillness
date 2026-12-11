# Stillness Studio architecture

Stillness Studio is an offline-first PWA built with vanilla ES modules, no
framework and no bundler. `index.html` loads `js/app.js` as a single module and
the browser resolves the rest of the import graph. The guiding separations are:

- **One place talks to audio.** `js/app.js` builds a single controller that owns
  the `AudioSession`. The UI and visuals read state and dispatch intents; they
  never start or stop a tone directly.
- **Audio is created only on a user gesture.** The `AudioContext` is created on
  the first explicit "Start", never at load.
- **Visuals are read-only with respect to audio.** They are handed a
  state-reader and a parallel analyser tap, never any audio control method.
- **State is seeded from saved preferences, never from audio data.**

## Module map

```
js/app.js              entry point + controller (the single audio caller)
js/data-loader.js      loads + indexes the JSON catalogues
js/state/app-state.js  observable app-state store (subscribe/notify)
js/audio/              audio-engine, mixer, binaural-engine, nature-engine,
                       atmosphere-engine, audio-session, audio-utils
js/meditation/         breathing-engine, breathing-guide, meditation-timer,
                       meditation-sessions
js/visuals/            visual-manager + atmosphere/cymatic/nature/audio-reactive
js/storage/            preferences, preset-storage, reflection-notes,
                       audio-library-storage
js/ui/                 navigation, soundscapes, player, controls, session-timer,
                       meditation-view, downloads
```

## Audio architecture and signal flow

The audio graph is assembled once by `AudioSession._buildGraph()` on the first
`start()` and reused for the life of the context.

```
                         ┌──────────────── BinauralEngine ───────────────┐
  oscL (carrier)   ─► gainL ─► ChannelMerger in0 ─┐
  oscR (carrier+beat) ─► gainR ─► ChannelMerger in1 ─┴─► layerGain ─┐
                                                                     │
                         ┌──────────────── NatureEngine ─────────────┤
  buffer source(s) ─► per-track gain ─► (nature layer output) ───────┤
                                                                     │
                         ┌─────────────── AtmosphereEngine ──────────┤
  synth drones/pads/chimes ─► (atmosphere layer output) ─────────────┤
                                                                     ▼
                         Mixer:  binaural gain ┐
                                 nature  gain  ├─► masterGain ─► limiter ─► context.destination
                                 atmosphere gain┘        │
                                                         └─► AnalyserNode (parallel, read-only tap for visuals)
```

Signal flow, stated plainly: **layer source → per-layer input gain → master
gain → limiter → destination.** (`js/audio/mixer.js`.)

- **Per-layer gains** (`binaural`, `nature`, `atmosphere`) make each layer's
  volume independent; muting one never touches the others. All gain changes are
  scheduled with `setTargetAtTime`-style ramps (`smoothSet` / `fadeParam` in
  `js/audio/audio-utils.js`), never written abruptly, to avoid clicks.
- **Master gain** sits above the layers with conservative headroom
  (`DEFAULT_MASTER_GAIN = 0.7`, about -3 dB) so three summed layers have room
  before the limiter engages.
- **Limiter** is a `DynamicsCompressorNode` configured as a brickwall-ish peak
  limiter (threshold -3 dB, ratio 20, hard knee, 3 ms attack). It is **peak
  protection against digital clipping, NOT a hearing-safety guarantee** and is
  never described to the user as making any volume "safe".
- **Lifecycle.** `AudioSession` exposes `start / pause / resume / stop` with a
  scheduled fade-in on start and fade-out on stop. It listens for OS audio
  interruptions and pauses cleanly so the graph never leaks or desynchronises.

### Binaural stereo routing (the headline fix)

The original prototype panned two mono tones hard left/right with two
`StereoPannerNode`s. A stereo panner applies a pan law to a mono-summed input;
it does **not** guarantee the left tone is absent from the right channel across
browsers, so the tones can leak and the binaural effect degrades.

`BinauralEngine` (`js/audio/binaural-engine.js`) rebuilds this with explicit
channel routing:

```
oscL (carrier)        ─► gainL ─► ChannelMergerNode input 0   → LEFT  output channel
oscR (carrier + beat) ─► gainR ─► ChannelMergerNode input 1   → RIGHT output channel
                                  merger ─► layerGain ─► mixer binaural input
```

A `ChannelMergerNode` places each mono input into a distinct output channel, so
the left tone physically cannot appear in the right channel and vice versa.
**Leakage is impossible by construction.** The math is the prototype's:
`left = carrier`, `right = carrier + beat`, perceived beat `= |f2 - f1| = beat`
Hz. Carrier and beat are clamped to safe ranges (carrier 100-700 Hz, beat
0.5-40 Hz) and glided with `setTargetAtTime` for click-free changes.

> Scope note: the channel-isolation unit test proves correct **graph
> construction** (ChannelMergerNode routing, exactly one source per output
> channel, no `StereoPannerNode` present). It runs in jsdom against a Web Audio
> mock and is **not** a measurement of real hardware stereo output.

## Sound-library architecture

The natural-sound layer is a **catalogue of slots**, not a bundle of files.
`data/sound-library.json` declares 14 slots (2 styles × 7 environments) with a
schema (`scripts/validate-sound-library.mjs` enforces it). A slot carries real
metadata (`license`, `creator`, `source_url`, `attribution`, timing) and
`offline_available: true` **only** when a genuinely-licensed file is present and
verified; otherwise it stays `pending-acquisition` with null metadata and
`offline_available: false`.

- `NatureEngine` (`js/audio/nature-engine.js`) plays decoded buffers for filled
  slots and surfaces a `missing` state for pending slots, which never play.
- `data-loader.js` loads and indexes the catalogue (`byId`) and adapts a
  catalogue entry into the engine's track shape (`natureTrackMeta`).
- Integrity is non-negotiable: the validator fails if a slot marked
  `offline_available: false` carries any license/creator/source_url/attribution,
  and fails if a slot marked `true` is missing, empty, or has a format mismatch.
  This makes fabricated provenance impossible to ship.

Current state: **0 filled, 14 pending.** See
[`sound-asset-catalogue.md`](./sound-asset-catalogue.md) and
[`ATTRIBUTION.md`](./ATTRIBUTION.md).

The **atmosphere** layer (`js/audio/atmosphere-engine.js`) is procedurally
synthesised (drones/pads/chimes). This is explicitly allowed because it is
presented as synthesis, never as a natural recording.

## Visualization architecture

`VisualManager` (`js/visuals/visual-manager.js`) owns the **single**
`requestAnimationFrame` loop for the whole app. Switching modes swaps the
active visual object; it never starts a second loop and never calls into audio.

- Modes: `none`, `atmosphere` (default), `cymatic` (Chladni-style, illustrative),
  `nature` (drawn scene), `audio-reactive` (analyser-driven, illustrative).
- The audio-reactive mode reads from the mixer's **parallel, read-only**
  `AnalyserNode` tap (`Mixer.tapAnalyser()`), a dead-end measurement sink that
  cannot alter the audible signal or the layers → master → limiter → destination
  path.
- `prefers-reduced-motion` renders one static frame and schedules no loop (a
  vestibular-safety and battery choice). The loop also halts when the document
  is hidden and resumes on return, and a low-power toggle throttles to ~20 fps.
- Visuals are explicitly labelled in-app as decorative/illustrative, never a
  picture of brain activity or literal physics.

## Meditation architecture

Breathing and meditation run on the **same** shared audio engine; none of them
owns an `AudioContext`.

- `BreathingEngine` (`js/meditation/breathing-engine.js`) is a pure clock +
  event emitter walking a four-phase cycle (inhale → optional hold → exhale →
  optional rest). Holds/rests are optional (a zero duration removes the phase),
  so no uncomfortable hold is ever forced. Timing is computed from the wall
  clock (self-correcting) via an injectable clock, and it emits `phase-change`,
  `cycle`, `complete` and lifecycle events.
- `BreathingGuide` (`js/meditation/breathing-guide.js`) is purely visual and
  subscribes to the engine's events.
- `MeditationTimer` (`js/meditation/meditation-timer.js`) is a foreground
  countdown; it does not claim accurate background timing.
- Intentional sessions (`data/meditation-sessions.json`,
  `js/meditation/meditation-sessions.js`) optionally apply a soundscape and an
  optional binaural preset. **Binaural is never forced**: a session is fully
  completable with it off, and the app only enables the layer when the session
  explicitly asks for it. Reflection notes are private and on-device
  (`js/storage/reflection-notes.js`).

## Storage architecture

Small structured values and large audio bytes are deliberately segregated
(Dev Rule 15):

- **Preferences** (`js/storage/preferences.js`): favorites, visualization mode,
  master volume, and remembered offline choices, in `localStorage`.
- **Custom presets** (`js/storage/preset-storage.js`) and **reflection notes**
  (`js/storage/reflection-notes.js`): small structured values on-device.
- **Downloaded audio** (`js/storage/audio-library-storage.js`): bytes go to a
  dedicated **Cache Storage** bucket (`stillness-audio-v1`); per-asset download
  **metadata** (status, size, verifiedAt) goes to **IndexedDB**. Audio bytes are
  **never** placed in `localStorage`.
- **Verify-before-offline**: a slot is reported `OFFLINE` only after its stored
  bytes are read back successfully. A download that "succeeds" but cannot be
  read back is a `FAILED`, never a fake offline success. `reconcile()` on
  startup re-verifies remembered downloads before promoting them to offline.
- Quota errors degrade to a clear `FAILED` state rather than crashing.

## Offline strategy

`service-worker.js` runs two segregated caches:

- `stillness-shell-<version>` - the **versioned** app shell. Its `APP_SHELL`
  precache list covers `index.html`, `manifest.json`, all CSS, the **entire ES
  module graph that `js/app.js` imports** (`APP_MODULES`), the startup JSON
  catalogues (`STARTUP_DATA`), and the icons. Precaching the whole module graph
  (not just `app.js`) is what makes the "works offline after first setup"
  guarantee real: a browser would otherwise cache a statically-imported
  sub-module only opportunistically on first fetch, so the first offline boot
  could fail on an un-cached import. The pwa test walks the real import graph on
  disk and asserts `APP_SHELL` covers every module plus the startup catalogues,
  so adding a module without precaching it fails the test.
- `stillness-audio-v1` - **unversioned** user downloads, kept separate so a shell
  update can never evict a recording. `activate()` cleanup deletes only stale
  `stillness-shell-*` caches.

Request strategy (`handleFetch`):

- Downloaded audio: cache-first against the audio cache; an un-downloaded file
  falls through to the network and fails honestly when offline (no synthesised
  success).
- App shell: cache-first with a network fallback; navigations fall back to the
  cached `index.html` when offline.
- Everything else: network-first, falling back to any cached copy.

Updates never interrupt audio: the worker does not call `skipWaiting()`
automatically; a page can opt in with a `SKIP_WAITING` message. On activate it
calls `clients.claim()` so a controlled page is offline-ready immediately.

See [`pwa-platform-limitations.md`](./pwa-platform-limitations.md) for the
reasoned (not device-tested) platform constraints.
