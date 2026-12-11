/**
 * navigation.js - the five primary destinations and view switching.
 *
 * Destinations (spec): Home, Soundscapes, Meditation, Studio, Library/Downloads.
 * The nav toggles which `.view` is active and reflects the current page with
 * `aria-current="page"`. It is pure DOM/UI wiring; it never touches audio.
 */

export const VIEWS = Object.freeze([
  { id: 'home', label: 'Home', glyph: '\u25C9' },
  { id: 'soundscapes', label: 'Soundscapes', glyph: '\u2637' },
  { id: 'meditation', label: 'Meditation', glyph: '\u273D' },
  { id: 'studio', label: 'Studio', glyph: '\u2699' },
  { id: 'library', label: 'Library', glyph: '\u2193' },
]);

export class Navigation {
  /**
   * @param {object} opts
   * @param {HTMLElement} opts.nav       the <nav> container for buttons
   * @param {HTMLElement} opts.viewRoot  the element containing the .view sections
   * @param {(id:string)=>void} [opts.onChange]
   */
  constructor({ nav, viewRoot, onChange } = {}) {
    this._nav = nav;
    this._viewRoot = viewRoot;
    this._onChange = typeof onChange === 'function' ? onChange : () => {};
    this._current = null;
    this._buttons = new Map();
  }

  /** Render the nav buttons and activate the initial view. */
  render(initial = 'home') {
    if (!this._nav) return;
    this._nav.replaceChildren();
    for (const view of VIEWS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'nav-item';
      btn.dataset.view = view.id;
      btn.setAttribute('aria-controls', `view-${view.id}`);
      const glyph = document.createElement('span');
      glyph.className = 'nav-glyph';
      glyph.setAttribute('aria-hidden', 'true');
      glyph.textContent = view.glyph;
      const label = document.createElement('span');
      label.className = 'nav-label';
      label.textContent = view.label;
      btn.append(glyph, label);
      btn.addEventListener('click', () => this.show(view.id));
      this._buttons.set(view.id, btn);
      this._nav.append(btn);
    }
    this.show(initial);
  }

  /** Switch to a view by id, updating sections + aria-current. */
  show(id) {
    if (!VIEWS.some((v) => v.id === id)) return;
    this._current = id;
    if (this._viewRoot) {
      for (const section of this._viewRoot.querySelectorAll('.view')) {
        section.classList.toggle('is-active', section.dataset.view === id);
      }
    }
    for (const [viewId, btn] of this._buttons) {
      if (viewId === id) btn.setAttribute('aria-current', 'page');
      else btn.removeAttribute('aria-current');
    }
    this._onChange(id);
  }

  get current() {
    return this._current;
  }
}
