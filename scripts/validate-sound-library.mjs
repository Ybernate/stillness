#!/usr/bin/env node
/**
 * validate-sound-library.mjs - integrity gate for data/sound-library.json.
 *
 * Checks every declared slot against its actual file and against the honest
 * asset-handling rules the project enforces (Dev Rules 5/6/16, Sections
 * 5.4/5.6/18.5):
 *
 *   - Every required schema field (Section 5.6) is present and correctly typed.
 *   - `environment` is one of the known categories; `style` is minimal|rich.
 *   - No duplicate ids.
 *   - loop_start/loop_end are within [0, duration_seconds].
 *   - offline_available:true  => the file must exist, be readable, be non-empty,
 *     and its extension must match the declared `format`; license, creator,
 *     source_url AND attribution MUST all be present and non-empty (a bundled
 *     asset without honest provenance / attribution is rejected); and the
 *     declared channels / sample_rate / duration_seconds must match the real
 *     Ogg Vorbis header of the file (duration within a small tolerance).
 *   - offline_available:false => the file MAY be absent, AND license, creator,
 *     source_url and attribution MUST be null/empty. This rejects any fabricated
 *     licensing metadata attached to an asset that is not actually bundled.
 *
 * Exits 0 if every slot is valid, non-zero on the first-or-any violation, and
 * always prints a filled-vs-pending summary. No third-party dependencies.
 *
 * Usage:
 *   node scripts/validate-sound-library.mjs [path/to/sound-library.json]
 *
 * Importable:
 *   import { validateLibrary } from './validate-sound-library.mjs';
 *   const { ok, errors, filled, pending } = validateLibrary(data, { baseDir });
 * The importable form does NOT exit the process, so tests can assert on it.
 */

import { readFileSync, statSync, accessSync, constants } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { parseOggVorbisHeader } from './ogg-metadata.mjs';

/** Tolerance (seconds) allowed between declared and parsed Ogg duration. */
export const DURATION_TOLERANCE_SECONDS = 1;

export const KNOWN_ENVIRONMENTS = Object.freeze([
  'rain',
  'ocean',
  'forest',
  'water',
  'wind',
  'night',
  'fire',
]);

export const KNOWN_STYLES = Object.freeze(['minimal', 'rich']);

/** Required fields and their expected JS types (Section 5.6 schema). */
const FIELD_TYPES = Object.freeze({
  id: 'string',
  environment: 'string',
  style: 'string',
  title: 'string',
  description: 'string',
  file: 'string',
  format: 'string',
  duration_seconds: 'number',
  channels: 'number',
  sample_rate: 'number',
  license: 'nullable-string',
  source_url: 'nullable-string',
  creator: 'nullable-string',
  attribution: 'nullable-string',
  loop_start: 'number',
  loop_end: 'number',
  offline_available: 'boolean',
});

/** Fields that MUST be empty/null when an asset is not actually bundled. */
const PROVENANCE_FIELDS = Object.freeze([
  'license',
  'source_url',
  'creator',
  'attribution',
]);

function typeOk(value, expected) {
  switch (expected) {
    case 'string':
      return typeof value === 'string' && value.length > 0;
    case 'number':
      return typeof value === 'number' && Number.isFinite(value);
    case 'boolean':
      return typeof value === 'boolean';
    case 'nullable-string':
      // Present but either null or a string (may be empty => treated as unset).
      return value === null || typeof value === 'string';
    default:
      return false;
  }
}

function isEmptyProvenance(value) {
  return value === null || (typeof value === 'string' && value.trim() === '');
}

/**
 * Validate a parsed library object. Pure: returns a report, never exits.
 * @param {object} data   parsed sound-library.json
 * @param {object} [opts]
 * @param {string} [opts.baseDir] directory that `file` paths are resolved from
 * @returns {{ok:boolean, errors:string[], filled:object[], pending:object[], total:number}}
 */
export function validateLibrary(data, opts = {}) {
  const baseDir = opts.baseDir || process.cwd();
  const errors = [];
  const filled = [];
  const pending = [];

  if (!data || typeof data !== 'object' || !Array.isArray(data.sounds)) {
    return {
      ok: false,
      errors: ['Library must be an object with a `sounds` array.'],
      filled,
      pending,
      total: 0,
    };
  }

  const seenIds = new Set();

  data.sounds.forEach((entry, index) => {
    const label = entry && entry.id ? `"${entry.id}"` : `#${index}`;
    const push = (msg) => errors.push(`[${label}] ${msg}`);

    if (!entry || typeof entry !== 'object') {
      push('entry is not an object.');
      return;
    }

    // Required fields present and correctly typed.
    for (const [field, expected] of Object.entries(FIELD_TYPES)) {
      if (!(field in entry)) {
        push(`missing required field "${field}".`);
        continue;
      }
      if (!typeOk(entry[field], expected)) {
        push(`field "${field}" has wrong type (expected ${expected}).`);
      }
    }

    // Enumerations.
    if (entry.environment && !KNOWN_ENVIRONMENTS.includes(entry.environment)) {
      push(
        `environment "${entry.environment}" is not a known category (${KNOWN_ENVIRONMENTS.join(', ')}).`,
      );
    }
    if (entry.style && !KNOWN_STYLES.includes(entry.style)) {
      push(`style "${entry.style}" must be one of ${KNOWN_STYLES.join('|')}.`);
    }

    // Duplicate ids.
    if (typeof entry.id === 'string') {
      if (seenIds.has(entry.id)) {
        push('duplicate id.');
      } else {
        seenIds.add(entry.id);
      }
    }

    // Loop bounds within [0, duration_seconds].
    if (
      typeof entry.duration_seconds === 'number' &&
      typeof entry.loop_start === 'number' &&
      typeof entry.loop_end === 'number'
    ) {
      const dur = entry.duration_seconds;
      if (entry.loop_start < 0 || entry.loop_start > dur) {
        push(`loop_start ${entry.loop_start} out of range [0, ${dur}].`);
      }
      if (entry.loop_end < 0 || entry.loop_end > dur) {
        push(`loop_end ${entry.loop_end} out of range [0, ${dur}].`);
      }
      if (entry.loop_end < entry.loop_start) {
        push(`loop_end ${entry.loop_end} is before loop_start ${entry.loop_start}.`);
      }
    }

    // Offline-availability rules.
    if (entry.offline_available === true) {
      // A bundled asset MUST carry complete, honest provenance. This is the
      // inverse of the pending-slot rule: license, creator, source_url and
      // attribution must all be present and non-empty, so a filled slot can
      // never ship with missing attribution or anonymous provenance.
      for (const field of PROVENANCE_FIELDS) {
        if (!(field in entry) || isEmptyProvenance(entry[field])) {
          push(
            `offline_available:true but "${field}" is missing/empty; bundled slots must carry non-empty license/creator/source_url/attribution.`,
          );
        }
      }

      if (typeof entry.file !== 'string' || entry.file.length === 0) {
        push('offline_available:true but no file path.');
      } else {
        const abs = path.resolve(baseDir, entry.file);
        let ok = true;
        try {
          accessSync(abs, constants.R_OK);
        } catch {
          push(`offline_available:true but file is not readable: ${entry.file}`);
          ok = false;
        }
        let size = -1;
        if (ok) {
          try {
            size = statSync(abs).size;
          } catch {
            size = -1;
          }
          if (size <= 0) {
            push(`offline_available:true but file is empty or unreadable: ${entry.file}`);
            ok = false;
          }
        }
        // Extension must match declared format.
        if (typeof entry.format === 'string' && entry.format.length > 0) {
          const ext = path.extname(entry.file).replace(/^\./, '').toLowerCase();
          if (ext !== entry.format.toLowerCase()) {
            push(`file extension ".${ext}" does not match declared format "${entry.format}".`);
          }
        }
        // Declared channels / sample_rate / duration must match the real Ogg
        // Vorbis header. This is parsed from the container bytes (zero
        // dependency, shared with the acquisition script) and would fail if a
        // file were corrupt or if the catalogue metadata were fabricated.
        if (ok && size > 0) {
          let header = null;
          try {
            header = parseOggVorbisHeader(readFileSync(abs));
          } catch (err) {
            push(`offline_available:true but file is not a decodable Ogg Vorbis stream: ${err.message}`);
          }
          if (header) {
            if (typeof entry.channels === 'number' && entry.channels !== header.channels) {
              push(
                `declared channels ${entry.channels} do not match the file header (${header.channels}).`,
              );
            }
            if (typeof entry.sample_rate === 'number' && entry.sample_rate !== header.sampleRate) {
              push(
                `declared sample_rate ${entry.sample_rate} does not match the file header (${header.sampleRate}).`,
              );
            }
            if (
              typeof entry.duration_seconds === 'number' &&
              Math.abs(entry.duration_seconds - header.duration) > DURATION_TOLERANCE_SECONDS
            ) {
              push(
                `declared duration_seconds ${entry.duration_seconds} differs from the file header duration ${header.duration.toFixed(3)} by more than ${DURATION_TOLERANCE_SECONDS}s.`,
              );
            }
          }
        }
      }
      filled.push(entry);
    } else if (entry.offline_available === false) {
      // An unbundled asset MUST NOT carry fabricated provenance.
      for (const field of PROVENANCE_FIELDS) {
        if (field in entry && !isEmptyProvenance(entry[field])) {
          push(
            `offline_available:false but "${field}" is set ("${entry[field]}"); unbundled slots must not carry license/creator/source_url/attribution.`,
          );
        }
      }
      pending.push(entry);
    }
    // (A wrong-typed offline_available is already reported above.)
  });

  return { ok: errors.length === 0, errors, filled, pending, total: data.sounds.length };
}

/** Load + validate from disk. Returns the same report shape. */
export function validateFile(libraryPath) {
  const abs = path.resolve(libraryPath);
  const raw = readFileSync(abs, 'utf8');
  const data = JSON.parse(raw);
  // Asset `file` paths in the catalogue are repo-root-relative.
  const baseDir = path.resolve(path.dirname(abs), '..');
  return { ...validateLibrary(data, { baseDir }), libraryPath: abs };
}

function printReport(report) {
  const { filled, pending, total, errors } = report;
  const line = '-'.repeat(60);
  console.log(line);
  console.log('Stillness Studio - sound library asset validation');
  console.log(line);
  console.log(`Total slots:   ${total}`);
  console.log(`Filled (offline_available:true, verified file):  ${filled.length}`);
  console.log(`Pending (offline_available:false, not acquired): ${pending.length}`);
  console.log(line);

  if (filled.length) {
    console.log('Filled slots:');
    for (const s of filled) {
      console.log(`  + ${s.id.padEnd(16)} ${s.file}  [${s.license || 'license?'}]`);
    }
  } else {
    console.log('Filled slots: none.');
  }

  console.log('Pending slots (license could not be verified in this environment):');
  for (const s of pending) {
    console.log(`  - ${s.id.padEnd(16)} ${s.environment}/${s.style}  (pending-acquisition)`);
  }
  console.log(line);

  if (errors.length) {
    console.error(`VALIDATION FAILED with ${errors.length} violation(s):`);
    for (const e of errors) console.error(`  x ${e}`);
  } else {
    console.log('VALIDATION PASSED: every slot is internally consistent and honestly declared.');
  }
  console.log(line);
}

// CLI entry point (skipped when imported).
const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : '';
const thisPath = fileURLToPath(import.meta.url);
if (invokedPath === thisPath) {
  const argPath = process.argv[2];
  const libraryPath = argPath
    ? path.resolve(argPath)
    : path.resolve(thisPath, '..', '..', 'data', 'sound-library.json');

  let report;
  try {
    report = validateFile(libraryPath);
  } catch (err) {
    console.error(`Could not read/parse library at ${libraryPath}:`);
    console.error(`  ${err.message}`);
    process.exit(2);
  }
  printReport(report);
  process.exit(report.ok ? 0 : 1);
}
