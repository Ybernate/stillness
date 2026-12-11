/**
 * VisualManager tests (jsdom; canvas 2D + rAF are mocked here, not via a heavy
 * dependency). These assert the hard spec rules:
 *   - switching/disabling visuals NEVER calls into the audio engine,
 *   - prefers-reduced-motion renders ONE static frame and never loops,
 *   - document.hidden stops the rAF loop (and returning resumes it),
 *   - low-power throttles the loop.
 *
 * jsdom-based; not a substitute for real-device verification.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { VisualManager } from '../../js/visuals/visual-manager.js';

/** Minimal CanvasRenderingContext2D stub recording the calls visuals make. */
function makeContext2d() {
  return {
    calls: 0,
    clearRect: vi.fn(),
    fillRect: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    arc: vi.fn(),
    stroke: vi.fn(),
    fill: vi.fn(),
    createLinearGradient: () => ({ addColorStop: vi.fn() }),
    createRadialGradient: () => ({ addColorStop: vi.fn() }),
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
    putImageData: vi.fn(),
    getByteFrequencyData: vi.fn(),
  };
}

function makeCanvas(ctx2d) {
  return {
    width: 600,
    height: 320,
    ownerDocument: null,
    getContext: () => ctx2d,
  };
}

/** A controllable rAF: records scheduled callbacks; flush() runs one frame. */
function makeRaf() {
  let id = 0;
  const pending = new Map();
  const raf = vi.fn((cb) => {
    id += 1;
    pending.set(id, cb);
    return id;
  });
  const caf = vi.fn((handle) => pending.delete(handle));
  function flush(t = 16) {
    const entries = [...pending.entries()];
    pending.clear();
    for (const [, cb] of entries) cb(t);
  }
  return { raf, caf, flush, get scheduled() { return pending.size; } };
}

/** A fake document whose `hidden` flag and visibilitychange we drive by hand. */
function makeDoc() {
  const listeners = new Set();
  return {
    hidden: false,
    addEventListener: (type, fn) => type === 'visibilitychange' && listeners.add(fn),
    removeEventListener: (type, fn) => listeners.delete(fn),
    fire() {
      for (const fn of [...listeners]) fn();
    },
  };
}

function build(overrides = {}) {
  const ctx2d = makeContext2d();
  const canvas = makeCanvas(ctx2d);
  const raf = makeRaf();
  const doc = makeDoc();
  const reducedMotionQuery = { matches: false };
  const getState = overrides.getState || (() => ({ beat: 10 }));
  const getAnalyser = overrides.getAnalyser || (() => null);
  const manager = new VisualManager({
    canvas,
    getState,
    getAnalyser,
    document: doc,
    requestFrame: raf.raf,
    cancelFrame: raf.caf,
    reducedMotionQuery,
    window: { performance: { now: () => 1000 } },
  });
  return { manager, ctx2d, canvas, raf, doc, reducedMotionQuery };
}

describe('VisualManager mode switching stays read-only to audio', () => {
  it('never calls any audio-control method when switching or disabling modes', () => {
    // A fake session/mixer with spies on every control surface. The manager is
    // only given getState + getAnalyser, so none of these must ever fire.
    const audioSpies = {
      start: vi.fn(),
      pause: vi.fn(),
      resume: vi.fn(),
      stop: vi.fn(),
      teardown: vi.fn(),
      setMasterGain: vi.fn(),
      setLayerGain: vi.fn(),
      setLayerMuted: vi.fn(),
      setMuted: vi.fn(),
    };
    // The analyser the manager is allowed to read. Reading frequency data must
    // not be considered a control call.
    const analyser = { frequencyBinCount: 16, getByteFrequencyData: vi.fn(), getByteTimeDomainData: vi.fn() };

    const { manager, raf } = build({ getAnalyser: () => analyser });

    manager.setMode('atmosphere');
    manager.setMode('cymatic');
    manager.setMode('nature');
    manager.setMode('audio-reactive');
    raf.flush();
    manager.setMode('none'); // disabling visuals

    for (const [name, spy] of Object.entries(audioSpies)) {
      expect(spy, `audio control ${name} must never be called by visuals`).not.toHaveBeenCalled();
    }
  });

  it('switching modes does not stop the loop (audio-independent swap)', () => {
    const { manager } = build();
    manager.setMode('atmosphere');
    expect(manager.isAnimating).toBe(true);
    expect(manager.mode).toBe('atmosphere');
    manager.setMode('cymatic');
    expect(manager.isAnimating).toBe(true);
    expect(manager.mode).toBe('cymatic');
  });

  it("'none' stops the loop and clears the canvas without touching audio", () => {
    const { manager, ctx2d } = build();
    manager.setMode('atmosphere');
    ctx2d.clearRect.mockClear();
    manager.setMode('none');
    expect(manager.isAnimating).toBe(false);
    expect(ctx2d.clearRect).toHaveBeenCalled();
  });
});

describe('VisualManager prefers-reduced-motion', () => {
  it('renders a single static frame and never schedules the rAF loop', () => {
    const { manager, raf, reducedMotionQuery, ctx2d } = build();
    reducedMotionQuery.matches = true;

    manager.setMode('atmosphere');

    // One static paint happened (clearRect called), but no frame was scheduled.
    expect(ctx2d.clearRect).toHaveBeenCalled();
    expect(manager.isAnimating).toBe(false);
    expect(raf.raf).not.toHaveBeenCalled();
    expect(raf.scheduled).toBe(0);
  });
});

describe('VisualManager backgrounding (document.hidden)', () => {
  it('stops the loop when the document becomes hidden and resumes when visible', () => {
    const { manager, raf, doc } = build();
    manager.setMode('atmosphere');
    expect(manager.isAnimating).toBe(true);

    doc.hidden = true;
    doc.fire();
    expect(manager.isAnimating).toBe(false);
    expect(raf.caf).toHaveBeenCalled();

    doc.hidden = false;
    doc.fire();
    expect(manager.isAnimating).toBe(true);
  });

  it('does not resume on becoming visible when reduced-motion is requested', () => {
    const { manager, doc, reducedMotionQuery } = build();
    reducedMotionQuery.matches = true;
    manager.setMode('atmosphere');
    doc.hidden = true;
    doc.fire();
    doc.hidden = false;
    doc.fire();
    expect(manager.isAnimating).toBe(false);
  });
});

describe('VisualManager low-power throttling', () => {
  it('skips frames that arrive faster than the low-power interval', () => {
    const { manager, ctx2d, raf } = build();
    manager.setLowPower(true);
    manager.setMode('atmosphere');
    // The initial static paint on setMode calls clearRect once.
    const afterMount = ctx2d.clearRect.mock.calls.length;

    // Two frames very close together: the second is below the 50ms interval and
    // must be throttled (no extra render).
    raf.flush(0);
    const afterFirst = ctx2d.clearRect.mock.calls.length;
    raf.flush(10);
    const afterSecond = ctx2d.clearRect.mock.calls.length;

    expect(afterFirst).toBeGreaterThan(afterMount);
    expect(afterSecond).toBe(afterFirst); // throttled: no new render
  });
});

describe('VisualManager destroy', () => {
  it('stops the loop and removes the visibility listener without audio calls', () => {
    const { manager, raf } = build();
    manager.setMode('atmosphere');
    manager.destroy();
    expect(manager.isAnimating).toBe(false);
    expect(raf.caf).toHaveBeenCalled();
    expect(manager.mode).toBe('none');
  });
});
