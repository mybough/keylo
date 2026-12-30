/**
 * First-run sample pack installer for public Keylo installs.
 *
 * Downloads a .tar.gz (e.g. from a GitHub Release), verifies its SHA-256 when
 * configured, extracts it safely into a staging directory and atomically
 * replaces the sample directory. Pure Node (fetch + zlib + fs); no npm deps.
 */
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { createGunzip } from 'node:zlib';

function abortError(message, cause) {
  const error = new Error(message);
  error.code = 'SAMPLE_PACK_ABORTED';
  if (cause !== undefined) error.cause = cause;
  return error;
}

function parseOctal(header, start, length) {
  const text = header.subarray(start, start + length).toString('ascii').replace(/\0.*$/u, '').trim();
  if (text === '') return 0;
  const value = Number.parseInt(text, 8);
  return Number.isFinite(value) && value >= 0 ? value : 0;
}

function headerString(header, start, length) {
  const raw = header.subarray(start, start + length);
  const zero = raw.indexOf(0);
  return raw.subarray(0, zero === -1 ? raw.length : zero).toString('utf8');
}

/**
 * Extract a tar.gz stream into destDir. Supports ustar + PAX path headers and
 * longname entries; refuses absolute / parent-traversal paths and symlinks.
 * @param {string} archivePath
 * @param {string} destDir
 * @returns {Promise<string[]>} extracted relative file names
 */
export async function extractTarGz(archivePath, destDir) {
  const gunzip = createGunzip();
  const source = createReadStream(archivePath).pipe(gunzip);
  const iterator = source[Symbol.asyncIterator]();
  let buffer = Buffer.alloc(0);
  let ended = false;
  let nextPath = null;
  const files = [];
  const root = path.resolve(destDir);

  async function pull(needed) {
    while (buffer.length < needed && !ended) {
      let next;
      try {
        next = await iterator.next();
      } catch (error) {
        const failure = error instanceof Error ? error : new Error(String(error));
        failure.code = 'SAMPLE_PACK_EXTRACT_FAILED';
        throw failure;
      }
      if (next.done) {
        ended = true;
        break;
      }
      const chunk = Buffer.from(next.value);
      buffer = buffer.length === 0 ? chunk : Buffer.concat([buffer, chunk]);
    }
  }

  async function readExact(length) {
    await pull(length);
    if (buffer.length < length) throw abortError('sample pack archive is truncated', undefined);
    const chunk = buffer.subarray(0, length);
    buffer = buffer.subarray(length);
    return chunk;
  }

  try {
    await mkdir(destDir, { recursive: true });
    for (;;) {
      await pull(512);
      if (buffer.length < 512) break;
      const header = buffer.subarray(0, 512);
      buffer = buffer.subarray(512);
      if (header.every((byte) => byte === 0)) break;

      const size = parseOctal(header, 124, 12);
      const type = String.fromCharCode(header[156] || 48);
      const data = size > 0 ? await readExact(size) : Buffer.alloc(0);
      const pad = (512 - (size % 512)) % 512;
      if (pad > 0) await readExact(pad);

      if (type === 'x' || type === 'X') {
        for (const line of data.toString('utf8').split('\n')) {
          if (line.startsWith('path=')) nextPath = line.slice(5);
        }
        continue;
      }
      if (type === 'L') {
        nextPath = data.toString('utf8').replace(/\0+$/u, '');
        continue;
      }
      if (type === 'g') continue;
      if (type === '5') {
        nextPath = null;
        continue;
      }
      if (type !== '0' && type !== '\0' && type !== '7') continue;

      const name = headerString(header, 0, 100);
      const prefix = headerString(header, 345, 155);
      let entry = nextPath || (prefix.length > 0 ? `${prefix}/${name}` : name);
      nextPath = null;
      entry = entry.replace(/^\.\//u, '').replace(/^\/+/u, '');
      if (entry === '' || entry.endsWith('/')) continue;
      const normalized = path.posix.normalize(entry);
      if (normalized === '..' || normalized.startsWith('../') || path.posix.isAbsolute(normalized)) {
        throw abortError(`refusing unsafe path in sample pack: ${entry}`);
      }
      const target = path.resolve(root, ...normalized.split('/'));
      if (target !== root && !target.startsWith(root + path.sep)) {
        throw abortError(`refusing path outside sample directory: ${entry}`);
      }
      await mkdir(path.dirname(target), { recursive: true });
      await new Promise((resolve, reject) => {
        const out = createWriteStream(target);
        out.on('error', reject);
        out.end(data, resolve);
      });
      files.push(normalized);
    }
  } finally {
    try { source.destroy(); } catch { /* stream already closed */ }
    try { gunzip.destroy(); } catch { /* already closed */ }
  }
  if (files.length === 0) throw abortError('sample pack archive contains no files', undefined);
  return files;
}

/**
 * Download, verify and install a sample pack. The current sampleDir is replaced
 * only after a complete extraction succeeds.
 * @param {{
 *   url: string, sha256?: string, sampleDir: string,
 *   fetchImpl?: typeof fetch, onProgress?: (progress: {receivedBytes:number,totalBytes:number,percent:number|null}) => void,
 *   timeoutMs?: number, signal?: AbortSignal,
 * }} options
 */
export async function installSamplePack({
  url,
  sha256 = '',
  sampleDir,
  fetchImpl = globalThis.fetch,
  onProgress,
  timeoutMs = 1800000,
  signal,
} = {}) {
  if (typeof url !== 'string' || !/^https?:\/\//u.test(url)) throw abortError('sample pack URL must be http(s)');
  if (typeof sampleDir !== 'string' || sampleDir.trim() === '') throw abortError('sampleDir is required');
  if (typeof fetchImpl !== 'function') throw abortError('fetch is not available in this runtime');
  const root = path.resolve(sampleDir);
  const parent = path.dirname(root);
  await mkdir(parent, { recursive: true });
  const stamp = `${process.pid}-${Date.now()}`;
  const archivePath = path.join(parent, `.keylo-samples-${stamp}.tar.gz`);
  const stageDir = path.join(parent, `.keylo-samples-${stamp}.staging`);
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort(new Error('sample pack download timed out'));
  }, Math.max(5000, Number(timeoutMs) || 1800000));
  const onAbort = () => controller.abort(signal.reason ?? new Error('cancelled'));
  if (signal) {
    if (signal.aborted) controller.abort(signal.reason ?? new Error('cancelled'));
    else signal.addEventListener('abort', onAbort, { once: true });
  }

  try {
    let response;
    try {
      response = await fetchImpl(url, { redirect: 'follow', signal: controller.signal });
    } catch (error) {
      if (timedOut) throw abortError('sample pack download timed out', error);
      if (signal?.aborted) throw abortError('sample pack download cancelled', error);
      const failure = new Error(`sample pack download failed: ${error instanceof Error ? error.message : String(error)}`);
      failure.code = 'SAMPLE_PACK_NETWORK';
      throw failure;
    }
    if (!response || !response.ok) {
      const status = response ? response.status : 0;
      const failure = new Error(`sample pack download failed: HTTP ${status}`);
      failure.code = 'SAMPLE_PACK_HTTP';
      throw failure;
    }
    const totalBytes = Number(response.headers?.get?.('content-length')) || 0;
    const hash = createHash('sha256');
    const out = createWriteStream(archivePath);
    let receivedBytes = 0;
    let lastReport = 0;
    const report = (force = false) => {
      const now = Date.now();
      if (!force && now - lastReport < 120) return;
      lastReport = now;
      const percent = totalBytes > 0 ? Math.min(1, receivedBytes / totalBytes) : null;
      try { onProgress?.({ receivedBytes, totalBytes, percent }); } catch { /* ignore listener errors */ }
    };
    report(true);
    try {
      if (response.body && typeof response.body.getReader === 'function') {
        const reader = response.body.getReader();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          const chunk = Buffer.from(value);
          hash.update(chunk);
          receivedBytes += chunk.length;
          if (!out.write(chunk)) await new Promise((resolve) => out.once('drain', resolve));
          report();
        }
      } else {
        const chunk = Buffer.from(await response.arrayBuffer());
        hash.update(chunk);
        receivedBytes = chunk.length;
        out.write(chunk);
        report(true);
      }
      await new Promise((resolve, reject) => {
        out.on('error', reject);
        out.end(resolve);
      });
    } catch (error) {
      try { out.destroy(); } catch { /* ignore */ }
      if (timedOut) throw abortError('sample pack download timed out', error);
      if (signal?.aborted) throw abortError('sample pack download cancelled', error);
      throw error;
    }
    report(true);
    const digest = hash.digest('hex');
    if (sha256) {
      const expected = String(sha256).trim().toLowerCase();
      if (digest !== expected) {
        const failure = new Error(`sample pack SHA-256 mismatch (got ${digest})`);
        failure.code = 'SAMPLE_PACK_SHA_MISMATCH';
        throw failure;
      }
    }
    await mkdir(stageDir, { recursive: true });
    const files = await extractTarGz(archivePath, stageDir);
    // Replace the sample folder only after a complete extraction.
    await rm(root, { recursive: true, force: true });
    await rename(stageDir, root);
    return { sampleDir: root, files, receivedBytes, totalBytes, sha256: digest };
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onAbort);
    await Promise.allSettled([rm(archivePath, { force: true }), rm(stageDir, { recursive: true, force: true })]);
  }
}
