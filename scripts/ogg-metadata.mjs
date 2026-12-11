/**
 * ogg-metadata.mjs - zero-dependency Ogg Vorbis header parsing.
 *
 * Single source of truth for reading the TRUE channels / sample_rate / duration
 * of a downloaded Ogg Vorbis file directly from its bytes, without decoding the
 * audio and without any third-party dependency. Both the dev-time acquisition
 * script (scripts/acquire-sounds.mjs) and the asset validator
 * (scripts/validate-sound-library.mjs) import this so the parser is never
 * duplicated.
 *
 * This matters because the jsdom Web Audio mock used in tests does NOT really
 * decode audio (its decodeAudioData returns a stub buffer), so the only honest
 * way to learn a file's real channel count / sample rate / duration in Node is
 * to parse the container header here.
 */

/**
 * Parse an Ogg Vorbis file buffer for true channels, sample_rate and duration.
 *
 * - channels / sample_rate come from the Vorbis identification header, the
 *   first packet of the logical bitstream (packet type 1, magic "vorbis").
 * - duration = (granule position of the LAST Ogg page) / sample_rate. For a
 *   Vorbis stream the granule position is the running PCM sample count, so the
 *   last page's granule position is the total sample count.
 *
 * @param {Buffer|Uint8Array} buf  entire Ogg file bytes
 * @returns {{channels:number, sampleRate:number, duration:number}}
 */
export function parseOggVorbisHeader(buf) {
  const data = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
  let channels = 0;
  let sampleRate = 0;
  let lastGranule = -1n;
  let foundId = false;

  let offset = 0;
  while (offset + 27 <= data.length) {
    // Ogg page capture pattern "OggS".
    if (
      data[offset] !== 0x4f || // O
      data[offset + 1] !== 0x67 || // g
      data[offset + 2] !== 0x67 || // g
      data[offset + 3] !== 0x53 // S
    ) {
      // Not aligned on a page boundary; scan forward for the next "OggS".
      const next = data.indexOf('OggS', offset + 1, 'latin1');
      if (next === -1) break;
      offset = next;
      continue;
    }

    // granule position: 64-bit little-endian signed at bytes 6..13.
    const granule = data.readBigInt64LE(offset + 6);
    const segCount = data[offset + 26];
    const segTableStart = offset + 27;
    if (segTableStart + segCount > data.length) break;

    let payloadLen = 0;
    for (let i = 0; i < segCount; i++) payloadLen += data[segTableStart + i];
    const payloadStart = segTableStart + segCount;
    const payloadEnd = payloadStart + payloadLen;
    if (payloadEnd > data.length) break;

    // granule 0xFFFFFFFFFFFFFFFF (-1) means "no packet completes on this page".
    if (granule >= 0n) lastGranule = granule;

    // Identification header: payload begins with 0x01 + "vorbis".
    if (
      !foundId &&
      payloadLen >= 30 &&
      data[payloadStart] === 0x01 &&
      data.toString('latin1', payloadStart + 1, payloadStart + 7) === 'vorbis'
    ) {
      // vorbis_version(4) channels(1) sample_rate(4) ...
      channels = data[payloadStart + 11];
      sampleRate = data.readUInt32LE(payloadStart + 12);
      foundId = true;
    }

    offset = payloadEnd;
  }

  if (!foundId) {
    throw new Error('Not a valid Ogg Vorbis stream (no identification header found).');
  }
  const duration = sampleRate > 0 && lastGranule >= 0n ? Number(lastGranule) / sampleRate : 0;
  return { channels, sampleRate, duration };
}
