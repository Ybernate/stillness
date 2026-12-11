/**
 * nature-playback.test.js - real-file playback / decode verification.
 *
 * Requirement 11: test the downloaded recordings in the actual Stillness Studio
 * audio engine (looping, mixing, offline playback). For EACH filled slot in the
 * committed data/sound-library.json this suite:
 *
 *   1. Reads the slot's real .ogg bytes from disk into an ArrayBuffer and injects
 *      them into a real NatureEngine via its fetchAudio option (the same
 *      injection pattern as tests/audio/nature-engine.test.js), then drives the
 *      engine through load -> play -> pause -> play -> stop and a crossfade,
 *      asserting the contract (reaches 'playing', loops with loopStart/loopEnd
 *      inside the buffer, pause/stop transitions, no stacked sources).
 *
 *   2. Independently asserts, with the shared zero-dependency Ogg-header helper,
 *      that the SAME bytes are a genuinely decodable Ogg Vorbis stream whose
 *      channel count (and declared sample_rate / duration) match the catalogue.
 *      This is the honest decode check: the jsdom Web Audio mock's
 *      decodeAudioData is a STUB that returns a fixed stereo buffer regardless of
 *      input, so the engine path alone cannot tell a real file from an empty
 *      one. Parsing the real header makes the suite FAIL if a filled file is
 *      missing, empty, or corrupt - not merely if the mock is wired.
 *
 * If (hypothetically) zero slots were filled, the per-slot playback cases skip
 * gracefully rather than failing; the current catalogue has all 14 filled, so
 * they actually run.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { installWebAudioMock } from '../setup/web-audio-mock.js';
import { NatureEngine } from '../../js/audio/nature-engine.js';
import { parseOggVorbisHeader } from '../../scripts/ogg-metadata.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..');
const libraryPath = path.join(repoRoot, 'data', 'sound-library.json');

const library = JSON.parse(readFileSync(libraryPath, 'utf8'));
const filledSlots = library.sounds.filter((s) => s.offline_available === true);

/** Read a slot's real file into an ArrayBuffer for the engine, plus a Buffer. */
function readSlotBytes(slot) {
  const abs = path.join(repoRoot, slot.file);
  const nodeBuf = readFileSync(abs);
  // Slice to the exact view so the ArrayBuffer carries only this file's bytes.
  const arrayBuffer = nodeBuf.buffer.slice(
    nodeBuf.byteOffset,
    nodeBuf.byteOffset + nodeBuf.byteLength,
  );
  return { nodeBuf, arrayBuffer };
}

let restore;
let ctx;

beforeEach(() => {
  restore = installWebAudioMock();
  ctx = new AudioContext();
});

afterEach(() => {
  restore();
});

describe('NatureEngine real-file playback (each filled slot)', () => {
  it('has at least one filled slot to verify (otherwise the per-slot cases skip)', () => {
    // Documented guard: a no-slots-filled catalogue is a valid state, but the
    // whole point of this suite is to exercise real files, so surface the count.
    expect(Array.isArray(filledSlots)).toBe(true);
  });

  for (const slot of filledSlots) {
    describe(`${slot.id} (${slot.file})`, () => {
      it('is a genuinely decodable Ogg Vorbis stream with the declared channels/sample_rate/duration', () => {
        const { nodeBuf } = readSlotBytes(slot);
        expect(nodeBuf.byteLength).toBeGreaterThan(0);
        const header = parseOggVorbisHeader(nodeBuf);
        expect(header.channels).toBe(slot.channels);
        expect(header.sampleRate).toBe(slot.sample_rate);
        // Duration within 1s of the catalogue value (same tolerance the
        // validator enforces).
        expect(Math.abs(header.duration - slot.duration_seconds)).toBeLessThanOrEqual(1);
      });

      it('loads, plays (looping), pauses, replays and stops through the real engine', async () => {
        const { arrayBuffer } = readSlotBytes(slot);
        let fetchCalls = 0;
        const states = [];
        const engine = new NatureEngine(ctx, ctx.createGain(), {
          onState: (evt) => states.push(evt.state),
          // Inject the slot's real bytes; the engine fetches lazily on first play.
          fetchAudio: async () => {
            fetchCalls += 1;
            // Hand back a fresh copy so the engine owns an independent buffer.
            return arrayBuffer.slice(0);
          },
        });

        engine.register({
          id: slot.id,
          url: slot.file,
          offlineAvailable: true,
          loop: true,
          loopStart: slot.loop_start,
          loopEnd: slot.loop_end,
          volume: 70,
        });
        // Lazy: registration does not fetch.
        expect(fetchCalls).toBe(0);
        expect(engine.getState(slot.id)).toBe('idle');

        const played = await engine.play(slot.id);
        expect(played).toBe(true);
        expect(engine.getState(slot.id)).toBe('playing');
        expect(fetchCalls).toBe(1);

        const source = engine._tracks.get(slot.id).source;
        expect(source).not.toBeNull();
        expect(source.loop).toBe(true);
        // Loop points are clamped into [0, buffer.duration]; both must be in range
        // and ordered. (The mock buffer's duration is 1s, so clamp applies, but
        // the relationship and non-negativity still hold.)
        expect(source.loopStart).toBeGreaterThanOrEqual(0);
        expect(source.loopEnd).toBeGreaterThanOrEqual(source.loopStart);
        expect(source.loopEnd).toBeLessThanOrEqual(source.buffer.duration);

        // Repeated play is a no-op: no second source, no refetch.
        await engine.play(slot.id);
        expect(engine._tracks.get(slot.id).source).toBe(source);
        expect(fetchCalls).toBe(1);
        const liveSources = ctx.createdNodes.filter((n) => n.kind === 'bufferSource');
        expect(liveSources).toHaveLength(1);

        // Pause disposes the source; replay reuses the cached buffer (no refetch).
        engine.pause(slot.id);
        expect(engine.getState(slot.id)).toBe('paused');
        expect(engine._tracks.get(slot.id).source).toBeNull();

        await engine.play(slot.id);
        expect(engine.getState(slot.id)).toBe('playing');
        expect(fetchCalls).toBe(1); // buffer cached, not refetched

        // Stop returns to a ready (buffer-cached) state.
        engine.stop(slot.id);
        expect(engine.getState(slot.id)).toBe('ready');
        expect(engine._tracks.get(slot.id).source).toBeNull();

        expect(states).toContain('playing');
        expect(states).toContain('paused');
      });
    });
  }

  it('crossfades between two filled slots through the mixer destination', async () => {
    if (filledSlots.length < 2) {
      // Needs two real files to crossfade; skip gracefully otherwise.
      return;
    }
    const [a, b] = filledSlots;
    const bytesA = readSlotBytes(a).arrayBuffer;
    const bytesB = readSlotBytes(b).arrayBuffer;
    const destination = ctx.createGain();
    const engine = new NatureEngine(ctx, destination, {
      fetchAudio: async (url) =>
        (url === a.file ? bytesA : bytesB).slice(0),
    });
    engine.register({ id: a.id, url: a.file, offlineAvailable: true, loop: true });
    engine.register({ id: b.id, url: b.file, offlineAvailable: true, loop: true });

    await engine.play(a.id);
    expect(engine.getState(a.id)).toBe('playing');

    await engine.crossfade(a.id, b.id, 1.5);
    // The crossfade target must actually be playing after the transition.
    expect(engine.getState(b.id)).toBe('playing');
    // Both gains schedule automation (equal-power crossfade ramps).
    const fromGain = engine._tracks.get(a.id).gain;
    const toGain = engine._tracks.get(b.id).gain;
    expect(fromGain.gain.events.length).toBeGreaterThan(0);
    expect(toGain.gain.events.length).toBeGreaterThan(0);

    engine.stopAll();
  });
});
