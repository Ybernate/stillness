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
which rejects any fabricated provenance on an unbundled slot and any
`offline_available: true` slot whose file is missing, empty, or whose extension
does not match its declared `format`.

## Summary

- Total slots: **14** (2 per category x 7 categories).
- Filled (bundled, verified): **0**.
- Pending (not acquired): **14**.

The licensing of candidate recordings could not be verified to the project's
required standard (exact per-file license + creator + source URL + confirmed
redistribution/bundling permission) within this build environment, so no
recording has been bundled. This is the honest expected outcome, not a defect:
the library **system** (schema, validation, storage state model, graceful
missing-asset handling) is complete and every slot is ready to be filled the
moment a genuinely-licensed recording is verified.

## Slots

| ID | Environment | Style | Title | File | Duration | Format | Creator | Source | License | Attribution | Offline status |
|----|-------------|-------|-------|------|----------|--------|---------|--------|---------|-------------|----------------|
| `rain-minimal` | rain | minimal | Light Rain | `assets/audio/rain/rain-minimal.ogg` | - | ogg | - | - | - | - | pending - not acquired (license could not be verified in this environment) |
| `rain-rich` | rain | rich | Heavy Rain and Thunder | `assets/audio/rain/rain-rich.ogg` | - | ogg | - | - | - | - | pending - not acquired (license could not be verified in this environment) |
| `ocean-minimal` | ocean | minimal | Gentle Waves | `assets/audio/ocean/ocean-minimal.ogg` | - | ogg | - | - | - | - | pending - not acquired (license could not be verified in this environment) |
| `ocean-rich` | ocean | rich | Crashing Surf | `assets/audio/ocean/ocean-rich.ogg` | - | ogg | - | - | - | - | pending - not acquired (license could not be verified in this environment) |
| `forest-minimal` | forest | minimal | Quiet Forest | `assets/audio/forest/forest-minimal.ogg` | - | ogg | - | - | - | - | pending - not acquired (license could not be verified in this environment) |
| `forest-rich` | forest | rich | Dawn Chorus | `assets/audio/forest/forest-rich.ogg` | - | ogg | - | - | - | - | pending - not acquired (license could not be verified in this environment) |
| `water-minimal` | water | minimal | Trickling Stream | `assets/audio/water/water-minimal.ogg` | - | ogg | - | - | - | - | pending - not acquired (license could not be verified in this environment) |
| `water-rich` | water | rich | Waterfall | `assets/audio/water/water-rich.ogg` | - | ogg | - | - | - | - | pending - not acquired (license could not be verified in this environment) |
| `wind-minimal` | wind | minimal | Soft Breeze | `assets/audio/wind/wind-minimal.ogg` | - | ogg | - | - | - | - | pending - not acquired (license could not be verified in this environment) |
| `wind-rich` | wind | rich | Howling Wind | `assets/audio/wind/wind-rich.ogg` | - | ogg | - | - | - | - | pending - not acquired (license could not be verified in this environment) |
| `night-minimal` | night | minimal | Quiet Night | `assets/audio/night/night-minimal.ogg` | - | ogg | - | - | - | - | pending - not acquired (license could not be verified in this environment) |
| `night-rich` | night | rich | Summer Night | `assets/audio/night/night-rich.ogg` | - | ogg | - | - | - | - | pending - not acquired (license could not be verified in this environment) |
| `fire-minimal` | fire | minimal | Soft Embers | `assets/audio/fire/fire-minimal.ogg` | - | ogg | - | - | - | - | pending - not acquired (license could not be verified in this environment) |
| `fire-rich` | fire | rich | Roaring Campfire | `assets/audio/fire/fire-rich.ogg` | - | ogg | - | - | - | - | pending - not acquired (license could not be verified in this environment) |

## Filling a pending slot

When a recording is genuinely licensed:

1. Place the real file at the `file` path (e.g. `assets/audio/rain/rain-minimal.ogg`).
2. In [`data/sound-library.json`](../data/sound-library.json) set the real
   `duration_seconds`, `channels`, `sample_rate`, and valid `loop_start` /
   `loop_end` within the duration.
3. Fill `license`, `source_url`, `creator`, and `attribution` with the verified
   real values, and set `offline_available: true`.
4. Add an attribution row to [`ATTRIBUTION.md`](./ATTRIBUTION.md).
5. Run `npm run validate-assets` and `npm test`; both must pass.
