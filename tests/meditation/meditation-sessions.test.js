import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {
  buildCatalogue,
  normalizeSession,
  SESSION_CATEGORIES,
  loadMeditationSessions,
} from '../../js/meditation/meditation-sessions.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..');

function readJson(rel) {
  return JSON.parse(readFileSync(path.join(repoRoot, rel), 'utf8'));
}

const sessionsData = readJson('data/meditation-sessions.json');
const soundscapes = readJson('data/soundscapes.json');
const presets = readJson('data/presets.json');

describe('meditation-sessions catalogue data', () => {
  it('covers every required category (spec Section 8)', () => {
    const present = new Set(sessionsData.sessions.map((s) => s.category));
    for (const cat of SESSION_CATEGORIES) {
      expect(present.has(cat), `missing a session for category "${cat}"`).toBe(true);
    }
  });

  it('every session has a title, intro, intention and a quiet completion', () => {
    for (const s of sessionsData.sessions) {
      expect(s.title, `${s.id} title`).toBeTruthy();
      expect(s.intro, `${s.id} intro`).toBeTruthy();
      expect(s.intention, `${s.id} intention`).toBeTruthy();
      expect(s.completion, `${s.id} completion`).toBeTruthy();
    }
  });

  it('optional soundscape refs resolve to a real soundscape id', () => {
    const ids = new Set(soundscapes.soundscapes.map((s) => s.id));
    for (const s of sessionsData.sessions) {
      if (s.soundscape) expect(ids.has(s.soundscape), `${s.id} -> ${s.soundscape}`).toBe(true);
    }
  });

  it('optional binaural refs resolve to a real preset id', () => {
    const ids = new Set(presets.presets.map((p) => p.id));
    for (const s of sessionsData.sessions) {
      if (s.binaural) expect(ids.has(s.binaural), `${s.id} -> ${s.binaural}`).toBe(true);
    }
  });

  it('session copy makes NO medical / treatment / outcome claims', () => {
    // A conservative deny-list: these words would imply a health claim or a
    // guaranteed outcome, which the spec forbids. We scope this to the user-
    // facing SESSION copy (title/intro/intention/prompts/completion). The
    // top-level safety_note is allowed to use these words to NEGATE a claim
    // ("not medical advice or treatment"), which is honesty, not a promise.
    const banned =
      /\b(cure|cures|heal(s|ed|ing)?|treat(s|ed|ment|ments)?|diagnos\w*|therap(y|ies|eutic)|disease|disorder|anxiety|depression|insomnia|guarantee\w*|clinical\w*|medicin\w*)\b/i;
    for (const s of sessionsData.sessions) {
      const copy = [s.title, s.intro, s.intention, s.completion, ...(s.prompts || [])].join(' ');
      const match = copy.match(banned);
      expect(match, match ? `${s.id}: disallowed claim word "${match[0]}"` : '').toBeNull();
    }
  });

  it('the safety note only uses health words to NEGATE a claim', () => {
    const note = (sessionsData.safety_note || '').toLowerCase();
    // It must disclaim, not promise: the words appear alongside a negation.
    expect(note).toMatch(/not (medical advice|a treatment|medical)/);
  });

  it('loadMeditationSessions indexes by id and groups by category', async () => {
    const cat = await loadMeditationSessions({ data: sessionsData });
    expect(cat.sessions.length).toBe(sessionsData.sessions.length);
    expect(cat.byId.get(sessionsData.sessions[0].id)).toBeTruthy();
    // Only categories that actually have sessions appear, in a stable order.
    for (const c of cat.categories) {
      expect((cat.byCategory.get(c) || []).length).toBeGreaterThan(0);
    }
  });
});

describe('normalizeSession', () => {
  it('defaults missing optional fields safely (prompts empty, refs null)', () => {
    const s = normalizeSession({ id: 'x', title: 'T', category: 'Clarity' });
    expect(s.prompts).toEqual([]);
    expect(s.soundscape).toBeNull();
    expect(s.binaural).toBeNull();
    expect(s.completion).toBeTruthy();
  });

  it('buildCatalogue drops categories with no sessions', () => {
    const cat = buildCatalogue({
      sessions: [{ id: 'a', category: 'Gratitude', title: 'A' }],
      categories: SESSION_CATEGORIES,
    });
    expect(cat.categories).toEqual(['Gratitude']);
  });
});
