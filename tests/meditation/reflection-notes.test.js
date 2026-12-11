import { describe, it, expect, beforeEach } from 'vitest';
import { ReflectionNotes } from '../../js/storage/reflection-notes.js';

function memoryBackend() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    _map: map,
  };
}

describe('ReflectionNotes (optional, local-only)', () => {
  let backend;
  let notes;
  let clock;

  beforeEach(() => {
    backend = memoryBackend();
    clock = 1000;
    notes = new ReflectionNotes({ backend, now: () => (clock += 1000) });
  });

  it('saves a note and lists it back (newest first)', () => {
    const a = notes.add('session-1', 'first');
    const b = notes.add('session-1', 'second');
    expect(a).toBeTruthy();
    expect(b).toBeTruthy();
    const all = notes.list();
    expect(all.map((n) => n.text)).toEqual(['second', 'first']);
  });

  it('never forces journaling: an empty/whitespace note is a no-op', () => {
    expect(notes.add('s', '   ')).toBeNull();
    expect(notes.add('s', '')).toBeNull();
    expect(notes.list()).toEqual([]);
  });

  it('deletes a single note by id (a clear delete option)', () => {
    const a = notes.add('s', 'keep me');
    const b = notes.add('s', 'delete me');
    expect(notes.delete(b.id)).toBe(true);
    const remaining = notes.list();
    expect(remaining).toHaveLength(1);
    expect(remaining[0].id).toBe(a.id);
    // Deleting an unknown id reports false and changes nothing.
    expect(notes.delete('nope')).toBe(false);
    expect(notes.list()).toHaveLength(1);
  });

  it('clears all notes', () => {
    notes.add('s', 'one');
    notes.add('s', 'two');
    notes.clear();
    expect(notes.list()).toEqual([]);
  });

  it('filters notes by session id', () => {
    notes.add('s1', 'for one');
    notes.add('s2', 'for two');
    expect(notes.listForSession('s1').map((n) => n.text)).toEqual(['for one']);
  });

  it('persists across a reopen on the same backend', () => {
    notes.add('s', 'remembered');
    const reopened = new ReflectionNotes({ backend });
    expect(reopened.list().map((n) => n.text)).toEqual(['remembered']);
  });

  it('REFUSES binary/audio payloads (no large data in local storage)', () => {
    expect(() => notes.add('s', new ArrayBuffer(8))).toThrow(/text|binary|audio/i);
    expect(() => notes.add('s', new Uint8Array([1, 2]))).toThrow(/text|binary|audio/i);
    expect(notes.list()).toEqual([]);
  });

  it('returns [] for corrupt stored data', () => {
    backend.setItem('stillness.reflectionNotes', '{not json');
    expect(notes.list()).toEqual([]);
  });
});
