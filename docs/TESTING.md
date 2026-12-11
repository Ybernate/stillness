# Testing report

This report records what is tested, what was **actually executed**, and the
**real** results. It never lists an unexecuted test as passed.

## How testing works here, and its hard limit

All automated tests run under **Vitest + jsdom** against **hand-written mocks**:

- `tests/setup/web-audio-mock.js` - a Web Audio API stub (`AudioContext` /
  `AudioNode` graph recorder). Audio tests assert graph topology and parameter
  scheduling; they prove correctness **by construction**, not by listening.
- `tests/setup/cache-storage-fake.js` - a Cache Storage / `Response` fake used
  by the PWA and offline suites. IndexedDB behaviour is exercised through the
  same fakes.

> **No real-device or real-browser testing was performed.** There were no iOS,
> Android, or desktop-browser runs. Nothing here is device-verified. Any
> statement about iOS Safari or Android Chromium behaviour is **reasoned from
> published platform behaviour** (see
> [`pwa-platform-limitations.md`](./pwa-platform-limitations.md)), not measured.
> In particular, the binaural channel-isolation test proves the audio **graph**
> is built correctly (ChannelMergerNode routing, one source per output channel,
> no `StereoPannerNode`); it is **not** a measurement of hardware stereo output.

## Commands

```sh
npm install
npm test                # vitest run (jsdom)
npm run validate-assets # node scripts/validate-sound-library.mjs
```

## Actual executed results

These results are from the re-run after the Freesound acquisition work (all 14
natural-sound slots now bundled). They supersede the earlier all-pending run
(which was 21 files / 182 tests).

### `npm test` (vitest run) - final run

All suites passed. Real summary quoted from the final run:

```
 Test Files  22 passed (22)
      Tests  217 passed (217)
   Duration  2.79s (transform 463ms, setup 0ms, collect 1.13s, tests 1.51s, environment 9.42s, prepare 1.76s)
```

Per-file breakdown (all passed):

| Test file | Tests | Result |
|-----------|------:|--------|
| tests/storage/offline.test.js | 14 | passed |
| tests/meditation/breathing-engine.test.js | 16 | passed |
| tests/integration/pwa.test.js | 15 | passed |
| tests/visuals/visual-manager.test.js | 8 | passed |
| tests/storage/sound-library.test.js | 25 | passed |
| tests/audio/nature-playback.test.js | 30 | passed |
| tests/meditation/meditation-integration.test.js | 7 | passed |
| tests/integration/soundscape.test.js | 10 | passed |
| tests/audio/nature-engine.test.js | 8 | passed |
| tests/audio/audio-session.test.js | 14 | passed |
| tests/audio/binaural-engine.test.js | 6 | passed |
| tests/meditation/meditation-sessions.test.js | 9 | passed |
| tests/integration/app-ui.test.js | 8 | passed |
| tests/visuals/analyser-tap.test.js | 6 | passed |
| tests/setup/harness.test.js | 5 | passed |
| tests/audio/mixer.test.js | 6 | passed |
| tests/meditation/breathing-guide.test.js | 4 | passed |
| tests/meditation/meditation-timer.test.js | 5 | passed |
| tests/meditation/reflection-notes.test.js | 8 | passed |
| tests/storage/preferences.test.js | 5 | passed |
| tests/storage/preset-storage.test.js | 6 | passed |
| tests/visuals/audio-visualizer.test.js | 2 | passed |
| **Total** | **217** | **22 files passed** |

Changes since the previous run:

- **New file `tests/audio/nature-playback.test.js` (30 tests).** For each of the
  14 bundled slots it reads the real `.ogg` bytes, injects them through
  `NatureEngine`'s `fetchAudio`, and asserts the engine reaches `playing`, loops
  with `loopStart`/`loopEnd` inside the buffer duration, uses a single buffer
  source (no stacking), fetches lazily/once, and pauses/replays/stops per the
  engine contract, plus a crossfade case between two slots. It **also** parses
  each file's real Ogg header with the shared helper and asserts channels /
  sample rate / duration, so it fails if a file is missing or corrupt. (This is
  a decodability + wiring check, **not** an acoustic-quality judgement; see the
  listening caveat below.)
- **`tests/storage/sound-library.test.js` grew from 20 to 25 tests** to cover the
  extended validator rules (a bundled slot missing any provenance field, or whose
  declared channels / sample rate / duration contradict its real Ogg header, is
  rejected).

> Two suites intentionally drive the asset validator with deliberately-invalid
> inputs and assert rejection. The validator prints `VALIDATION FAILED ...` lines
> to stdout during those negative tests; that is the **expected** output of a
> passing test, not a failure of the suite.

### `npm run validate-assets` - final run

Passed. Real output quoted from the final run:

```
Filled slots:
  + rain-minimal     assets/audio/rain/rain-minimal.ogg  [CC0 1.0]
  + rain-rich        assets/audio/rain/rain-rich.ogg  [CC0 1.0]
  + ocean-minimal    assets/audio/ocean/ocean-minimal.ogg  [CC BY 4.0]
  ... (14 filled slots)
Pending slots (license could not be verified in this environment):
VALIDATION PASSED: every slot is internally consistent and honestly declared.
```

Exit code 0. The validator confirms all **14 filled / 0 pending** natural-sound
slots are internally consistent: every bundled slot has a real readable Ogg file
whose parsed channels / sample rate / duration match its declared metadata and
carries complete verbatim provenance. The validator was extended in this work to
enforce those filled-slot rules (non-empty license / creator / source_url /
attribution, and Ogg-header consistency within a 1s duration tolerance) on top of
its existing pending-slot and file-existence checks. See
[`sound-asset-catalogue.md`](./sound-asset-catalogue.md) and
[`ATTRIBUTION.md`](./ATTRIBUTION.md).

## What each area tests

- **Audio** (`tests/audio/`): binaural channel isolation + math + click-free
  glides; mixer signal flow and independent per-layer gains; the read-only
  analyser tap; session lifecycle (start/pause/resume/stop, fades, interruption
  cleanup); nature engine play/stop and the `missing` state for pending slots.
- **Meditation** (`tests/meditation/`): breathing-engine phase machine (optional
  holds/rests, wall-clock self-correction, pause/resume, session completion);
  the visual guide; the foreground meditation timer; session application with
  binaural strictly optional; private reflection notes.
- **Visuals** (`tests/visuals/`): single rAF loop, mode switching without
  touching audio, reduced-motion static-frame path, visibility handling,
  low-power throttling; the analyser tap is read-only.
- **Storage** (`tests/storage/`): preferences and preset persistence;
  sound-library schema + validator integrity (including rejection of fabricated
  provenance); the download/offline state machine with verify-before-offline and
  quota-error degradation.
- **Integration** (`tests/integration/`): app wiring (gesture-gated audio start,
  soundscape selection preserving unrelated settings); soundscape → engine
  config; PWA cache lifecycle, segregation (a shell update never evicts
  downloads), fetch strategy, and **precache coverage of the full startup module
  graph + startup data files**.

## Known limitations and remaining work

- **No real-device/browser testing** (stated above). iOS/Android behaviour is
  reasoned, not measured.
- **Nature audio is now fully bundled, but was selected from metadata, not by
  ear.** All 14 of 14 slots are filled with authentic Freesound HQ Ogg previews
  (12 CC0 + 2 CC BY 4.0). True audio listening was **not** performed: this
  environment cannot decode Ogg (the jsdom Web Audio mock's `decodeAudioData`
  returns a stub buffer), so curation used title / tags / description / duration
  / channels / sample rate only. The `tests/audio/nature-playback.test.js` suite
  proves each file is a **decodable Ogg Vorbis stream and is wired correctly
  through `NatureEngine`** (loop bounds, single source, lazy fetch, play/pause/
  stop/crossfade); it does **not** prove acoustic quality (no check for clipping,
  stray voices, or audible loop seams). Two picks (`wind-rich`, `night-minimal`)
  are lower-confidence from metadata alone and are flagged for re-audition before
  a public release; see [`ATTRIBUTION.md`](./ATTRIBUTION.md). The binaural and
  atmosphere layers do not depend on these downloads.
- **Binaural isolation is proven by graph construction only**, not by acoustic
  measurement.
- **Long sessions / background audio are reasoned about, not soak-tested.** No
  multi-hour playback run was performed. The code is defensive: fades and gain
  changes are scheduled (no abrupt writes), the session cleans up on OS
  interruption, breathing/timers are driven from the wall clock so they
  self-correct rather than drifting across missed ticks, and the service worker
  avoids `skipWaiting()` so an update cannot cut off a playing session. Mobile
  OSes may still suspend a backgrounded `AudioContext`; the app does not promise
  gapless background playback.
- **Browser compatibility is reasoned from the APIs used.** The app relies on
  widely-supported Web Audio (`AudioContext`, `OscillatorNode`,
  `GainNode`, `ChannelMergerNode`, `DynamicsCompressorNode`, `AnalyserNode`),
  ES modules, Service Worker + Cache Storage, and IndexedDB, all available in
  current Chromium, Firefox, and Safari. Features degrade honestly where
  unavailable: a failed service-worker registration leaves the app working
  online, and audio is created only on a user gesture to satisfy autoplay
  policies.

## Remaining defects

No open failing tests. No known functional defect at the time of this run. The
one architectural issue flagged during development (the service worker precached
only `js/app.js`, not the modules it imports, so the first offline boot could
fail on an un-cached import) has been fixed: `APP_SHELL` now precaches the whole
`js/app.js` import graph plus the startup JSON catalogues, and
`tests/integration/pwa.test.js` asserts that coverage against the real on-disk
import graph.
