/**
 * Build the first-run sample pack: a deterministic ustar tar.gz containing the
 * 352 Meta Piano WAVs, LICENSE, meta-piano.sfz and SHA256SUMS, written to
 * ../piano-studio-data/dist/keylo-samples-1.0.0.tar.gz with a .sha256 file.
 *
 * The plugin's lib/sample-pack.js downloads and extracts this archive on a new
 * install (see samplePackUrl / samplePackSha256 in cordis.patch.yml).
 *
 * Usage: node tools/build-sample-pack.mjs [samplesDir] [outDir]
 */
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createGzip } from 'node:zlib';

const here = path.dirname(fileURLToPath(import.meta.url));
const workspace = path.resolve(here, '..', '..');
const samplesDir = path.resolve(process.argv[2] ?? path.join(workspace, 'piano-studio-data', 'samples'));
const outDir = path.resolve(process.argv[3] ?? path.join(workspace, 'piano-studio-data', 'dist'));
const packName = 'keylo-samples-1.0.0.tar.gz';
const packPath = path.join(outDir, packName);

const META_FILES = ['LICENSE', 'meta-piano.sfz', 'SHA256SUMS'];

function tarHeader(name, size) {
  if (Buffer.byteLength(name, 'utf8') > 100) throw new Error(`tar entry name too long: ${name}`);
  const header = Buffer.alloc(512);
  header.write(name, 0, 100, 'utf8');
  header.write('0000644\0', 100, 8, 'ascii');
  header.write('0000000\0', 108, 8, 'ascii');
  header.write('0000000\0', 116, 8, 'ascii');
  header.write(`${size.toString(8).padStart(11, '0')}\0`, 124, 12, 'ascii');
  header.write('00000000000\0', 136, 12, 'ascii');
  header.write('        ', 148, 8, 'ascii');
  header.write('0', 156, 1, 'ascii');
  header.write('ustar\0', 257, 6, 'ascii');
  header.write('00', 263, 2, 'ascii');
  let sum = 0;
  for (const byte of header) sum += byte;
  header.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 8, 'ascii');
  return header;
}

// The sample WAVs live in samples/; LICENSE, meta-piano.sfz and SHA256SUMS sit
// in the data root beside it. All are packed at the archive root.
const dataRoot = path.dirname(samplesDir);
const wavNames = (await readdir(samplesDir)).filter((name) => name.endsWith('.wav')).sort();
const wavCount = wavNames.length;
if (wavCount !== 352) throw new Error(`expected 352 WAV samples in ${samplesDir}, found ${wavCount}`);
for (const required of META_FILES) {
  try { await stat(path.join(dataRoot, required)); } catch { throw new Error(`missing ${required} in ${dataRoot}`); }
}
const names = [...wavNames, ...META_FILES].sort();
const sourcePath = (name) => (name.endsWith('.wav') ? path.join(samplesDir, name) : path.join(dataRoot, name));

await mkdir(outDir, { recursive: true });
const gzip = createGzip({ level: 6 });
gzip.setMaxListeners(0);
const out = createWriteStream(packPath);
const hash = createHash('sha256');
let compressedBytes = 0;
gzip.on('data', (chunk) => { hash.update(chunk); compressedBytes += chunk.length; });
const finished = new Promise((resolve, reject) => {
  out.on('finish', resolve);
  out.on('error', reject);
  gzip.on('error', reject);
});
gzip.pipe(out);
const write = (chunk) => new Promise((resolve, reject) => {
  if (gzip.write(chunk)) resolve();
  else gzip.once('drain', resolve);
  gzip.once('error', reject);
});

let inputBytes = 0;
for (const name of names) {
  const file = sourcePath(name);
  const info = await stat(file);
  if (!info.isFile()) continue;
  await write(tarHeader(name, info.size));
  for await (const chunk of createReadStream(file)) await write(chunk);
  const pad = (512 - (info.size % 512)) % 512;
  if (pad > 0) await write(Buffer.alloc(pad));
  inputBytes += info.size;
}
await write(Buffer.alloc(1024));
gzip.end();
await finished;
await new Promise((resolve) => out.close(resolve));
const digest = hash.digest('hex');
await writeFile(`${packPath}.sha256`, `${digest}  ${packName}\n`, 'utf8');
console.log(JSON.stringify({
  pack: packPath,
  files: names.length,
  wavCount,
  inputBytes,
  compressedBytes,
  sha256: digest,
}, null, 2));
