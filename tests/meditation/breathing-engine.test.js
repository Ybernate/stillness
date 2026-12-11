import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  BreathingEngine,
  BREATHING_PRESETS,
  BREATH_PHASES,
  normalizePhases,
} from '../../js/meditation/breathing-engine.js';

/**
 * These tests use vitest fake timers. With fake timers vi also controls
 * Date.now(), and advancing timers advances the mocked clock, so the engine's
 * wall-clock math (default now = Date.now, default setTimer = setTimeout) and
 * its scheduled phase ends stay in lockstep.
 */

/** Collect phase-change phases emitted while advancing the clock. */
function record(engine) {
  const phases = [];
  const events = [];
  engine.on((e) => {
    events.push(e);
    if (e.type === 'phase-change') phases.push(e.phase);
  });
  return { phases, events };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('BreathingEngine phase machine', () => {
  it('skips zero-duration phases so holds/rests are never forced', () => {
    // Gentle: 4 in / 0 hold / 6 out / 0 rest => only inhale + exhale run.
    const engine = new BreathingEngine({ phases: { inhale: 4, hold: 0, exhale: 6, rest: 0 } });
    expect(engine.activePhases).toEqual(['inhale', 'exhale']);
  });

  it('emits the first phase immediately on start', () => {
    const engine = new BreathingEngine({ phases: { inhale: 4, exhale: 6 } });
    const { phases } = record(engine);
    engine.start();
    expect(phases).toEqual(['inhale']);
    expect(engine.phase).toBe('inhale');
  });

  it('transitions between phases on the exact per-phase timing', () => {
    const engine = new BreathingEngine({ phases: { inhale: 4, exhale: 6 } });
    const { phases } = record(engine);
    engine.start();

    // Just before the inhale ends there is no transition yet.
    vi.advanceTimersByTime(3999);
    expect(phases).toEqual(['inhale']);
    // At 4s the exhale begins.
    vi.advanceTimersByTime(1);
    expect(phases).toEqual(['inhale', 'exhale']);
    expect(engine.phase).toBe('exhale');

    // Exhale runs 6s; just before it ends we are still exhaling.
    vi.advanceTimersByTime(5999);
    expect(engine.phase).toBe('exhale');
    // At 6s it loops back to inhale (cycle 1 complete).
    vi.advanceTimersByTime(1);
    expect(phases).toEqual(['inhale', 'exhale', 'inhale']);
    expect(engine.cycleCount).toBe(1);
  });

  it('honors custom per-phase timings including an optional hold + rest', () => {
    const engine = new BreathingEngine({ phases: { inhale: 3, hold: 2, exhale: 5, rest: 1 } });
    const { phases } = record(engine);
    engine.start();
    expect(engine.activePhases).toEqual(['inhale', 'hold', 'exhale', 'rest']);

    vi.advanceTimersByTime(3000); // -> hold
    expect(engine.phase).toBe('hold');
    vi.advanceTimersByTime(2000); // -> exhale
    expect(engine.phase).toBe('exhale');
    vi.advanceTimersByTime(5000); // -> rest
    expect(engine.phase).toBe('rest');
    vi.advanceTimersByTime(1000); // -> inhale (next cycle)
    expect(engine.phase).toBe('inhale');
    expect(phases).toEqual(['inhale', 'hold', 'exhale', 'rest', 'inhale']);
  });
});

describe('BreathingEngine presets', () => {
  it('box preset is 4/4/4/4 with hold and rest present', () => {
    const engine = new BreathingEngine();
    engine.applyPreset('box');
    expect(engine.phases).toEqual({ inhale: 4, hold: 4, exhale: 4, rest: 4 });
    expect(engine.activePhases).toEqual(['inhale', 'hold', 'exhale', 'rest']);
  });

  it('extended-exhale preset is 4 in / 6 out with no holds', () => {
    const engine = new BreathingEngine();
    engine.applyPreset('extended-exhale');
    expect(engine.phases).toEqual({ inhale: 4, hold: 0, exhale: 6, rest: 0 });
    expect(engine.activePhases).toEqual(['inhale', 'exhale']);
  });

  it('gentle preset is a soft 4 in / 6 out', () => {
    expect(BREATHING_PRESETS.gentle.phases).toEqual({ inhale: 4, hold: 0, exhale: 6, rest: 0 });
  });

  it('box vs extended-exhale actually differ in their active phases', () => {
    const box = new BreathingEngine();
    box.applyPreset('box');
    const ext = new BreathingEngine();
    ext.applyPreset('extended-exhale');
    expect(box.activePhases).not.toEqual(ext.activePhases);
  });

  it('throws on an unknown preset', () => {
    const engine = new BreathingEngine();
    expect(() => engine.applyPreset('nope')).toThrow(/preset/i);
  });
});

describe('BreathingEngine pause / resume', () => {
  it('freezes a phase on pause and continues it on resume', () => {
    const engine = new BreathingEngine({ phases: { inhale: 4, exhale: 6 } });
    const { phases } = record(engine);
    engine.start();

    vi.advanceTimersByTime(1000); // 1s into the inhale (3s left)
    engine.pause();
    expect(engine.state).toBe('paused');
    expect(engine.phaseRemainingSeconds()).toBe(3);

    // While paused, time does not advance the cycle.
    vi.advanceTimersByTime(10000);
    expect(engine.phase).toBe('inhale');
    expect(phases).toEqual(['inhale']);

    engine.resume();
    // The remaining 3s of the inhale still have to elapse.
    vi.advanceTimersByTime(2999);
    expect(engine.phase).toBe('inhale');
    vi.advanceTimersByTime(1);
    expect(engine.phase).toBe('exhale');
  });

  it('pause is a no-op when not running', () => {
    const engine = new BreathingEngine();
    expect(() => engine.pause()).not.toThrow();
    expect(engine.state).toBe('idle');
  });
});

describe('BreathingEngine session length + end', () => {
  it('completes once the total session duration is reached', () => {
    // 4+6 = 10s per cycle; a 20s session should stop at the 2-cycle boundary.
    const engine = new BreathingEngine({ phases: { inhale: 4, exhale: 6 }, sessionSeconds: 20 });
    const seen = [];
    engine.on((e) => seen.push(e.type));
    engine.start();
    vi.advanceTimersByTime(20000);
    expect(engine.state).toBe('ended');
    expect(seen).toContain('complete');
  });

  it('ends cleanly on end() and emits a single end event', () => {
    const engine = new BreathingEngine({ phases: { inhale: 4, exhale: 6 } });
    const ends = [];
    engine.on((e) => {
      if (e.type === 'end') ends.push(e);
    });
    engine.start();
    vi.advanceTimersByTime(2000);
    engine.end();
    engine.end(); // idempotent
    expect(engine.state).toBe('ended');
    expect(ends).toHaveLength(1);
    // No further transitions after end.
    const engine2 = new BreathingEngine({ phases: { inhale: 4, exhale: 6 } });
    const phases = [];
    engine2.on((e) => e.type === 'phase-change' && phases.push(e.phase));
    engine2.start();
    engine2.end();
    vi.advanceTimersByTime(20000);
    expect(phases).toEqual(['inhale']);
  });

  it('ends quietly when every phase duration is zero (nothing to pace)', () => {
    const engine = new BreathingEngine({ phases: { inhale: 0, hold: 0, exhale: 0, rest: 0 } });
    const seen = [];
    engine.on((e) => seen.push(e));
    engine.start();
    expect(engine.state).toBe('ended');
    expect(seen[0]).toMatchObject({ type: 'end', reason: 'empty' });
  });
});

describe('normalizePhases', () => {
  it('drops negative/non-finite values back to safe defaults', () => {
    expect(normalizePhases({ inhale: -3, exhale: 'x' })).toEqual({
      inhale: 4,
      hold: 0,
      exhale: 6,
      rest: 0,
    });
  });

  it('BREATH_PHASES is the canonical cycle order', () => {
    expect(BREATH_PHASES).toEqual(['inhale', 'hold', 'exhale', 'rest']);
  });
});
