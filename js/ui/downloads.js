/**
 * downloads.js - the Library/Downloads management UI.
 *
 * Renders one row per sound-library slot with an honest offline status and the
 * controls that apply to it: Download (when a real source exists), Retry (after
 * a failure), Remove (when stored offline). It also shows total storage usage.
 *
 * Honesty rules this view enforces (Section 10.2, Rule 16):
 *   - Status is NEVER colour-only: each state shows an icon glyph AND a word,
 *     and the row carries a text label, so the state is legible without colour.
 *   - A slot is shown "Available offline" only when AudioLibraryStorage reports
 *     OFFLINE, which happens only after the stored bytes are verified.
 *   - A slot with no bundled/acquirable file is shown "Not yet available" with
 *     NO download control, so the UI never offers a download that must fail.
 *   - Errors are surfaced as understandable messages, not silent no-ops.
 *
 * The view is pure DOM/UI: it calls the injected storage actions and re-renders
 * from the storage's reported state. It never touches the audio engine.
 */

import { DownloadStatus } from '../storage/audio-library-storage.js';

/** Presentation for each status: a non-colour glyph + word + helper text. */
const STATUS_META = Object.freeze({
  [DownloadStatus.OFFLINE]: {
    key: 'offline',
    glyph: '\u2713', // check
    word: 'Available offline',
    help: 'Stored on this device and verified; plays without a network.',
  },
  [DownloadStatus.DOWNLOADING]: {
    key: 'downloading',
    glyph: '\u2193', // down arrow
    word: 'Downloading',
    help: 'Saving to this device.',
  },
  [DownloadStatus.ONLINE]: {
    key: 'online',
    glyph: '\u2601', // cloud
    word: 'Available online',
    help: 'Streams when online; download to keep it offline.',
  },
  [DownloadStatus.FAILED]: {
    key: 'failed',
    glyph: '\u26A0', // warning
    word: 'Download failed',
    help: 'Something went wrong. You can try again.',
  },
  [DownloadStatus.MISSING]: {
    key: 'missing',
    glyph: '\u2014', // em dash (visual placeholder only)
    word: 'Not yet available',
    help: 'No licensed recording is bundled for this slot yet.',
  },
});

/** Human-readable byte size. */
export function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return '0 KB';
  const units = ['bytes', 'KB', 'MB', 'GB'];
  let value = bytes;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i += 1;
  }
  const rounded = value >= 10 || i === 0 ? Math.round(value) : Math.round(value * 10) / 10;
  return `${rounded} ${units[i]}`;
}

export class DownloadsView {
  /**
   * @param {object} opts
   * @param {HTMLElement} opts.container   where rows are rendered
   * @param {HTMLElement} [opts.usageEl]   element for the storage-usage summary
   * @param {object} opts.storage          an AudioLibraryStorage instance
   * @param {Map}   [opts.titles]          id -> display title (from the library)
   */
  constructor({ container, usageEl, storage, titles } = {}) {
    this._container = container;
    this._usageEl = usageEl || null;
    this._storage = storage;
    this._titles = titles || new Map();
    this._busy = new Set();
  }

  /** Render all rows + the usage line. */
  render() {
    if (!this._container || !this._storage) return;
    this._container.replaceChildren();
    const rows = this._storage.list();
    if (!rows.length) {
      const p = document.createElement('p');
      p.className = 'section-intro';
      p.textContent = 'No library slots to manage yet.';
      this._container.append(p);
    }
    for (const row of rows) {
      this._container.append(this._renderRow(row));
    }
    this._renderUsage();
  }

  async _renderUsage() {
    if (!this._usageEl) return;
    let usage = { bytes: 0, quota: null, downloads: 0 };
    try {
      usage = await this._storage.storageUsage();
    } catch {
      /* usage is best-effort */
    }
    const quotaText =
      usage.quota && usage.quota > 0 ? ` of about ${formatBytes(usage.quota)} available` : '';
    this._usageEl.textContent = `${usage.downloads} download${
      usage.downloads === 1 ? '' : 's'
    } using ${formatBytes(usage.bytes)}${quotaText}.`;
  }

  _renderRow(row) {
    const meta = STATUS_META[row.status] || STATUS_META[DownloadStatus.MISSING];
    const el = document.createElement('article');
    el.className = 'download-row';
    el.dataset.id = row.id;

    const info = document.createElement('div');
    info.className = 'download-row__info';

    const title = document.createElement('span');
    title.className = 'download-row__title';
    title.textContent = this._titles.get(row.id) || row.id;

    const status = document.createElement('span');
    status.className = `status status--${meta.key}`;
    // Glyph is aria-hidden; the word carries the meaning for assistive tech, so
    // colour is never the only signal.
    const glyph = document.createElement('span');
    glyph.className = 'status__glyph';
    glyph.setAttribute('aria-hidden', 'true');
    glyph.textContent = meta.glyph;
    const word = document.createElement('span');
    word.className = 'status__word';
    word.textContent = row.status === DownloadStatus.OFFLINE && row.size
      ? `${meta.word} (${formatBytes(row.size)})`
      : meta.word;
    status.append(glyph, word);

    const help = document.createElement('span');
    help.className = 'download-row__help';
    help.textContent = row.error && row.status === DownloadStatus.FAILED ? row.error : meta.help;

    info.append(title, status, help);

    const actions = document.createElement('div');
    actions.className = 'download-row__actions';
    for (const btn of this._actionsFor(row)) actions.append(btn);

    el.append(info, actions);
    return el;
  }

  _actionsFor(row) {
    const buttons = [];
    const busy = this._busy.has(row.id);

    if (row.status === DownloadStatus.ONLINE) {
      buttons.push(
        this._button('Download', 'btn--primary', busy, () => this._run(row.id, 'download')),
      );
    }
    if (row.status === DownloadStatus.FAILED) {
      buttons.push(this._button('Try again', 'btn--primary', busy, () => this._run(row.id, 'retry')));
    }
    if (row.status === DownloadStatus.OFFLINE) {
      buttons.push(this._button('Remove', '', busy, () => this._run(row.id, 'remove')));
    }
    // MISSING and DOWNLOADING intentionally offer no action.
    return buttons;
  }

  _button(label, variant, disabled, onClick) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `btn${variant ? ` ${variant}` : ''}`;
    btn.textContent = label;
    btn.disabled = Boolean(disabled);
    btn.addEventListener('click', onClick);
    return btn;
  }

  /** Run a storage action, re-rendering around it and surfacing any error. */
  async _run(id, action) {
    if (this._busy.has(id)) return;
    this._busy.add(id);
    this.render();
    try {
      if (action === 'download') await this._storage.download(id);
      else if (action === 'retry') await this._storage.retry(id);
      else if (action === 'remove') await this._storage.remove(id);
    } catch {
      // Errors are already reflected in the slot's FAILED state + message; the
      // render below shows them. Nothing is thrown at the user.
    } finally {
      this._busy.delete(id);
      this.render();
    }
  }
}
