# Stillness Studio user guide

A calm soundscape and meditation studio. Stereo headphones are recommended, and
please keep the volume low and comfortable.

## Before you start (safety and comfort)

The app shows a short safety note on the Home screen. In brief:

- Research on binaural beats is **mixed and limited**. Treat this as a
  relaxation and intention tool, **not a treatment**.
- Do not use while driving or operating machinery.
- If you have epilepsy, hearing problems, or a psychiatric condition, check with
  a clinician first, and stop if anything feels uncomfortable.
- During breathing or meditation, if you feel dizzy or uncomfortable, let the
  pacing go and return to natural, easy breathing.
- The output limiter protects against digital clipping only. It does **not**
  make any volume "safe", so keep the level low yourself.

## Running the app

There is no build step. Serve the project folder over HTTP and open it in a
modern browser (recent Chrome, Firefox, Edge, or Safari):

```sh
npx http-server .          # then open the printed http://localhost:... URL
# or
python3 -m http.server     # then open http://localhost:8000
```

Service workers and ES modules require an HTTP(S) origin, so opening
`index.html` directly from the file system will not work.

## Installing as an app (PWA)

After the first online visit, you can install Stillness Studio to your home
screen or desktop:

- **Android / Chromium:** use the browser's "Install app" / "Add to Home
  screen" prompt or menu item.
- **iOS / iPadOS Safari:** tap **Share → Add to Home Screen**. (iOS has no
  automatic install prompt; this is expected.)

Installing gives a standalone, full-screen launch. The first visit always needs
a network so the app shell can be cached; after that the shell opens offline.

## Downloading audio for offline use

Natural-sound recordings are downloaded per track from the **Library &
downloads** view:

1. Open **Library & downloads**.
2. Each sound shows its status. A sound you have never downloaded shows as
   online/unavailable; a downloaded, verified sound shows as **offline**.
3. Choose a sound and start its download. The bytes are stored on your device
   and then **read back to verify** before the sound is marked available
   offline. A download that cannot be verified is reported as **failed** (you
   can retry), never as a false success.
4. If your device runs low on storage, the download fails with a clear "not
   enough storage" message rather than crashing.

**Honest availability.** Most library slots currently ship with **no bundled
recording** because their licenses could not be verified, so they appear as "Not
yet available" and cannot be downloaded. This is expected. The binaural and
atmosphere layers are generated on your device and never need a download. See
[`sound-asset-catalogue.md`](./sound-asset-catalogue.md).

## Offline playback

Once the app shell is cached and a recording is downloaded and verified:

- The app opens and runs with no network.
- Downloaded recordings play from your device.
- A recording that was never downloaded (or whose storage was later cleared by
  the browser) is reported honestly as unavailable offline rather than silently
  failing.

Downloaded audio is kept in a separate storage area from the app itself, so
updating the app never deletes your downloads.

## Soundscapes

A soundscape is a ready-made scene combining up to three optional layers: a
natural-sound layer, an optional binaural-beat layer, and an optional
procedural atmosphere (drone, pad, chime, or singing-bowl-style texture).

- Open **Soundscapes** and tap one to start it immediately.
- Scenes that use a not-yet-bundled nature recording still work: the binaural
  and atmosphere layers play, and the unavailable nature layer is shown
  honestly.
- Some scenes have **no binaural layer at all** (for example *Morning Forest*
  and *Ocean Breathing*); binaural is always optional.
- Tap the star on a soundscape to add it to your **Favorites**.

## Customizing the studio

Open the player, then expand the **Studio** panel to shape the mix:

- **Layer volumes.** Independent volume for the nature, binaural, and atmosphere
  layers. Muting one never affects the others.
- **Binaural carrier and beat.** The carrier is clamped to 100-700 Hz and the
  beat to 0.5-40 Hz; changes glide smoothly without clicks.
- **Presets.** Band presets (delta/theta/alpha/beta/gamma) are labelled by
  brainwave band with approximate ranges and honest "evidence is mixed"
  framing. Symbolic ("solfeggio"-style) presets are ritual cues only; the app
  states plainly there is no scientific evidence a specific frequency produces
  love, gratitude, or healing.
- **Timer and fades.** Set a session length, optionally as a sleep timer, with
  gentle fade-in/fade-out so audio never starts or stops abruptly.
- **Visualization.** Choose none, atmosphere (calm gradients), cymatic (a
  Chladni-style pattern), nature, or audio-reactive. Visuals are decorative and
  illustrative only, never a picture of brain activity. Animations are slow,
  never flash at the beat rate, and respect your system's reduced-motion
  setting.
- **Save your mix.** Save the current layers, carrier/beat, volume, and
  visualization as your own custom preset.

Selecting a soundscape applies only that scene's layers; it never resets your
master volume, timer, visualization, or favorites.

## Breathing sessions

Open **Meditation** for a slow breathing guide:

- Choose a pattern: *Gentle* (4 in / 6 out), *Box* (4/4/4/4), or
  *Extended exhale* (4 in / 6 out). Holds and rests are optional and never
  forced.
- Start, pause, resume, or end at any time. The guide shows the current phase;
  changes you make take effect from the next breath, never mid-breath.
- An optional, gentle per-phase sound cue is off by default; you can turn it on.
- Your soundscape keeps playing throughout, and binaural stays optional.

## Intentional meditation

Also under **Meditation**, intentional sessions are short self-guided sits built
around an intention, grouped by theme (Gratitude, Self-compassion, Clarity,
Emotional grounding, Letting go, Mindful presence, Personal reflection):

- Pick a session. Each has a suggested duration you can change, a calm intro and
  intention, optional reflective prompts, and a quiet closing line.
- A session may suggest a soundscape and, optionally, a binaural preset. If you
  already have audio playing, it is kept. **Binaural is never forced**: every
  session is completable with it switched off.
- Start, pause, resume, or finish when you are ready. Finishing a sit does not
  stop your audio.
- **Reflection notes** are optional and stored only on your device. You can add
  a note to a session and delete it later. Nothing is uploaded.

## Managing downloads

In **Library & downloads** you can see each downloaded sound's status and a
usage read-out, remove a download to free space, and retry a failed download.

A note on persistence: browsers may clear site storage after long periods of
non-use, and mobile browsers may suspend background audio. Downloads are
therefore not guaranteed permanent. On startup the app re-verifies remembered
downloads and falls back gracefully when the stored bytes are gone. See
[`pwa-platform-limitations.md`](./pwa-platform-limitations.md) for the details.
