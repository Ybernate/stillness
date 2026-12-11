# Phase 0 Repository Audit — Stillness Studio

This is the Section 17.2 repository audit for the rebuild of the original
"Binaural Beats Studio" prototype into **Stillness Studio**. It is grounded in
the recovered original source, preserved verbatim at
[`docs/original-prototype.html`](./original-prototype.html), which was extracted
from `README.md` (`# old_code` section). The README content is left untouched.

All claims below were read off the recovered source; nothing is invented.

---

## 1. Original architecture

The original is a **single-file, vanilla HTML document**. There is no build
step, no framework, no modules, and no external dependencies. Everything lives
in one file:

- One `<style>` block (inline CSS, CSS custom properties, light/dark via
  `prefers-color-scheme` and a `data-theme` override, `env(safe-area-inset-*)`
  padding for mobile notches).
- One `<main>` markup block (presets, sliders, play control, timer, three
  canvases, a math explainer, a brainwave-band table, and a "Please read"
  safety/evidence disclaimer).
- One inline `<script>` holding all behaviour.

### Audio signal graph

Audio uses the Web Audio API, created lazily in `start()`:

```
oL (OscillatorNode, freq = carrier)        -> pl (StereoPannerNode, pan = -1) ┐
oR (OscillatorNode, freq = carrier + beat) -> pr (StereoPannerNode, pan = +1) ┤
                                                                               ├─> g (GainNode) -> ctx.destination
```

Concretely from the source:

- `oL.frequency.value = S.car` (left ear = carrier).
- `oR.frequency.value = S.car + S.beat` (right ear = carrier + beat frequency).
- `pl.pan.value = -1`, `pr.pan.value = 1` (hard-panned left / right).
- Both panners feed a single shared `GainNode` `g`, which connects to
  `ctx.destination`.
- `g.gain.value` starts at `0` and is ramped with
  `g.gain.setTargetAtTime(S.vol/100, ctx.currentTime, .8)` on start (fade in).
- `ctx` is `new (window.AudioContext || window.webkitAudioContext)()`.

### State and update flow

- Global state object `S = {beat, car, vol}` with defaults `beat:10, car:250,
  vol:15`; `cur` tracks the selected preset index (`-1` = custom).
- `sync()` recomputes all labels, the info card, the caption, the math block,
  repaints the Chladni canvas, and — if audio is live — retargets the live
  oscillators and gain with `setTargetAtTime(..., 0.1)`.
- Slider `oninput` handlers update `S` and call `sync()`; changing beat or
  carrier sets `cur = -1` (custom), volume does not.

---

## 2. Functional features (as built)

| Feature | Detail from source |
| --- | --- |
| Beat control | `<input id="beat">` range **0.5–40 Hz**, step 0.5, default 10. |
| Carrier control | `<input id="car">` range **100–700 Hz**, step 1, default 250. |
| Volume control | `<input id="vol">` range **0–40**, step 1, default 15; mapped to gain as `S.vol/100` (so 0–0.40 linear gain). |
| Play / Stop | `#play` toggles `start()` / `stop()`. |
| Timer | `<select id="tm">` with options **never / 10 / 20 / 30 / 60 min**. On start, `endAt = Date.now() + m*60000`. A `setInterval` (500 ms) computes remaining seconds, renders `M:SS left`, and calls `stop()` when it reaches 0. |
| Fades | Fade in on start: `setTargetAtTime(vol, t, .8)`. Fade out on stop: `setTargetAtTime(0, t, .25)` then `setTimeout(stop oscillators + ctx.close(), 1500)`. Live edits ramp with time constant `.1`. |
| Band presets (5) | Deep sleep (beat 2 / carrier 200), Meditation (6/200), Reading-relax (10/250), Focus-study (15/300), Gamma 40 (40/400). Each carries the **BAND** disclaimer: "Evidence for effects is mixed; try it and judge for yourself." |
| Symbolic presets (5) | Love (10/528), Gratitude (8/432), Compassion (6/639), Abundance (12/417), Inner peace (5/396). Each carries the **SYM** disclaimer stating there is no scientific evidence a specific frequency produces love/gratitude/abundance, and that carriers are borrowed from popular "solfeggio" labels — a ritual cue only. |
| Brainwave band helper | `band(b)` classifies the beat into Delta/Theta/Alpha/Beta/Gamma with approximate ranges; a static table repeats this with the explicit caveat that edges vary by source. |
| Math explainer | Renders f₁, f₂, beat frequency, period, the sum-to-product identity `sin A + sin B = 2·sin((A+B)/2)·cos((A−B)/2)`, the ratio f₂/f₁, and an **important caveat** that with headphones the two tones never mix in air (the identity is the monaural envelope), with a pointer to auditory-neuroscience sources. |
| Visual 1 — waveform (`#c1`, 600×240) | `wave(t)`: draws left-ear sine, right-ear sine, and combined `(L+R)/2` with its `cos(π·f_beat·t)` envelope (dashed) plus a moving marker and a playhead line. Carrier cycles are compressed for display via `K()` = `clamp(round(30/beat), 2, 14)`. |
| Visual 2 — Lissajous (`#c2`, 320×320) | `liss(t)`: left plotted against right as a Lissajous figure with a slow phase drift; frequencies compressed for display. |
| Visual 3 — Chladni (`#c3`, 200×200) | `chl()`: a Chladni-style nodal pattern via `cos(nπX)cos(mπY) − cos(mπX)cos(nπY)` written to an `ImageData`; complexity grows with beat (`n = round(beat/3)+1`). Caption is explicit that it is **illustrative only** and a binaural beat is not a physical vibration. |
| Reduced motion | `matchMedia('(prefers-reduced-motion:reduce)')` → `still`. When true, visuals render one static frame at `t = 1500` and the `requestAnimationFrame` loop is **not** rescheduled. Disclaimer also states animations never flash at the real beat rate. |
| Accessibility | `role="img"` + `aria-label` on each canvas; `aria-pressed` on preset chips; visible `:focus-visible` outline. |
| Safety disclaimer | "Please read" card: evidence is mixed/limited; treat as relaxation/intention tool not treatment; don't use while driving/operating machinery; epilepsy/seizure/hearing/psychiatric cautions; stop if uncomfortable. |

---

## 3. Reproducible defects and gaps

1. **No guaranteed L/R channel isolation (primary defect).** Two
   `StereoPannerNode`s hard-panned to −1 / +1 feeding a shared `GainNode` is a
   *panning* approach, not a *routing* approach. `StereoPannerNode` uses an
   equal-power pan law; summing both panners into one mono-to-stereo-ish gain
   node does not guarantee that the left oscillator reaches **only** the left
   output channel and the right oscillator **only** the right across all
   browsers/implementations. For binaural beats the per-ear separation is the
   whole point, so any crosstalk undermines the effect. **Recommendation:** route
   each oscillator into a dedicated input of a `ChannelMergerNode`
   (`oL -> merger input 0`, `oR -> merger input 1`) for deterministic,
   browser-independent channel isolation, and add an automated
   channel-isolation test (this is why the Phase-0 mock records the graph).
2. **All sound is synthetic.** Only oscillator tones exist; there are **no
   natural recordings** (rain/ocean/forest/etc.). The rebuild adds a real,
   honestly-licensed natural-sound library with graceful missing-asset handling.
3. **No PWA.** No `manifest.json`, no service worker, no offline support, no
   installability, no icons.
4. **No modularity.** All logic is one inline script in one HTML file — hard to
   test, reuse, or evolve.
5. **No tests.** No test runner, no mocks, no CI-able verification of the audio
   graph or the math.
6. **No breathing / meditation layer.** There is no breathing guide, no session
   structure, no intentional-meditation flow — only tone generation.
7. **Combined-waveform can mislead.** `#c1` shows `(L+R)/2` with a beat
   envelope. That envelope is the *monaural* (in-air) sum; with headphones the
   ears never physically mix, so the combined trace can imply a per-ear signal
   that does not exist. The source already hedges this in the math caveat; the
   rebuild should keep per-ear traces visually primary and label the combined
   trace clearly as the monaural illustration.
8. **No persistence.** Slider/preset state is not saved; a reload resets to
   defaults.

---

## 4. Performance concerns

- Three canvases repaint every animation frame via a single `requestAnimationFrame`
  loop. `chl()` writes a full `N×N` (`200×200 = 40,000` px) `ImageData` with a
  per-pixel `cos`×4 computation; it is only called from `sync()` (not every
  frame), which is the right call, but it is still a heavy synchronous op on
  slider drag. `wave()` and `liss()` run every frame and iterate 600 / 1600
  points respectively.
- The reduced-motion path correctly short-circuits the rAF loop to one static
  frame, which is good for battery and vestibular safety.
- On mobile the per-frame full-canvas clears + strokes are the main cost; the
  rebuild should throttle/pause visuals when the tab is hidden or audio is
  stopped, and keep visuals strictly read-only with respect to audio.
- `ctx.close()` is deferred 1500 ms after stop to let the fade-out complete,
  which is correct, but overlapping start/stop toggles could leak contexts; the
  rebuild should guard against rapid re-entry.

---

## 5. Reusable components (carry forward, with honesty preserved)

- **Binaural math.** `L = carrier`, `R = carrier + beat`; beat = `|f₂ − f₁|`;
  sum-to-product envelope. Reuse as the engine's source of truth.
- **Fade approach.** `gain.setTargetAtTime` for fade-in (τ≈0.8), fade-out
  (τ≈0.25), and live parameter ramps (τ≈0.1). Reuse for click-free transitions.
- **Timer.** `setInterval` countdown with `M:SS` formatting and auto-stop.
- **Reduced-motion handling.** `prefers-reduced-motion` short-circuit of the
  render loop. Reuse across all four future visual systems.
- **Honest framing.** The BAND / SYM disclaimers, the "Please read" safety card,
  the approximate-band caveats, and the "illustrative only" Chladni note are a
  core product value. **Preserve all of them verbatim in spirit**; do not
  strengthen any scientific claim.
- **Symbolic-preset honesty.** The explicit statement that solfeggio carriers
  are labels/choices, not evidence-based, must survive the rebuild.
- **Accessibility scaffolding.** `aria-pressed`, `role="img"` + `aria-label`,
  `:focus-visible` outlines.

---

## 6. Recommended modular architecture (Section 3 target)

```
index.html            app shell
manifest.json         PWA manifest            (later phase)
service-worker.js     offline cache           (later phase)
css/                  base / layout / components / player / visualizations / responsive
js/
  app.js              entry: wires modules together
  state/              app state store + actions
  audio/              Web Audio engine: layers (binaural, nature, atmosphere) -> central mixer
  meditation/         breathing + intentional-session logic
  visuals/            waveform / Lissajous / Chladni / (new) + reduced-motion driver
  storage/            persistence + offline download management (no large audio in localStorage)
  ui/                 DOM wiring, controls, disclaimers
data/
  sound-library.json  per-asset metadata (license/creator/source_url/attribution/offline_available)
  soundscapes.json    layered scene definitions
  presets.json        band + symbolic presets (with disclaimers)
  meditation-sessions.json
assets/
  audio/{rain,ocean,forest,water,wind,night,fire}/   real licensed recordings OR honest missing state
  images/
  icons/
tests/
  audio/ meditation/ storage/ visuals/ integration/
  setup/web-audio-mock.js   hand-written AudioContext/AudioNode mock (records graph)
scripts/
  validate-sound-library.mjs   asset/metadata integrity vs. real files
```

Key engine principle: three independent audio **layers** (A binaural tones, B
natural recordings, C procedural atmosphere) each with their own gain, summed
through a **central mixer** node, with binaural isolation guaranteed by a
`ChannelMergerNode`. Visuals read audio state but never drive audio.

---

## 7. Implementation sequence

The rebuild follows the `FEAT-001 … FEAT-008` ordering recorded in
`.agents/tasks/task-stillness-studio/`:

- **FEAT-001 (this phase):** recover the prototype, write this audit, create the
  modular skeleton, stand up Vitest + jsdom with a hand-written Web Audio mock
  and a green smoke test.
- **FEAT-002 onward:** the modular audio engine (binaural via `ChannelMergerNode`
  + channel-isolation test), the mixer and layers, the natural-sound library
  with honest licensing, visuals, breathing/meditation, PWA offline download
  management, and meaningful automated tests — in that dependency order.

---

## 8. Environment constraints (must be honored throughout)

- **No fabricated audio assets or licenses.** Real natural-sound recordings must
  not be invented, and per-asset license fields (creator, license, source_url,
  attribution) must be genuinely verified before any asset is marked
  `offline_available: true`. Procedurally synthesizing rain/ocean/etc. and
  presenting it as a real recording is forbidden. Unverifiable assets stay in
  the graceful missing-asset state with `offline_available: false` and **no**
  invented metadata. (Atmosphere / Layer C drones and pads may be procedural
  because they are explicitly allowed to be and are not presented as recordings.)
- **No real-device testing.** iOS Safari / Android Chrome behaviour can only be
  reasoned about and coded defensively. All automated tests run in jsdom and are
  labelled as such; they are **never** reported as device-verified.
- **No fabricated results.** Test output, performance numbers, and scientific
  claims are reported only as actually measured or cited.
