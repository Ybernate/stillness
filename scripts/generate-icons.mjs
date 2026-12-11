#!/usr/bin/env node
/**
 * generate-icons.mjs - produce the real app icons committed under assets/icons.
 *
 * The icons are generated deterministically from the design system (warm-neutral
 * background + a single sage/green accent disc, matching css/base.css) so they
 * are REAL PNG files, not fabricated references. Rendering is done with a tiny
 * hand-rolled PNG encoder (zlib from node core only) so the project keeps zero
 * runtime dependencies and the step is reproducible.
 *
 * Usage:
 *   node scripts/generate-icons.mjs
 *
 * Output (committed once, regenerate with the command above):
 *   assets/icons/icon-<size>.png          (any-purpose, opaque background)
 *   assets/icons/icon-maskable-<size>.png  (maskable, extra safe-zone padding)
 *
 * The sizes match manifest.json. If you change them here, update the manifest.
 */

import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const OUT_DIR = path.resolve(fileURLToPath(import.meta.url), '..', '..', 'assets', 'icons');

// Design-system colours (see css/base.css). RGBA, 0-255.
const BG = [244, 241, 236, 255]; // --color-bg
const ACCENT = [90, 125, 90, 255]; // --color-accent
const ACCENT_STRONG = [63, 92, 63, 255]; // --color-accent-strong

const SIZES = [192, 256, 384, 512];

/** Blend src (rgba) over dst (rgb background) by src alpha. Returns [r,g,b,255]. */
function over(src, dst) {
  const a = src[3] / 255;
  return [
    Math.round(src[0] * a + dst[0] * (1 - a)),
    Math.round(src[1] * a + dst[1] * (1 - a)),
    Math.round(src[2] * a + dst[2] * (1 - a)),
    255,
  ];
}

/**
 * Render the icon motif into an RGBA pixel buffer: a calm background with two
 * concentric accent rings around a filled disc (a simple, still "ripple").
 * @param {number} size
 * @param {number} safe fraction of padding kept clear (for maskable icons)
 */
function renderIcon(size, safe = 0) {
  const pixels = new Uint8Array(size * size * 4);
  const cx = (size - 1) / 2;
  const cy = (size - 1) / 2;
  // Usable radius shrinks when a maskable safe-zone is requested.
  const maxR = (size / 2) * (1 - safe);
  const rDisc = maxR * 0.42;
  const rRing1 = maxR * 0.66;
  const rRing2 = maxR * 0.9;
  const ringW = Math.max(1, size * 0.03);

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = x - cx;
      const dy = y - cy;
      const d = Math.sqrt(dx * dx + dy * dy);
      let color = BG;
      if (d <= rDisc) {
        color = over(ACCENT, BG);
      } else if (Math.abs(d - rRing1) <= ringW) {
        color = over([...ACCENT_STRONG.slice(0, 3), 200], BG);
      } else if (Math.abs(d - rRing2) <= ringW) {
        color = over([...ACCENT.slice(0, 3), 150], BG);
      }
      const i = (y * size + x) * 4;
      pixels[i] = color[0];
      pixels[i + 1] = color[1];
      pixels[i + 2] = color[2];
      pixels[i + 3] = 255;
    }
  }
  return pixels;
}

// --- Minimal PNG encoder (truecolour + alpha, 8-bit) -----------------------

function crc32(buf) {
  let c = ~0;
  for (let i = 0; i < buf.length; i += 1) {
    c ^= buf[i];
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
    }
  }
  return (~c) >>> 0;
}

function chunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const body = Buffer.concat([typeBuf, data]);
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

function encodePng(size, pixels) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // colour type RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  // Raw scanlines with a leading filter byte (0 = none) per row.
  const stride = size * 4;
  const raw = Buffer.alloc((stride + 1) * size);
  for (let y = 0; y < size; y += 1) {
    raw[y * (stride + 1)] = 0;
    pixels.subarray(y * stride, (y + 1) * stride).forEach((b, i) => {
      raw[y * (stride + 1) + 1 + i] = b;
    });
  }
  const idat = deflateSync(raw, { level: 9 });

  return Buffer.concat([
    sig,
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function main() {
  mkdirSync(OUT_DIR, { recursive: true });
  const written = [];
  for (const size of SIZES) {
    const any = encodePng(size, renderIcon(size, 0));
    const anyPath = path.join(OUT_DIR, `icon-${size}.png`);
    writeFileSync(anyPath, any);
    written.push(path.relative(path.resolve(OUT_DIR, '..', '..'), anyPath));

    // Maskable variant keeps a ~10% safe zone clear on every edge.
    const maskable = encodePng(size, renderIcon(size, 0.1));
    const maskPath = path.join(OUT_DIR, `icon-maskable-${size}.png`);
    writeFileSync(maskPath, maskable);
    written.push(path.relative(path.resolve(OUT_DIR, '..', '..'), maskPath));
  }
  console.log(`Generated ${written.length} icons:`);
  for (const w of written) console.log(`  + ${w}`);
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : '';
const thisPath = fileURLToPath(import.meta.url);
if (invokedPath === thisPath) main();

export { renderIcon, encodePng, SIZES };
