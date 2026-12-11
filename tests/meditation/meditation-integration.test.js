import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { installWebAudioMock } from '../setup/web-audio-mock.js';
import { createApp } from '../../js/app.js';
import { AudioSession } from '../../js/audio/audio-session.js';
import { Preferences } from '../../js/storage/preferences.js';
import { PresetStorage, MemoryBackend } from '../../js/storage/preset-storage.js';
import { ReflectionNotes } from '../../js/storage/reflection-notes.js';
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
  meditation: readJson('data/meditation-sessions.json'),
};

/** A shell that includes the meditation section id the view mounts into. */
const SHELL = `
  <div id="app" class="app-shell">
    <main id="views">
      <p id="boot-status"></p>
      <section class="view is-active" data-view="home"><button id="home-start">Start</button></section>
      <section class="view" data-view="soundscapes" hidden><div id="soundscape-list"></div></section>
      <section class="view" id="view-meditation" data-view="meditation" hidden></section>
      <section class="view" data-view="studio" hidden></section>
      <section class="view" data-view="library" hidden><div id="favorites-list"></div></section>
    </main>
    <div class="player" id="player" hidden></div>
    <div class="studio" id="studio-panel" hidden></div>
    <nav id="app-nav"></nav>
  </div>`;

let restore;

function memoryBackend() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

async function mountApp() {
  document.body.innerHTML = SHELL;
  return createApp({
    root: document,
    data,
    session: new AudioSession({ fadeIn: 0, fadeOut: 0 }),
    preferences: new Preferences({ backend: memoryBackend() }),
    presetStorage: new PresetStorage({ backend: new MemoryBackend() }),
    reflectionNotes: new ReflectionNotes({ backend: memoryBackend() }),
  });
}

beforeEach(() => {
  restore = installWebAudioMock();
});

afterEach(() => {
  restore();
  document.body.innerHTML = '';
});

describe('meditation wired into the app (jsdom, labelled: not device-verified)', () => {
  it('renders the meditation view into the existing Meditation nav section', async () => {
    await mountApp();
    const view = document.getElementById('view-meditation');
    // Breathing presets, session list and the safety reminder are all present.
    expect(view.querySelector('[data-role="breathing-presets"]')).not.toBeNull();
    expect(view.querySelector('[data-role="session-list"] .session-card')).not.toBeNull();
    const safety = view.querySelector('[data-role="breathing-safety"]');
    expect(safety).not.toBeNull();
    expect(safety.textContent.toLowerCase()).toMatch(/dizzy|natural|uncomfortable/);
  });

  it('starts a session through the ONE audio session without forcing binaural on', async () => {
    const app = await mountApp();
    // Pick a session that has NO binaural ref so binaural must stay off.
    const noBin = data.meditation.sessions.find((s) => !s.binaural);
    expect(noBin).toBeTruthy();

    await app.startMeditationSession(noBin.id);
    await app.whenSettled;

    // Exactly one AudioContext exists (the engine's), and it is playing.
    expect(app.session.engine.context).not.toBeNull();
    expect(app.state.getState().playback).toBe(PLAYBACK.PLAYING);
    // Binaural was NOT forced on by starting the session.
    expect(app.state.getState().layers.binaural.enabled).toBe(false);
  });

  it('enables binaural only for a session that explicitly asks for it (still optional)', async () => {
    const app = await mountApp();
    const withBin = data.meditation.sessions.find((s) => s.binaural);
    expect(withBin).toBeTruthy();
    await app.startMeditationSession(withBin.id);
    await app.whenSettled;
    expect(app.state.getState().layers.binaural.enabled).toBe(true);
    // And the user can turn it back off and still have a running session.
    app.setLayerEnabled('binaural', false);
    expect(app.state.getState().layers.binaural.enabled).toBe(false);
    expect(app.state.getState().playback).toBe(PLAYBACK.PLAYING);
  });

  it('returning to listening keeps the audio playing (no unexpected loss of state)', async () => {
    const app = await mountApp();
    const noBin = data.meditation.sessions.find((s) => !s.binaural && s.soundscape);
    await app.startMeditationSession(noBin.id);
    await app.whenSettled;
    const beforeScape = app.state.getState().activeSoundscapeId;

    // Simulate the "Return to listening" button.
    const back = document.querySelector('#view-meditation [data-role="return-listening"]');
    back.click();

    expect(app.navigation.current).toBe('soundscapes');
    // Audio session is still running and the soundscape is unchanged.
    expect(app.session.state).toBe('running');
    expect(app.state.getState().playback).toBe(PLAYBACK.PLAYING);
    expect(app.state.getState().activeSoundscapeId).toBe(beforeScape);
  });

  it('finishing a session shows the quiet completion without stopping audio', async () => {
    const app = await mountApp();
    const sess = data.meditation.sessions[0];
    app.selectMeditationSession(sess.id);
    // Render the detail so the completion element exists.
    document.querySelector(`#view-meditation [data-session="${sess.id}"] .btn`).click();
    await app.startMeditationSession(sess.id);
    await app.whenSettled;

    app.finishMeditationSession();
    const completion = document.querySelector('#view-meditation [data-role="session-completion"]');
    expect(completion.hidden).toBe(false);
    expect(completion.textContent).toBe(sess.completion);
    // Finishing a sit is not a stop: audio keeps running.
    expect(app.session.state).toBe('running');
  });

  it('saves and deletes a reflection note locally through the UI', async () => {
    const app = await mountApp();
    app.selectMeditationSession(data.meditation.sessions[0].id);

    const input = document.querySelector('#view-meditation [data-role="reflection-input"]');
    input.value = 'a calm note to myself';
    document.querySelector('#view-meditation [data-role="reflection-save"]').click();

    let rows = document.querySelectorAll('#view-meditation [data-role="reflection-list"] .reflection-note');
    expect(rows).toHaveLength(1);
    expect(app.reflectionNotes.list()).toHaveLength(1);

    // Delete it via the per-note delete control.
    rows[0].querySelector('[data-role="reflection-delete"]').click();
    rows = document.querySelectorAll('#view-meditation [data-role="reflection-list"] .reflection-note');
    expect(rows).toHaveLength(0);
    expect(app.reflectionNotes.list()).toHaveLength(0);
  });

  it('breathing presets + start drive only the visual guide, never audio', async () => {
    const app = await mountApp();
    // Apply box and start; the breathing engine should run without any audio.
    document.querySelector('#view-meditation [data-role="breathing-presets"] [data-preset="box"]').click();
    expect(app.breathing.phases).toEqual({ inhale: 4, hold: 4, exhale: 4, rest: 4 });

    const contextBefore = app.session.engine.context;
    document.querySelector('#view-meditation [data-role="breath-start"]').click();
    expect(app.breathing.isRunning).toBe(true);
    // Starting breathing did NOT create or touch an AudioContext.
    expect(app.session.engine.context).toBe(contextBefore);
    app.breathing.end();
  });
});
