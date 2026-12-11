import { describe, it, expect, beforeEach } from 'vitest';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {
  validateLibrary,
  validateFile,
  KNOWN_ENVIRONMENTS,
  KNOWN_STYLES,
} from '../../scripts/validate-sound-library.mjs';
import {
  AudioLibraryStorage,
  DownloadStatus,
} from '../../js/storage/audio-library-storage.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..');
const libraryPath = path.join(repoRoot, 'data', 'sound-library.json');
const scriptPath = path.join(repoRoot, 'scripts', 'validate-sound-library.mjs');

/** A minimal, correctly-pending slot used as a template in several tests. */
function pendingSlot(overrides = {}) {
  return {
    id: 'rain-minimal',
    environment: 'rain',
    style: 'minimal',
    title: 'Light Rain',
    description: 'Soft steady rainfall.',
    file: 'assets/audio/rain/rain-minimal.ogg',
    format: 'ogg',
    duration_seconds: 0,
    channels: 2,
    sample_rate: 44100,
    license: null,
    source_url: null,
    creator: null,
    attribution: null,
    loop_start: 0,
    loop_end: 0,
    offline_available: false,
    status: 'pending-acquisition',
    ...overrides,
  };
}

/**
 * A filled slot backed by a REAL committed file. ocean-rich.ogg is a genuine
 * stereo 48000 Hz Ogg Vorbis preview (~100.9s), so its declared channels /
 * sample_rate / duration match the parsed header. Tests override individual
 * fields to exercise the new bundled-slot checks.
 */
function filledSlot(overrides = {}) {
  return {
    id: 'ocean-rich',
    environment: 'ocean',
    style: 'rich',
    title: 'Crashing Surf',
    description: 'Powerful breaking surf.',
    file: 'assets/audio/ocean/ocean-rich.ogg',
    format: 'ogg',
    duration_seconds: 100.887,
    channels: 2,
    sample_rate: 48000,
    license: 'CC0 1.0',
    source_url: 'https://freesound.org/people/bassimat/sounds/861756/',
    creator: 'bassimat',
    attribution: 'Public domain under CC0 1.0.',
    loop_start: 1.5,
    loop_end: 99.387,
    offline_available: true,
    status: 'bundled',
    ...overrides,
  };
}

describe('sound-library.json schema + integrity (validateLibrary)', () => {
  it('accepts a correctly-pending slot', () => {
    const report = validateLibrary({ sounds: [pendingSlot()] }, { baseDir: repoRoot });
    expect(report.ok).toBe(true);
    expect(report.errors).toEqual([]);
    expect(report.pending).toHaveLength(1);
    expect(report.filled).toHaveLength(0);
  });

  it('reports every required schema field as missing when absent', () => {
    const report = validateLibrary({ sounds: [{ id: 'bare' }] }, { baseDir: repoRoot });
    expect(report.ok).toBe(false);
    for (const field of ['environment', 'style', 'title', 'file', 'format', 'offline_available']) {
      expect(report.errors.some((e) => e.includes(`"${field}"`))).toBe(true);
    }
  });

  it('rejects an unknown environment and a bad style', () => {
    const report = validateLibrary(
      { sounds: [pendingSlot({ id: 'x', environment: 'lava', style: 'epic' })] },
      { baseDir: repoRoot },
    );
    expect(report.ok).toBe(false);
    expect(report.errors.some((e) => e.includes('not a known category'))).toBe(true);
    expect(report.errors.some((e) => e.includes('minimal|rich'))).toBe(true);
  });

  it('rejects duplicate ids', () => {
    const report = validateLibrary(
      { sounds: [pendingSlot(), pendingSlot()] },
      { baseDir: repoRoot },
    );
    expect(report.ok).toBe(false);
    expect(report.errors.some((e) => e.includes('duplicate id'))).toBe(true);
  });

  it('rejects offline_available:true whose file is missing', () => {
    const report = validateLibrary(
      {
        sounds: [
          pendingSlot({
            id: 'rain-ghost',
            file: 'assets/audio/rain/does-not-exist.ogg',
            duration_seconds: 120,
            // Must have provenance to be a legitimate bundled asset, but the
            // point of this test is the missing FILE.
            license: 'CC0',
            offline_available: true,
          }),
        ],
      },
      { baseDir: repoRoot },
    );
    expect(report.ok).toBe(false);
    expect(report.errors.some((e) => e.includes('not readable'))).toBe(true);
  });

  it('rejects an unbundled entry carrying fabricated license/creator', () => {
    const report = validateLibrary(
      {
        sounds: [
          pendingSlot({
            license: 'CC-BY 4.0',
            creator: 'Some Person',
            offline_available: false,
          }),
        ],
      },
      { baseDir: repoRoot },
    );
    expect(report.ok).toBe(false);
    expect(report.errors.some((e) => e.includes('"license"'))).toBe(true);
    expect(report.errors.some((e) => e.includes('"creator"'))).toBe(true);
  });

  it('rejects loop points outside [0, duration_seconds]', () => {
    const tooBig = validateLibrary(
      { sounds: [pendingSlot({ duration_seconds: 10, loop_start: 0, loop_end: 25 })] },
      { baseDir: repoRoot },
    );
    expect(tooBig.ok).toBe(false);
    expect(tooBig.errors.some((e) => e.includes('loop_end'))).toBe(true);

    const negative = validateLibrary(
      { sounds: [pendingSlot({ duration_seconds: 10, loop_start: -1, loop_end: 5 })] },
      { baseDir: repoRoot },
    );
    expect(negative.ok).toBe(false);
    expect(negative.errors.some((e) => e.includes('loop_start'))).toBe(true);

    const inverted = validateLibrary(
      { sounds: [pendingSlot({ duration_seconds: 10, loop_start: 8, loop_end: 3 })] },
      { baseDir: repoRoot },
    );
    expect(inverted.ok).toBe(false);
    expect(inverted.errors.some((e) => e.includes('before loop_start'))).toBe(true);
  });

  it('accepts a correctly-filled slot backed by its real file', () => {
    const report = validateLibrary({ sounds: [filledSlot()] }, { baseDir: repoRoot });
    expect(report.ok).toBe(true);
    expect(report.errors).toEqual([]);
    expect(report.filled).toHaveLength(1);
  });

  it('rejects a filled slot missing any of license/creator/source_url/attribution', () => {
    for (const field of ['license', 'creator', 'source_url', 'attribution']) {
      const withNull = validateLibrary(
        { sounds: [filledSlot({ [field]: null })] },
        { baseDir: repoRoot },
      );
      expect(withNull.ok).toBe(false);
      expect(
        withNull.errors.some((e) => e.includes(`"${field}"`) && e.includes('missing/empty')),
      ).toBe(true);

      const withEmpty = validateLibrary(
        { sounds: [filledSlot({ [field]: '   ' })] },
        { baseDir: repoRoot },
      );
      expect(withEmpty.ok).toBe(false);
      expect(
        withEmpty.errors.some((e) => e.includes(`"${field}"`) && e.includes('missing/empty')),
      ).toBe(true);
    }
  });

  it('rejects a filled slot whose declared channels contradict the real file', () => {
    const report = validateLibrary(
      { sounds: [filledSlot({ channels: 1 })] },
      { baseDir: repoRoot },
    );
    expect(report.ok).toBe(false);
    expect(report.errors.some((e) => e.includes('declared channels'))).toBe(true);
  });

  it('rejects a filled slot whose declared sample_rate contradicts the real file', () => {
    const report = validateLibrary(
      { sounds: [filledSlot({ sample_rate: 22050 })] },
      { baseDir: repoRoot },
    );
    expect(report.ok).toBe(false);
    expect(report.errors.some((e) => e.includes('declared sample_rate'))).toBe(true);
  });

  it('rejects a filled slot whose declared duration contradicts the real file', () => {
    const report = validateLibrary(
      { sounds: [filledSlot({ duration_seconds: 5, loop_end: 4 })] },
      { baseDir: repoRoot },
    );
    expect(report.ok).toBe(false);
    expect(report.errors.some((e) => e.includes('duration'))).toBe(true);
  });
});

describe('the committed data/sound-library.json', () => {
  const data = JSON.parse(readFileSync(libraryPath, 'utf8'));

  it('validates against the schema with no violations', () => {
    const report = validateFile(libraryPath);
    expect(report.errors).toEqual([]);
    expect(report.ok).toBe(true);
  });

  it('has 12-16 slots covering every Section 5.2 category', () => {
    expect(data.sounds.length).toBeGreaterThanOrEqual(12);
    expect(data.sounds.length).toBeLessThanOrEqual(16);
    const envs = new Set(data.sounds.map((s) => s.environment));
    for (const cat of KNOWN_ENVIRONMENTS) {
      expect(envs.has(cat)).toBe(true);
    }
  });

  it('uses only valid styles and unique ids', () => {
    const ids = data.sounds.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const s of data.sounds) {
      expect(KNOWN_STYLES).toContain(s.style);
    }
  });

  it('carries NO fabricated provenance on any unbundled slot', () => {
    for (const s of data.sounds) {
      if (s.offline_available === false) {
        for (const field of ['license', 'source_url', 'creator', 'attribution']) {
          const v = s[field];
          expect(v === null || v === '').toBe(true);
        }
      }
    }
  });
});

describe('validate-sound-library.mjs CLI (child process)', () => {
  it('exits 0 and prints a filled-vs-pending summary for the real catalogue', () => {
    const out = execFileSync('node', [scriptPath], { cwd: repoRoot, encoding: 'utf8' });
    expect(out).toContain('Total slots:');
    expect(out).toContain('Pending (offline_available:false, not acquired):');
    expect(out).toContain('VALIDATION PASSED');
  });

  it('exits non-zero on a library with a violation', () => {
    const bad = path.join(repoRoot, 'tests', 'storage', '.tmp-bad-library.json');
    writeFileSync(bad, JSON.stringify({ sounds: [pendingSlot({ license: 'CC-BY' })] }));
    let code = 0;
    try {
      execFileSync('node', [scriptPath, bad], { cwd: repoRoot, encoding: 'utf8' });
    } catch (err) {
      code = err.status;
    } finally {
      unlinkSync(bad);
    }
    expect(code).toBe(1);
  });
});

describe('AudioLibraryStorage state model', () => {
  let store;
  const entries = [
    { id: 'rain-minimal', offline_available: false },
    { id: 'ocean-rich', offline_available: true, file: 'assets/audio/ocean/ocean-rich.ogg' },
  ];

  beforeEach(() => {
    store = new AudioLibraryStorage();
    store.registerAll(entries);
  });

  it('starts an unbundled slot as MISSING and a bundled slot as ONLINE', () => {
    expect(store.getStatus('rain-minimal')).toBe(DownloadStatus.MISSING);
    expect(store.getStatus('ocean-rich')).toBe(DownloadStatus.ONLINE);
  });

  it('refuses to download a MISSING slot (never fakes availability)', async () => {
    await expect(store.download('rain-minimal')).rejects.toThrow(/cannot download/i);
    expect(store.getStatus('rain-minimal')).toBe(DownloadStatus.MISSING);
  });

  it('moves ONLINE -> DOWNLOADING -> OFFLINE with an injected downloader', async () => {
    const seen = [];
    store = new AudioLibraryStorage({ onChange: (e) => seen.push(e.status) });
    store.registerAll(entries);
    const result = await store.download('ocean-rich', { downloader: async () => {} });
    expect(result).toBe(DownloadStatus.OFFLINE);
    expect(store.getStatus('ocean-rich')).toBe(DownloadStatus.OFFLINE);
    expect(seen).toContain(DownloadStatus.DOWNLOADING);
    expect(seen).toContain(DownloadStatus.OFFLINE);
  });

  it('marks FAILED when the downloader rejects, and can retry', async () => {
    let attempts = 0;
    const flaky = async () => {
      attempts += 1;
      if (attempts === 1) throw new Error('network blip');
    };
    const status = await store.download('ocean-rich', { downloader: flaky });
    expect(status).toBe(DownloadStatus.FAILED);
    const retried = await store.retry('ocean-rich', { downloader: flaky });
    expect(retried).toBe(DownloadStatus.OFFLINE);
  });

  it('de-duplicates concurrent downloads of the same slot', async () => {
    let calls = 0;
    const slow = () => new Promise((r) => { calls += 1; setTimeout(r, 5); });
    const [a, b] = await Promise.all([
      store.download('ocean-rich', { downloader: slow }),
      store.download('ocean-rich', { downloader: slow }),
    ]);
    expect(a).toBe(DownloadStatus.OFFLINE);
    expect(b).toBe(DownloadStatus.OFFLINE);
    expect(calls).toBe(1);
  });

  it('remove() returns an OFFLINE slot to ONLINE', async () => {
    await store.download('ocean-rich', { downloader: async () => {} });
    const status = await store.remove('ocean-rich', { remover: async () => {} });
    expect(status).toBe(DownloadStatus.ONLINE);
  });

  it('restores a remembered offline choice only when a real file backs it', () => {
    const prefs = (() => {
      const m = new Map();
      return { get: (k) => m.get(k), set: (k, v) => m.set(k, v) };
    })();
    const s1 = new AudioLibraryStorage({ preferences: prefs });
    s1.registerAll(entries);
    // Pretend the user had kept both slots offline previously.
    prefs.set('stillness.offlineSlots', ['rain-minimal', 'ocean-rich']);
    const s2 = new AudioLibraryStorage({ preferences: prefs });
    s2.registerAll(entries);
    // The bundled slot is restored to OFFLINE; the MISSING one is NOT faked.
    expect(s2.getStatus('ocean-rich')).toBe(DownloadStatus.OFFLINE);
    expect(s2.getStatus('rain-minimal')).toBe(DownloadStatus.MISSING);
  });
});
