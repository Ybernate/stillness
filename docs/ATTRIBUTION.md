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

## What is actually bundled

All 14 library slots are filled. Each bundled file is the **Freesound
server-provided HQ Ogg Vorbis preview** (`preview-hq-ogg`, roughly 192 kbps
stereo), fetched from the public Freesound CDN. It is **not** the original
lossless master: the original-quality download endpoint is OAuth2-gated and
could not be used with the dev-time API token. What this means in practice:

- The bundled audio is lossy (~192 kbps) rather than the uploader's original
  file. For an ambient meditation backdrop this is appropriate, but it is not a
  mastering-grade source.
- `duration_seconds`, `channels`, and `sample_rate` in
  [`data/sound-library.json`](../data/sound-library.json) are parsed from the
  real downloaded Ogg headers, so they describe the bundled preview, not a
  hypothetical original.

### Listening-quality caveat

Selection was made from Freesound metadata (title, tags, description, duration,
channels, sample rate), **not** from listening by ear: the test environment
cannot decode Ogg audio (the jsdom Web Audio mock returns a stub buffer). The
automated playback test proves each file is a decodable Ogg Vorbis stream and is
wired correctly through the engine; it does **not** judge acoustic quality. Two
picks are lower-confidence from metadata alone and are **flagged for
re-audition before any public or commercial release**:

- `wind-rich` (Vrymaa, id 735350) carries a `digital` tag, so it may be partly
  processed rather than a pure field recording.
- `night-minimal` (kyles, id 450574) has a title mentioning "crackling fire" and
  "people sleeping"; sleeping implies quiet, but this should be confirmed by ear.

## Bundled recordings

Form: `- <title> (<environment>/<style>) - by <creator>, <license>. Source: <url>. <attribution text as required>`

- "RAIN_Late Spring.Residential Area.Lawn.Under The Shade Of Trees.Drops On Vegetation 1_EM" (rain/minimal) - by newlocknew, CC0 1.0. Source: https://freesound.org/people/newlocknew/sounds/818347/. Dedicated to the public domain under CC0 1.0 (http://creativecommons.org/publicdomain/zero/1.0/).
- "06_light_rain_with_heavy_thunder.wav" (rain/rich) - by Mikes-MultiMedia, CC0 1.0. Source: https://freesound.org/people/Mikes-MultiMedia/sounds/402550/. Dedicated to the public domain under CC0 1.0 (http://creativecommons.org/publicdomain/zero/1.0/).
- "Calm Waves" (ocean/minimal) - by nsmusic, CC BY 4.0. Source: https://freesound.org/people/nsmusic/sounds/397358/. "Calm Waves" by nsmusic (https://freesound.org/people/nsmusic/sounds/397358/) is licensed under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/).
- "Sea Waves Heavily Crashing on the Shoreline - Ionian Sea at Early Morning" (ocean/rich) - by bassimat, CC0 1.0. Source: https://freesound.org/people/bassimat/sounds/861756/. Dedicated to the public domain under CC0 1.0 (http://creativecommons.org/publicdomain/zero/1.0/).
- "Field atmosphere in Gizeux, Loire Valley, French countryside" (forest/minimal) - by nomadas, CC0 1.0. Source: https://freesound.org/people/nomadas/sounds/731819/. Dedicated to the public domain under CC0 1.0 (http://creativecommons.org/publicdomain/zero/1.0/).
- "Bird ambience. Coniferous forest dawn chorus." (forest/rich) - by SamsterBirdies, CC0 1.0. Source: https://freesound.org/people/SamsterBirdies/sounds/745273/. Dedicated to the public domain under CC0 1.0 (http://creativecommons.org/publicdomain/zero/1.0/).
- "Stream Wyre forest 8.1.14.flac" (water/minimal) - by turbostream, CC0 1.0. Source: https://freesound.org/people/turbostream/sounds/220528/. Dedicated to the public domain under CC0 1.0 (http://creativecommons.org/publicdomain/zero/1.0/).
- "Waterfall/Cascade sounds" (water/rich) - by klau78, CC0 1.0. Source: https://freesound.org/people/klau78/sounds/564196/. Dedicated to the public domain under CC0 1.0 (http://creativecommons.org/publicdomain/zero/1.0/).
- "gentle breeze 2.wav" (wind/minimal) - by DC2014, CC BY 4.0. Source: https://freesound.org/people/DC2014/sounds/231418/. "gentle breeze 2.wav" by DC2014 (https://freesound.org/people/DC2014/sounds/231418/) is licensed under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/).
- "Wind - Hurricane Typhoon Storm" (wind/rich) - by Vrymaa, CC0 1.0. Source: https://freesound.org/people/Vrymaa/sounds/735350/. Dedicated to the public domain under CC0 1.0 (http://creativecommons.org/publicdomain/zero/1.0/). _(Lower-confidence pick: carries a `digital` tag; re-audition before public/commercial release.)_
- "campsite quiet hut night crickets with crackling fire and people sleeping.flac" (night/minimal) - by kyles, CC0 1.0. Source: https://freesound.org/people/kyles/sounds/450574/. Dedicated to the public domain under CC0 1.0 (http://creativecommons.org/publicdomain/zero/1.0/). _(Lower-confidence pick: title mentions "people sleeping"; re-audition before public/commercial release.)_
- "Lake at night 2.aif" (night/rich) - by i_luv_soundz, CC0 1.0. Source: https://freesound.org/people/i_luv_soundz/sounds/412941/. Dedicated to the public domain under CC0 1.0 (http://creativecommons.org/publicdomain/zero/1.0/).
- "Wood_Firestove.wav" (fire/minimal) - by uniuniversal, CC0 1.0. Source: https://freesound.org/people/uniuniversal/sounds/620007/. Dedicated to the public domain under CC0 1.0 (http://creativecommons.org/publicdomain/zero/1.0/).
- "Campfire 02" (fire/rich) - by HECKFRICKER, CC0 1.0. Source: https://freesound.org/people/HECKFRICKER/sounds/729396/. Dedicated to the public domain under CC0 1.0 (http://creativecommons.org/publicdomain/zero/1.0/).

License mix: **12 CC0 1.0 + 2 CC BY 4.0** (ocean/minimal by nsmusic and
wind/minimal by DC2014). The two CC-BY files carry the exact attribution text
above, stored verbatim in `data/sound-library.json`. No CC-BY-NC, sampling+, or
unclear-license recording is bundled.

## Pending slots

_None._ Every slot in the current catalogue is filled and bundled. If a slot is
ever returned to `pending-acquisition`, its `license`, `creator`, `source_url`,
and `attribution` must be set back to null and the attribution row removed; the
validator enforces that an unbundled slot carries no provenance.

## Licensing caveat for maintainers (read before shipping commercially)

Two distinct licenses apply and they are **not** the same thing:

1. **Per-asset content license.** CC0 1.0 (public domain dedication) or CC BY
   4.0 as listed per file above. CC0 permits redistribution and bundling with no
   conditions; CC BY 4.0 permits the same **provided** the attribution above is
   preserved.
2. **Freesound API-access terms.** The API token used to acquire these previews
   is for **non-commercial development use unless Freesound explicitly
   authorizes otherwise**. These API terms are **separate** from the per-asset
   content licenses.

Do **not** assume that API access, or any per-asset license, permits commercial
redistribution of the app with these files bundled. The content licenses above
are what they are, but the API-access question is uncertain and is **flagged,
not resolved**: confirm Freesound's current API terms (and re-confirm each
file's license on its source page) before any commercial release. Also
re-audition the two lower-confidence picks noted above before public release.

## How attribution is enforced

`npm run validate-assets` (see
[`scripts/validate-sound-library.mjs`](../scripts/validate-sound-library.mjs))
fails the build if any slot marked `offline_available: false` carries a
non-empty `license`, `creator`, `source_url`, or `attribution`, and conversely
if any slot marked `offline_available: true` is **missing** any of those fields.
It also parses each bundled file's real Ogg header and rejects a slot whose
declared `channels`, `sample_rate`, or `duration_seconds` contradicts the file.
This makes it impossible to ship fabricated attribution for an asset that is not
actually present, or to mislabel one that is.
