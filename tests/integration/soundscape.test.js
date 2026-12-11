import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { AppState, PLAYBACK } from '../../js/state/app-state.js';
import {
  loadSoundLibrary,
  loadSoundscapes,
  loadPresets,
  soundscapeToConfig,
  natureTrackMeta,
} from '../../js/data-loader.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..');

function readJson(rel) {
  return JSON.parse(readFileSync(path.join(repoRoot, rel), 'utf8'));
}

const libraryData = readJson('data/sound-library.json');
const soundscapeData = readJson('data/soundscapes.json');
const presetData = readJson('data/presets.json');

describe('soundscapes.json integrity', () => {
  const libIds = new Set(libraryData.sounds.map((s) => s.id));
  const presetIds = new Set(presetData.presets.map((p) => p.id));

  it('declares the full Section 6 catalogue by name', () => {
    const names = soundscapeData.soundscapes.map((s) => s.name);
    for (const expected of [
      'Forest Focus',
      'Rainy Reading',
      'Deep Work',
      'Ocean Meditation',
      'Inner Stillness',
      'Morning Forest',
      'Night Rain',
      'Sleep Sanctuary',
      'Ocean Breathing',
      'Silent Meditation',
    ]) {
      expect(names).toContain(expected);
    }
  });

  it('references ONLY valid sound-library ids (no duplicated asset defs)', () => {
    for (const s of soundscapeData.soundscapes) {
      if (s.nature && s.nature.trackId) {
        expect(libIds.has(s.nature.trackId)).toBe(true);
      }
      // Must not re-declare asset metadata like file/license on the soundscape.
      expect(s.nature && 'file' in (s.nature || {})).not.toBe(true);
      expect(s.nature && 'license' in (s.nature || {})).not.toBe(true);
    }
  });

  it('references only valid preset ids where a binaural preset is named', () => {
    for (const s of soundscapeData.soundscapes) {
      if (s.binaural && s.binaural.preset) {
        expect(presetIds.has(s.binaural.preset)).toBe(true);
      }
    }
  });

  it('never forces binaural on: a soundscape must opt in explicitly', () => {
    // At least one soundscape has no binaural at all (proving it is optional).
    const withoutBinaural = soundscapeData.soundscapes.filter((s) => !s.binaural);
    expect(withoutBinaural.length).toBeGreaterThan(0);
    // No soundscape may enable binaural without carrier+beat (an honest config).
    for (const s of soundscapeData.soundscapes) {
      if (s.binaural && s.binaural.enabled === true) {
        expect(typeof s.binaural.carrier).toBe('number');
        expect(typeof s.binaural.beat).toBe('number');
      }
    }
  });
});

describe('soundscapeToConfig honest layer mapping', () => {
  it('only enables binaural when the soundscape opts in', () => {
    const noBin = soundscapeData.soundscapes.find((s) => !s.binaural);
    const config = soundscapeToConfig(noBin, new Map());
    expect(config.layers.binaural).toBeUndefined();
  });

  it('mirrors the nature track availability from the referenced library slot', async () => {
    const library = await loadSoundLibrary({ data: libraryData });
    const forestFocus = soundscapeData.soundscapes.find((s) => s.id === 'forest-focus');
    const config = soundscapeToConfig(forestFocus, library.byId);
    const slot = library.byId.get(forestFocus.nature.trackId);
    // The layer's availability must track the real slot state (bundled vs pending),
    // never fabricate a state the catalogue does not declare.
    expect(config.layers.nature.available).toBe(slot.offline_available === true);
    // The binaural layer it opts into is still enabled and playable.
    expect(config.layers.binaural.enabled).toBe(true);
  });

  it('adapts catalogue fields to the nature-engine register() shape', () => {
    const entry = libraryData.sounds[0];
    const meta = natureTrackMeta(entry);
    // A bundled slot exposes its file url + offline flag; a pending slot has url:null.
    expect(meta).toMatchObject({
      id: entry.id,
      url: entry.offline_available ? entry.file : null,
      offlineAvailable: entry.offline_available === true,
      loop: true,
      loopStart: entry.loop_start,
      loopEnd: entry.loop_end,
    });
  });
});

describe('selecting a soundscape through AppState', () => {
  let state;
  let soundscapes;
  let presets;
  let library;

  beforeEach(async () => {
    state = new AppState();
    library = await loadSoundLibrary({ data: libraryData });
    soundscapes = await loadSoundscapes({ data: soundscapeData });
    presets = await loadPresets({ data: presetData });
  });

  it('applies the expected layer config for a soundscape', () => {
    const s = soundscapes.byId.get('rainy-reading');
    state.applySoundscape(soundscapeToConfig(s, library.byId));
    const result = state.getState();
    expect(result.activeSoundscapeId).toBe('rainy-reading');
    expect(result.layers.binaural.enabled).toBe(true);
    expect(result.carrier).toBe(250);
    expect(result.beat).toBe(10);
  });

  it('does NOT reset unrelated settings when selecting a soundscape', () => {
    // Establish some unrelated user settings first.
    state.setMasterVolume(33);
    state.setVisualization('cymatic');
    state.toggleFavorite('deep-work');
    state.setTimer({ durationSeconds: 1800 });
    state.setPlayback(PLAYBACK.PLAYING);

    const s = soundscapes.byId.get('ocean-meditation');
    state.applySoundscape(soundscapeToConfig(s, library.byId));

    const after = state.getState();
    // Soundscape applied...
    expect(after.activeSoundscapeId).toBe('ocean-meditation');
    // ...but master volume, visualization, favorites, timer, playback survive.
    expect(after.masterVolume).toBe(33);
    expect(after.visualization).toBe('cymatic');
    expect(after.favorites).toContain('deep-work');
    expect(after.timer.durationSeconds).toBe(1800);
    expect(after.playback).toBe(PLAYBACK.PLAYING);
  });

  it('a binaural-free soundscape leaves the binaural layer disabled', () => {
    const morning = soundscapes.byId.get('morning-forest');
    state.setLayerEnabled('binaural', true); // user had it on
    state.applySoundscape(soundscapeToConfig(morning, library.byId));
    // Morning Forest declares no binaural => the layer is turned off, not forced.
    expect(state.getState().layers.binaural.enabled).toBe(false);
  });
});
