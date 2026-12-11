# Audio asset attribution

Stillness Studio plays **genuine recorded audio** for its natural-sound layer
(Layer B). It never substitutes procedurally-synthesised sound for a real
recording, and it never claims an asset is bundled, licensed, or attributable
unless that has been genuinely verified. The procedurally-generated atmosphere
layer (Layer C: drones, pads, chimes) is explicitly synthetic, is presented as
such, and is **not** listed here.

This file records attribution for every natural-sound recording that is
actually bundled with the app. An entry appears here only when its real file is
present and its exact license, creator, source URL and attribution text have
been verified. See [`sound-asset-catalogue.md`](./sound-asset-catalogue.md) for
the full slot-by-slot status (filled vs pending).

## Bundled recordings

_None yet._

No natural-sound recording has been bundled. A recording is added here only
when **all** of the following are genuinely verified:

1. the exact license (e.g. CC0 1.0, CC-BY 4.0) of that specific file;
2. the creator / rights holder;
3. the canonical source URL;
4. that the license permits redistribution and bundling inside an
   offline-capable application; and
5. the file is actually present and readable under
   `assets/audio/<environment>/`.

When those hold, the slot is filled with real metadata, `offline_available` is
set to `true` in [`data/sound-library.json`](../data/sound-library.json), and an
attribution row is added below in the form:

```
- <title> (<environment>/<style>) - by <creator>, <license>. Source: <url>.
  <attribution text as required by the license>
```

## Pending slots

Every slot in the current catalogue is **pending-acquisition**: no file is
bundled and `offline_available` is `false`. The licensing of candidate
recordings (for example on freesound.org) could not be verified to the standard
above within this build environment, so **no** metadata has been invented for
them. The app surfaces these slots in its honest `missing` state rather than
faking availability. See the catalogue for the per-slot list.

## How attribution is enforced

`npm run validate-assets` (see
[`scripts/validate-sound-library.mjs`](../scripts/validate-sound-library.mjs))
fails the build if any slot marked `offline_available: false` carries a
non-empty `license`, `creator`, `source_url`, or `attribution`. This makes it
impossible to ship fabricated attribution for an asset that is not actually
present.
