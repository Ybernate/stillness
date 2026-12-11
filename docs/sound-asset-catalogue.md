# Sound asset catalogue

Slot-by-slot status of the Stillness Studio natural-sound library
([`data/sound-library.json`](../data/sound-library.json)). This is the honest
source of truth for which recordings are actually bundled versus not yet
acquired.

- A **filled** slot has a real, verified recording present under
  `assets/audio/<environment>/`, fully-verified provenance, and
  `offline_available: true`.
- A **pending** slot has no bundled file, `offline_available: false`, and
  **null/empty** `license` / `source_url` / `creator` / `attribution`. No
  metadata is invented for it.

Integrity is enforced automatically by `npm run validate-assets`
([`scripts/validate-sound-library.mjs`](../scripts/validate-sound-library.mjs)),
which rejects any fabricated provenance on an unbundled slot, any
`offline_available: true` slot whose file is missing, empty, or whose extension
does not match its declared `format`, and any filled slot whose declared
`channels` / `sample_rate` / `duration_seconds` disagree with the file's real
Ogg header.

## Summary

- Total slots: **14** (2 per category x 7 categories).
- Filled (bundled, verified): **14**.
- Pending (not acquired): **0**.

All 14 slots are filled with authentic field-recording previews acquired from
Freesound via the dev-time acquisition script (see below). Each bundled file is
the Freesound server-provided **HQ Ogg Vorbis preview** (`preview-hq-ogg`,
roughly 192 kbps stereo), not the OAuth2-gated lossless original;
`duration_seconds` / `channels` / `sample_rate` are parsed from the real
downloaded Ogg headers. Every file is stereo. License mix: **12 CC0 1.0 + 2
CC BY 4.0**. Selection was made from metadata (not by ear); see the
listening-quality and commercial-use caveats at the end of this document and in
[`ATTRIBUTION.md`](./ATTRIBUTION.md).

## Slots

All slots are **offline / bundled** (`offline_available: true`,
`status: bundled`). Durations are rounded for display; exact values live in
[`data/sound-library.json`](../data/sound-library.json).

| ID | Environment | Style | Title | File | Duration | Format | Ch / Rate | Creator | Source | License | Attribution | Offline status |
|----|-------------|-------|-------|------|----------|--------|-----------|---------|--------|---------|-------------|----------------|
| `rain-minimal` | rain | minimal | Light Rain | `assets/audio/rain/rain-minimal.ogg` | 114.3s | ogg | 2 / 48000 | newlocknew | [818347](https://freesound.org/people/newlocknew/sounds/818347/) | CC0 1.0 | public-domain dedication (CC0) | offline / bundled |
| `rain-rich` | rain | rich | Heavy Rain and Thunder | `assets/audio/rain/rain-rich.ogg` | 89.3s | ogg | 2 / 96000 | Mikes-MultiMedia | [402550](https://freesound.org/people/Mikes-MultiMedia/sounds/402550/) | CC0 1.0 | public-domain dedication (CC0) | offline / bundled |
| `ocean-minimal` | ocean | minimal | Gentle Waves | `assets/audio/ocean/ocean-minimal.ogg` | 59.7s | ogg | 2 / 44100 | nsmusic | [397358](https://freesound.org/people/nsmusic/sounds/397358/) | CC BY 4.0 | "Calm Waves" by nsmusic, CC BY 4.0 (attribution required) | offline / bundled |
| `ocean-rich` | ocean | rich | Crashing Surf | `assets/audio/ocean/ocean-rich.ogg` | 100.9s | ogg | 2 / 48000 | bassimat | [861756](https://freesound.org/people/bassimat/sounds/861756/) | CC0 1.0 | public-domain dedication (CC0) | offline / bundled |
| `forest-minimal` | forest | minimal | Quiet Forest | `assets/audio/forest/forest-minimal.ogg` | 161.3s | ogg | 2 / 48000 | nomadas | [731819](https://freesound.org/people/nomadas/sounds/731819/) | CC0 1.0 | public-domain dedication (CC0) | offline / bundled |
| `forest-rich` | forest | rich | Dawn Chorus | `assets/audio/forest/forest-rich.ogg` | 589.1s | ogg | 2 / 44100 | SamsterBirdies | [745273](https://freesound.org/people/SamsterBirdies/sounds/745273/) | CC0 1.0 | public-domain dedication (CC0) | offline / bundled |
| `water-minimal` | water | minimal | Trickling Stream | `assets/audio/water/water-minimal.ogg` | 390.5s | ogg | 2 / 44100 | turbostream | [220528](https://freesound.org/people/turbostream/sounds/220528/) | CC0 1.0 | public-domain dedication (CC0) | offline / bundled |
| `water-rich` | water | rich | Waterfall | `assets/audio/water/water-rich.ogg` | 70.4s | ogg | 2 / 44100 | klau78 | [564196](https://freesound.org/people/klau78/sounds/564196/) | CC0 1.0 | public-domain dedication (CC0) | offline / bundled |
| `wind-minimal` | wind | minimal | Soft Breeze | `assets/audio/wind/wind-minimal.ogg` | 87.9s | ogg | 2 / 44100 | DC2014 | [231418](https://freesound.org/people/DC2014/sounds/231418/) | CC BY 4.0 | "gentle breeze 2.wav" by DC2014, CC BY 4.0 (attribution required) | offline / bundled |
| `wind-rich` | wind | rich | Howling Wind | `assets/audio/wind/wind-rich.ogg` | 80.7s | ogg | 2 / 44100 | Vrymaa | [735350](https://freesound.org/people/Vrymaa/sounds/735350/) | CC0 1.0 | public-domain dedication (CC0) | offline / bundled (flagged for re-audition) |
| `night-minimal` | night | minimal | Quiet Night | `assets/audio/night/night-minimal.ogg` | 171.2s | ogg | 2 / 48000 | kyles | [450574](https://freesound.org/people/kyles/sounds/450574/) | CC0 1.0 | public-domain dedication (CC0) | offline / bundled (flagged for re-audition) |
| `night-rich` | night | rich | Summer Night | `assets/audio/night/night-rich.ogg` | 187.5s | ogg | 2 / 48000 | i_luv_soundz | [412941](https://freesound.org/people/i_luv_soundz/sounds/412941/) | CC0 1.0 | public-domain dedication (CC0) | offline / bundled |
| `fire-minimal` | fire | minimal | Soft Embers | `assets/audio/fire/fire-minimal.ogg` | 307.2s | ogg | 2 / 44100 | uniuniversal | [620007](https://freesound.org/people/uniuniversal/sounds/620007/) | CC0 1.0 | public-domain dedication (CC0) | offline / bundled |
| `fire-rich` | fire | rich | Roaring Campfire | `assets/audio/fire/fire-rich.ogg` | 267.6s | ogg | 2 / 44100 | HECKFRICKER | [729396](https://freesound.org/people/HECKFRICKER/sounds/729396/) | CC0 1.0 | public-domain dedication (CC0) | offline / bundled |

Full verbatim attribution strings (as required for the two CC-BY files) live in
[`ATTRIBUTION.md`](./ATTRIBUTION.md) and in each slot's `attribution` field.

## Re-running the acquisition (requirement 9)

Acquisition is a **development-time** step. The shipped app has zero runtime
dependency on Freesound or the API key. To add or refresh recordings:

1. Get a Freesound API token (https://freesound.org/apiv2/apply/).
2. Store it in a **git-ignored** local file. Create `.freesound-credentials` at
   the repo root with a single line:

   ```
   FREESOUND_API_KEY=<your-token>
   ```

   `.freesound-credentials`, `.env`, and the `.freesound-cache/` directory are
   already listed in [`.gitignore`](../.gitignore). Alternatively export
   `FREESOUND_API_KEY` in your shell environment; the script prefers the env var
   and falls back to the credentials file. **Never** commit the token, paste it
   into any doc, print it to logs, or put it in frontend JS.

3. Run the acquisition script:

   ```sh
   npm run acquire                      # attempt every pending slot
   npm run acquire -- --slot wind-rich  # re-acquire a single slot
   ```

   The script searches Freesound, filters to CC0 / CC-BY only, downloads the HQ
   Ogg preview into `assets/audio/<environment>/`, parses the real Ogg header,
   and writes verified metadata into `data/sound-library.json`. It caches search
   responses under the git-ignored `.freesound-cache/`.

4. Validate and test:

   ```sh
   npm run validate-assets
   npm test
   ```

   `offline_available` is set to `true` only after the local file exists and is
   a valid Ogg Vorbis stream whose header matches the declared metadata.

The API token is **dev-time only** and is never shipped, logged, or committed.

## Licensing and listening caveats (read before a public or commercial release)

- **Selection was from metadata, not by ear.** This environment cannot decode
  Ogg audio, so recordings were judged on title, tags, description, duration,
  channels, and sample rate. The automated playback test
  ([`tests/audio/nature-playback.test.js`](../tests/audio/nature-playback.test.js))
  proves each file decodes as Ogg Vorbis and is wired through the engine; it
  does not assess acoustic quality (clipping, stray voices, loop seams).
- **Two picks are lower-confidence** and flagged for re-audition before public
  or commercial release: `wind-rich` (Vrymaa, `digital` tag) and `night-minimal`
  (kyles, title mentions "people sleeping").
- **API terms are separate from content licenses.** The Freesound API token is
  for **non-commercial development use unless Freesound explicitly authorizes
  otherwise**. The per-asset CC0 / CC BY 4.0 licenses govern the content; the API
  terms govern how the files were fetched. Do not assume either permits
  commercial redistribution. This is uncertainty to resolve, not a settled fact.
  See [`ATTRIBUTION.md`](./ATTRIBUTION.md) for the full maintainer note.

## Returning a slot to pending

If a recording is ever removed:

1. Delete the file under `assets/audio/<environment>/`.
2. In [`data/sound-library.json`](../data/sound-library.json) set `license`,
   `source_url`, `creator`, and `attribution` back to `null`,
   `offline_available` to `false`, and `status` to `pending-acquisition`.
3. Remove its attribution row from [`ATTRIBUTION.md`](./ATTRIBUTION.md).
4. Run `npm run validate-assets` and `npm test`; both must pass.
