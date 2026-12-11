/**
 * meditation-view.js - the Meditation section UI (breathing + intentional sits).
 *
 * This view wires together the breathing guide, the breathing engine's presets
 * and the intentional-meditation catalogue into the existing Meditation nav
 * destination (it does NOT add a parallel nav). It renders:
 *   - a safety reminder ("return to natural breathing if dizzy/uncomfortable");
 *   - breathing preset chips + a slow visual guide with start/pause/resume/end;
 *   - a session picker grouped by category, each session showing its intro,
 *     suggested intention, optional reflective prompts and a quiet completion;
 *   - controls to retain or change the current soundscape, toggle binaural
 *     (OPTIONAL, never forced), start/pause/resume/finish, and return to the
 *     main listening view WITHOUT losing audio state;
 *   - optional reflection notes with a clear delete control (never required).
 *
 * AUDIO SEPARATION: the view never creates an AudioContext and never calls the
 * engines directly. It reports intent through injected `actions` callbacks that
 * the app controller turns into audio-session operations, exactly like
 * controls.js. The breathing guide it owns is purely visual.
 */

import { BREATHING_PRESETS } from '../meditation/breathing-engine.js';

export class MeditationView {
  /**
   * @param {object} opts
   * @param {HTMLElement} opts.root            the meditation <section>
   * @param {object} opts.catalogue            from loadMeditationSessions()
   * @param {Array}  [opts.soundscapes]        soundscape entries (for the picker)
   * @param {() => object} opts.getState       reads app-state (read-only)
   * @param {object} opts.actions              intent callbacks (see wiring)
   * @param {BreathingGuide} [opts.breathingGuide] the visual guide to mount
   */
  constructor({ root, catalogue, soundscapes = [], getState, actions = {}, breathingGuide } = {}) {
    this._root = root;
    this._catalogue = catalogue || { sessions: [], categories: [], byCategory: new Map() };
    this._soundscapes = soundscapes;
    this._getState = typeof getState === 'function' ? getState : () => ({});
    this._actions = actions;
    this._guide = breathingGuide || null;
    this._els = {};
    this._selectedSessionId = null;
  }

  /** The currently selected session object, or null. */
  get selectedSession() {
    if (!this._selectedSessionId || !this._catalogue.byId) return null;
    return this._catalogue.byId.get(this._selectedSessionId) || null;
  }

  mount() {
    if (!this._root) return;
    // Keep the section heading if the shell provided one; clear the rest.
    this._root.replaceChildren();
    this._els = {};

    this._root.append(
      this._heading(),
      this._safetyNote(),
      this._breathingGroup(),
      this._soundscapeGroup(),
      this._sessionGroup(),
      this._reflectionGroup(),
      this._returnGroup(),
    );

    if (this._guide && this._els.guideStage) {
      this._guide._container = this._els.guideStage;
      this._guide.mount();
    }
    this.update();
  }

  _heading() {
    const wrap = document.createElement('div');
    const h = document.createElement('h2');
    h.textContent = 'Meditation';
    const intro = document.createElement('p');
    intro.className = 'section-intro';
    intro.textContent =
      'Follow a slow breathing guide, or choose an intentional sit. Your soundscape keeps playing, and binaural beats stay optional.';
    wrap.append(h, intro);
    return wrap;
  }

  _safetyNote() {
    const note = document.createElement('p');
    note.className = 'disclaimer';
    note.dataset.role = 'breathing-safety';
    note.innerHTML =
      '<strong>Breathe easy.</strong> These are gentle pacing aids, not medical advice or treatment. Never force a breath or a hold. If you feel dizzy or uncomfortable at any point, let the pacing go and return to natural, easy breathing.';
    return note;
  }

  // --- breathing ----------------------------------------------------------

  _breathingGroup() {
    const group = document.createElement('div');
    group.className = 'studio__group';
    group.dataset.role = 'breathing';

    const h = document.createElement('h3');
    h.textContent = 'Guided breathing';
    group.append(h);

    const presetRow = document.createElement('div');
    presetRow.className = 'soundscape-card__meta';
    presetRow.dataset.role = 'breathing-presets';
    for (const preset of Object.values(BREATHING_PRESETS)) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'btn';
      chip.dataset.preset = preset.id;
      chip.textContent = preset.name;
      chip.setAttribute('aria-pressed', 'false');
      chip.addEventListener('click', () => {
        this._actions.onBreathingPreset && this._actions.onBreathingPreset(preset.id);
      });
      presetRow.append(chip);
    }
    group.append(presetRow);
    this._els.breathingPresets = presetRow;

    // The visual guide mounts here (slow, reduced-motion-aware). Visual only.
    const guideStage = document.createElement('div');
    guideStage.dataset.role = 'breathing-guide-stage';
    group.append(guideStage);
    this._els.guideStage = guideStage;

    // Optional gentle cue toggle (OFF by default; never forced).
    const cueRow = document.createElement('div');
    cueRow.className = 'toggle-row';
    const cueLab = document.createElement('span');
    cueLab.textContent = 'Gentle sound cue on each phase (optional)';
    const cueToggle = document.createElement('button');
    cueToggle.type = 'button';
    cueToggle.className = 'btn';
    cueToggle.dataset.role = 'breath-cue';
    cueToggle.setAttribute('aria-pressed', 'false');
    cueToggle.textContent = 'Off';
    cueToggle.addEventListener('click', () => {
      const next = cueToggle.getAttribute('aria-pressed') !== 'true';
      this._actions.onBreathingCue && this._actions.onBreathingCue(next);
      cueToggle.setAttribute('aria-pressed', String(next));
      cueToggle.textContent = next ? 'On' : 'Off';
    });
    cueRow.append(cueLab, cueToggle);
    group.append(cueRow);
    this._els.cueToggle = cueToggle;

    const controls = document.createElement('div');
    controls.className = 'player__controls';
    const startBtn = this._btn('Start breathing', 'btn btn--primary', () => {
      this._actions.onBreathingStart && this._actions.onBreathingStart();
    });
    const pauseBtn = this._btn('Pause', 'btn', () => {
      this._actions.onBreathingPause && this._actions.onBreathingPause();
    });
    const resumeBtn = this._btn('Resume', 'btn', () => {
      this._actions.onBreathingResume && this._actions.onBreathingResume();
    });
    const endBtn = this._btn('End breathing', 'btn', () => {
      this._actions.onBreathingEnd && this._actions.onBreathingEnd();
    });
    startBtn.dataset.role = 'breath-start';
    pauseBtn.dataset.role = 'breath-pause';
    resumeBtn.dataset.role = 'breath-resume';
    endBtn.dataset.role = 'breath-end';
    controls.append(startBtn, pauseBtn, resumeBtn, endBtn);
    group.append(controls);
    this._els.breathStart = startBtn;
    this._els.breathPause = pauseBtn;
    this._els.breathResume = resumeBtn;
    this._els.breathEnd = endBtn;

    return group;
  }

  // --- soundscape retain/change + binaural --------------------------------

  _soundscapeGroup() {
    const group = document.createElement('div');
    group.className = 'studio__group';
    const h = document.createElement('h3');
    h.textContent = 'Sound for your sit';
    group.append(h);

    const note = document.createElement('p');
    note.className = 'section-intro';
    note.dataset.role = 'soundscape-note';
    note.textContent = 'Keep whatever is playing, or pick a different soundscape. You can also sit in silence.';
    group.append(note);

    const field = document.createElement('label');
    field.className = 'field';
    const lab = document.createElement('span');
    lab.className = 'field__label';
    lab.textContent = 'Soundscape';
    const select = document.createElement('select');
    select.dataset.role = 'soundscape-select';
    const keep = document.createElement('option');
    keep.value = '';
    keep.textContent = 'Keep current';
    select.append(keep);
    for (const s of this._soundscapes) {
      const o = document.createElement('option');
      o.value = s.id;
      o.textContent = s.name;
      select.append(o);
    }
    select.addEventListener('change', (e) => {
      const id = e.target.value;
      if (id) this._actions.onSelectSoundscape && this._actions.onSelectSoundscape(id);
    });
    field.append(lab, select);
    group.append(field);
    this._els.soundscapeSelect = select;

    // Binaural toggle: OPTIONAL, never forced. Reflects live layer state.
    const binRow = document.createElement('div');
    binRow.className = 'toggle-row';
    const binLab = document.createElement('span');
    binLab.textContent = 'Binaural beats (optional, headphones)';
    const binToggle = document.createElement('button');
    binToggle.type = 'button';
    binToggle.className = 'btn';
    binToggle.dataset.role = 'binaural-toggle';
    binToggle.setAttribute('aria-pressed', 'false');
    binToggle.textContent = 'Off';
    binToggle.addEventListener('click', () => {
      const next = binToggle.getAttribute('aria-pressed') !== 'true';
      this._actions.onToggleBinaural && this._actions.onToggleBinaural(next);
    });
    binRow.append(binLab, binToggle);
    group.append(binRow);
    this._els.binauralToggle = binToggle;

    return group;
  }

  // --- intentional sessions -----------------------------------------------

  _sessionGroup() {
    const group = document.createElement('div');
    group.className = 'studio__group';
    group.dataset.role = 'sessions';
    const h = document.createElement('h3');
    h.textContent = 'Intentional sessions';
    group.append(h);

    const list = document.createElement('div');
    list.dataset.role = 'session-list';
    for (const category of this._catalogue.categories || []) {
      const sessions = this._catalogue.byCategory.get(category) || [];
      if (!sessions.length) continue;
      const catWrap = document.createElement('div');
      catWrap.className = 'session-category';
      catWrap.dataset.category = category;
      const catTitle = document.createElement('h4');
      catTitle.textContent = category;
      catWrap.append(catTitle);
      const cards = document.createElement('div');
      cards.className = 'card-grid';
      for (const session of sessions) cards.append(this._sessionCard(session));
      catWrap.append(cards);
      list.append(catWrap);
    }
    group.append(list);
    this._els.sessionList = list;

    // The active session detail (intro, intention, prompts, timer controls).
    const detail = document.createElement('div');
    detail.className = 'session-detail';
    detail.dataset.role = 'session-detail';
    detail.hidden = true;
    group.append(detail);
    this._els.sessionDetail = detail;

    return group;
  }

  _sessionCard(session) {
    const card = document.createElement('article');
    card.className = 'card session-card';
    card.dataset.session = session.id;
    const title = document.createElement('h5');
    title.className = 'session-card__title';
    title.textContent = session.title;
    const intro = document.createElement('p');
    intro.className = 'session-card__intro';
    intro.textContent = session.intro;
    const meta = document.createElement('p');
    meta.className = 'session-card__meta';
    meta.textContent = session.durationSeconds
      ? `About ${Math.round(session.durationSeconds / 60)} min`
      : 'Open-ended';
    const choose = this._btn('Choose', 'btn btn--block', () => this._selectSession(session.id));
    card.append(title, intro, meta, choose);
    return card;
  }

  _selectSession(id) {
    this._selectedSessionId = id;
    this._actions.onSelectSession && this._actions.onSelectSession(id);
    this._renderSessionDetail();
  }

  _renderSessionDetail() {
    const detail = this._els.sessionDetail;
    if (!detail) return;
    const session = this.selectedSession;
    detail.replaceChildren();
    if (!session) {
      detail.hidden = true;
      return;
    }
    detail.hidden = false;

    const title = document.createElement('h4');
    title.textContent = session.title;

    const intention = document.createElement('p');
    intention.className = 'session-detail__intention';
    intention.innerHTML = `<strong>Suggested intention:</strong> ${escapeText(session.intention)}`;

    detail.append(title, intention);

    if (session.prompts && session.prompts.length) {
      const promptsTitle = document.createElement('p');
      promptsTitle.className = 'section-intro';
      promptsTitle.textContent = 'Optional things to reflect on (no need to answer):';
      const ul = document.createElement('ul');
      ul.className = 'session-detail__prompts';
      for (const p of session.prompts) {
        const li = document.createElement('li');
        li.textContent = p;
        ul.append(li);
      }
      detail.append(promptsTitle, ul);
    }

    // Timer read-out + controls.
    const timer = document.createElement('p');
    timer.className = 'session-detail__timer';
    timer.dataset.role = 'session-timer-readout';
    timer.textContent = formatDuration(session.durationSeconds);
    detail.append(timer);
    this._els.sessionTimerReadout = timer;

    const controls = document.createElement('div');
    controls.className = 'player__controls';
    controls.append(
      this._roleBtn('Start session', 'btn btn--primary', 'session-start', () => {
        this._actions.onSessionStart && this._actions.onSessionStart(session.id);
      }),
      this._roleBtn('Pause', 'btn', 'session-pause', () => {
        this._actions.onSessionPause && this._actions.onSessionPause();
      }),
      this._roleBtn('Resume', 'btn', 'session-resume', () => {
        this._actions.onSessionResume && this._actions.onSessionResume();
      }),
      this._roleBtn('Finish', 'btn', 'session-finish', () => {
        this._actions.onSessionFinish && this._actions.onSessionFinish();
      }),
    );
    detail.append(controls);

    // Quiet completion state (hidden until the session completes).
    const completion = document.createElement('div');
    completion.className = 'session-detail__completion';
    completion.dataset.role = 'session-completion';
    completion.hidden = true;
    completion.textContent = session.completion;
    detail.append(completion);
    this._els.sessionCompletion = completion;
  }

  /** Show the quiet completion line for the active session. */
  showCompletion() {
    if (this._els.sessionCompletion) this._els.sessionCompletion.hidden = false;
    if (this._els.sessionTimerReadout) this._els.sessionTimerReadout.textContent = 'Complete';
  }

  /** Update the session countdown read-out (seconds or null). */
  setSessionRemaining(remaining) {
    if (this._els.sessionTimerReadout && remaining != null) {
      this._els.sessionTimerReadout.textContent = formatDuration(remaining);
    }
  }

  // --- reflection notes ---------------------------------------------------

  _reflectionGroup() {
    const group = document.createElement('div');
    group.className = 'studio__group';
    group.dataset.role = 'reflection';
    const h = document.createElement('h3');
    h.textContent = 'Reflection (optional)';
    group.append(h);

    const note = document.createElement('p');
    note.className = 'section-intro';
    note.textContent =
      'If you like, jot a private note. It stays on this device only, and you can delete it any time. Journaling is never required.';
    group.append(note);

    const field = document.createElement('label');
    field.className = 'field';
    const lab = document.createElement('span');
    lab.className = 'field__label';
    lab.textContent = 'A note to yourself';
    const textarea = document.createElement('textarea');
    textarea.dataset.role = 'reflection-input';
    textarea.rows = 3;
    textarea.setAttribute('aria-label', 'Reflection note');
    textarea.style.width = '100%';
    field.append(lab, textarea);
    group.append(field);
    this._els.reflectionInput = textarea;

    const save = this._roleBtn('Save note', 'btn btn--block', 'reflection-save', () => {
      const text = textarea.value.trim();
      if (!text) return;
      this._actions.onSaveNote && this._actions.onSaveNote(this._selectedSessionId, text);
      textarea.value = '';
    });
    group.append(save);

    const list = document.createElement('div');
    list.dataset.role = 'reflection-list';
    group.append(list);
    this._els.reflectionList = list;

    return group;
  }

  /** Render the saved notes with per-note delete buttons. */
  renderNotes(notes = []) {
    const list = this._els.reflectionList;
    if (!list) return;
    list.replaceChildren();
    if (!notes.length) return;
    for (const n of notes) {
      const row = document.createElement('div');
      row.className = 'reflection-note';
      row.dataset.note = n.id;
      const text = document.createElement('p');
      text.className = 'reflection-note__text';
      text.textContent = n.text;
      const del = this._btn('Delete', 'btn', () => {
        this._actions.onDeleteNote && this._actions.onDeleteNote(n.id);
      });
      del.dataset.role = 'reflection-delete';
      del.setAttribute('aria-label', 'Delete this note');
      row.append(text, del);
      list.append(row);
    }
  }

  // --- return to listening ------------------------------------------------

  _returnGroup() {
    const group = document.createElement('div');
    group.className = 'studio__group';
    const back = this._roleBtn('Return to listening', 'btn btn--block', 'return-listening', () => {
      // Returning must NOT stop audio: the controller just switches views.
      this._actions.onReturnToListening && this._actions.onReturnToListening();
    });
    const note = document.createElement('p');
    note.className = 'section-intro';
    note.textContent = 'Your soundscape keeps playing when you go back.';
    group.append(back, note);
    return group;
  }

  // --- render from state --------------------------------------------------

  update() {
    const state = this._getState();
    // Binaural toggle reflects the live layer state (opt-in only).
    if (this._els.binauralToggle && state.layers && state.layers.binaural) {
      const on = Boolean(state.layers.binaural.enabled);
      this._els.binauralToggle.setAttribute('aria-pressed', String(on));
      this._els.binauralToggle.textContent = on ? 'On' : 'Off';
    }
    if (this._els.soundscapeSelect && document.activeElement !== this._els.soundscapeSelect) {
      // "Keep current" is the resting value; we do not auto-select the active
      // soundscape so the control reads as "change to..." rather than implying
      // a reselect would restart audio.
      this._els.soundscapeSelect.value = '';
    }
  }

  // --- small DOM helpers --------------------------------------------------

  _btn(label, className, onClick) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = className;
    b.textContent = label;
    b.addEventListener('click', onClick);
    return b;
  }

  _roleBtn(label, className, role, onClick) {
    const b = this._btn(label, className, onClick);
    b.dataset.role = role;
    return b;
  }
}

function formatDuration(seconds) {
  if (seconds == null) return 'Open-ended';
  const s = Math.max(0, Math.round(seconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

function escapeText(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export { formatDuration };
