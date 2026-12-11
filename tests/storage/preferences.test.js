import { describe, it, expect, beforeEach } from 'vitest';
import { Preferences } from '../../js/storage/preferences.js';

/** A fresh in-memory backend that mimics the Storage API we use. */
function memoryBackend() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    clear: () => map.clear(),
    _map: map,
  };
}

describe('Preferences persistence', () => {
  let backend;
  let prefs;

  beforeEach(() => {
    backend = memoryBackend();
    prefs = new Preferences({ backend });
  });

  it('round-trips a JSON preference through a new instance on the same backend', () => {
    prefs.set('visualization', 'waveform');
    prefs.setMasterVolume(42);
    const reopened = new Preferences({ backend });
    expect(reopened.getVisualization()).toBe('waveform');
    expect(reopened.getMasterVolume()).toBe(42);
  });

  it('returns the fallback for an absent or corrupt key', () => {
    expect(prefs.get('nope', 'fallback')).toBe('fallback');
    backend.setItem('stillness.broken', '{not json');
    expect(prefs.get('broken', 'safe')).toBe('safe');
  });

  it('adds, toggles and persists favorites', () => {
    expect(prefs.getFavorites()).toEqual([]);
    expect(prefs.toggleFavorite('forest-focus')).toBe(true);
    expect(prefs.toggleFavorite('ocean-meditation')).toBe(true);
    expect(prefs.getFavorites()).toEqual(['forest-focus', 'ocean-meditation']);
    // Toggling again removes it.
    expect(prefs.toggleFavorite('forest-focus')).toBe(false);
    expect(prefs.getFavorites()).toEqual(['ocean-meditation']);
    // Survives a reopen.
    const reopened = new Preferences({ backend });
    expect(reopened.getFavorites()).toEqual(['ocean-meditation']);
  });

  it('REFUSES to store audio/binary data in localStorage', () => {
    expect(() => prefs.set('clip', new ArrayBuffer(16))).toThrow(/audio|binary/i);
    expect(() => prefs.set('clip', new Uint8Array([1, 2, 3]))).toThrow(/audio|binary/i);
    // And nothing got written.
    expect(backend.getItem('stillness.clip')).toBeNull();
  });

  it('stores only small scalar/JSON values (never raw bytes)', () => {
    prefs.setPreferredPresetId('meditation');
    const stored = backend.getItem('stillness.preferredPresetId');
    expect(typeof stored).toBe('string');
    expect(() => JSON.parse(stored)).not.toThrow();
    expect(JSON.parse(stored)).toBe('meditation');
  });
});
