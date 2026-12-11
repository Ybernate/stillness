#!/usr/bin/env node
/**
 * acquire-sounds.mjs - repeatable, zero-dependency DEV-TIME asset acquisition.
 *
 * Searches the official Freesound APIv2 for natural recordings, filters STRICTLY
 * to CC0 / CC-BY, downloads the server-provided HQ Ogg Vorbis preview into
 * assets/audio/<category>/<slot-id>.ogg, parses the real Ogg header for true
 * channels / sample_rate / duration, and emits an honest per-slot metadata
 * record. It NEVER writes the API key anywhere, NEVER fabricates provenance, and
 * NEVER flips offline_available in data/sound-library.json (FEAT-003 does that,
 * only after independent verification).
 *
 * Why the HQ preview and not the lossless original?
 * -------------------------------------------------
 * The original-quality endpoint /apiv2/sounds/<id>/download/ requires OAuth2 and
 * returns HTTP 401 with token-only auth. Every search result instead carries a
 * `previews` object with public CDN URLs; `preview-hq-ogg` is a directly
 * downloadable, valid stereo Ogg Vorbis file (~192 kbps) needing no auth. So the
 * acquired file is the HQ OGG PREVIEW, not the lossless original. The metadata
 * record and findings state this explicitly.
 *
 * Credential handling (DEV-TIME SECRET):
 *   The Freesound token is read from process.env.FREESOUND_API_KEY, falling back
 *   to parsing the git-ignored `.freesound-credentials` file (KEY=VALUE lines).
 *   The key is sent only in the `Authorization: Token <key>` request header so it
 *   never lands in a logged URL, and it is never printed, logged, cached, or
 *   written to any file.
 *
 * Licensing: ONLY CC0 or CC-BY are accepted. The per-result `license` field is
 *   re-checked verbatim (it comes back as a Creative Commons URL); NC, sampling+,
 *   and anything unclear are rejected. The API-access token being non-commercial
 *   dev-use is SEPARATE from an asset's CC license; any uncertainty is flagged,
 *   never asserted as fine.
 *
 * Usage:
 *   node scripts/acquire-sounds.mjs                 # attempt all pending slots
 *   node scripts/acquire-sounds.mjs --slot rain-minimal
 *   node scripts/acquire-sounds.mjs --slot rain-minimal --limit 15
 *
 * Output: a JSON acquisition report is printed to stdout (key-free) and written
 *   to .freesound-cache/acquisition-report.json (git-ignored).
 */

import { readFileSync, writeFileSync, mkdirSync, existsSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { parseOggVorbisHeader } from './ogg-metadata.mjs';

// Re-exported so existing importers of this script keep their entry point.
export { parseOggVorbisHeader };

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..');
const CACHE_DIR = path.join(REPO_ROOT, '.freesound-cache');
const CREDENTIALS_FILE = path.join(REPO_ROOT, '.freesound-credentials');
const AUDIO_DIR = path.join(REPO_ROOT, 'assets', 'audio');

const API_BASE = 'https://freesound.org/apiv2';
const SEARCH_ENDPOINT = `${API_BASE}/search/text/`;
const RESULT_FIELDS =
  'id,name,username,license,previews,duration,channels,samplerate,bitdepth,type,tags,url';
// Query-level license restriction (re-checked verbatim per result below).
const LICENSE_FILTER = 'license:("Creative Commons 0" OR "Attribution")';
const API_THROTTLE_MS = 1100; // stay under ~60 req/min
const CDN_THROTTLE_MS = 500; // polite spacing for un-authenticated CDN GETs
const SEARCH_TIMEOUT_MS = 30000; // abort a stuck search
const DOWNLOAD_TIMEOUT_MS = 120000; // abort a stuck preview download
// Preferred loop length: long enough to loop without obvious repetition, but
// not so long that the HQ preview is huge/slow to fetch. Results far outside
// this band are penalised in scoring (not rejected).
const IDEAL_DURATION_MIN = 60;
const IDEAL_DURATION_MAX = 480;

/**
 * Curation config. Add later recordings by EDITING this map, not the code
 * (requirement 9). Each slot maps to a search query + selection heuristics.
 *   query:        Freesound full-text query
 *   environment:  target category (= assets/audio/<environment>/)
 *   minDuration:  reject results shorter than this (loop suitability)
 *   preferStereo: when true, stereo (channels==2) results are strongly favoured
 *   excludeTags:  reject a result if it carries any of these tags
 */
const EXCLUDE_TAGS_DEFAULT = ['voice', 'speech', 'talking', 'music', 'song', 'traffic', 'car'];

export const CURATION = Object.freeze({
  'rain-minimal': {
    environment: 'rain',
    query: 'light rain gentle',
    minDuration: 30,
    preferStereo: true,
    excludeTags: [...EXCLUDE_TAGS_DEFAULT, 'thunder'],
  },
  'rain-rich': {
    environment: 'rain',
    query: 'heavy rain thunder storm',
    minDuration: 30,
    preferStereo: true,
    excludeTags: EXCLUDE_TAGS_DEFAULT,
  },
  'ocean-minimal': {
    environment: 'ocean',
    query: 'gentle ocean waves calm shore',
    minDuration: 30,
    preferStereo: true,
    excludeTags: EXCLUDE_TAGS_DEFAULT,
  },
  'ocean-rich': {
    environment: 'ocean',
    query: 'crashing surf waves powerful',
    minDuration: 30,
    preferStereo: true,
    excludeTags: EXCLUDE_TAGS_DEFAULT,
  },
  'forest-minimal': {
    environment: 'forest',
    query: 'quiet forest birds sparse',
    minDuration: 30,
    preferStereo: true,
    excludeTags: [...EXCLUDE_TAGS_DEFAULT, 'rain'],
  },
  'forest-rich': {
    environment: 'forest',
    query: 'dawn chorus birdsong forest',
    minDuration: 30,
    preferStereo: true,
    excludeTags: [...EXCLUDE_TAGS_DEFAULT, 'rain'],
  },
  'water-minimal': {
    environment: 'water',
    query: 'small stream trickling',
    minDuration: 30,
    preferStereo: true,
    excludeTags: EXCLUDE_TAGS_DEFAULT,
  },
  'water-rich': {
    environment: 'water',
    query: 'waterfall cascade',
    minDuration: 30,
    preferStereo: true,
    excludeTags: EXCLUDE_TAGS_DEFAULT,
  },
  'wind-minimal': {
    environment: 'wind',
    query: 'soft breeze wind gentle',
    minDuration: 30,
    preferStereo: true,
    excludeTags: EXCLUDE_TAGS_DEFAULT,
  },
  'wind-rich': {
    environment: 'wind',
    query: 'howling strong wind gusts',
    minDuration: 30,
    preferStereo: true,
    excludeTags: EXCLUDE_TAGS_DEFAULT,
  },
  'night-minimal': {
    environment: 'night',
    query: 'night crickets quiet',
    minDuration: 30,
    preferStereo: true,
    excludeTags: EXCLUDE_TAGS_DEFAULT,
  },
  'night-rich': {
    environment: 'night',
    query: 'summer night crickets frogs',
    minDuration: 30,
    preferStereo: true,
    excludeTags: EXCLUDE_TAGS_DEFAULT,
  },
  'fire-minimal': {
    environment: 'fire',
    query: 'campfire embers crackle soft',
    minDuration: 30,
    preferStereo: true,
    excludeTags: EXCLUDE_TAGS_DEFAULT,
  },
  'fire-rich': {
    environment: 'fire',
    query: 'roaring campfire crackling wood',
    minDuration: 30,
    preferStereo: true,
    excludeTags: EXCLUDE_TAGS_DEFAULT,
  },
});

// --------------------------------------------------------------------------
// Credential loading (never printed / never written anywhere)
// --------------------------------------------------------------------------

/** Read the token from env, falling back to the git-ignored credential file. */
function loadApiKey() {
  if (process.env.FREESOUND_API_KEY && process.env.FREESOUND_API_KEY.trim()) {
    return process.env.FREESOUND_API_KEY.trim();
  }
  if (existsSync(CREDENTIALS_FILE)) {
    const raw = readFileSync(CREDENTIALS_FILE, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq === -1) continue;
      const name = trimmed.slice(0, eq).trim();
      const value = trimmed.slice(eq + 1).trim();
      if (name === 'FREESOUND_API_KEY' && value) return value;
    }
  }
  return null;
}

// --------------------------------------------------------------------------
// Licensing
// --------------------------------------------------------------------------

/**
 * Classify a verbatim Freesound license URL. Returns one of:
 *   { kind: 'cc0' | 'cc-by', label }  for accepted licenses
 *   null                               for everything else (NC, sampling+, ...)
 * The match is intentionally strict: only publicdomain/zero and licenses/by
 * (NOT by-nc, by-sa+nc, nd, or sampling+) are accepted.
 */
export function classifyLicense(licenseUrl) {
  if (typeof licenseUrl !== 'string') return null;
  const url = licenseUrl.toLowerCase();
  if (url.includes('publicdomain/zero')) {
    return { kind: 'cc0', label: 'CC0 1.0 (Public Domain Dedication)' };
  }
  // Accept plain Attribution (by/3.0, by/4.0) but NOT by-nc / by-nd / by-sa-nc.
  const byMatch = url.match(/licenses\/by\/(\d+(?:\.\d+)?)/);
  if (byMatch) {
    return { kind: 'cc-by', label: `CC BY ${byMatch[1]}` };
  }
  return null;
}

/** Build the exact attribution string required for a CC-BY asset. */
export function buildAttribution({ name, username, url, licenseLabel }) {
  return `"${name}" by ${username} — ${url} — licensed under ${licenseLabel}.`;
}

// --------------------------------------------------------------------------
// Ogg Vorbis header parsing is provided by the shared ogg-metadata.mjs module
// (imported above) so the parser is a single source of truth shared with the
// validator, never duplicated.
// --------------------------------------------------------------------------

// --------------------------------------------------------------------------
// Freesound API + CDN (with caching and throttling)
// --------------------------------------------------------------------------

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** fetch with an abort-based timeout so a stuck connection never hangs forever. */
async function fetchWithTimeout(url, options = {}, timeoutMs = 30000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

function ensureDir(dir) {
  mkdirSync(dir, { recursive: true });
}

/** Stable cache filename for a search request (no key material in the key). */
function searchCacheKey(query, extra = {}) {
  const parts = [query, LICENSE_FILTER, RESULT_FIELDS, JSON.stringify(extra)].join('|');
  // Simple, deterministic slug; good enough for a dev-time cache.
  const slug = Buffer.from(parts).toString('base64url').slice(0, 80);
  return path.join(CACHE_DIR, `search-${slug}.json`);
}

/**
 * Perform a cached, throttled Freesound text search. The token travels only in
 * the Authorization header. Returns the parsed JSON (results array under
 * `.results`).
 */
async function searchFreesound(apiKey, query, { pageSize = 15 } = {}) {
  ensureDir(CACHE_DIR);
  const cacheFile = searchCacheKey(query, { pageSize });
  if (existsSync(cacheFile)) {
    return JSON.parse(readFileSync(cacheFile, 'utf8'));
  }

  const params = new URLSearchParams({
    query,
    filter: LICENSE_FILTER,
    fields: RESULT_FIELDS,
    page_size: String(pageSize),
    sort: 'score',
  });
  const url = `${SEARCH_ENDPOINT}?${params.toString()}`;

  await sleep(API_THROTTLE_MS);
  const res = await fetchWithTimeout(
    url,
    { headers: { Authorization: `Token ${apiKey}` } },
    SEARCH_TIMEOUT_MS,
  );
  if (!res.ok) {
    throw new Error(`Freesound search failed: HTTP ${res.status} for query "${query}"`);
  }
  const json = await res.json();
  // Cache the raw response (contains no key material).
  writeFileSync(cacheFile, JSON.stringify(json, null, 2));
  return json;
}

/** Download a CDN preview URL to a local file. No auth; throttled politely. */
async function downloadPreview(previewUrl, destPath) {
  await sleep(CDN_THROTTLE_MS);
  const res = await fetchWithTimeout(previewUrl, {}, DOWNLOAD_TIMEOUT_MS);
  if (!res.ok) {
    throw new Error(`Preview download failed: HTTP ${res.status} for ${previewUrl}`);
  }
  const arrayBuf = await res.arrayBuffer();
  const bytes = Buffer.from(arrayBuf);
  ensureDir(path.dirname(destPath));
  writeFileSync(destPath, bytes);
  return bytes.length;
}

// --------------------------------------------------------------------------
// Selection
// --------------------------------------------------------------------------

/**
 * Choose the best candidate from search results for a slot, applying the
 * curation heuristics and the strict verbatim license re-check. Returns the
 * chosen result plus its license classification, or null if nothing qualifies.
 */
export function selectCandidate(results, config) {
  if (!Array.isArray(results)) return null;
  const excludeTags = (config.excludeTags || []).map((t) => t.toLowerCase());
  const minDuration = config.minDuration || 0;

  const scored = [];
  for (const r of results) {
    const license = classifyLicense(r.license);
    if (!license) continue; // not CC0 / CC-BY -> reject (verbatim re-check)
    if (typeof r.duration !== 'number' || r.duration < minDuration) continue;
    const previews = r.previews || {};
    if (!previews['preview-hq-ogg']) continue; // need a downloadable preview
    const tags = Array.isArray(r.tags) ? r.tags.map((t) => String(t).toLowerCase()) : [];
    if (tags.some((t) => excludeTags.includes(t))) continue;
    // Also reject when an excluded term appears in the title: Freesound tags are
    // inconsistent, and a title like "... with Voices" should be filtered even
    // if "voice" is not a formal tag. This serves the no-unwanted-voices quality
    // requirement without depending solely on tag hygiene.
    const title = String(r.name || '').toLowerCase();
    if (excludeTags.some((t) => title.includes(t))) continue;

    // Score: prefer CC0 > CC-BY, stereo, and a sensible loop length. Very long
    // previews (tens of minutes) are heavily penalised: they are slow to fetch
    // and add no value over a well-chosen few-minute loop.
    let score = 0;
    if (license.kind === 'cc0') score += 100;
    if (config.preferStereo && r.channels === 2) score += 40;
    if (r.duration >= IDEAL_DURATION_MIN && r.duration <= IDEAL_DURATION_MAX) {
      score += 50; // squarely in the preferred loop band
    } else if (r.duration > IDEAL_DURATION_MAX) {
      // Gentle penalty growing with excess length (minutes beyond the band).
      score -= Math.min((r.duration - IDEAL_DURATION_MAX) / 60, 40);
    }
    scored.push({ result: r, license, score });
  }

  if (!scored.length) return null;
  scored.sort((a, b) => b.score - a.score);
  return scored[0];
}

// --------------------------------------------------------------------------
// Per-slot acquisition
// --------------------------------------------------------------------------

async function acquireSlot(apiKey, slotId, config, { pageSize }) {
  const record = {
    slot: slotId,
    environment: config.environment,
    query: config.query,
    status: 'pending',
    source: 'freesound-apiv2',
    asset_quality_note:
      'Acquired file is the HQ OGG PREVIEW (preview-hq-ogg, ~192kbps CDN), NOT the lossless original (original /download/ is OAuth2-gated).',
  };

  let search;
  try {
    search = await searchFreesound(apiKey, config.query, { pageSize });
  } catch (err) {
    record.status = 'search-failed';
    record.error = err.message;
    return record;
  }

  const results = search.results || [];
  record.results_considered = results.length;

  const choice = selectCandidate(results, config);
  if (!choice) {
    record.status = 'no-candidate';
    record.error = 'No CC0/CC-BY result met the duration/tag/preview criteria.';
    return record;
  }

  const r = choice.result;
  const previewUrl = r.previews['preview-hq-ogg'];
  const destPath = path.join(AUDIO_DIR, config.environment, `${slotId}.ogg`);
  const relFile = path.relative(REPO_ROOT, destPath).split(path.sep).join('/');

  // Provenance (verbatim from the API; never fabricated).
  record.freesound_id = r.id;
  record.title = r.name;
  record.creator = r.username;
  record.source_url = r.url || `https://freesound.org/s/${r.id}/`;
  record.license_url = r.license;
  record.license_label = choice.license.label;
  record.license_kind = choice.license.kind;
  record.attribution =
    choice.license.kind === 'cc-by'
      ? buildAttribution({
          name: r.name,
          username: r.username,
          url: r.url || `https://freesound.org/s/${r.id}/`,
          licenseLabel: choice.license.label,
        })
      : null; // CC0 requires no attribution
  record.format = 'ogg';
  record.local_file = relFile;
  record.preview_source = 'preview-hq-ogg';

  try {
    const bytes = await downloadPreview(previewUrl, destPath);
    record.file_bytes = bytes;
  } catch (err) {
    record.status = 'download-failed';
    record.error = err.message;
    return record;
  }

  // Parse the REAL Ogg header for honest metadata.
  try {
    const parsed = parseOggVorbisHeader(readFileSync(destPath));
    record.channels = parsed.channels;
    record.sample_rate = parsed.sampleRate;
    record.duration_seconds = Number(parsed.duration.toFixed(3));
  } catch (err) {
    record.status = 'parse-failed';
    record.error = err.message;
    return record;
  }

  record.status = 'downloaded';
  return record;
}

// --------------------------------------------------------------------------
// CLI
// --------------------------------------------------------------------------

function parseArgs(argv) {
  const args = { slot: null, limit: 15 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--slot') args.slot = argv[++i];
    else if (a === '--limit') args.limit = parseInt(argv[++i], 10) || 15;
    else if (a.startsWith('--slot=')) args.slot = a.slice('--slot='.length);
    else if (a.startsWith('--limit=')) args.limit = parseInt(a.slice('--limit='.length), 10) || 15;
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const apiKey = loadApiKey();
  if (!apiKey) {
    console.error(
      'No Freesound API key found. Set FREESOUND_API_KEY in the environment or add ' +
        'a line `FREESOUND_API_KEY=<key>` to the git-ignored .freesound-credentials file.',
    );
    process.exit(1);
  }

  let slots;
  if (args.slot) {
    if (!CURATION[args.slot]) {
      console.error(`Unknown slot "${args.slot}". Known slots: ${Object.keys(CURATION).join(', ')}`);
      process.exit(1);
    }
    slots = [args.slot];
  } else {
    slots = Object.keys(CURATION);
  }

  const records = [];
  for (const slotId of slots) {
    const config = CURATION[slotId];
    const record = await acquireSlot(apiKey, slotId, config, { pageSize: args.limit });
    records.push(record);
    const tag = record.status === 'downloaded' ? 'OK' : record.status.toUpperCase();
    console.error(
      `[${tag}] ${slotId} -> ${record.status === 'downloaded'
        ? `${record.local_file} (${record.duration_seconds}s, ${record.channels}ch, ${record.sample_rate}Hz, ${record.license_label})`
        : record.error || record.status}`,
    );
  }

  // Persist a key-free report to the git-ignored cache for later features.
  ensureDir(CACHE_DIR);
  const reportPath = path.join(CACHE_DIR, 'acquisition-report.json');
  writeFileSync(reportPath, JSON.stringify(records, null, 2));

  // Print the records (NO key present) to stdout.
  console.log(JSON.stringify(records, null, 2));

  const anyFailed = records.some((r) => r.status !== 'downloaded');
  process.exit(anyFailed ? 2 : 0);
}

// Run only as a CLI (not when imported by tests / later features).
const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (invokedPath === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(`Acquisition failed: ${err.message}`);
    process.exit(1);
  });
}
