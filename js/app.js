/**
 * Stillness Studio - application entry point and wiring.
 *
 * Responsibilities:
 *   - Build the app-state store, load the JSON catalogues, restore saved
 *     preferences (favorites, visualization, master volume) and custom mixes.
 *   - Mount the UI (navigation, soundscapes catalogue, minimal player, expanded
 *     studio) and keep it in sync with state via a single subscription.
 *   - Own the AudioSession and translate user gestures into audio actions. The
 *     AudioContext is created ONLY on an explicit user gesture (the first
 *     start), never at load. Visuals/UI read state; they never start audio on
 *     their own.
 *
 * Selecting a soundscape applies only its layer config and never resets
 * unrelated settings (master volume, timer, visualization, favorites).
 */

import { AppState, PLAYBACK } from './state/app-state.js';
import { Preferences } from './storage/preferences.js';
import { PresetStorage } from './storage/preset-storage.js';
import { AudioSession } from './audio/audio-session.js';
import {
  loadSoundLibrary,
  loadSoundscapes,
  loadPresets,
  soundscapeToConfig,
  natureTrackMeta,
} from './data-loader.js';
import { Navigation } from './ui/navigation.js';
import { SoundscapesView } from './ui/soundscapes.js';
import { PlayerView } from './ui/player.js';
import { StudioControls } from './ui/controls.js';
import { SessionTimer } from './ui/session-timer.js';
import { VisualManager } from './visuals/visual-manager.js';
import { loadMeditationSessions } from './meditation/meditation-sessions.js';
import { BreathingEngine } from './meditation/breathing-engine.js';
import { BreathingGuide } from './meditation/breathing-guide.js';
import { MeditationTimer } from './meditation/meditation-timer.js';
import { MeditationView } from './ui/meditation-view.js';
import { ReflectionNotes } from './storage/reflection-notes.js';
import { AudioLibraryStorage } from './storage/audio-library-storage.js';
import { DownloadsView } from './ui/downloads.js';

/**
 * Build and wire the whole app. Returns the controller (handy for tests).
 * @param {object} [opts]
 * @param {Document|HTMLElement} [opts.root]
 * @param {object} [opts.data]   preloaded { library, soundscapes, presets } (for tests)
 * @param {AudioSession} [opts.session]
 * @param {Preferences} [opts.preferences]
 * @param {PresetStorage} [opts.presetStorage]
 */
export async function createApp(opts = {}) {
  const doc = opts.root && opts.root.querySelector ? opts.root : document;
  const prefs = opts.preferences || new Preferences();
  const presetStorage = opts.presetStorage || new PresetStorage();
  const session = opts.session || new AudioSession();
  const reflectionNotes = opts.reflectionNotes || new ReflectionNotes();

  // 1. Load catalogues (allow injection so tests run without a network).
  const [library, soundscapes, presets, meditation] = await Promise.all([
    loadSoundLibrary(opts.data ? { data: opts.data.library } : {}),
    loadSoundscapes(opts.data ? { data: opts.data.soundscapes } : {}),
    loadPresets(opts.data ? { data: opts.data.presets } : {}),
    // When tests inject `data` but omit the meditation catalogue, fall back to
    // an empty one instead of hitting the network (fetch is unavailable in
    // jsdom). The browser path always fetches the real file.
    loadMeditationSessions(
      opts.data ? { data: opts.data.meditation || { sessions: [] } } : {},
    ),
  ]);

  // 2. State, seeded from saved preferences (never from audio data).
  const state = new AppState({
    favorites: prefs.getFavorites(),
    // 'atmosphere' is the calm default visualization; a saved preference wins.
    visualization: prefs.getVisualization('atmosphere'),
    masterVolume: prefs.getMasterVolume(70),
  });
  try {
    state.setCustomPresets(await presetStorage.list());
  } catch {
    /* preset store unavailable -> empty list is fine */
  }

  const timer = new SessionTimer({
    onTick: (remaining) => state.setTimer({ remainingSeconds: remaining }),
    onComplete: () => controller.stop(),
  });

  const getState = () => state.getState();

  // 3. UI elements (present only when a real DOM shell is mounted).
  const els = {
    nav: doc.getElementById ? doc.getElementById('app-nav') : null,
    viewRoot: doc.getElementById ? doc.getElementById('views') : null,
    catalogue: doc.getElementById ? doc.getElementById('soundscape-list') : null,
    player: doc.getElementById ? doc.getElementById('player') : null,
    studio: doc.getElementById ? doc.getElementById('studio-panel') : null,
    homeStart: doc.getElementById ? doc.getElementById('home-start') : null,
    favList: doc.getElementById ? doc.getElementById('favorites-list') : null,
    vizCanvas: doc.getElementById ? doc.getElementById('viz-canvas') : null,
    meditation: doc.getElementById ? doc.getElementById('view-meditation') : null,
    downloadsList: doc.getElementById ? doc.getElementById('downloads-list') : null,
    downloadsUsage: doc.getElementById ? doc.getElementById('downloads-usage') : null,
  };

  // Offline download manager for the sound library. Audio BYTES go to Cache
  // Storage (segregated from the app shell); only the user's offline *choices*
  // are mirrored into preferences so a reload can restore them after a verify.
  const audioLibrary =
    opts.audioLibrary ||
    new AudioLibraryStorage({
      preferences: { get: (k) => prefs.get(k), set: (k, v) => prefs.set(k, v) },
    });
  audioLibrary.registerAll(library.sounds);
  // Promote remembered downloads to OFFLINE only after their bytes verify.
  audioLibrary.reconcile().then(() => {
    if (downloadsView) downloadsView.render();
  });

  const downloadTitles = new Map(
    library.sounds.map((s) => [s.id, s.title || s.id]),
  );
  const downloadsView = els.downloadsList
    ? new DownloadsView({
        container: els.downloadsList,
        usageEl: els.downloadsUsage,
        storage: audioLibrary,
        titles: downloadTitles,
      })
    : null;

  // The visual layer is READ-ONLY with respect to audio: it is given the
  // state-reader and a getter for the mixer's parallel analyser tap, never the
  // session's control methods. It can switch/stop visuals without ever starting
  // or stopping a tone.
  const visuals = els.vizCanvas
    ? new VisualManager({
        canvas: els.vizCanvas,
        getState,
        getAnalyser: () => (session.getAnalyser ? session.getAnalyser() : null),
      })
    : null;

  const navigation = new Navigation({
    nav: els.nav,
    viewRoot: els.viewRoot,
  });

  const soundscapesView = new SoundscapesView({
    container: els.catalogue,
    soundscapes: soundscapes.soundscapes,
    library: library.byId,
    getFavorites: () => getState().favorites,
    onSelect: (id) => controller._track(controller.selectAndStart(id)),
    onToggleFavorite: (id) => controller.toggleFavorite(id),
  });

  const player = new PlayerView({
    root: els.player,
    getState: () => withSoundscapeName(getState(), soundscapes.byId),
    actions: {
      onPlayPause: () => controller._track(controller.togglePlayPause()),
      onStop: () => controller.stop(),
      onMasterVolume: (v) => controller.setMasterVolume(v),
      onToggleExpand: (expanded) => {
        if (els.studio) els.studio.hidden = !expanded;
      },
    },
  });

  const studio = new StudioControls({
    root: els.studio,
    getState,
    presets,
    actions: {
      onLayerEnabled: (layer, enabled) => controller.setLayerEnabled(layer, enabled),
      onLayerVolume: (layer, volume) => controller.setLayerVolume(layer, volume),
      onCarrier: (hz) => controller.setCarrier(hz),
      onBeat: (hz) => controller.setBeat(hz),
      onPreset: (id) => controller.applyPreset(id),
      onTimer: (seconds) => controller.setTimerDuration(seconds),
      onSleepTimer: (on) => controller.setSleepTimer(on),
      onFade: (seconds) => controller.setFade(seconds),
      onVisualization: (mode) => controller.setVisualization(mode),
      onSavePreset: (name) => controller.saveCurrentMix(name),
    },
  });

  // Breathing + meditation. The breathing engine is a pure clock/event source;
  // the guide is purely visual; the meditation timer is a foreground countdown.
  // None of them own audio or an AudioContext: all audio runs through the one
  // AudioSession via the controller below, so a soundscape keeps playing and
  // binaural stays optional throughout a sit.
  const breathing = new BreathingEngine();
  const breathingGuide = els.meditation ? new BreathingGuide({ container: null }) : null;
  const meditationTimer = new MeditationTimer({
    onTick: (remaining) => {
      if (meditationView) meditationView.setSessionRemaining(remaining);
    },
    onComplete: () => controller.finishMeditationSession(),
  });

  const meditationView = els.meditation
    ? new MeditationView({
        root: els.meditation,
        catalogue: meditation,
        soundscapes: soundscapes.soundscapes,
        getState,
        breathingGuide,
        actions: {
          onBreathingPreset: (id) => controller.applyBreathingPreset(id),
          onBreathingStart: () => controller.startBreathing(),
          onBreathingPause: () => breathing.pause(),
          onBreathingResume: () => breathing.resume(),
          onBreathingEnd: () => breathing.end(),
          onBreathingCue: (on) => controller.setBreathingCue(on),
          onSelectSoundscape: (id) => controller._track(controller.selectAndStart(id)),
          onToggleBinaural: (on) => controller.setLayerEnabled('binaural', on),
          onSelectSession: (id) => controller.selectMeditationSession(id),
          onSessionStart: (id) => controller._track(controller.startMeditationSession(id)),
          onSessionPause: () => meditationTimer.pause(),
          onSessionResume: () => meditationTimer.resume(),
          onSessionFinish: () => controller.finishMeditationSession(),
          onSaveNote: (sessionId, text) => controller.saveReflectionNote(sessionId, text),
          onDeleteNote: (id) => controller.deleteReflectionNote(id),
          onReturnToListening: () => navigation.show('soundscapes'),
        },
      })
    : null;

  if (breathingGuide) breathingGuide.connect(breathing);

  // 4. The controller: the single place that talks to the audio session.
  const controller = {
    state,
    session,
    timer,
    navigation,
    audioLibrary,
    downloadsView,
    data: { library, soundscapes, presets },

    // The most recent in-flight async action, so callers/tests can await the
    // audio start/pause/resume chain that a click kicks off.
    whenSettled: Promise.resolve(),

    _track(promise) {
      this.whenSettled = Promise.resolve(promise).catch(() => {});
      return promise;
    },

    async ensureStarted() {
      // AudioContext is created here, on a user gesture, and only here.
      if (session.state !== 'running') await session.start();
      this._applyStateToEngines();
    },

    async selectAndStart(id) {
      const soundscape = soundscapes.byId.get(id);
      if (!soundscape) return;
      // Apply only this soundscape's layer config; unrelated settings persist.
      const config = soundscapeToConfig(soundscape, library.byId);
      state.applySoundscape(config);
      if (config.layers.binaural && config.layers.binaural.preset) {
        const preset = presets.byId.get(config.layers.binaural.preset);
        if (preset) state.applyPreset(preset);
      }
      await this.ensureStarted();
      state.setPlayback(PLAYBACK.PLAYING);
      this._startTimerIfSet();
    },

    async togglePlayPause() {
      if (getState().playback === PLAYBACK.PLAYING) {
        await session.pause();
        state.setPlayback(PLAYBACK.PAUSED);
        timer.stop();
      } else {
        if (session.state === 'paused') await session.resume();
        else await this.ensureStarted();
        state.setPlayback(PLAYBACK.PLAYING);
        this._startTimerIfSet();
      }
    },

    stop() {
      session.stop();
      timer.stop();
      state.setTimer({ remainingSeconds: null, running: false });
      state.setPlayback(PLAYBACK.STOPPED);
    },

    setMasterVolume(v) {
      state.setMasterVolume(v);
      prefs.setMasterVolume(v);
      if (session.mixer) session.mixer.setMasterGain(v / 100);
    },

    setLayerEnabled(layer, enabled) {
      state.setLayerEnabled(layer, enabled);
      this._applyLayerToEngine(layer);
    },

    setLayerVolume(layer, volume) {
      state.setLayerVolume(layer, volume);
      if (session.mixer) session.mixer.setLayerGain(layer, volume / 100);
    },

    setCarrier(hz) {
      state.setCarrier(hz);
      if (session.binaural) session.binaural.setCarrier(hz);
    },

    setBeat(hz) {
      state.setBeat(hz);
      if (session.binaural) session.binaural.setBeat(hz);
    },

    applyPreset(id) {
      const preset = presets.byId.get(id);
      if (!preset) return;
      state.applyPreset(preset);
      if (session.binaural) {
        session.binaural.setCarrier(preset.carrier);
        session.binaural.setBeat(preset.beat);
      }
    },

    setTimerDuration(seconds) {
      state.setTimer({ durationSeconds: seconds || null });
      if (getState().playback === PLAYBACK.PLAYING) this._startTimerIfSet();
      else {
        timer.stop();
        state.setTimer({ remainingSeconds: null });
      }
    },

    setSleepTimer(on) {
      state.setTimer({ sleepTimer: Boolean(on) });
    },

    setFade(seconds) {
      state.setTimer({ fadeInSeconds: seconds, fadeOutSeconds: seconds });
      session._fadeIn = seconds;
      session._fadeOut = seconds;
    },

    setVisualization(mode) {
      state.setVisualization(mode);
      prefs.setVisualization(mode);
      // Switch the visual mode. This only swaps the renderer; it never calls
      // into the audio session, so audio keeps playing unchanged.
      if (visuals) visuals.setMode(mode);
    },

    visuals,

    toggleFavorite(id) {
      state.toggleFavorite(id);
      prefs.setFavorites(getState().favorites);
      soundscapesView.render();
    },

    async saveCurrentMix(name) {
      const s = getState();
      const record = await presetStorage.save({
        name,
        soundscapeId: s.activeSoundscapeId,
        layers: s.layers,
        carrier: s.carrier,
        beat: s.beat,
        masterVolume: s.masterVolume,
        visualization: s.visualization,
      });
      state.setCustomPresets(await presetStorage.list());
      return record;
    },

    // --- breathing + meditation --------------------------------------------

    breathing,
    meditationTimer,
    reflectionNotes,

    /** The session currently selected in the meditation view, or null. */
    activeMeditationSessionId: null,
    /** Whether a gentle per-phase sound cue is enabled (opt-in; default off). */
    breathingCue: false,

    applyBreathingPreset(id) {
      breathing.applyPreset(id);
      if (meditationView) meditationView.update();
    },

    startBreathing() {
      breathing.start();
    },

    setBreathingCue(on) {
      this.breathingCue = Boolean(on);
    },

    selectMeditationSession(id) {
      const sess = meditation.byId.get(id);
      if (!sess) return;
      this.activeMeditationSessionId = id;
    },

    /**
     * Start an intentional session. It applies the session's OPTIONAL soundscape
     * (only if one is named AND different from what is already playing, so the
     * current audio is preserved when the user kept it) and its OPTIONAL binaural
     * preset. Binaural is NEVER forced: the session is fully completable with it
     * off, so we only enable the layer when the session explicitly asks for it.
     */
    async startMeditationSession(id) {
      const sess = meditation.byId.get(id);
      if (!sess) return;
      this.activeMeditationSessionId = id;

      // Apply the session's soundscape only when it differs from the current
      // one, so "keep current" audio is never needlessly restarted.
      if (sess.soundscape && sess.soundscape !== getState().activeSoundscapeId) {
        const soundscape = soundscapes.byId.get(sess.soundscape);
        if (soundscape) {
          const config = soundscapeToConfig(soundscape, library.byId);
          // Binaural is OPTIONAL and the session - not the soundscape - decides
          // it here. If the SESSION does not ask for binaural, strip the
          // soundscape's binaural layer so starting a sit never forces a beat on.
          if (!sess.binaural && config.layers) delete config.layers.binaural;
          state.applySoundscape(config);
        }
      }

      // Optional binaural: enable the layer + apply the preset only if the
      // SESSION explicitly names one. Users can still toggle it off afterwards.
      if (sess.binaural) {
        const preset = presets.byId.get(sess.binaural);
        if (preset) state.applyPreset(preset);
        state.setLayerEnabled('binaural', true);
      }

      await this.ensureStarted();
      state.setPlayback(PLAYBACK.PLAYING);

      // Start the foreground meditation countdown (open-ended if no duration).
      if (sess.durationSeconds) meditationTimer.start(sess.durationSeconds);
      else meditationTimer.start(null);
    },

    /** Finish the session quietly: stop the countdown, show the completion. */
    finishMeditationSession() {
      meditationTimer.stop();
      if (meditationView) meditationView.showCompletion();
      // Audio is intentionally left playing; finishing a sit is not a stop.
    },

    saveReflectionNote(sessionId, text) {
      const note = reflectionNotes.add(sessionId || this.activeMeditationSessionId, text);
      this._renderNotesForActiveSession();
      return note;
    },

    deleteReflectionNote(id) {
      reflectionNotes.delete(id);
      this._renderNotesForActiveSession();
    },

    _renderNotesForActiveSession() {
      if (!meditationView) return;
      const id = this.activeMeditationSessionId;
      const notes = id ? reflectionNotes.listForSession(id) : reflectionNotes.list();
      meditationView.renderNotes(notes);
    },

    meditationView,

    _startTimerIfSet() {
      const s = getState();
      if (s.timer.durationSeconds) {
        state.setTimer({ running: true });
        timer.start(s.timer.durationSeconds);
      }
    },

    /** Push the whole state into the live engines (used right after start). */
    _applyStateToEngines() {
      const s = getState();
      if (session.mixer) session.mixer.setMasterGain(s.masterVolume / 100);
      for (const layer of ['nature', 'binaural', 'atmosphere']) {
        this._applyLayerToEngine(layer);
      }
      if (session.binaural) {
        session.binaural.setCarrier(s.carrier);
        session.binaural.setBeat(s.beat);
      }
    },

    _applyLayerToEngine(layer) {
      const s = getState();
      const ls = s.layers[layer];
      if (!ls) return;
      if (session.mixer) session.mixer.setLayerGain(layer, (ls.volume ?? 0) / 100);

      if (layer === 'binaural' && session.binaural) {
        session.binaural.setVolume(ls.volume ?? 15);
        if (ls.enabled) session.binaural.start();
        else session.binaural.stop();
      }
      if (layer === 'atmosphere' && session.atmosphere) {
        session.atmosphere.setVolume(ls.volume ?? 60);
        if (ls.enabled && ls.texture) session.atmosphere.start(ls.texture);
        else session.atmosphere.stop();
      }
      if (layer === 'nature' && session.nature) {
        // Register the track lazily (adapter maps catalogue -> engine shape).
        if (ls.trackId) {
          const entry = library.byId.get(ls.trackId);
          if (entry && session.nature.getState(ls.trackId) === undefined) {
            session.nature.register(natureTrackMeta(entry));
          }
          session.nature.setVolume(ls.trackId, ls.volume ?? 70);
          // Pending/missing tracks never play; the engine surfaces 'missing'.
          if (ls.enabled) session.nature.play(ls.trackId);
          else session.nature.stop(ls.trackId);
        }
      }
    },
  };

  // 5. Mount UI + subscribe once.
  navigation.render('home');
  soundscapesView.render();
  player.mount();
  studio.mount();
  if (meditationView) meditationView.mount();
  if (downloadsView) downloadsView.render();
  renderFavorites();

  if (els.homeStart) {
    els.homeStart.addEventListener('click', () => {
      const first = soundscapes.soundscapes[0];
      if (first) controller._track(controller.selectAndStart(first.id));
    });
  }

  const rerender = () => {
    player.update();
    studio.update();
    if (meditationView) meditationView.update();
  };
  state.subscribe(rerender);
  rerender();

  // Start the visuals in whatever mode preferences restored (default 'none').
  if (visuals) visuals.setMode(getState().visualization || 'none');

  function renderFavorites() {
    if (!els.favList) return;
    els.favList.replaceChildren();
    const favs = getState().favorites;
    if (!favs.length) {
      const p = document.createElement('p');
      p.className = 'section-intro';
      p.textContent = 'No favorites yet. Tap the star on a soundscape to save it here.';
      els.favList.append(p);
      return;
    }
    for (const id of favs) {
      const s = soundscapes.byId.get(id);
      if (!s) continue;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn--block';
      btn.textContent = s.name;
      btn.addEventListener('click', () => controller._track(controller.selectAndStart(id)));
      els.favList.append(btn);
    }
  }

  // Keep favorites list in sync when favorites change.
  state.subscribe(renderFavorites);

  return controller;
}

/** Shallow helper: attach the human soundscape name onto a state snapshot. */
function withSoundscapeName(state, byId) {
  if (!state.activeSoundscapeId) return state;
  const s = byId.get(state.activeSoundscapeId);
  return s ? { ...state, soundscapeName: s.name } : state;
}

/**
 * Backwards-compatible bootstrap. The shell (index.html) calls init(); when the
 * full app shell is present we build the real app, otherwise we leave the
 * honest placeholder message in place.
 */
export function init(root = typeof document !== 'undefined' ? document.getElementById('app') : null) {
  if (!root) return;
  if (typeof document !== 'undefined' && document.getElementById('views')) {
    createApp().catch((err) => {
      // Surface a clear, honest failure instead of a silent broken UI.
      console.error('Stillness Studio failed to start:', err);
      const status = document.getElementById('boot-status');
      if (status) status.textContent = 'Something went wrong starting the app.';
    });
    return;
  }
  root.querySelector('p')?.replaceChildren(
    document.createTextNode('Stereo headphones required. Keep the volume low and comfortable.'),
  );
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => init());
  } else {
    init();
  }
}
