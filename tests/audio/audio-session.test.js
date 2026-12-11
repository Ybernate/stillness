import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { installWebAudioMock } from '../setup/web-audio-mock.js';
import { AudioEngine } from '../../js/audio/audio-engine.js';
import { AudioSession } from '../../js/audio/audio-session.js';
import { AtmosphereEngine } from '../../js/audio/atmosphere-engine.js';

let restore;

beforeEach(() => {
  restore = installWebAudioMock();
});

afterEach(() => {
  restore();
});

describe('AudioEngine single-context lifecycle', () => {
  it('creates the context lazily (not before init)', async () => {
    const engine = new AudioEngine();
    expect(engine.context).toBeNull();
    expect(engine.state).toBe('closed');
    await engine.init();
    expect(engine.context).not.toBeNull();
    expect(engine.state).toBe('running');
  });

  it('never creates a duplicate context on repeated init()', async () => {
    const engine = new AudioEngine();
    await engine.init();
    const first = engine.context;
    await engine.init();
    expect(engine.context).toBe(first);
  });

  it('teardown closes the context and disconnects master input', async () => {
    const engine = new AudioEngine();
    await engine.init();
    await engine.teardown();
    expect(engine.context).toBeNull();
    expect(engine.masterInput).toBeNull();
  });

  it('surfaces interruption via listener and reports interrupted state', async () => {
    const engine = new AudioEngine();
    await engine.init();
    let fired = false;
    engine.onInterruption(() => {
      fired = true;
    });
    engine.notifyInterruption();
    expect(fired).toBe(true);
    expect(engine.state).toBe('interrupted');
  });
});

describe('AudioSession orchestration and lifecycle', () => {
  it('builds all three layers through the mixer on start', async () => {
    const session = new AudioSession({ fadeOut: 0 });
    await session.start();
    expect(session.mixer).not.toBeNull();
    expect(session.binaural).not.toBeNull();
    expect(session.nature).not.toBeNull();
    expect(session.atmosphere).not.toBeNull();
    expect(session.state).toBe('running');
    await session.teardown();
  });

  it('(e) start fades the master gain in with a scheduled ramp (no abrupt set)', async () => {
    const session = new AudioSession();
    await session.start();
    const events = session.mixer.masterGain.gain.events.map((e) => e.type);
    expect(events).toContain('linearRampToValueAtTime');
    await session.teardown();
  });

  it('start() while running is a no-op (no duplicate playback)', async () => {
    const session = new AudioSession();
    await session.start();
    const firstMixer = session.mixer;
    const firstBinaural = session.binaural;
    await session.start();
    expect(session.mixer).toBe(firstMixer);
    expect(session.binaural).toBe(firstBinaural);
    await session.teardown();
  });

  it('(e) stop schedules a fade-out ramp to zero', async () => {
    const session = new AudioSession({ fadeOut: 0.01 });
    await session.start();
    session.stop();
    const events = session.mixer.masterGain.gain.events;
    const last = events[events.length - 1];
    expect(last.type).toBe('linearRampToValueAtTime');
    expect(last.value).toBe(0);
    await session.teardown();
  });

  it('cleans up layers and timers on interruption, moving to paused', async () => {
    const session = new AudioSession();
    await session.start();
    session.binaural.start();
    const oscL = session.binaural.oscL;

    session.engine.notifyInterruption();

    expect(oscL.stopped).toBe(true);
    expect(session.binaural.isPlaying).toBe(false);
    expect(session.state).toBe('paused');
    await session.teardown();
  });

  it('resume() after pause restores running state with a fade-in', async () => {
    const session = new AudioSession();
    await session.start();
    await session.pause();
    expect(session.state).toBe('paused');
    await session.resume();
    expect(session.state).toBe('running');
    await session.teardown();
  });
});

describe('AtmosphereEngine procedural textures', () => {
  it('builds voices for a texture and guards against duplicate starts', () => {
    const ctx = new AudioContext();
    const atmo = new AtmosphereEngine(ctx, ctx.createGain());
    atmo.start('drone');
    const firstVoices = atmo._voices.slice();
    expect(firstVoices.length).toBeGreaterThan(0);
    atmo.start('drone'); // same texture while playing -> no-op
    expect(atmo._voices).toEqual(firstVoices);
    atmo.teardown();
  });

  it('(c) mute leaves the layer gain at zero and unmute restores volume', () => {
    const ctx = new AudioContext();
    const atmo = new AtmosphereEngine(ctx, ctx.createGain());
    atmo.setVolume(80);
    atmo.setMuted(true);
    expect(atmo.layerGain.gain.value).toBe(0);
    atmo.setMuted(false);
    expect(atmo.layerGain.gain.value).toBeCloseTo(0.8);
    atmo.teardown();
  });

  it('rejects unknown textures (so nothing can masquerade as nature)', () => {
    const ctx = new AudioContext();
    const atmo = new AtmosphereEngine(ctx, ctx.createGain());
    expect(() => atmo.start('rain')).toThrow();
    atmo.teardown();
  });

  it('stop() releases all voices', () => {
    const ctx = new AudioContext();
    const atmo = new AtmosphereEngine(ctx, ctx.createGain());
    atmo.start('pad');
    const oscillators = atmo._voices.filter((v) => v.kind === 'oscillator');
    atmo.stop();
    expect(atmo._voices).toHaveLength(0);
    expect(oscillators.every((o) => o.stopped)).toBe(true);
  });
});
