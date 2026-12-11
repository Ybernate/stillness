/**
 * data-loader.js - load + adapt the JSON catalogues (sound library, soundscapes,
 * presets) into the shapes the audio engines and the app-state store expect.
 *
 * Field-mapping note (important): the sound-library catalogue
 * (data/sound-library.json) uses snake_case keys `file`, `offline_available`,
 * `loop_start`, `loop_end`, while NatureEngine.register() expects
 * `url`, `offlineAvailable`, `loop`, `loopStart`, `loopEnd`, `volume`.
 * `natureTrackMeta()` is the single adapter that bridges the two so the mapping
 * lives in exactly one place.
 *
 * All loaders accept an injectable `fetchJson` so tests can run without a
 * network and the browser path stays a thin default over `fetch`.
 */

async function defaultFetchJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to load ${url}: ${res.status}`);
  return res.json();
}

/**
 * Adapt one sound-library catalogue entry to NatureEngine.register() meta.
 * A pending/offline-unavailable slot keeps url null + offlineAvailable false so
 * the engine registers it as `missing` (never faking playback).
 * @param {object} entry a slot from sound-library.json `sounds`
 */
export function natureTrackMeta(entry) {
  if (!entry || !entry.id) throw new Error('natureTrackMeta needs an entry with an id');
  const available = entry.offline_available === true;
  return {
    id: entry.id,
    url: available ? entry.file : null,
    offlineAvailable: available,
    loop: true,
    loopStart: typeof entry.loop_start === 'number' ? entry.loop_start : 0,
    loopEnd: typeof entry.loop_end === 'number' ? entry.loop_end : 0,
    volume: 70,
  };
}

/** Load the sound library and index it by id. */
export async function loadSoundLibrary(options = {}) {
  const fetchJson = options.fetchJson || defaultFetchJson;
  const path = options.path || 'data/sound-library.json';
  const data = options.data || (await fetchJson(path));
  const byId = new Map();
  for (const entry of data.sounds || []) byId.set(entry.id, entry);
  return { raw: data, sounds: data.sounds || [], byId };
}

/** Load the soundscape catalogue. */
export async function loadSoundscapes(options = {}) {
  const fetchJson = options.fetchJson || defaultFetchJson;
  const path = options.path || 'data/soundscapes.json';
  const data = options.data || (await fetchJson(path));
  const list = data.soundscapes || [];
  const byId = new Map();
  for (const s of list) byId.set(s.id, s);
  return { raw: data, soundscapes: list, byId };
}

/** Load the frequency presets. */
export async function loadPresets(options = {}) {
  const fetchJson = options.fetchJson || defaultFetchJson;
  const path = options.path || 'data/presets.json';
  const data = options.data || (await fetchJson(path));
  const byId = new Map();
  for (const p of data.presets || []) byId.set(p.id, p);
  return { raw: data, presets: data.presets || [], bands: data.bands || [], disclaimers: data.disclaimers || {}, byId };
}

/**
 * Normalize a soundscape catalogue entry into the config shape AppState's
 * applySoundscape() consumes. Binaural stays OPTIONAL: it is only included when
 * the soundscape declares `binaural.enabled === true`.
 * @param {object} soundscape an entry from soundscapes.json
 * @param {Map}    [library]  id -> sound-library entry (to resolve availability)
 */
export function soundscapeToConfig(soundscape, library) {
  if (!soundscape || !soundscape.id) throw new Error('soundscapeToConfig needs a soundscape with an id');
  const config = { id: soundscape.id, layers: {} };

  if (soundscape.nature && soundscape.nature.trackId) {
    const libEntry = library && library.get ? library.get(soundscape.nature.trackId) : undefined;
    const available = Boolean(libEntry && libEntry.offline_available === true);
    config.layers.nature = {
      trackId: soundscape.nature.trackId,
      // Honest missing-asset handling: a pending track is never auto-enabled
      // (it cannot play), but the UI still shows the slot + its status.
      enabled: soundscape.nature.enabled !== false && available,
      available,
      volume: soundscape.nature.volume,
    };
  }

  if (soundscape.binaural && soundscape.binaural.enabled === true) {
    config.layers.binaural = {
      enabled: true,
      carrier: soundscape.binaural.carrier,
      beat: soundscape.binaural.beat,
      preset: soundscape.binaural.preset ?? null,
      volume: soundscape.binaural.volume,
    };
  }

  if (soundscape.atmosphere && soundscape.atmosphere.texture) {
    config.layers.atmosphere = {
      enabled: soundscape.atmosphere.enabled !== false,
      texture: soundscape.atmosphere.texture,
      volume: soundscape.atmosphere.volume,
    };
  }

  return config;
}

export { defaultFetchJson };
