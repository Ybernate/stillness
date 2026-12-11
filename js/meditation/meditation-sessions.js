/**
 * meditation-sessions.js - load + model the intentional-meditation catalogue.
 *
 * Reads data/meditation-sessions.json and exposes it in a convenient shape:
 * the raw list, an index by id, the ordered category list, and a grouping of
 * sessions by category. It also RESOLVES each session's optional soundscape and
 * binaural references so the UI can honor them against the shared audio session
 * without duplicating lookup logic.
 *
 * HARD RULES (spec Section 8):
 *   - Binaural is OPTIONAL. A session's `binaural` ref is a suggestion only; a
 *     session is always completable with binaural disabled. Nothing here forces
 *     it on - that decision is the user's and lives in the UI/state.
 *   - This module owns NO audio and creates NO AudioContext. It is pure data.
 *   - Reflective prompts are optional; sessions may carry an empty prompt list.
 *
 * Loading mirrors data-loader.js: an injectable `fetchJson` keeps tests network-
 * free and the browser path a thin default over fetch.
 */

/** The seven supported categories, in display order (spec Section 8). */
export const SESSION_CATEGORIES = Object.freeze([
  'Gratitude',
  'Self-compassion',
  'Clarity',
  'Emotional grounding',
  'Letting go',
  'Mindful presence',
  'Personal reflection',
]);

async function defaultFetchJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to load ${url}: ${res.status}`);
  return res.json();
}

/** Normalize one raw session record into the shape the UI consumes. */
export function normalizeSession(raw) {
  if (!raw || !raw.id) throw new Error('a session needs an id');
  return {
    id: raw.id,
    category: raw.category || 'Personal reflection',
    title: raw.title || raw.id,
    intro: raw.intro || '',
    intention: raw.intention || '',
    durationSeconds:
      typeof raw.durationSeconds === 'number' && raw.durationSeconds > 0
        ? raw.durationSeconds
        : null,
    prompts: Array.isArray(raw.prompts) ? raw.prompts.filter((p) => typeof p === 'string') : [],
    // Optional refs: a string id or null. The UI resolves/applies these; they
    // are never auto-forced (binaural especially stays opt-in).
    soundscape: typeof raw.soundscape === 'string' ? raw.soundscape : null,
    binaural: typeof raw.binaural === 'string' ? raw.binaural : null,
    completion: raw.completion || 'Take your time coming back.',
  };
}

/**
 * Load and index the meditation-session catalogue.
 * @param {object} [options]
 * @param {Function} [options.fetchJson] injectable loader (for tests)
 * @param {string}   [options.path]      catalogue path
 * @param {object}   [options.data]      preloaded JSON (for tests)
 * @returns {Promise<object>} { raw, sessions, byId, categories, byCategory, safetyNote }
 */
export async function loadMeditationSessions(options = {}) {
  const fetchJson = options.fetchJson || defaultFetchJson;
  const path = options.path || 'data/meditation-sessions.json';
  const data = options.data || (await fetchJson(path));
  return buildCatalogue(data);
}

/** Build the indexed catalogue from already-parsed JSON. Pure + synchronous. */
export function buildCatalogue(data) {
  const list = (data && Array.isArray(data.sessions) ? data.sessions : []).map(normalizeSession);
  const byId = new Map();
  for (const s of list) byId.set(s.id, s);

  // Categories: honor an explicit list if present, else the canonical order,
  // but only keep categories that actually have sessions (plus any extras the
  // data declares). This keeps the UI honest about what is really available.
  const declared =
    data && Array.isArray(data.categories) && data.categories.length
      ? data.categories
      : SESSION_CATEGORIES;
  const present = new Set(list.map((s) => s.category));
  const categories = declared.filter((c) => present.has(c));
  for (const c of present) if (!categories.includes(c)) categories.push(c);

  const byCategory = new Map();
  for (const c of categories) byCategory.set(c, []);
  for (const s of list) {
    if (!byCategory.has(s.category)) byCategory.set(s.category, []);
    byCategory.get(s.category).push(s);
  }

  return {
    raw: data,
    sessions: list,
    byId,
    categories,
    byCategory,
    safetyNote: (data && data.safety_note) || '',
  };
}

export { defaultFetchJson };
