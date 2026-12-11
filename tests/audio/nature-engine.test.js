import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { installWebAudioMock } from '../setup/web-audio-mock.js';
import { NatureEngine } from '../../js/audio/nature-engine.js';

let restore;
let ctx;

beforeEach(() => {
  restore = installWebAudioMock();
  ctx = new AudioContext();
});

afterEach(() => {
  restore();
});

function makeEngine(overrides = {}) {
  const states = [];
  const options = {
    onState: (evt) => states.push(evt),
    ...overrides,
  };
  const engine = new NatureEngine(ctx, ctx.createGain(), options);
  return { engine, states };
}

describe('NatureEngine lazy loading and state handling', () => {
  it('registers a track WITHOUT fetching or decoding it (lazy)', async () => {
    let fetchCalls = 0;
    const { engine } = makeEngine({
      fetchAudio: async () => {
        fetchCalls += 1;
        return new ArrayBuffer(8);
      },
    });
    engine.register({ id: 'rain-1', url: '/audio/rain/rain-1.mp3', offlineAvailable: true });
    expect(fetchCalls).toBe(0); // nothing loaded at registration time
    expect(engine.getState('rain-1')).toBe('idle');
  });

  it('(i) a missing file surfaces an error/missing STATE rather than throwing', async () => {
    const { engine, states } = makeEngine({
      fetchAudio: async () => {
        const err = new Error('not found');
        err.status = 404;
        throw err;
      },
    });
    engine.register({ id: 'ocean-1', url: '/audio/ocean/ocean-1.mp3', offlineAvailable: true });

    // Must resolve (not reject) and leave the track in an explicit state.
    const buffer = await engine.load('ocean-1');
    expect(buffer).toBeNull();
    expect(engine.getState('ocean-1')).toBe('missing');
    expect(states.some((s) => s.state === 'missing')).toBe(true);
  });

  it('(i) a non-404 failure surfaces an error state, not a throw', async () => {
    const { engine } = makeEngine({
      fetchAudio: async () => {
        throw new Error('network blip');
      },
    });
    engine.register({ id: 'wind-1', url: '/audio/wind/wind-1.mp3', offlineAvailable: true });
    const result = await engine.load('wind-1');
    expect(result).toBeNull();
    expect(engine.getState('wind-1')).toBe('error');
  });

  it('a track marked offlineAvailable:false registers as missing with no fabricated playback', async () => {
    const { engine } = makeEngine();
    const state = engine.register({ id: 'forest-1', offlineAvailable: false });
    expect(state).toBe('missing');
    const played = await engine.play('forest-1');
    expect(played).toBe(false);
    expect(engine.getState('forest-1')).toBe('missing');
  });

  it('(h) repeated play() does not create duplicate buffer sources', async () => {
    const { engine } = makeEngine({
      fetchAudio: async () => new ArrayBuffer(8),
    });
    engine.register({ id: 'rain-1', url: '/audio/rain/rain-1.mp3', offlineAvailable: true });

    await engine.play('rain-1');
    const firstSource = engine._tracks.get('rain-1').source;
    await engine.play('rain-1'); // already playing -> no-op
    expect(engine._tracks.get('rain-1').source).toBe(firstSource);

    const sourceCount = ctx.createdNodes.filter((n) => n.kind === 'bufferSource').length;
    expect(sourceCount).toBe(1);
  });

  it('(h) pause then play reuses a single source at a time (no stacking)', async () => {
    const { engine } = makeEngine({
      fetchAudio: async () => new ArrayBuffer(8),
    });
    engine.register({ id: 'rain-1', url: '/audio/rain/rain-1.mp3', offlineAvailable: true });

    await engine.play('rain-1');
    engine.pause('rain-1');
    expect(engine._tracks.get('rain-1').source).toBeNull();
    await engine.play('rain-1');

    // Each live playback has exactly one source; the paused one was disposed.
    expect(engine._tracks.get('rain-1').source).not.toBeNull();
  });

  it('loads and caches the decoded buffer; repeat play does not refetch', async () => {
    let fetchCalls = 0;
    const { engine } = makeEngine({
      fetchAudio: async () => {
        fetchCalls += 1;
        return new ArrayBuffer(8);
      },
    });
    engine.register({ id: 'rain-1', url: '/audio/rain/rain-1.mp3', offlineAvailable: true });
    await engine.load('rain-1');
    await engine.load('rain-1');
    expect(fetchCalls).toBe(1);
    expect(engine.getState('rain-1')).toBe('ready');
  });

  it('applies metadata loop points for seamless looping', async () => {
    const { engine } = makeEngine({
      fetchAudio: async () => new ArrayBuffer(8),
    });
    engine.register({
      id: 'rain-1',
      url: '/audio/rain/rain-1.mp3',
      offlineAvailable: true,
      loop: true,
      loopStart: 0.2,
      loopEnd: 0.8,
    });
    await engine.play('rain-1');
    const source = engine._tracks.get('rain-1').source;
    expect(source.loop).toBe(true);
    expect(source.loopStart).toBeCloseTo(0.2);
    expect(source.loopEnd).toBeCloseTo(0.8);
  });
});
