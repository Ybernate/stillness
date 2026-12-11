import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { installWebAudioMock } from '../setup/web-audio-mock.js';
import { Mixer, LAYERS } from '../../js/audio/mixer.js';

let restore;
let ctx;

beforeEach(() => {
  restore = installWebAudioMock();
  ctx = new AudioContext();
});

afterEach(() => {
  restore();
});

describe('Mixer bus topology and gain independence', () => {
  it('(d) routes each layer -> master gain -> limiter -> destination', () => {
    const mixer = new Mixer(ctx, ctx.destination);

    // Master gain present with conservative headroom (< 1).
    expect(mixer.masterGain.kind).toBe('gain');
    expect(mixer.masterGain.gain.value).toBeLessThan(1);
    expect(mixer.masterGain.gain.value).toBeGreaterThan(0);

    // Limiter present and is a dynamics compressor between master and dest.
    expect(mixer.limiter.kind).toBe('dynamicsCompressor');
    expect(
      mixer.masterGain.connections.some((e) => e.destination === mixer.limiter),
    ).toBe(true);
    expect(
      mixer.limiter.connections.some((e) => e.destination === ctx.destination),
    ).toBe(true);

    // Every layer gain feeds the master gain.
    for (const name of LAYERS) {
      const g = mixer.layerInput(name);
      expect(g.connections.some((e) => e.destination === mixer.masterGain)).toBe(true);
    }
  });

  it('(c) muting one layer leaves the others unchanged', () => {
    const mixer = new Mixer(ctx, ctx.destination);
    mixer.setLayerMuted('binaural', true);

    expect(mixer.layerInput('binaural').gain.value).toBe(0);
    expect(mixer.layerInput('nature').gain.value).toBe(1);
    expect(mixer.layerInput('atmosphere').gain.value).toBe(1);
  });

  it('(c) layer volumes operate independently', () => {
    const mixer = new Mixer(ctx, ctx.destination);
    mixer.setLayerGain('nature', 0.3);
    expect(mixer.layerInput('nature').gain.value).toBeCloseTo(0.3);
    expect(mixer.layerInput('binaural').gain.value).toBe(1);
    expect(mixer.layerInput('atmosphere').gain.value).toBe(1);
  });

  it('(e) gain changes are scheduled (setTargetAtTime), never abrupt writes', () => {
    const mixer = new Mixer(ctx, ctx.destination);
    mixer.setMasterGain(0.5);
    const events = mixer.masterGain.gain.events.map((e) => e.type);
    expect(events).toContain('setTargetAtTime');
  });

  it('master mute remembers the pre-mute level on unmute', () => {
    const mixer = new Mixer(ctx, ctx.destination);
    mixer.setMasterGain(0.5);
    mixer.setMuted(true);
    expect(mixer.masterGain.gain.value).toBe(0);
    mixer.setMuted(false);
    expect(mixer.masterGain.gain.value).toBeCloseTo(0.5);
  });

  it('limiter is configured as a peak limiter (high ratio, fast attack)', () => {
    const mixer = new Mixer(ctx, ctx.destination);
    expect(mixer.limiter.ratio.value).toBeGreaterThanOrEqual(12);
    expect(mixer.limiter.attack.value).toBeLessThanOrEqual(0.01);
  });
});
