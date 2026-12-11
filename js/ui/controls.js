/**
 * controls.js - the expanded studio panel.
 *
 * Builds the full mixer: independent nature / binaural / atmosphere layer
 * controls (enable + volume), master volume, binaural carrier + beat with the
 * honest band/symbolic preset chips and their disclaimers, the session/sleep
 * timer, fade-in/out durations, a visualization-mode selector, and a "save
 * custom mix" action.
 *
 * Every control is live-wired through callbacks the app supplies; there are no
 * decorative controls. The panel reads values from app-state and reports user
 * intent back out. It never creates an AudioContext or calls the engines.
 */

import { BEAT_MIN, BEAT_MAX, CARRIER_MIN, CARRIER_MAX } from '../audio/binaural-engine.js';

const TIMER_OPTIONS = [
  { value: '0', label: 'No limit' },
  { value: '600', label: '10 min' },
  { value: '1200', label: '20 min' },
  { value: '1800', label: '30 min' },
  { value: '3600', label: '60 min' },
];

const VIZ_OPTIONS = [
  { value: 'none', label: 'None (audio only)' },
  { value: 'atmosphere', label: 'Living atmosphere' },
  { value: 'cymatic', label: 'Cymatic pattern (illustrative)' },
  { value: 'nature', label: 'Nature scene' },
  { value: 'audio-reactive', label: 'Audio-reactive (illustrative)' },
];

/**
 * Short honesty notes shown under the visualization selector. The cymatic and
 * audio-reactive modes are explicitly labeled illustrative so they are never
 * read as literal physics or "brain activity".
 */
const VIZ_NOTES = {
  none: 'Visuals off. Audio keeps playing.',
  atmosphere: 'Slow, calm gradients. No flashing and no beat-synced pulsing.',
  cymatic:
    'Illustrative only: a Chladni-style nodal pattern. It is not a picture of brain activity or the literal physics of a binaural beat.',
  nature: 'A procedurally drawn scene. No photos or heavy assets are loaded.',
  'audio-reactive':
    'Illustrative only: driven by a read-only analyser of the output mix. The per-ear traces show each channel; with headphones the ears never physically mix, so the combined trace is the monaural (in-air) sum, not what either ear receives.',
};

export class StudioControls {
  /**
   * @param {object} opts
   * @param {HTMLElement} opts.root
   * @param {() => object} opts.getState
   * @param {object} opts.presets  { presets, disclaimers } from data-loader
   * @param {object} opts.actions  the studio action callbacks (see wiring below)
   */
  constructor({ root, getState, presets = {}, actions = {} } = {}) {
    this._root = root;
    this._getState = typeof getState === 'function' ? getState : () => ({});
    this._presets = presets.presets || [];
    this._disclaimers = presets.disclaimers || {};
    this._actions = actions;
    this._els = {};
  }

  mount() {
    if (!this._root) return;
    this._root.replaceChildren();
    this._els = {};

    this._root.append(
      this._layerControl('nature', 'Nature'),
      this._layerControl('binaural', 'Binaural beats'),
      this._layerControl('atmosphere', 'Atmosphere'),
      this._binauralGroup(),
      this._timerGroup(),
      this._vizGroup(),
      this._saveGroup(),
    );
    this.update();
  }

  // --- per-layer enable + volume -----------------------------------------

  _layerControl(layer, label) {
    const wrap = document.createElement('div');
    wrap.className = 'layer';
    wrap.dataset.layer = layer;

    const head = document.createElement('div');
    head.className = 'layer__head';
    const name = document.createElement('span');
    name.className = 'layer__name';
    name.textContent = label;

    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'btn';
    toggle.dataset.role = 'enable';
    toggle.setAttribute('aria-pressed', 'false');
    toggle.textContent = 'Off';
    toggle.addEventListener('click', () => {
      const next = toggle.getAttribute('aria-pressed') !== 'true';
      this._actions.onLayerEnabled && this._actions.onLayerEnabled(layer, next);
    });
    head.append(name, toggle);

    const field = document.createElement('label');
    field.className = 'field';
    const lab = document.createElement('span');
    lab.className = 'field__label';
    const labText = document.createElement('span');
    labText.textContent = `${label} volume`;
    const labVal = document.createElement('span');
    labVal.className = 'field__value';
    labVal.dataset.role = 'vol-readout';
    lab.append(labText, labVal);
    const slider = document.createElement('input');
    slider.type = 'range';
    slider.min = '0';
    slider.max = '100';
    slider.step = '1';
    slider.dataset.role = 'vol';
    slider.setAttribute('aria-label', `${label} volume`);
    slider.addEventListener('input', (e) => {
      this._actions.onLayerVolume && this._actions.onLayerVolume(layer, Number(e.target.value));
    });
    field.append(lab, slider);

    wrap.append(head, field);
    this._els[`${layer}Toggle`] = toggle;
    this._els[`${layer}Vol`] = slider;
    this._els[`${layer}VolReadout`] = labVal;
    return wrap;
  }

  // --- binaural carrier/beat + presets + disclaimers ----------------------

  _binauralGroup() {
    const group = document.createElement('div');
    group.className = 'studio__group';
    const h = document.createElement('h3');
    h.textContent = 'Binaural frequency';
    group.append(h);

    const note = document.createElement('p');
    note.className = 'section-intro';
    note.textContent =
      'Optional. Stereo headphones required. Keep the volume low. Binaural beats are never mandatory \u2014 turn the layer off any time.';
    group.append(note);

    group.append(this._rangeField('carrier', 'Carrier', CARRIER_MIN, CARRIER_MAX, 1, 'Hz'));
    group.append(this._rangeField('beat', 'Beat', BEAT_MIN, BEAT_MAX, 0.5, 'Hz'));

    // Preset chips grouped by type.
    const chips = document.createElement('div');
    chips.className = 'soundscape-card__meta';
    for (const preset of this._presets) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'btn';
      chip.dataset.preset = preset.id;
      chip.textContent = preset.name;
      chip.setAttribute('aria-pressed', 'false');
      chip.addEventListener('click', () => this._actions.onPreset && this._actions.onPreset(preset.id));
      chips.append(chip);
    }
    group.append(chips);
    this._els.presetChips = chips;

    // The honest disclaimer shown for the active preset type.
    const disc = document.createElement('p');
    disc.className = 'disclaimer';
    disc.dataset.role = 'preset-disclaimer';
    group.append(disc);
    this._els.presetDisclaimer = disc;

    return group;
  }

  _rangeField(key, label, min, max, step, unit) {
    const field = document.createElement('label');
    field.className = 'field';
    const lab = document.createElement('span');
    lab.className = 'field__label';
    const labText = document.createElement('span');
    labText.textContent = label;
    const labVal = document.createElement('span');
    labVal.className = 'field__value';
    labVal.dataset.role = `${key}-readout`;
    lab.append(labText, labVal);
    const slider = document.createElement('input');
    slider.type = 'range';
    slider.min = String(min);
    slider.max = String(max);
    slider.step = String(step);
    slider.dataset.role = key;
    slider.setAttribute('aria-label', `${label} value in ${unit}`);
    if (key === 'carrier') {
      slider.addEventListener('input', (e) =>
        this._actions.onCarrier && this._actions.onCarrier(Number(e.target.value)),
      );
    } else if (key === 'beat') {
      slider.addEventListener('input', (e) =>
        this._actions.onBeat && this._actions.onBeat(Number(e.target.value)),
      );
    }
    // Other keys (e.g. "fade") get their handler wired by the caller.
    field.append(lab, slider);
    this._els[`${key}Slider`] = slider;
    this._els[`${key}Readout`] = labVal;
    return field;
  }

  // --- timer + fades ------------------------------------------------------

  _timerGroup() {
    const group = document.createElement('div');
    group.className = 'studio__group';
    const h = document.createElement('h3');
    h.textContent = 'Timer & fades';
    group.append(h);

    const timerField = document.createElement('label');
    timerField.className = 'field';
    const timerLab = document.createElement('span');
    timerLab.className = 'field__label';
    timerLab.textContent = 'Session timer';
    const timerSelect = document.createElement('select');
    timerSelect.dataset.role = 'timer';
    for (const opt of TIMER_OPTIONS) {
      const o = document.createElement('option');
      o.value = opt.value;
      o.textContent = opt.label;
      timerSelect.append(o);
    }
    timerSelect.addEventListener('change', (e) =>
      this._actions.onTimer && this._actions.onTimer(Number(e.target.value)),
    );
    timerField.append(timerLab, timerSelect);

    const sleepRow = document.createElement('div');
    sleepRow.className = 'toggle-row';
    const sleepLab = document.createElement('span');
    sleepLab.textContent = 'Use as sleep timer (fade out at the end)';
    const sleepToggle = document.createElement('button');
    sleepToggle.type = 'button';
    sleepToggle.className = 'btn';
    sleepToggle.dataset.role = 'sleep';
    sleepToggle.setAttribute('aria-pressed', 'false');
    sleepToggle.textContent = 'Off';
    sleepToggle.addEventListener('click', () => {
      const next = sleepToggle.getAttribute('aria-pressed') !== 'true';
      this._actions.onSleepTimer && this._actions.onSleepTimer(next);
    });
    sleepRow.append(sleepLab, sleepToggle);

    const fadeField = this._rangeField('fade', 'Fade duration', 0, 30, 0.5, 'seconds');
    // Rewire the generic range handler for fade specifically.
    const fadeSlider = this._els.fadeSlider;
    fadeSlider.min = '0';
    fadeSlider.max = '30';
    fadeSlider.step = '0.5';
    fadeSlider.value = '1.5';
    fadeSlider.oninput = (e) => this._actions.onFade && this._actions.onFade(Number(e.target.value));

    const bgNote = document.createElement('p');
    bgNote.className = 'disclaimer';
    bgNote.innerHTML =
      '<strong>Heads up:</strong> phone browsers throttle or suspend timers and audio in the background, so a sleep timer may fire late or pause when the screen locks. Stillness Studio degrades gracefully, but it cannot promise uninterrupted background playback.';

    group.append(timerField, sleepRow, fadeField, bgNote);
    this._els.timerSelect = timerSelect;
    this._els.sleepToggle = sleepToggle;
    return group;
  }

  // --- visualization mode -------------------------------------------------

  _vizGroup() {
    const group = document.createElement('div');
    group.className = 'studio__group';
    const h = document.createElement('h3');
    h.textContent = 'Visualization';
    group.append(h);

    const field = document.createElement('label');
    field.className = 'field';
    const lab = document.createElement('span');
    lab.className = 'field__label';
    lab.textContent = 'Mode';
    const select = document.createElement('select');
    select.dataset.role = 'viz';
    for (const opt of VIZ_OPTIONS) {
      const o = document.createElement('option');
      o.value = opt.value;
      o.textContent = opt.label;
      select.append(o);
    }
    select.addEventListener('change', (e) =>
      this._actions.onVisualization && this._actions.onVisualization(e.target.value),
    );
    field.append(lab, select);
    group.append(field);

    // Honest note that updates with the selected mode (illustrative labels).
    const note = document.createElement('p');
    note.className = 'disclaimer';
    note.dataset.role = 'viz-note';
    group.append(note);

    this._els.vizSelect = select;
    this._els.vizNote = note;
    return group;
  }

  // --- save custom mix ----------------------------------------------------

  _saveGroup() {
    const group = document.createElement('div');
    group.className = 'studio__group';
    const h = document.createElement('h3');
    h.textContent = 'Save this mix';
    group.append(h);

    const field = document.createElement('label');
    field.className = 'field';
    const lab = document.createElement('span');
    lab.className = 'field__label';
    lab.textContent = 'Name';
    const input = document.createElement('input');
    input.type = 'text';
    input.dataset.role = 'preset-name';
    input.setAttribute('aria-label', 'Custom mix name');
    input.style.minHeight = 'var(--tap-target)';
    input.style.width = '100%';
    field.append(lab, input);

    const save = document.createElement('button');
    save.type = 'button';
    save.className = 'btn btn--block';
    save.textContent = 'Save custom mix';
    save.addEventListener('click', () => {
      const name = input.value.trim();
      if (!name) return;
      this._actions.onSavePreset && this._actions.onSavePreset(name);
      input.value = '';
    });

    group.append(field, save);
    this._els.presetNameInput = input;
    return group;
  }

  // --- render from state --------------------------------------------------

  update() {
    const state = this._getState();
    if (!state || !this._els.natureVol) return;

    for (const layer of ['nature', 'binaural', 'atmosphere']) {
      const ls = (state.layers && state.layers[layer]) || {};
      const toggle = this._els[`${layer}Toggle`];
      const slider = this._els[`${layer}Vol`];
      const readout = this._els[`${layer}VolReadout`];
      if (toggle) {
        toggle.setAttribute('aria-pressed', String(Boolean(ls.enabled)));
        toggle.textContent = ls.enabled ? 'On' : 'Off';
      }
      if (slider && document.activeElement !== slider) slider.value = String(ls.volume ?? 0);
      if (readout) readout.textContent = `${Math.round(ls.volume ?? 0)}%`;
    }

    if (this._els.carrierSlider && document.activeElement !== this._els.carrierSlider) {
      this._els.carrierSlider.value = String(state.carrier ?? 250);
    }
    if (this._els.carrierReadout) this._els.carrierReadout.textContent = `${state.carrier ?? 250} Hz`;
    if (this._els.beatSlider && document.activeElement !== this._els.beatSlider) {
      this._els.beatSlider.value = String(state.beat ?? 10);
    }
    if (this._els.beatReadout) this._els.beatReadout.textContent = `${state.beat ?? 10} Hz`;

    // Preset chip pressed-state + disclaimer.
    if (this._els.presetChips) {
      for (const chip of this._els.presetChips.querySelectorAll('[data-preset]')) {
        chip.setAttribute('aria-pressed', String(chip.dataset.preset === state.activePresetId));
      }
    }
    if (this._els.presetDisclaimer) {
      const active = this._presets.find((p) => p.id === state.activePresetId);
      const type = active ? active.disclaimer : 'band';
      this._els.presetDisclaimer.textContent = this._disclaimers[type] || this._disclaimers.band || '';
    }

    if (this._els.timerSelect && state.timer) {
      this._els.timerSelect.value = String(state.timer.durationSeconds || 0);
    }
    if (this._els.sleepToggle && state.timer) {
      this._els.sleepToggle.setAttribute('aria-pressed', String(Boolean(state.timer.sleepTimer)));
      this._els.sleepToggle.textContent = state.timer.sleepTimer ? 'On' : 'Off';
    }
    if (this._els.fadeSlider && state.timer && document.activeElement !== this._els.fadeSlider) {
      this._els.fadeSlider.value = String(state.timer.fadeOutSeconds ?? 1.5);
    }
    if (this._els.fadeReadout && state.timer) {
      this._els.fadeReadout.textContent = `${state.timer.fadeOutSeconds ?? 1.5} s`;
    }
    const mode = state.visualization || 'none';
    if (this._els.vizSelect) this._els.vizSelect.value = mode;
    if (this._els.vizNote) this._els.vizNote.textContent = VIZ_NOTES[mode] || VIZ_NOTES.none;
  }
}

export { TIMER_OPTIONS, VIZ_OPTIONS, VIZ_NOTES };
