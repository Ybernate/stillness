import { describe, it, expect } from 'vitest';
import {
  installWebAudioMock,
  MockAudioContext,
  traceConnections,
} from './web-audio-mock.js';

/**
 * Smoke test: proves the Vitest + jsdom harness runs and that the hand-written
 * Web Audio mock instantiates and records a connection graph. This is a
 * jsdom-based harness check, not a device test.
 */
describe('web audio mock harness', () => {
  it('instantiates a context with the expected lifecycle surface', async () => {
    const ctx = new MockAudioContext();
    expect(ctx.state).toBe('suspended');
    expect(ctx.destination).toBeDefined();
    expect(typeof ctx.currentTime).toBe('number');

    await ctx.resume();
    expect(ctx.state).toBe('running');
    await ctx.suspend();
    expect(ctx.state).toBe('suspended');
    await ctx.close();
    expect(ctx.state).toBe('closed');
  });

  it('exposes every node factory the engine depends on', () => {
    const ctx = new MockAudioContext();
    expect(ctx.createOscillator().kind).toBe('oscillator');
    expect(ctx.createGain().kind).toBe('gain');
    expect(ctx.createStereoPanner().kind).toBe('stereoPanner');
    expect(ctx.createChannelMerger(2).kind).toBe('channelMerger');
    expect(ctx.createChannelSplitter(2).kind).toBe('channelSplitter');
    expect(ctx.createBufferSource().kind).toBe('bufferSource');
    expect(ctx.createAnalyser().kind).toBe('analyser');
    expect(ctx.createBuffer(2, 128, 44100).numberOfChannels).toBe(2);
  });

  it('records a connect() graph that tests can assert against', () => {
    const ctx = new MockAudioContext();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    // Fluent chaining must return the destination, as the prototype relies on.
    const returned = osc.connect(gain);
    expect(returned).toBe(gain);
    gain.connect(ctx.destination);

    expect(osc.connections).toHaveLength(1);
    expect(osc.connections[0].destination).toBe(gain);
    expect(gain.inputs[0].source).toBe(osc);

    const edges = traceConnections(osc);
    expect(edges).toEqual([
      { from: 'oscillator', to: 'gain', output: 0, input: 0, param: false },
      { from: 'gain', to: 'destination', output: 0, input: 0, param: false },
    ]);

    osc.disconnect();
    expect(osc.connections).toHaveLength(0);
    expect(gain.inputs).toHaveLength(0);
  });

  it('records AudioParam scheduling used for fades', () => {
    const ctx = new MockAudioContext();
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, 0);
    gain.gain.setTargetAtTime(0.4, 0, 0.8);
    expect(gain.gain.value).toBe(0.4);
    expect(gain.gain.events.map((e) => e.type)).toEqual([
      'setValueAtTime',
      'setTargetAtTime',
    ]);
  });

  it('can be installed on and restored from a global target', async () => {
    const target = {};
    const restore = installWebAudioMock(target);
    expect(typeof target.AudioContext).toBe('function');
    const ctx = new target.AudioContext();
    const buffer = await ctx.decodeAudioData(new ArrayBuffer(8));
    expect(buffer.numberOfChannels).toBe(2);
    restore();
    expect('AudioContext' in target).toBe(false);
  });
});
