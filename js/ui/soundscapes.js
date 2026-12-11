/**
 * soundscapes.js - renders the soundscape catalogue as cards.
 *
 * Each card shows the name, environment, description, a minimal|rich style tag,
 * the offline availability of its nature track (honestly - most are currently
 * pending/unavailable), and a favorite toggle. Selecting a card asks the app to
 * start/select that soundscape; the card does NOT touch audio itself.
 *
 * The availability line reflects the real sound-library status. Because every
 * nature slot is currently pending-acquisition, cards whose only audible layer
 * would be nature are clearly marked unavailable, while binaural/atmosphere-
 * backed soundscapes remain fully playable.
 */

export class SoundscapesView {
  /**
   * @param {object} opts
   * @param {HTMLElement} opts.container
   * @param {Array} opts.soundscapes  catalogue entries
   * @param {Map}   opts.library      id -> sound-library entry (for availability)
   * @param {() => string[]} opts.getFavorites
   * @param {(id:string)=>void} opts.onSelect
   * @param {(id:string)=>void} opts.onToggleFavorite
   */
  constructor({ container, soundscapes = [], library, getFavorites, onSelect, onToggleFavorite } = {}) {
    this._container = container;
    this._soundscapes = soundscapes;
    this._library = library;
    this._getFavorites = typeof getFavorites === 'function' ? getFavorites : () => [];
    this._onSelect = typeof onSelect === 'function' ? onSelect : () => {};
    this._onToggleFavorite = typeof onToggleFavorite === 'function' ? onToggleFavorite : () => {};
  }

  /** True when the nature track backing this soundscape has a real file. */
  _natureAvailable(soundscape) {
    const trackId = soundscape.nature && soundscape.nature.trackId;
    if (!trackId || !this._library || !this._library.get) return false;
    const entry = this._library.get(trackId);
    return Boolean(entry && entry.offline_available === true);
  }

  /**
   * The honest availability for the whole soundscape: it is playable if it has
   * binaural or atmosphere (always synthesizable) even when nature is missing.
   */
  _availability(soundscape) {
    const natureOk = this._natureAvailable(soundscape);
    const hasBinaural = Boolean(soundscape.binaural && soundscape.binaural.enabled);
    const hasAtmos = Boolean(soundscape.atmosphere && soundscape.atmosphere.texture);
    if (natureOk) return { key: 'offline', text: 'Nature available offline' };
    if (hasBinaural || hasAtmos) return { key: 'online', text: 'Nature pending \u2014 binaural/atmosphere ready' };
    return { key: 'missing', text: 'Unavailable \u2014 recording not yet bundled' };
  }

  render() {
    if (!this._container) return;
    this._container.replaceChildren();
    const favorites = new Set(this._getFavorites());

    for (const soundscape of this._soundscapes) {
      this._container.append(this._renderCard(soundscape, favorites.has(soundscape.id)));
    }
  }

  _renderCard(soundscape, isFavorite) {
    const card = document.createElement('article');
    card.className = 'card soundscape-card';
    card.dataset.soundscape = soundscape.id;

    const head = document.createElement('div');
    head.className = 'soundscape-card__head';

    const titleWrap = document.createElement('div');
    const title = document.createElement('h3');
    title.className = 'soundscape-card__title';
    title.textContent = soundscape.name;
    const env = document.createElement('span');
    env.className = 'soundscape-card__env';
    env.textContent = soundscape.environment || '';
    titleWrap.append(title, env);

    const fav = document.createElement('button');
    fav.type = 'button';
    fav.className = 'favorite-toggle';
    fav.setAttribute('aria-pressed', String(Boolean(isFavorite)));
    fav.setAttribute('aria-label', `Favorite ${soundscape.name}`);
    fav.textContent = isFavorite ? '\u2605' : '\u2606';
    fav.addEventListener('click', (e) => {
      e.stopPropagation();
      const nowFav = fav.getAttribute('aria-pressed') !== 'true';
      fav.setAttribute('aria-pressed', String(nowFav));
      fav.textContent = nowFav ? '\u2605' : '\u2606';
      this._onToggleFavorite(soundscape.id);
    });
    head.append(titleWrap, fav);

    const desc = document.createElement('p');
    desc.className = 'soundscape-card__desc';
    desc.textContent = soundscape.description || '';

    const meta = document.createElement('div');
    meta.className = 'soundscape-card__meta';

    const styleTag = document.createElement('span');
    styleTag.className = `tag${soundscape.style === 'rich' ? ' tag--rich' : ''}`;
    styleTag.textContent = soundscape.style === 'rich' ? 'rich' : 'minimal';

    const avail = this._availability(soundscape);
    const status = document.createElement('span');
    status.className = `status status--${avail.key}`;
    status.textContent = avail.text;

    meta.append(styleTag, status);

    const play = document.createElement('button');
    play.type = 'button';
    play.className = 'btn btn--primary btn--block';
    play.textContent = 'Start listening';
    play.addEventListener('click', () => this._onSelect(soundscape.id));

    card.append(head, desc, meta, play);
    return card;
  }
}
