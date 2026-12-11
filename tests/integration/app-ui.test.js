import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { installWebAudioMock } from '../setup/web-audio-mock.js';
import { createApp } from '../../js/app.js';
import { AudioSession } from '../../js/audio/audio-session.js';
import { Preferences } from '../../js/storage/preferences.js';
import { PresetStorage, MemoryBackend } from '../../js/storage/preset-storage.js';
import { PLAYBACK } from '../../js/state/app-state.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..');

function readJson(rel) {
  return JSON.parse(readFileSync(path.join(repoRoot, rel), 'utf8'));
}

const data = {
  library: readJson('data/sound-library.json'),
  soundscapes: readJson('data/soundscapes.json'),
  presets: readJson('data/presets.json'),
};

/** A trimmed copy of the real index.html shell (the structural ids the app needs). */
const SHELL = `
  <div id="app" class="app-shell">
    <main id="views">
      <p id="boot-status"></p>
      <section class="view is-active" data-view="home"><button id="home-start">Start</button></section>
      <section class="view" data-view="soundscapes" hidden><div id="soundscape-list"></div></section>
      <section class="view" data-view="meditation" hidden></section>
      <section class="view" data-view="studio" hidden></section>
      <section class="view" data-view="library" hidden><div id="favorites-list"></div></section>
    </main>
    <div class="player" id="player" hidden></div>
    <div class="studio" id="studio-panel" hidden></div>
    <nav id="app-nav"></nav>
  </div>`;

let restore;
let memoryPrefsBackend;

function freshPrefs() {
  const map = new Map();
  memoryPrefsBackend = {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
  return new Preferences({ backend: memoryPrefsBackend });
}

async function mountApp() {
  document.body.innerHTML = SHELL;
  return createApp({
    root: document,
    data,
    session: new AudioSession({ fadeIn: 0, fadeOut: 0 }),
    preferences: freshPrefs(),
    presetStorage: new PresetStorage({ backend: new MemoryBackend() }),
  });
}

beforeEach(() => {
  restore = installWebAudioMock();
});

afterEach(() => {
  restore();
  document.body.innerHTML = '';
});

describe('app UI wiring (jsdom, labelled: not device-verified)', () => {
  it('renders the five nav destinations and switches views', async () => {
    const app = await mountApp();
    const buttons = document.querySelectorAll('#app-nav .nav-item');
    expect(buttons).toHaveLength(5);
    app.navigation.show('soundscapes');
    const active = document.querySelector('.view.is-active');
    expect(active.dataset.view).toBe('soundscapes');
  });

  it('renders a soundscape card per catalogue entry with a favorite toggle', async () => {
    await mountApp();
    const cards = document.querySelectorAll('#soundscape-list .soundscape-card');
    expect(cards.length).toBe(data.soundscapes.soundscapes.length);
    expect(cards[0].querySelector('.favorite-toggle')).not.toBeNull();
  });

  it('home "Start listening" starts audio on a user gesture (context created only then)', async () => {
    const app = await mountApp();
    // No context before any gesture (AudioContext only on explicit gesture).
    expect(app.session.engine.context).toBeNull();
    document.getElementById('home-start').click();
    await app.whenSettled;
    expect(app.session.engine.context).not.toBeNull();
    expect(app.state.getState().playback).toBe(PLAYBACK.PLAYING);
  });

  it('play/pause button toggles playback state through the session', async () => {
    const app = await mountApp();
    document.getElementById('home-start').click();
    await app.whenSettled;
    expect(app.state.getState().playback).toBe(PLAYBACK.PLAYING);

    const playPause = document.querySelector('#player .player__controls .btn--primary');
    playPause.click();
    await app.whenSettled;
    expect(app.state.getState().playback).toBe(PLAYBACK.PAUSED);

    playPause.click();
    await app.whenSettled;
    expect(app.state.getState().playback).toBe(PLAYBACK.PLAYING);
  });

  it('master volume slider updates state and the mixer master gain', async () => {
    const app = await mountApp();
    document.getElementById('home-start').click();
    await app.whenSettled;

    const slider = document.getElementById('master-volume');
    slider.value = '40';
    slider.dispatchEvent(new Event('input', { bubbles: true }));

    expect(app.state.getState().masterVolume).toBe(40);
    // Mixer master gain reflects the 0-1 mapping.
    expect(app.session.mixer.masterGain.gain.value).toBeCloseTo(0.4, 2);
  });

  it('a layer volume slider in the studio drives the mixer layer gain independently', async () => {
    const app = await mountApp();
    document.getElementById('home-start').click();
    await app.whenSettled;

    const natureSlider = document.querySelector('#studio-panel .layer[data-layer="nature"] input[data-role="vol"]');
    natureSlider.value = '55';
    natureSlider.dispatchEvent(new Event('input', { bubbles: true }));
    expect(app.state.getState().layers.nature.volume).toBe(55);
    expect(app.session.mixer.layerGains.nature.gain.value).toBeCloseTo(0.55, 2);
  });

  it('favorite toggle persists to preferences (no audio data stored)', async () => {
    await mountApp();
    const fav = document.querySelector('#soundscape-list .favorite-toggle');
    fav.click();
    const stored = memoryPrefsBackend.getItem('stillness.favorites');
    expect(stored).toBeTruthy();
    const parsed = JSON.parse(stored);
    expect(Array.isArray(parsed)).toBe(true);
    expect(parsed.length).toBe(1);
  });

  it('expand control reveals the studio panel without affecting playback', async () => {
    const app = await mountApp();
    document.getElementById('home-start').click();
    await app.whenSettled;

    const expand = [...document.querySelectorAll('#player .btn')].find((b) => b.textContent === 'Expand');
    expand.click();
    expect(document.getElementById('studio-panel').hidden).toBe(false);
    // Still playing after expanding.
    expect(app.state.getState().playback).toBe(PLAYBACK.PLAYING);
  });
});
