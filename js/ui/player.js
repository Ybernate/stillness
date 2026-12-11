/**
 * player.js - the minimal transport bar.
 *
 * Shows the current soundscape, a status line, play/pause, stop, master volume
 * and an expand/minimise control for the studio. It renders from app-state and
 * reports user gestures through callbacks; it never creates an AudioContext or
 * calls the engines directly (app.js owns that). Minimising only hides the
 * studio panel - it never stops playback.
 */

import { PLAYBACK } from '../state/app-state.js';

export class PlayerView {
  /**
   * @param {object} opts
   * @param {HTMLElement} opts.root     the .player element
   * @param {() => object} opts.getState
   * @param {object} opts.actions  { onPlayPause, onStop, onMasterVolume, onToggleExpand }
   */
  constructor({ root, getState, actions = {} } = {}) {
    this._root = root;
    this._getState = typeof getState === 'function' ? getState : () => ({});
    this._actions = actions;
    this._expanded = false;
    this._els = {};
  }

  get expanded() {
    return this._expanded;
  }

  /** Build the transport DOM once. */
  mount() {
    if (!this._root) return;
    this._root.replaceChildren();
    this._root.hidden = true;

    const bar = document.createElement('div');
    bar.className = 'player__bar';

    const info = document.createElement('div');
    info.className = 'player__info';
    const title = document.createElement('p');
    title.className = 'player__title';
    title.textContent = 'Nothing playing';
    const status = document.createElement('p');
    status.className = 'player__status';
    status.textContent = 'Idle';
    status.setAttribute('role', 'status');
    info.append(title, status);

    const controls = document.createElement('div');
    controls.className = 'player__controls';

    const playPause = document.createElement('button');
    playPause.type = 'button';
    playPause.className = 'btn btn--primary';
    playPause.textContent = 'Pause';
    playPause.setAttribute('aria-label', 'Pause');
    playPause.addEventListener('click', () => this._actions.onPlayPause && this._actions.onPlayPause());

    const stop = document.createElement('button');
    stop.type = 'button';
    stop.className = 'btn';
    stop.textContent = 'Stop';
    stop.setAttribute('aria-label', 'Stop');
    stop.addEventListener('click', () => this._actions.onStop && this._actions.onStop());

    const expand = document.createElement('button');
    expand.type = 'button';
    expand.className = 'btn';
    expand.textContent = 'Expand';
    expand.setAttribute('aria-expanded', 'false');
    expand.setAttribute('aria-controls', 'studio-panel');
    expand.addEventListener('click', () => this.toggleExpand());

    controls.append(playPause, stop, expand);
    bar.append(info, controls);

    const master = document.createElement('div');
    master.className = 'player__master';
    const masterLabel = document.createElement('label');
    masterLabel.textContent = 'Master';
    masterLabel.setAttribute('for', 'master-volume');
    const masterInput = document.createElement('input');
    masterInput.type = 'range';
    masterInput.id = 'master-volume';
    masterInput.min = '0';
    masterInput.max = '100';
    masterInput.step = '1';
    masterInput.value = '70';
    masterInput.setAttribute('aria-label', 'Master volume');
    masterInput.addEventListener('input', (e) => {
      const v = Number(e.target.value);
      this._actions.onMasterVolume && this._actions.onMasterVolume(v);
    });
    master.append(masterLabel, masterInput);

    this._root.append(bar, master);
    this._els = { title, status, playPause, stop, expand, masterInput };
  }

  toggleExpand(force) {
    this._expanded = typeof force === 'boolean' ? force : !this._expanded;
    if (this._els.expand) {
      this._els.expand.setAttribute('aria-expanded', String(this._expanded));
      this._els.expand.textContent = this._expanded ? 'Minimise' : 'Expand';
    }
    this._actions.onToggleExpand && this._actions.onToggleExpand(this._expanded);
  }

  /** Re-render the transport from current state (no audio side effects). */
  update() {
    const state = this._getState();
    if (!this._root || !this._els.title) return;

    const active = Boolean(state.activeSoundscapeId) || state.playback !== PLAYBACK.IDLE;
    this._root.hidden = !active;

    this._els.title.textContent = state.soundscapeName || state.activeSoundscapeId || 'Nothing playing';

    const statusText = statusLabel(state);
    this._els.status.textContent = statusText;

    const isPlaying = state.playback === PLAYBACK.PLAYING;
    this._els.playPause.textContent = isPlaying ? 'Pause' : 'Play';
    this._els.playPause.setAttribute('aria-label', isPlaying ? 'Pause' : 'Play');

    if (document.activeElement !== this._els.masterInput) {
      this._els.masterInput.value = String(state.masterVolume ?? 70);
    }
  }
}

/** Human-readable, colour-independent status text. */
export function statusLabel(state) {
  switch (state.playback) {
    case PLAYBACK.PLAYING:
      return state.timer && state.timer.remainingSeconds != null
        ? `Playing \u00b7 ${formatTime(state.timer.remainingSeconds)} left`
        : 'Playing';
    case PLAYBACK.PAUSED:
      return 'Paused';
    case PLAYBACK.STOPPED:
      return 'Stopped';
    default:
      return 'Idle';
  }
}

/** Format seconds as M:SS. */
export function formatTime(totalSeconds) {
  const s = Math.max(0, Math.round(totalSeconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}
