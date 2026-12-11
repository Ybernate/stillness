import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { installWebAudioMock } from '../setup/web-audio-mock.js';
import { BinauralEngine } from '../../js/audio/binaural-engine.js';

/**
 * These assert graph topology and parameter scheduling against the Web Audio
 * mock. They prove correct routing/automation BY CONSTRUCTION; they run in
 * jsdom and are NOT a substitute for real-device stereo verification.
 */

let restore;
let ctx;

beforeEach(() => {
  restore = installWebAudioMock();
  ctx = new AudioContext();
});

afterEach(() => {
  restore();
});

describe('BinauralEngine channel isolation (ChannelMergerNode)', () => {
  it('(a) routes carrier-only tone to channel 0 and carrier+beat to channel 1 with no tone reaching both channels', () => {
    const dest = ctx.createGain();
    const engine = new BinauralEngine(ctx, dest);
    engine.start();

    const { oscL, oscR, gainL, gainR, merger } = engine;

    // Each oscillator feeds exactly one channel gain.
    expect(oscL.connections).toHaveLength(1);
    expect(oscL.connections[0].destination).toBe(gainL);
    expect(oscR.connections).toHaveLength(1);
    expect(oscR.connections[0].destination).toBe(gainR);

    // gainL connects ONLY to merger input 0; gainR ONLY to merger input 1.
    const leftEdge = gainL.connections.find((e) => e.destination === merger);
    const rightEdge = gainR.connections.find((e) => e.destination === merger);
    expect(leftEdge).toBeDefined();
    expect(rightEdge).toBeDefined();
    expect(leftEdge.input).toBe(0);
    expect(rightEdge.input).toBe(1);

    // The left chain never touches input 1 and the right chain never input 0.
    expect(gainL.connections.some((e) => e.destination === merger && e.input === 1)).toBe(false);
    expect(gainR.connections.some((e) => e.destination === merger && e.input === 0)).toBe(false);

    // Leakage impossible by construction: no single node connects a tone's
    // chain to BOTH merger inputs.
    const mergerInputsUsed = merger.inputs.map((i) => i.input).sort();
    expect(mergerInputsUsed).toEqual([0, 1]);
    // Exactly one source per input.
    const inputsFor = (n) => merger.inputs.filter((i) => i.input === n);
    expect(inputsFor(0)).toHaveLength(1);
    expect(inputsFor(1)).toHaveLength(1);
    expect(inputsFor(0)[0].source).toBe(gainL);
    expect(inputsFor(1)[0].source).toBe(gainR);

    // No StereoPannerNode is used anywhere (the defect being fixed).
    expect(ctx.createdNodes.some((n) => n.kind === 'stereoPanner')).toBe(false);
  });

  it('(b) sets left = carrier and right = carrier + beat', () => {
    const dest = ctx.createGain();
    const engine = new BinauralEngine(ctx, dest);
    engine.setCarrier(300);
    engine.setBeat(12);
    engine.start();

    expect(engine.oscL.frequency.value).toBe(300);
    expect(engine.oscR.frequency.value).toBe(312);
  });

  it('(f) frequency transition uses setTargetAtTime (no abrupt jumps)', () => {
    const dest = ctx.createGain();
    const engine = new BinauralEngine(ctx, dest);
    engine.start();

    engine.setBeat(20);
    engine.setCarrier(400);

    const rEvents = engine.oscR.frequency.events.map((e) => e.type);
    const lEvents = engine.oscL.frequency.events.map((e) => e.type);
    expect(rEvents).toContain('setTargetAtTime');
    expect(lEvents).toContain('setTargetAtTime');
    // The right ear ends at carrier + beat after both glides.
    expect(engine.oscR.frequency.value).toBe(420);
    expect(engine.oscL.frequency.value).toBe(400);
  });

  it('(g) stop() stops oscillators and disconnects them', () => {
    const dest = ctx.createGain();
    const engine = new BinauralEngine(ctx, dest);
    engine.start();
    const { oscL, oscR } = engine;

    engine.stop();

    expect(oscL.stopped).toBe(true);
    expect(oscR.stopped).toBe(true);
    expect(oscL.connections).toHaveLength(0);
    expect(oscR.connections).toHaveLength(0);
    expect(engine.isPlaying).toBe(false);
    expect(engine.oscL).toBeNull();
    expect(engine.oscR).toBeNull();
  });

  it('(h) repeated start() does not create duplicate oscillators', () => {
    const dest = ctx.createGain();
    const engine = new BinauralEngine(ctx, dest);
    engine.start();
    const first = engine.oscL;
    engine.start(); // should be a no-op while playing
    expect(engine.oscL).toBe(first);
    const oscCount = ctx.createdNodes.filter((n) => n.kind === 'oscillator').length;
    expect(oscCount).toBe(2); // exactly one L + one R
  });

  it('clamps beat and carrier into safe ranges', () => {
    const dest = ctx.createGain();
    const engine = new BinauralEngine(ctx, dest);
    engine.setBeat(999);
    engine.setCarrier(5);
    expect(engine.beat).toBe(40);
    expect(engine.carrier).toBe(100);
  });
});
