/**
 * AudioVisualizer tests: it must only READ the analyser (frequency + time
 * domain), draw an idle baseline when no analyser is present, and never attempt
 * any control-style method. jsdom-based; not device-verified.
 */

import { describe, it, expect, vi } from 'vitest';
import { AudioVisualizer } from '../../js/visuals/audio-visualizer.js';

function makeContext2d() {
  return {
    clearRect: vi.fn(),
    fillRect: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke: vi.fn(),
  };
}

function makeRenderCtx(analyser) {
  const ctx = makeContext2d();
  return {
    rc: {
      ctx,
      canvas: { width: 600, height: 320 },
      getState: () => ({}),
      getAnalyser: () => analyser,
      size: () => ({ width: 600, height: 320 }),
    },
    ctx,
  };
}

describe('AudioVisualizer', () => {
  it('reads frequency and time-domain data read-only and never controls audio', () => {
    // An analyser that ONLY exposes read methods. If the visual tried to call a
    // control method it would throw (undefined is not a function).
    const analyser = {
      frequencyBinCount: 32,
      getByteFrequencyData: vi.fn((arr) => arr.fill(10)),
      getByteTimeDomainData: vi.fn((arr) => arr.fill(130)),
    };
    const { rc, ctx } = makeRenderCtx(analyser);
    const viz = new AudioVisualizer(rc);

    expect(() => viz.render(100, {})).not.toThrow();
    expect(analyser.getByteFrequencyData).toHaveBeenCalledTimes(1);
    expect(analyser.getByteTimeDomainData).toHaveBeenCalledTimes(1);
    expect(ctx.stroke).toHaveBeenCalled(); // drew the waveform
  });

  it('draws a calm idle baseline when no analyser is available', () => {
    const { rc, ctx } = makeRenderCtx(null);
    const viz = new AudioVisualizer(rc);
    expect(() => viz.render(0, {})).not.toThrow();
    // Idle path: clears, fills background, draws a single baseline stroke.
    expect(ctx.clearRect).toHaveBeenCalled();
    expect(ctx.stroke).toHaveBeenCalled();
  });
});
