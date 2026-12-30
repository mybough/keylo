/** First-run sample pack installer tests: download, SHA-256, tar.gz extraction, safety. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { extractTarGz, installSamplePack } from '../lib/sample-pack.js';

function tarHeader(name, size, type = '0') {
  const header = Buffer.alloc(512);
  header.write(name, 0, 100, 'utf8');
  header.write('0000644\0', 100, 8, 'ascii');
  header.write('0000000\0', 108, 8, 'ascii');
  header.write('0000000\0', 116, 8, 'ascii');
  header.write(`${size.toString(8).padStart(11, '0')}\0`, 124, 12, 'ascii');
  header.write('00000000000\0', 136, 12, 'ascii');
  header.write('        ', 148, 8, 'ascii');
  header.write(type, 156, 1, 'ascii');
  header.write('ustar\0', 257, 6, 'ascii');
  header.write('00', 263, 2, 'ascii');
  let sum = 0;
  for (const byte of header) sum += byte;
  header.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 8, 'ascii');
  return header;
}

function makeTarGz(entries) {
  const parts = [];
  for (const entry of entries) {
    const data = Buffer.from(entry.data);
    parts.push(tarHeader(entry.name, data.length, entry.type || '0'));
    parts.push(data);
    const pad = (512 - (data.length % 512)) % 512;
    if (pad) parts.push(Buffer.alloc(pad));
  }
  parts.push(Buffer.alloc(1024));
  return gzipSync(Buffer.concat(parts));
}

function sha256(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

function mockFetch(body, { status = 200, headers = {} } = {}) {
  const calls = [];
  const impl = async (url, init) => {
    calls.push({ url, init });
    return new Response(body, {
      status,
      headers: { 'content-length': String(body.length), ...headers },
    });
  };
  impl.calls = calls;
  return impl;
}

test('sample pack: downloads, verifies SHA-256, extracts tar.gz and reports progress', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'keylo-pack-'));
  try {
    const pack = makeTarGz([
      { name: 'INSPiano_Vel01_C4_01.wav', data: 'RIFFxxxxWAVE' },
      { name: 'LICENSE', data: 'CC0' },
      { name: './meta-piano.sfz', data: '<global>' },
      { name: 'nested/extra.txt', data: 'nested' },
    ]);
    const sampleDir = path.join(dir, 'samples');
    const progress = [];
    const fetchImpl = mockFetch(pack);
    const result = await installSamplePack({
      url: 'https://example.test/keylo-samples-1.0.0.tar.gz',
      sha256: sha256(pack),
      sampleDir,
      fetchImpl,
      onProgress: (p) => progress.push(p),
      timeoutMs: 10000,
    });
    assert.equal(fetchImpl.calls.length, 1);
    assert.equal(result.sha256, sha256(pack));
    assert.deepEqual(result.files.sort(), ['INSPiano_Vel01_C4_01.wav', 'LICENSE', 'meta-piano.sfz', 'nested/extra.txt']);
    assert.equal(await readFile(path.join(sampleDir, 'INSPiano_Vel01_C4_01.wav'), 'utf8'), 'RIFFxxxxWAVE');
    assert.equal(await readFile(path.join(sampleDir, 'nested/extra.txt'), 'utf8'), 'nested');
    assert.ok(progress.length >= 1 && progress.some((p) => p.totalBytes === pack.length), 'progress reported');
    assert.ok(progress[progress.length - 1].receivedBytes === pack.length, 'final progress covers the archive');
    assert.equal(result.receivedBytes, pack.length);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('sample pack: SHA-256 mismatch rejects and leaves the old sample folder untouched', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'keylo-pack-'));
  try {
    const pack = makeTarGz([{ name: 'new.wav', data: 'new' }]);
    const sampleDir = path.join(dir, 'samples');
    await import('node:fs/promises').then((fs) => fs.mkdir(sampleDir, { recursive: true }));
    await writeFile(path.join(sampleDir, 'old.wav'), 'old');
    await assert.rejects(
      installSamplePack({ url: 'https://example.test/pack.tar.gz', sha256: '0'.repeat(64), sampleDir, fetchImpl: mockFetch(pack) }),
      /SHA-256 mismatch/u,
    );
    assert.equal(await readFile(path.join(sampleDir, 'old.wav'), 'utf8'), 'old');
    assert.deepEqual(await readdir(sampleDir), ['old.wav']);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('sample pack: HTTP error, empty archive and unsafe paths are rejected', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'keylo-pack-'));
  try {
    await assert.rejects(
      installSamplePack({ url: 'https://example.test/missing.tar.gz', sampleDir: path.join(dir, 'a'), fetchImpl: mockFetch('not found', { status: 404 }) }),
      /HTTP 404/u,
    );
    const empty = makeTarGz([]);
    await assert.rejects(
      installSamplePack({ url: 'https://example.test/empty.tar.gz', sampleDir: path.join(dir, 'b'), fetchImpl: mockFetch(empty) }),
      /contains no files/u,
    );
    const evil = makeTarGz([{ name: '../escape.txt', data: 'x' }]);
    await assert.rejects(
      installSamplePack({ url: 'https://example.test/evil.tar.gz', sampleDir: path.join(dir, 'c'), fetchImpl: mockFetch(evil) }),
      /unsafe path/u,
    );
    assert.equal(await readdir(dir).then((names) => names.includes('escape.txt')), false, 'nothing escaped the staging dir');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('sample pack: extractTarGz handles PAX path headers', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'keylo-pack-'));
  try {
    const archive = path.join(dir, 'pax.tar.gz');
    let pax = '';
    for (const entry of [{ name: 'long/name.txt', data: 'pax-data' }]) {
      pax = `path=${entry.name}\n`;
    }
    const data = Buffer.from('pax-data');
    const paxData = Buffer.from(pax);
    const parts = [
      tarHeader('PaxHeaders/0', paxData.length, 'x'), paxData, Buffer.alloc((512 - (paxData.length % 512)) % 512),
      tarHeader('placeholder', data.length, '0'), data, Buffer.alloc((512 - (data.length % 512)) % 512),
      Buffer.alloc(1024),
    ];
    await writeFile(archive, gzipSync(Buffer.concat(parts)));
    const out = path.join(dir, 'out');
    const files = await extractTarGz(archive, out);
    assert.deepEqual(files, ['long/name.txt']);
    assert.equal(await readFile(path.join(out, 'long/name.txt'), 'utf8'), 'pax-data');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
