/**
 * Read-only analyser-tap tests.
 *
 * The audio-reactive visual needs an AnalyserNode, but it must be a PARALLEL,
 * read-only measurement tap that does not alter the existing audio routing
 * (layers -> master -> limiter -> destination). These tests assert the tap is
 * parallel, reused, and that disabling visuals leaves the audio session
 * completely untouched.
 *
 * jsdom-based with the hand-written Web Audio mock; not device-verified.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { installWebAudioMock } from '../setup/web-audio-mock.js';
import { Mixer } from '../../js/audio/mixer.js';
import { AudioSession } from '../../js/audio/audio-session.js';

let restore;

beforeEach(() => {
  restore = installWebAudioMock();
});

afterEach(() => {
  restore();
});

describe('Mixer read-only analyser tap', () => {
  it('connects an analyser in parallel off the master gain', () => {
    const ctx = new AudioContext();
    const mixer = new Mixer(ctx, ctx.destination);
    const analyser = mixer.tapAnalyser();

    expect(analyser.kind).toBe('analyser');
    // Master gain now feeds BOTH the limiter (main path) and the analyser (tap).
    const masterTargets = mixer.masterGain.connections.map((e) => e.destination);
    expect(masterTargets).toContain(mixer.limiter);
    expect(masterTargets).toContain(analyser);
  });

  it('does not change the main output routing (limiter -> destination intact)', () => {
    const ctx = new AudioContext();
    const mixer = new Mixer(ctx, ctx.destination);
    mixer.tapAnalyser();
    // The analyser is a dead-end sink: it never connects onward to destination.
    const analyser = mixer.tapAnalyser();
    expect(analyser.connections.length).toBe(0);
    expect(mixer.limiter.connections.some((e) => e.destination === ctx.destination)).toBe(true);
  });

  it('reuses the same analyser node on repeated taps', () => {
    const ctx = new AudioContext();
    const mixer = new Mixer(ctx, ctx.destination);
    const a = mixer.tapAnalyser();
    const b = mixer.tapAnalyser();
    expect(a).toBe(b);
    // Only one extra edge off master gain was added (plus the limiter edge).
    const toAnalyser = mixer.masterGain.connections.filter((e) => e.destination === a);
    expect(toAnalyser.length).toBe(1);
  });
});

describe('AudioSession.getAnalyser', () => {
  it('returns null before the graph is built', () => {
    const session = new AudioSession();
    expect(session.getAnalyser()).toBe(null);
  });

  it('returns a read-only analyser once started', async () => {
    const session = new AudioSession();
    await session.start();
    const analyser = session.getAnalyser();
    expect(analyser).toBeTruthy();
    expect(analyser.kind).toBe('analyser');
    await session.teardown();
  });
});

describe('Disabling visuals leaves the audio session untouched', () => {
  it('does not call any session control method when visuals stop reading', async () => {
    const session = new AudioSession();
    await session.start();

    // Spy on every control surface of the live session + mixer.
    const spies = [
      vi.spyOn(session, 'pause'),
      vi.spyOn(session, 'resume'),
      vi.spyOn(session, 'stop'),
      vi.spyOn(session.mixer, 'setMasterGain'),
      vi.spyOn(session.mixer, 'setLayerGain'),
      vi.spyOn(session.mixer, 'setMuted'),
    ];

    // Simulate the visual layer's entire interaction: fetch the analyser and
    // read from it. That is the ONLY thing visuals ever do to audio.
    const analyser = session.getAnalyser();
    const buf = new Uint8Array(analyser.frequencyBinCount);
    analyser.getByteFrequencyData(buf);
    analyser.getByteTimeDomainData(buf);

    expect(session.state).toBe('running');
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();

    await session.teardown();
  });
});
