/**
 * Sample library for the Meta Piano dataset: discovery/validation of the 352
 * expected WAV files (4 velocity layers x 88 keys) and LRU-cached loading.
 *
 * The renderer only ever needs a small working set of notes, so decoded
 * samples are kept in an insertion-ordered Map (LRU, 64 samples by default).
 * `scan()` is deliberately non-throwing so the host can report a clear status
 * before a render is attempted; `load()` throws descriptive errors with
 * machine-readable `code` values (`SAMPLE_NOT_FOUND`, `SAMPLE_READ_FAILED`,
 * `SAMPLE_INVALID`, `SAMPLE_INVALID_TOKEN`, `SAMPLE_DIR_MISSING`).
 */

import { open, readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';

import {
  EXPECTED_SAMPLE_COUNT,
  SAMPLE_RATE,
  VELOCITY_LAYERS,
  expectedSamples,
  parsePitch,
  sampleFileName,
} from './notes.js';
import { WAV_HEADER_BYTES, decodeWav } from './wav.js';

/** Default LRU capacity: 64 decoded notes (roughly 100-250 MB worst case). */
export const DEFAULT_MAX_CACHE = 64;

/** Number of files stat/read concurrently during `scan()`. */
const SCAN_CONCURRENCY = 16;

const EXPECTED_SAMPLE_FILES = expectedSamples();

/**
 * Build an Error carrying a machine-readable `code`.
 * @param {string} code
 * @param {string} message
 * @param {unknown} [cause]
 * @returns {Error & { code: string }}
 */
function sampleError(code, message, cause) {
  const error = new Error(message, cause === undefined ? undefined : { cause });
  error.name = 'SampleLibraryError';
  error.code = code;
  return /** @type {Error & { code: string }} */ (error);
}

/**
 * Run an async worker over items with a bounded number of in-flight tasks.
 * @template T, R
 * @param {T[]} items
 * @param {number} limit
 * @param {(item: T, index: number) => Promise<R>} worker
 * @returns {Promise<R[]>}
 */
async function mapWithConcurrency(items, limit, worker) {
  const results = new Array(items.length);
  let next = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await worker(items[index], index);
    }
  });
  await Promise.all(runners);
  return results;
}

/**
 * Cheap structural probe used by `scan()`: is this a regular file of plausible
 * WAV size starting with RIFF/WAVE? Full header/format validation happens on
 * `load()`.
 * @param {string} filePath
 * @returns {Promise<{ ok: true } | { ok: false, reason: string }>}
 */
async function probeSampleFile(filePath) {
  try {
    const info = await stat(filePath);
    if (!info.isFile()) return { ok: false, reason: 'not a regular file' };
    if (info.size < WAV_HEADER_BYTES) return { ok: false, reason: `too small (${info.size} bytes)` };
    const handle = await open(filePath, 'r');
    try {
      const header = Buffer.alloc(12);
      const { bytesRead } = await handle.read(header, 0, 12, 0);
      if (bytesRead < 12) return { ok: false, reason: 'truncated (short RIFF header)' };
      if (header.toString('latin1', 0, 4) !== 'RIFF' || header.toString('latin1', 8, 12) !== 'WAVE') {
        return { ok: false, reason: 'not a RIFF/WAVE file' };
      }
      return { ok: true };
    } finally {
      await handle.close();
    }
  } catch (error) {
    return { ok: false, reason: error?.code === 'ENOENT' ? 'file disappeared during scan' : (error?.message ?? String(error)) };
  }
}

/**
 * LRU cache of decoded piano samples for one sample directory.
 *
 * Tokens are canonicalised through `parsePitch` (so `C#4`, `Db4`, and `Cs4`
 * all address the dataset's `Cs4` file). `load()` returns the interleaved
 * stereo Float32Array directly from the cache; callers must treat it as
 * read-only.
 */
export class SampleLibrary {
  /**
   * @param {string} sampleDir - directory holding the 352 `INSPiano_*.wav` files.
   * @param {{ maxCache?: number }} [options] - `maxCache` is the LRU capacity (default 64).
   */
  constructor(sampleDir, options = {}) {
    const rawDir = typeof sampleDir === 'string' ? sampleDir.trim() : '';
    /** @type {string} absolute sample directory, or '' when not configured. */
    this.sampleDir = rawDir.length > 0 ? path.resolve(rawDir) : '';
    const requested = Number.isFinite(options?.maxCache) ? Math.floor(options.maxCache) : DEFAULT_MAX_CACHE;
    /** @type {number} maximum number of decoded samples kept in memory. */
    this.maxCache = Math.max(1, requested);
    /** @type {Map<string, Float32Array>} insertion-ordered LRU cache, key `layer:token`. */
    this.cache = new Map();
    /** @type {null | { ready: boolean, dir: string, found: number, expected: number, missing: string[], invalid: {file: string, reason: string}[], layers: {layer: number, found: number, expected: number}[], unexpected: string[], error?: string }} */
    this.lastScan = null;
  }

  /** Number of decoded samples currently cached. */
  get cacheSize() {
    return this.cache.size;
  }

  /**
   * Check the sample directory and count valid expected WAV files.
   *
   * `found` counts expected file names that exist and pass a cheap structural
   * probe (regular file, >= 44 bytes, RIFF/WAVE magic). `missing` lists absent
   * expected file names; `invalid` lists present-but-unusable files. Extra
   * `.wav` files outside the expected set are reported in `unexpected` and
   * ignored. Never throws: missing/unreadable directories are returned as
   * `{ ready: false, error }`.
   *
   * @returns {Promise<{
   *   ready: boolean,
   *   dir: string,
   *   found: number,
   *   expected: number,
   *   missing: string[],
   *   invalid: { file: string, reason: string }[],
   *   layers: { layer: number, found: number, expected: number }[],
   *   unexpected: string[],
   *   error?: string,
   * }>}
   */
  async scan() {
    const expectedFiles = EXPECTED_SAMPLE_FILES.map((entry) => entry.file);
    const expectedTotal = expectedFiles.length;
    const layerStats = new Map(VELOCITY_LAYERS.map((layer) => [layer, { layer, found: 0, expected: 0 }]));
    for (const entry of EXPECTED_SAMPLE_FILES) {
      const bucket = layerStats.get(entry.layer);
      if (bucket) bucket.expected += 1;
    }
    const base = {
      dir: this.sampleDir,
      found: 0,
      expected: expectedTotal,
      missing: expectedFiles.slice(),
      invalid: [],
      layers: [...layerStats.values()],
      unexpected: [],
    };

    const finish = (result) => {
      this.lastScan = result;
      return result;
    };

    if (this.sampleDir.length === 0) {
      return finish({ ready: false, ...base, error: 'sample directory is not configured' });
    }

    let entries;
    try {
      entries = await readdir(this.sampleDir);
    } catch (error) {
      const code = error?.code;
      let reason;
      if (code === 'ENOENT') reason = `sample directory not found: ${this.sampleDir}`;
      else if (code === 'ENOTDIR') reason = `sample path is not a directory: ${this.sampleDir}`;
      else if (code === 'EACCES' || code === 'EPERM') reason = `sample directory is not readable: ${this.sampleDir}`;
      else reason = `cannot read sample directory ${this.sampleDir}: ${error?.message ?? String(error)}`;
      return finish({ ready: false, ...base, error: reason });
    }

    const entrySet = new Set(entries);
    const expectedSet = new Set(expectedFiles);
    const unexpected = entries.filter((name) => /\.wav$/iu.test(name) && !expectedSet.has(name));

    const present = [];
    const missing = [];
    for (const entry of EXPECTED_SAMPLE_FILES) {
      if (entrySet.has(entry.file)) present.push(entry);
      else missing.push(entry.file);
    }

    const probes = await mapWithConcurrency(present, SCAN_CONCURRENCY, async (entry) => ({
      entry,
      result: await probeSampleFile(path.join(this.sampleDir, entry.file)),
    }));

    let found = 0;
    const invalid = [];
    for (const { entry, result } of probes) {
      if (result.ok) {
        found += 1;
        const bucket = layerStats.get(entry.layer);
        if (bucket) bucket.found += 1;
      } else {
        invalid.push({ file: entry.file, reason: result.reason });
      }
    }

    const problems = [];
    if (missing.length > 0) {
      problems.push(
        `${missing.length} of ${expectedTotal} expected sample files are missing (e.g. ${missing.slice(0, 3).join(', ')})`,
      );
    }
    if (invalid.length > 0) {
      const examples = invalid.slice(0, 3).map((item) => `${item.file}: ${item.reason}`).join('; ');
      problems.push(`${invalid.length} expected sample file(s) are unreadable or not WAV (${examples})`);
    }
    const error = problems.length > 0 ? problems.join('; ') : undefined;

    return finish({
      ready: error === undefined,
      dir: this.sampleDir,
      found,
      expected: expectedTotal,
      missing,
      invalid,
      layers: [...layerStats.values()],
      unexpected,
      ...(error === undefined ? {} : { error }),
    });
  }

  /**
   * Load one sample as interleaved stereo Float32 audio (`[L, R, L, R, ...]`),
   * decoded from the dataset's 48 kHz / 24-bit WAV. Results are LRU-cached.
   *
   * The returned array is shared with the cache and must not be mutated.
   *
   * @param {string} token - dataset pitch token, e.g. `C4`, `Cs4`, `A0`; common aliases such as `C#4`/`Db4` are canonicalised.
   * @param {number} layer - velocity layer 1-4.
   * @returns {Promise<Float32Array>} interleaved stereo samples at 48 kHz.
   * @throws {Error & { code: string }} for invalid token/layer, missing files, or invalid/corrupt samples.
   */
  async load(token, layer) {
    // Validates the layer first with notes.js's own error message.
    sampleFileName(layer, 'C4');
    if (this.sampleDir.length === 0) {
      throw sampleError('SAMPLE_DIR_MISSING', 'sample directory is not configured');
    }

    const info = typeof token === 'string' ? parsePitch(token) : null;
    if (info === null) {
      throw sampleError(
        'SAMPLE_INVALID_TOKEN',
        `invalid sample token ${JSON.stringify(token)}; expected a pitch token in A0-C8 such as "C4" or "Cs4"`,
      );
    }
    const canonicalToken = info.token;
    const file = sampleFileName(layer, canonicalToken);
    const cacheKey = `${layer}:${canonicalToken}`;

    const cached = this.cache.get(cacheKey);
    if (cached !== undefined) {
      // Refresh recency: delete + re-insert moves the entry to the newest slot.
      this.cache.delete(cacheKey);
      this.cache.set(cacheKey, cached);
      return cached;
    }

    const filePath = path.join(this.sampleDir, file);
    let buffer;
    try {
      buffer = await readFile(filePath);
    } catch (error) {
      if (error?.code === 'ENOENT') {
        throw sampleError('SAMPLE_NOT_FOUND', `sample file not found: ${filePath} (layer ${layer}, token ${canonicalToken})`, error);
      }
      throw sampleError('SAMPLE_READ_FAILED', `failed to read sample file ${filePath}: ${error?.message ?? String(error)}`, error);
    }

    let wav;
    try {
      wav = decodeWav(buffer);
    } catch (error) {
      throw sampleError('SAMPLE_INVALID', `invalid sample file ${filePath}: ${error?.message ?? String(error)}`, error);
    }
    if (wav.sampleRate !== SAMPLE_RATE) {
      throw sampleError(
        'SAMPLE_INVALID',
        `sample ${filePath} has sample rate ${wav.sampleRate} Hz; expected ${SAMPLE_RATE} Hz`,
      );
    }
    if (wav.channels !== 2) {
      throw sampleError('SAMPLE_INVALID', `sample ${filePath} has ${wav.channels} channel(s); expected stereo (2)`);
    }
    if (wav.frames <= 0) {
      throw sampleError('SAMPLE_INVALID', `sample ${filePath} contains no audio frames`);
    }

    while (this.cache.size >= this.maxCache) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey === undefined) break;
      this.cache.delete(oldestKey);
    }
    this.cache.set(cacheKey, wav.data);
    return wav.data;
  }

  /**
   * Drop every decoded sample from the cache.
   * @returns {number} how many cached entries were removed.
   */
  clearCache() {
    const cleared = this.cache.size;
    this.cache.clear();
    return cleared;
  }
}

export { EXPECTED_SAMPLE_COUNT };
