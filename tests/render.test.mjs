/**
 * Tests for the Piano Studio rendering engine: WAV codec, sample library,
 * SFZ velocity mapping, and the Meta Piano mixer.
 *
 * Run with:
 *   node --test tests/render.test.mjs
 *
 * Tests that need the real 352-file sample dataset read it from
 * `PIANO_SAMPLE_DIR` (default: the workspace's `piano-studio-data/samples`).
 * If that directory is unavailable those tests are reported as skipped rather
 * than passed. Temporary files are written under a unique directory in
 * `os.tmpdir()` and removed afterwards.
 */

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { copyFile, mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  EXPECTED_SAMPLE_COUNT,
  MAX_MIDI,
  MIN_MIDI,
  RELEASE_SEC,
  SAMPLE_RATE,
  VELOCITY_LAYERS,
  expectedSamples,
  parsePitch,
  pitchInfo,
  sampleFileName,
  velocityLayerGains,
} from '../lib/notes.js';
import { WAV_HEADER_BYTES, WavError, decodeWav, encodeWav16 } from '../lib/wav.js';
import { DEFAULT_MAX_CACHE, SampleLibrary } from '../lib/samples.js';
import { renderScore } from '../lib/render.js';

// ---------------------------------------------------------------------------
// Environment and shared helpers
// ---------------------------------------------------------------------------

const DEFAULT_SAMPLE_DIR = path.resolve(process.cwd(), '..', 'piano-studio-data', 'samples');
const SAMPLE_DIR = process.env.PIANO_SAMPLE_DIR ?? process.env.KEYLO_SAMPLE_DIR ?? DEFAULT_SAMPLE_DIR;

async function isDirectory(dir) {
  try {
    return (await stat(dir)).isDirectory();
  } catch {
    return false;
  }
}

const SAMPLE_SKIP = (await isDirectory(SAMPLE_DIR)) ? false : `sample directory not available: ${SAMPLE_DIR}`;

/** @type {string} */
let tmpDir;

before(async () => {
  tmpDir = await mkdtemp(path.join(os.tmpdir(), 'piano-studio-render-test-'));
});

after(async () => {
  if (tmpDir !== undefined) await rm(tmpDir, { recursive: true, force: true });
});

/** Read one real dataset sample by basename. */
function readSample(name) {
  return readFile(path.join(SAMPLE_DIR, name));
}

/** Build a score note in the canonical `{ pitch, token, midi, start, duration, velocity }` shape. */
function makeNote(pitch, start, duration, velocity) {
  const info = parsePitch(pitch);
  assert.ok(info, `test bug: invalid pitch ${pitch}`);
  return { pitch, token: info.token, midi: info.midi, start, duration, velocity };
}

/** Max absolute value of a Float32Array / array-like. */
function peakOf(samples) {
  let peak = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const value = Math.abs(samples[i]);
    if (value > peak) peak = value;
  }
  return peak;
}

/** Per-channel peak / RMS / stereo difference of decoded stereo audio. */
function channelStats(decoded) {
  let leftPeak = 0;
  let rightPeak = 0;
  let leftSq = 0;
  let rightSq = 0;
  let diff = 0;
  const { data, frames } = decoded;
  for (let i = 0; i < frames; i += 1) {
    const l = data[i * 2];
    const r = data[i * 2 + 1];
    const al = Math.abs(l);
    const ar = Math.abs(r);
    if (al > leftPeak) leftPeak = al;
    if (ar > rightPeak) rightPeak = ar;
    leftSq += l * l;
    rightSq += r * r;
    diff += Math.abs(l - r);
  }
  return {
    peak: Math.max(leftPeak, rightPeak),
    leftPeak,
    rightPeak,
    leftRms: Math.sqrt(leftSq / frames),
    rightRms: Math.sqrt(rightSq / frames),
    meanAbsDiff: diff / frames,
  };
}

/** Assert a Buffer is a canonical 16-bit stereo 48 kHz PCM WAV with `frames` frames. */
function assertPcm16Stereo48kWav(wav, frames) {
  assert.ok(Buffer.isBuffer(wav), 'wav must be a Buffer');
  assert.ok(wav.length >= WAV_HEADER_BYTES);
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
  assert.equal(wav.readUInt32LE(4), wav.length - 8, 'RIFF size = file length - 8');
  assert.equal(wav.toString('ascii', 8, 12), 'WAVE');
  assert.equal(wav.toString('ascii', 12, 16), 'fmt ');
  assert.equal(wav.readUInt32LE(16), 16, 'fmt chunk size');
  assert.equal(wav.readUInt16LE(20), 1, 'PCM format tag');
  assert.equal(wav.readUInt16LE(22), 2, 'stereo');
  assert.equal(wav.readUInt32LE(24), 48000, 'sample rate');
  assert.equal(wav.readUInt32LE(28), 48000 * 4, 'byte rate');
  assert.equal(wav.readUInt16LE(32), 4, 'block align');
  assert.equal(wav.readUInt16LE(34), 16, 'bits per sample');
  assert.equal(wav.toString('ascii', 36, 40), 'data');
  const dataBytes = wav.readUInt32LE(40);
  assert.equal(dataBytes, wav.length - WAV_HEADER_BYTES, 'data chunk size');
  assert.equal(dataBytes % 4, 0, 'stereo 16-bit data is a whole number of frames');
  assert.equal(dataBytes / 4, frames, 'frame count');
}

/**
 * Build a synthetic RIFF/WAVE file for codec tests. Extra chunks may be placed
 * between `fmt ` and `data`; odd-sized chunks are padded per the RIFF spec.
 */
function buildWav({
  formatTag = 1,
  channels = 2,
  sampleRate = 48000,
  bitsPerSample = 16,
  data,
  chunksBeforeData = [],
  includeFmt = true,
  includeData = true,
  declareDataSize,
} = {}) {
  const payload = data ?? Buffer.alloc(0);
  const bytesPerSample = bitsPerSample / 8;
  const blockAlign = channels * bytesPerSample;

  const fmt = Buffer.alloc(16);
  fmt.writeUInt16LE(formatTag, 0);
  fmt.writeUInt16LE(channels, 2);
  fmt.writeUInt32LE(sampleRate, 4);
  fmt.writeUInt32LE(sampleRate * blockAlign, 8);
  fmt.writeUInt16LE(blockAlign, 12);
  fmt.writeUInt16LE(bitsPerSample, 14);

  const pieces = [];
  const pushChunk = (id, body, declaredSize = body.length) => {
    const head = Buffer.alloc(8);
    head.write(id, 0, 'ascii');
    head.writeUInt32LE(declaredSize, 4);
    pieces.push(head, body);
    if ((body.length & 1) === 1) pieces.push(Buffer.alloc(1));
  };

  if (includeFmt) pushChunk('fmt ', fmt);
  for (const chunk of chunksBeforeData) pushChunk(chunk.id, chunk.payload);
  if (includeData) pushChunk('data', payload, declareDataSize ?? payload.length);

  const bodyBytes = pieces.reduce((sum, piece) => sum + piece.length, 0);
  const head = Buffer.alloc(12);
  head.write('RIFF', 0, 'ascii');
  head.writeUInt32LE(4 + bodyBytes, 4);
  head.write('WAVE', 8, 'ascii');
  return Buffer.concat([head, ...pieces]);
}

/** Encode an integer as a 3-byte little-endian two's-complement word. */
function int24(value) {
  const out = Buffer.alloc(3);
  out.writeUIntLE((value >>> 0) & 0xffffff, 0, 3);
  return out;
}

/** Build a fresh copy of the 21-note, 6.25 s test piece (tempo 96 BPM). */
function buildShortScore() {
  return {
    title: 'Renderer smoke piece',
    tempo: 96,
    timeSignature: '4/4',
    notes: [
      // Left hand: low C/G slowly rocking; velocity 20/30 exercise layer 1 and
      // the 24-39 layer 1<->2 crossfade.
      makeNote('C2', 0, 4, 30),
      makeNote('G2', 0, 4, 46),
      makeNote('C2', 4, 4, 20),
      makeNote('G2', 4, 4, 48),
      // Melody: layer 3, layer 3<->4 crossfade, layer 4.
      makeNote('E4', 0.5, 1.5, 76),
      makeNote('G4', 2, 1, 92),
      makeNote('C5', 3, 1, 108),
      // Same-pitch repeated short notes (0.25 beat = 0.15625 s), crossing the
      // 88-103 layer 3<->4 crossfade and full layer 4.
      makeNote('C5', 4, 0.25, 100),
      makeNote('C5', 4.25, 0.25, 104),
      makeNote('C5', 4.5, 0.25, 88),
      makeNote('C5', 4.75, 0.25, 96),
      makeNote('E5', 5, 1.5, 82),
      makeNote('D5', 6.5, 0.5, 70),
      // Chord at beat 7. The Bb3 note is deliberately pitch-only, so the
      // renderer must canonicalise it to the dataset's As3 token.
      makeNote('F3', 7, 1, 62),
      { pitch: 'Bb3', start: 7, duration: 1, velocity: 68 },
      makeNote('D4', 7, 1, 78),
      // Final five-note chord at beat 8, ending at beat 10 (= 6.25 s).
      makeNote('C2', 8, 2, 50),
      makeNote('G3', 8, 2, 66),
      makeNote('C4', 8, 2, 84),
      makeNote('E4', 8, 2, 78),
      makeNote('C5', 8, 2, 98),
    ],
  };
}

// ---------------------------------------------------------------------------
// notes.js: pitch parsing, sample naming, SFZ velocity mapping
// ---------------------------------------------------------------------------

test('notes: parsePitch handles sharps, flats, enharmonics, and range limits', () => {
  assert.deepEqual(parsePitch('C4'), { midi: 60, token: 'C4', name: 'C4' });
  assert.deepEqual(parsePitch('A0'), { midi: 21, token: 'A0', name: 'A0' });
  assert.deepEqual(parsePitch('C8'), { midi: 108, token: 'C8', name: 'C8' });

  // Sharps: #, s, and the unicode sharp all canonicalise to the dataset token.
  for (const text of ['C#4', 'Cs4', 'c#4', 'C♯4']) {
    assert.deepEqual(parsePitch(text), { midi: 61, token: 'Cs4', name: 'C#4' }, text);
  }
  // Flats reduce to the enharmonic sharp token used by the sample files.
  for (const text of ['Db4', 'D♭4']) {
    assert.deepEqual(parsePitch(text), { midi: 61, token: 'Cs4', name: 'C#4' }, text);
  }
  assert.deepEqual(parsePitch('Bb3'), { midi: 58, token: 'As3', name: 'A#3' });
  assert.deepEqual(parsePitch('Fs4'), { midi: 66, token: 'Fs4', name: 'F#4' });
  assert.deepEqual(parsePitch('C-1'), null, 'octave -1 would be MIDI 0, below A0');
  assert.deepEqual(parsePitch('G#0'), null, 'MIDI 20 is below A0');
  assert.deepEqual(parsePitch('C9'), null, 'MIDI 120 is above C8');
  assert.deepEqual(parsePitch('Cs8'), null, 'C#8 is above C8');
  assert.deepEqual(parsePitch('A0 '), { midi: 21, token: 'A0', name: 'A0' }, 'surrounding whitespace is ignored');

  for (const bad of ['H4', 'C', 'C4#', '4C', 'C4x', '', '   ', 'C##4', null, undefined, 60, {}]) {
    assert.deepEqual(parsePitch(bad), null, `expected rejection of ${JSON.stringify(bad)}`);
  }
});

test('notes: pitchInfo maps every MIDI key A0-C8 to token and display name', () => {
  assert.deepEqual(pitchInfo(21), { midi: 21, token: 'A0', name: 'A0' });
  assert.deepEqual(pitchInfo(60), { midi: 60, token: 'C4', name: 'C4' });
  assert.deepEqual(pitchInfo(61), { midi: 61, token: 'Cs4', name: 'C#4' });
  assert.deepEqual(pitchInfo(70), { midi: 70, token: 'As4', name: 'A#4' });
  assert.deepEqual(pitchInfo(108), { midi: 108, token: 'C8', name: 'C8' });
  for (const bad of [20, 109, 60.5, NaN, '60', null]) {
    assert.equal(pitchInfo(bad), null, `expected rejection of ${JSON.stringify(bad)}`);
  }
  // Every key round-trips through parsePitch with the exact dataset token.
  for (let midi = MIN_MIDI; midi <= MAX_MIDI; midi += 1) {
    const info = pitchInfo(midi);
    assert.deepEqual(parsePitch(info.token), info, `round trip for MIDI ${midi}`);
  }
});

test('notes: sampleFileName and expectedSamples describe 352 files', () => {
  assert.equal(EXPECTED_SAMPLE_COUNT, 352);
  assert.equal(EXPECTED_SAMPLE_COUNT, 4 * (MAX_MIDI - MIN_MIDI + 1));
  assert.deepEqual(VELOCITY_LAYERS, [1, 2, 3, 4]);
  assert.equal(sampleFileName(1, 'A0'), 'INSPiano_Vel01_A0_01.wav');
  assert.equal(sampleFileName(3, 'Cs4'), 'INSPiano_Vel03_Cs4_01.wav');
  assert.equal(sampleFileName(4, 'C8'), 'INSPiano_Vel04_C8_01.wav');
  for (const badLayer of [0, 5, -1, 1.5, '1', null, undefined]) {
    assert.throws(() => sampleFileName(badLayer, 'C4'), /invalid velocity layer/);
  }

  const expected = expectedSamples();
  assert.equal(expected.length, 352);
  assert.equal(new Set(expected.map((entry) => entry.key)).size, 352, 'keys are unique');
  assert.equal(new Set(expected.map((entry) => entry.file)).size, 352, 'filenames are unique');
  for (const layer of VELOCITY_LAYERS) {
    const inLayer = expected.filter((entry) => entry.layer === layer);
    assert.equal(inLayer.length, 88, `layer ${layer} has 88 keys`);
    assert.deepEqual(
      inLayer.map((entry) => entry.midi),
      Array.from({ length: 88 }, (_, index) => MIN_MIDI + index),
    );
    for (const entry of inLayer) {
      assert.equal(entry.file, sampleFileName(layer, entry.token));
      assert.match(entry.file, /^INSPiano_Vel0[1-4]_[A-G]s?\d_01\.wav$/u);
    }
  }
  assert.equal(expected[0].file, 'INSPiano_Vel01_A0_01.wav');
  assert.equal(expected.at(-1).file, 'INSPiano_Vel04_C8_01.wav');
});

test('notes: velocityLayerGains follows the SFZ splits and 16-step equal-power crossfades', () => {
  const single = (layer) => [{ layer, gain: 1 }];

  // Outside the crossfades: exactly one layer at unity gain.
  assert.deepEqual(velocityLayerGains(1), single(1));
  assert.deepEqual(velocityLayerGains(23), single(1));
  assert.deepEqual(velocityLayerGains(24), single(1), '24 is the start of crossfade 1->2 (lower gain 1)');
  assert.deepEqual(velocityLayerGains(39), single(2), '39 is the end of crossfade 1->2 (upper gain 1)');
  assert.deepEqual(velocityLayerGains(40), single(2));
  assert.deepEqual(velocityLayerGains(55), single(2));
  assert.deepEqual(velocityLayerGains(56), single(2));
  assert.deepEqual(velocityLayerGains(71), single(3));
  assert.deepEqual(velocityLayerGains(72), single(3));
  assert.deepEqual(velocityLayerGains(87), single(3));
  assert.deepEqual(velocityLayerGains(88), single(3));
  assert.deepEqual(velocityLayerGains(103), single(4));
  assert.deepEqual(velocityLayerGains(104), single(4));
  assert.deepEqual(velocityLayerGains(127), single(4));

  // Crossfade interiors: two adjacent layers, equal-power (gains^2 sum to 1),
  // lower gain falling and upper gain rising with velocity.
  const ranges = [
    { from: 25, to: 38, lower: 1, upper: 2 },
    { from: 57, to: 70, lower: 2, upper: 3 },
    { from: 89, to: 102, lower: 3, upper: 4 },
  ];
  for (const { from, to, lower, upper } of ranges) {
    let previousLower = Infinity;
    let previousUpper = -Infinity;
    for (let v = from; v <= to; v += 1) {
      const gains = velocityLayerGains(v);
      assert.equal(gains.length, 2, `velocity ${v} should use two layers`);
      assert.equal(gains[0].layer, lower);
      assert.equal(gains[1].layer, upper);
      assert.ok(gains[0].gain > 0 && gains[0].gain < 1, `v=${v} lower gain`);
      assert.ok(gains[1].gain > 0 && gains[1].gain < 1, `v=${v} upper gain`);
      assert.ok(Math.abs(gains[0].gain ** 2 + gains[1].gain ** 2 - 1) < 1e-12, `v=${v} equal power`);
      assert.ok(gains[0].gain <= previousLower, `v=${v} lower gain non-increasing`);
      assert.ok(gains[1].gain >= previousUpper, `v=${v} upper gain non-decreasing`);
      previousLower = gains[0].gain;
      previousUpper = gains[1].gain;
    }
  }

  // Crossfade centre pairs 31/32, 63/64, 95/96 are symmetric around t = 0.5:
  // the gains swap, and both pairs are equal-power.
  for (const centre of [31, 63, 95]) {
    const a = velocityLayerGains(centre);
    const b = velocityLayerGains(centre + 1);
    assert.equal(a.length, 2);
    assert.equal(b.length, 2);
    assert.ok(Math.abs(a[0].gain - b[1].gain) < 1e-12, `centre ${centre}: lower(centre) = upper(centre+1)`);
    assert.ok(Math.abs(a[1].gain - b[0].gain) < 1e-12, `centre ${centre}: upper(centre) = lower(centre+1)`);
    assert.ok(Math.abs(a[1].gain - Math.sin((Math.PI / 2) * (7 / 15))) < 1e-12, `centre ${centre} t=7/15`);
    assert.ok(Math.abs(b[1].gain - Math.sin((Math.PI / 2) * (8 / 15))) < 1e-12, `centre ${centre} t=8/15`);
  }
  // Explicit values at the documented crossfade endpoints.
  assert.ok(Math.abs(velocityLayerGains(32)[0].gain - Math.cos((Math.PI / 2) * (8 / 15))) < 1e-12);
  assert.ok(Math.abs(velocityLayerGains(32)[1].gain - Math.sin((Math.PI / 2) * (8 / 15))) < 1e-12);

  // Velocities outside 1-127 are clamped; non-finite values fall back to 64
  // (which sits inside the 56-71 layer 2<->3 crossfade).
  assert.deepEqual(velocityLayerGains(0), single(1));
  assert.deepEqual(velocityLayerGains(-10), single(1));
  assert.deepEqual(velocityLayerGains(200), single(4));
  const fallback = velocityLayerGains(Number.NaN);
  assert.equal(fallback.length, 2);
  assert.equal(fallback[0].layer, 2);
  assert.equal(fallback[1].layer, 3);
  // Fractional velocities are rounded before the split test.
  assert.deepEqual(velocityLayerGains(31.5), velocityLayerGains(32));
});

// ---------------------------------------------------------------------------
// wav.js: PCM decoding (synthetic + real 24-bit), encoding, error handling
// ---------------------------------------------------------------------------

test('decodeWav: synthetic 16-bit mono, 24-bit stereo, and 32-bit stereo PCM', () => {
  // 16-bit mono with known values, including full-scale endpoints.
  const data16 = Buffer.alloc(10);
  [0, 16384, -16384, 32767, -32768].forEach((value, index) => data16.writeInt16LE(value, index * 2));
  const mono16 = decodeWav(buildWav({ channels: 1, bitsPerSample: 16, data: data16 }));
  assert.equal(mono16.sampleRate, 48000);
  assert.equal(mono16.channels, 1);
  assert.equal(mono16.bitsPerSample, 16);
  assert.equal(mono16.frames, 5);
  assert.equal(mono16.data.length, 5);
  [0, 0.5, -0.5, 32767 / 32768, -1].forEach((expected, index) => {
    assert.ok(Math.abs(mono16.data[index] - expected) < 1e-9, `mono16[${index}]`);
  });

  // 24-bit stereo: sign extension and scaling on both channels.
  const data24 = Buffer.concat([int24(0x400000), int24(-0x400000), int24(0x7fffff), int24(-0x800000)]);
  const stereo24 = decodeWav(buildWav({ channels: 2, bitsPerSample: 24, data: data24 }));
  assert.equal(stereo24.channels, 2);
  assert.equal(stereo24.bitsPerSample, 24);
  assert.equal(stereo24.frames, 2);
  assert.equal(stereo24.data.length, 4);
  assert.ok(Math.abs(stereo24.data[0] - 0.5) < 1e-9, '24-bit +0.5');
  assert.ok(Math.abs(stereo24.data[1] + 0.5) < 1e-9, '24-bit -0.5');
  assert.ok(Math.abs(stereo24.data[2] - 8388607 / 8388608) < 1e-9, '24-bit positive full scale');
  assert.equal(stereo24.data[3], -1, '24-bit negative full scale');

  // 32-bit stereo: signed 32-bit values, both channels.
  const data32 = Buffer.alloc(16);
  data32.writeInt32LE(0x40000000, 0);
  data32.writeInt32LE(-0x40000000, 4);
  data32.writeInt32LE(0x7fffffff, 8);
  data32.writeInt32LE(-0x80000000, 12);
  const stereo32 = decodeWav(buildWav({ channels: 2, bitsPerSample: 32, data: data32 }));
  assert.equal(stereo32.channels, 2);
  assert.equal(stereo32.bitsPerSample, 32);
  assert.equal(stereo32.frames, 2);
  assert.ok(Math.abs(stereo32.data[0] - 0.5) < 1e-9, '32-bit +0.5');
  assert.ok(Math.abs(stereo32.data[1] + 0.5) < 1e-9, '32-bit -0.5');
  assert.ok(Math.abs(stereo32.data[2] - 2147483647 / 2147483648) < 1e-9, '32-bit positive full scale');
  assert.equal(stereo32.data[3], -1, '32-bit negative full scale');

  // Chunk walking: extra chunks between fmt and data, including odd-sized
  // chunks that require RIFF word-alignment padding.
  const dataWithJunk = Buffer.alloc(4);
  dataWithJunk.writeInt16LE(0, 0);
  dataWithJunk.writeInt16LE(16384, 2);
  const withJunk = decodeWav(
    buildWav({
      channels: 1,
      bitsPerSample: 16,
      data: dataWithJunk,
      chunksBeforeData: [
        { id: 'JUNK', payload: Buffer.alloc(3) },
        { id: 'bext', payload: Buffer.alloc(5) },
        { id: 'LIST', payload: Buffer.alloc(8) },
      ],
    }),
  );
  assert.equal(withJunk.frames, 2);
  assert.ok(Math.abs(withJunk.data[0] - 0) < 1e-9);
  assert.ok(Math.abs(withJunk.data[1] - 0.5) < 1e-9);
  assert.equal(withJunk.formatTag, 1);
  assert.equal(withJunk.blockAlign, 2);
  assert.equal(withJunk.dataBytes, 4);
  assert.equal(withJunk.durationSec, 2 / 48000);
});

test('decodeWav: real Meta Piano samples are 48 kHz / 24-bit / stereo and non-silent', { skip: SAMPLE_SKIP }, async () => {
  // C4, layer 1 (pp).
  const c4v1 = decodeWav(await readSample('INSPiano_Vel01_C4_01.wav'));
  assert.equal(c4v1.sampleRate, 48000);
  assert.equal(c4v1.channels, 2);
  assert.equal(c4v1.bitsPerSample, 24);
  assert.equal(c4v1.data.length, c4v1.frames * 2, 'interleaved stereo length');
  assert.equal(c4v1.frames * 6, c4v1.dataBytes, '3 bytes x 2 channels per frame');
  assert.ok(c4v1.durationSec > 5 && c4v1.durationSec < 8, `C4 v1 duration ${c4v1.durationSec}`);
  const c4v1Peak = peakOf(c4v1.data);
  assert.ok(c4v1Peak > 0.02 && c4v1Peak < 0.2, `C4 v1 peak ${c4v1Peak}`);
  assert.ok(c4v1Peak <= 1, 'decoded samples never exceed full scale');

  // C4, layer 4 (ff): same key, much hotter raw recording level.
  const c4v4 = decodeWav(await readSample('INSPiano_Vel04_C4_01.wav'));
  assert.equal(c4v4.sampleRate, 48000);
  assert.equal(c4v4.channels, 2);
  assert.equal(c4v4.bitsPerSample, 24);
  assert.ok(c4v4.durationSec > 8 && c4v4.durationSec < 16, `C4 v4 duration ${c4v4.durationSec}`);
  const c4v4Peak = peakOf(c4v4.data);
  assert.ok(c4v4Peak > 0.3 && c4v4Peak < 0.9, `C4 v4 peak ${c4v4Peak}`);
  // Recorded levels are preserved: layer 4 is several times hotter than layer 1.
  assert.ok(c4v4Peak > c4v1Peak * 4, `layer 4 peak ${c4v4Peak} should dwarf layer 1 peak ${c4v1Peak}`);

  // A0 (lowest key, long sample) and C8 (highest key, short sample) decode too.
  const a0v1 = decodeWav(await readSample('INSPiano_Vel01_A0_01.wav'));
  assert.equal(a0v1.sampleRate, 48000);
  assert.equal(a0v1.channels, 2);
  assert.equal(a0v1.bitsPerSample, 24);
  assert.ok(a0v1.frames * 6 === a0v1.dataBytes);
  assert.ok(a0v1.durationSec > 5 && a0v1.durationSec < 12, `A0 v1 duration ${a0v1.durationSec}`);
  const a0Stats = channelStats(a0v1);
  assert.ok(a0Stats.leftPeak > 0.02 && a0Stats.rightPeak > 0.02, 'A0 has signal in both channels');
  assert.ok(a0Stats.meanAbsDiff > 1e-5, 'A0 stereo channels differ');

  const c8v1 = decodeWav(await readSample('INSPiano_Vel01_C8_01.wav'));
  assert.equal(c8v1.sampleRate, 48000);
  assert.equal(c8v1.channels, 2);
  assert.equal(c8v1.bitsPerSample, 24);
  assert.ok(c8v1.frames * 6 === c8v1.dataBytes);
  assert.ok(c8v1.durationSec > 1 && c8v1.durationSec < 4, `C8 v1 duration ${c8v1.durationSec}`);
  const c8Stats = channelStats(c8v1);
  assert.ok(c8Stats.leftPeak > 0.005 && c8Stats.rightPeak > 0.005, 'C8 has signal in both channels');
  assert.ok(c8Stats.meanAbsDiff > 1e-5, 'C8 stereo channels differ');
});

test('decodeWav: rejects non-WAV, truncated, and unsupported input with clear codes', () => {
  // Wrong input type.
  for (const bad of [null, undefined, 'RIFF', 42, {}]) {
    assert.throws(
      () => decodeWav(bad),
      (error) => error instanceof WavError && error.code === 'WAV_INVALID_INPUT',
      `expected WAV_INVALID_INPUT for ${JSON.stringify(bad)}`,
    );
  }

  // Non-WAV bytes.
  assert.throws(
    () => decodeWav(Buffer.from('this is definitely not a wav file at all')),
    (error) => error instanceof WavError && error.code === 'WAV_NOT_WAV' && /RIFF\/WAVE/u.test(error.message),
  );
  assert.throws(
    () => decodeWav(Buffer.from('RIFX\0\0\0\0WAVEfmt ')),
    (error) => error instanceof WavError && error.code === 'WAV_NOT_WAV',
  );

  // Too short to hold RIFF/WAVE.
  assert.throws(
    () => decodeWav(Buffer.alloc(8)),
    (error) => error instanceof WavError && error.code === 'WAV_TRUNCATED',
  );

  // RIFF declares more content than the buffer holds.
  const valid = buildWav({ data: Buffer.alloc(24) });
  assert.throws(
    () => decodeWav(valid.subarray(0, valid.length - 8)),
    (error) => error instanceof WavError && error.code === 'WAV_TRUNCATED' && /truncated/iu.test(error.message),
  );
  // Real sample cut off mid-file (only when the dataset is present).
  let c4Buffer = null;
  try {
    c4Buffer = readFileSync(path.join(SAMPLE_DIR, 'INSPiano_Vel01_C4_01.wav'));
  } catch {
    c4Buffer = null;
  }
  if (c4Buffer !== null) {
    assert.throws(
      () => decodeWav(c4Buffer.subarray(0, 300)),
      (error) => error instanceof WavError && error.code === 'WAV_TRUNCATED',
    );
  }

  // Chunk body extends past the RIFF end.
  assert.throws(
    () => decodeWav(buildWav({ data: Buffer.alloc(24), declareDataSize: 30 })),
    (error) => error instanceof WavError && error.code === 'WAV_TRUNCATED' && /data/iu.test(error.message),
  );

  // Data size is not a whole number of frames for 24-bit stereo (block align 6).
  assert.throws(
    () =>
      decodeWav(
        buildWav({ channels: 2, bitsPerSample: 24, data: Buffer.alloc(7) }),
      ),
    (error) => error instanceof WavError && error.code === 'WAV_TRUNCATED' && /block align/iu.test(error.message),
  );

  // Missing fmt / data chunks.
  assert.throws(
    () => decodeWav(buildWav({ includeFmt: false, data: Buffer.alloc(8) })),
    (error) => error instanceof WavError && error.code === 'WAV_INVALID' && /fmt/iu.test(error.message),
  );
  assert.throws(
    () => decodeWav(buildWav({ includeData: false })),
    (error) => error instanceof WavError && error.code === 'WAV_INVALID' && /data/iu.test(error.message),
  );

  // Unsupported encodings: IEEE float, 8-bit PCM, 3 channels.
  assert.throws(
    () => decodeWav(buildWav({ formatTag: 3, bitsPerSample: 32, data: Buffer.alloc(16) })),
    (error) => error instanceof WavError && error.code === 'WAV_UNSUPPORTED' && /format tag 3/iu.test(error.message),
  );
  assert.throws(
    () => decodeWav(buildWav({ formatTag: 1, bitsPerSample: 8, data: Buffer.alloc(4) })),
    (error) => error instanceof WavError && error.code === 'WAV_UNSUPPORTED' && /bit depth 8/iu.test(error.message),
  );
  assert.throws(
    () => decodeWav(buildWav({ formatTag: 1, channels: 3, bitsPerSample: 16, data: Buffer.alloc(12) })),
    (error) => error instanceof WavError && error.code === 'WAV_UNSUPPORTED' && /channel count 3/iu.test(error.message),
  );
});

test('encodeWav16: 44-byte PCM stereo header, clamp/round, and decode round-trip', () => {
  const left = Float32Array.from([0, 0.5, -0.5, 1, -1, 2, -2, 0.9999, -0.9999, 1 / 32768, -1 / 32768, NaN, Infinity, -Infinity]);
  const right = Float32Array.from([0.25, -0.25, 0.75, -0.75, 0.1, -0.1, 0.9, -0.9, 0.33, -0.33, 0.01, -0.01, 0.02, -0.02]);
  const wav = encodeWav16({ left, right });
  assert.equal(wav.length, WAV_HEADER_BYTES + left.length * 4);
  assertPcm16Stereo48kWav(wav, left.length);

  const expectedLeft = [0, 16384, -16384, 32767, -32768, 32767, -32768, 32765, -32765, 1, -1, 0, 32767, -32768];
  for (let i = 0; i < left.length; i += 1) {
    assert.equal(wav.readInt16LE(WAV_HEADER_BYTES + i * 4), expectedLeft[i], `left[${i}]`);
    assert.equal(wav.readInt16LE(WAV_HEADER_BYTES + i * 4 + 2), Math.round(right[i] * 32768), `right[${i}]`);
  }

  // Decode back: values are expectedLeft[i] / 32768 and remain in [-1, 1].
  const decoded = decodeWav(wav);
  assert.equal(decoded.sampleRate, 48000);
  assert.equal(decoded.channels, 2);
  assert.equal(decoded.bitsPerSample, 16);
  assert.equal(decoded.frames, left.length);
  assert.equal(decoded.data.length, left.length * 2);
  for (let i = 0; i < left.length; i += 1) {
    assert.ok(Math.abs(decoded.data[i * 2] - expectedLeft[i] / 32768) < 1e-9, `decoded left[${i}]`);
    assert.equal(decoded.data[i * 2 + 1], Math.round(right[i] * 32768) / 32768, `decoded right[${i}]`);
  }

  // Custom sample rate is written to the header and survives decoding.
  const wav44 = encodeWav16({ left: new Float32Array([0.5, -0.5]), right: new Float32Array([-0.5, 0.5]), sampleRate: 44100 });
  assert.equal(wav44.readUInt32LE(24), 44100);
  assert.equal(wav44.readUInt32LE(28), 44100 * 4);
  const decoded44 = decodeWav(wav44);
  assert.equal(decoded44.sampleRate, 44100);
  assert.equal(decoded44.frames, 2);

  // Edge: empty stereo track still produces a valid 44-byte WAV.
  const empty = encodeWav16({ left: new Float32Array(0), right: new Float32Array(0) });
  assert.equal(empty.length, WAV_HEADER_BYTES);
  assertPcm16Stereo48kWav(empty, 0);
  assert.equal(decodeWav(empty).frames, 0);

  // Input validation.
  assert.throws(() => encodeWav16(), TypeError);
  assert.throws(() => encodeWav16({ left: new Float32Array(2) }), TypeError);
  assert.throws(() => encodeWav16({ left: new Float32Array(2), right: new Float32Array(3) }), RangeError);
  assert.throws(() => encodeWav16({ left: new Float32Array(1), right: new Float32Array(1), sampleRate: 0 }), RangeError);
  assert.throws(() => encodeWav16({ left: new Float32Array(1), right: new Float32Array(1), sampleRate: 48000.5 }), RangeError);
});

// ---------------------------------------------------------------------------
// samples.js: scan, LRU cache, load errors
// ---------------------------------------------------------------------------

test('samples: scan() reports all 352 samples ready, 88 per layer', { skip: SAMPLE_SKIP }, async () => {
  const library = new SampleLibrary(SAMPLE_DIR);
  assert.equal(library.maxCache, DEFAULT_MAX_CACHE);
  assert.equal(DEFAULT_MAX_CACHE, 64);

  const status = await library.scan();
  assert.equal(status.ready, true, `scan error: ${status.error}`);
  assert.equal(status.error, undefined);
  assert.equal(status.dir, path.resolve(SAMPLE_DIR));
  assert.equal(status.expected, 352);
  assert.equal(status.found, 352);
  assert.deepEqual(status.missing, []);
  assert.deepEqual(status.invalid, []);
  assert.deepEqual(status.layers, [
    { layer: 1, found: 88, expected: 88 },
    { layer: 2, found: 88, expected: 88 },
    { layer: 3, found: 88, expected: 88 },
    { layer: 4, found: 88, expected: 88 },
  ]);
  assert.ok(Array.isArray(status.unexpected));
  assert.equal(library.lastScan, status);
});

test('samples: scan() never throws for a missing or empty directory', async () => {
  // Missing directory.
  const missingDir = path.join(tmpDir, 'does-not-exist');
  const missingStatus = await new SampleLibrary(missingDir).scan();
  assert.equal(missingStatus.ready, false);
  assert.equal(missingStatus.found, 0);
  assert.equal(missingStatus.expected, 352);
  assert.equal(missingStatus.missing.length, 352);
  assert.ok(missingStatus.missing.includes('INSPiano_Vel01_C4_01.wav'));
  assert.deepEqual(missingStatus.invalid, []);
  assert.deepEqual(missingStatus.layers, [
    { layer: 1, found: 0, expected: 88 },
    { layer: 2, found: 0, expected: 88 },
    { layer: 3, found: 0, expected: 88 },
    { layer: 4, found: 0, expected: 88 },
  ]);
  assert.match(missingStatus.error, /not found/iu);
  assert.equal(missingStatus.dir, path.resolve(missingDir));

  // Empty directory.
  const emptyDir = path.join(tmpDir, 'empty-samples');
  await mkdir(emptyDir, { recursive: true });
  const emptyStatus = await new SampleLibrary(emptyDir).scan();
  assert.equal(emptyStatus.ready, false);
  assert.equal(emptyStatus.found, 0);
  assert.equal(emptyStatus.missing.length, 352);
  assert.match(emptyStatus.error, /352 of 352|missing/iu);

  // Unconfigured library.
  const unconfigured = await new SampleLibrary('').scan();
  assert.equal(unconfigured.ready, false);
  assert.equal(unconfigured.found, 0);
  assert.equal(unconfigured.missing.length, 352);
  assert.match(unconfigured.error, /not configured/iu);
});

test('samples: scan() distinguishes missing, invalid, and unexpected files', { skip: SAMPLE_SKIP }, async () => {
  const partialDir = path.join(tmpDir, 'partial-samples');
  await mkdir(partialDir, { recursive: true });
  // One valid expected sample (copied from the real dataset).
  await copyFile(path.join(SAMPLE_DIR, 'INSPiano_Vel01_B7_01.wav'), path.join(partialDir, 'INSPiano_Vel01_B7_01.wav'));
  // One expected file that is present but not a WAV.
  await writeFile(
    path.join(partialDir, 'INSPiano_Vel01_C8_01.wav'),
    Buffer.from('this is not a wav file, just some text long enough to pass the size check'),
  );
  // One unrelated WAV that must be ignored.
  await writeFile(path.join(partialDir, 'unrelated.wav'), Buffer.alloc(100));

  const status = await new SampleLibrary(partialDir).scan();
  assert.equal(status.ready, false);
  assert.equal(status.expected, 352);
  assert.equal(status.found, 1);
  assert.equal(status.missing.length, 350, 'C8 is present but invalid, so only 350 are missing');
  assert.ok(!status.missing.includes('INSPiano_Vel01_B7_01.wav'));
  assert.ok(!status.missing.includes('INSPiano_Vel01_C8_01.wav'), 'invalid file is listed under invalid, not missing');
  assert.equal(status.invalid.length, 1);
  assert.deepEqual(status.invalid[0], { file: 'INSPiano_Vel01_C8_01.wav', reason: 'not a RIFF/WAVE file' });
  assert.deepEqual(status.unexpected, ['unrelated.wav']);
  assert.deepEqual(status.layers, [
    { layer: 1, found: 1, expected: 88 },
    { layer: 2, found: 0, expected: 88 },
    { layer: 3, found: 0, expected: 88 },
    { layer: 4, found: 0, expected: 88 },
  ]);
  assert.match(status.error, /350 of 352/iu);
  assert.match(status.error, /INSPiano_Vel01_C8_01\.wav/iu);
  assert.match(status.error, /not WAV|unreadable/iu);
});

test('samples: load() decodes stereo samples and keeps an LRU cache', { skip: SAMPLE_SKIP }, async () => {
  const library = new SampleLibrary(SAMPLE_DIR, { maxCache: 2 });
  assert.equal(library.maxCache, 2);
  assert.equal(library.cacheSize, 0);

  const c8 = await library.load('C8', 1);
  assert.ok(c8 instanceof Float32Array);
  assert.equal(c8.length % 2, 0);
  assert.equal(library.cacheSize, 1);
  assert.ok(peakOf(c8) > 0.01 && peakOf(c8) <= 1);

  // Cache hit: same exact array is returned.
  assert.equal(await library.load('C8', 1), c8);
  assert.equal(library.cacheSize, 1);
  // Token aliases canonicalise to the same cache entry (lowercase c8 -> C8).
  assert.equal(await library.load('c8', 1), c8);
  assert.equal(await library.load('C8', 1), c8);

  const b7 = await library.load('B7', 1);
  assert.notEqual(b7, c8);
  assert.equal(library.cacheSize, 2);
  assert.ok(peakOf(b7) > 0.01);

  // Touch C8 (hit -> most recent), then load A7: B7 is the least recently used
  // and must be evicted.
  assert.equal(await library.load('C8', 1), c8);
  const a7 = await library.load('A7', 1);
  assert.equal(library.cacheSize, 2);
  assert.equal(await library.load('C8', 1), c8, 'C8 stayed cached after being touched');
  assert.equal(await library.load('A7', 1), a7, 'A7 is cached');
  const b7Reloaded = await library.load('B7', 1);
  assert.notEqual(b7Reloaded, b7, 'B7 was evicted and decoded again');
  assert.equal(library.cacheSize, 2);

  // clearCache() empties the cache; the next load returns a fresh array.
  assert.equal(library.clearCache(), 2);
  assert.equal(library.cacheSize, 0);
  const c8Fresh = await library.load('C8', 1);
  assert.notEqual(c8Fresh, c8);
  assert.equal(library.cacheSize, 1);
  assert.equal(library.clearCache(), 1);
});

test('samples: load() reports missing files and bad formats with clear errors', async () => {
  const badDir = path.join(tmpDir, 'bad-samples');
  await mkdir(badDir, { recursive: true });

  // Corrupt 24-bit file: present with the right name, but not a WAV.
  await writeFile(path.join(badDir, 'INSPiano_Vel01_C4_01.wav'), Buffer.from('this is definitely not a wav file at all'));
  // Wrong sample rate: valid 16-bit stereo 44.1 kHz WAV.
  await writeFile(
    path.join(badDir, 'INSPiano_Vel01_D4_01.wav'),
    buildWav({ channels: 2, sampleRate: 44100, bitsPerSample: 16, data: Buffer.alloc(240) }),
  );
  // Mono instead of stereo.
  await writeFile(
    path.join(badDir, 'INSPiano_Vel01_E4_01.wav'),
    buildWav({ channels: 1, sampleRate: 48000, bitsPerSample: 16, data: Buffer.alloc(240) }),
  );
  // Zero frames.
  await writeFile(
    path.join(badDir, 'INSPiano_Vel01_F4_01.wav'),
    buildWav({ channels: 2, sampleRate: 48000, bitsPerSample: 16, data: Buffer.alloc(0) }),
  );
  // Valid 16-bit stereo 48 kHz WAV (the decoder supports 16-bit too).
  const goodData = Buffer.alloc(16);
  [16384, -16384, 8192, -8192, 0, 16384, -8192, 8192].forEach((value, index) => goodData.writeInt16LE(value, index * 2));
  await writeFile(
    path.join(badDir, 'INSPiano_Vel01_G4_01.wav'),
    buildWav({ channels: 2, sampleRate: 48000, bitsPerSample: 16, data: goodData }),
  );

  const library = new SampleLibrary(badDir);

  // Corrupt sample -> SAMPLE_INVALID with the offending file path.
  await assert.rejects(library.load('C4', 1), (error) => {
    assert.equal(error.code, 'SAMPLE_INVALID');
    assert.match(error.message, /INSPiano_Vel01_C4_01\.wav/iu);
    assert.match(error.message, /not a RIFF|invalid sample/iu);
    return true;
  });
  // Missing sample -> SAMPLE_NOT_FOUND naming the dataset file.
  await assert.rejects(library.load('A0', 1), (error) => {
    assert.equal(error.code, 'SAMPLE_NOT_FOUND');
    assert.match(error.message, /INSPiano_Vel01_A0_01\.wav/iu);
    assert.match(error.message, /not found/iu);
    return true;
  });
  // Wrong sample rate.
  await assert.rejects(library.load('D4', 1), (error) => {
    assert.equal(error.code, 'SAMPLE_INVALID');
    assert.match(error.message, /44100/iu);
    assert.match(error.message, /48000/iu);
    return true;
  });
  // Mono sample.
  await assert.rejects(library.load('E4', 1), (error) => {
    assert.equal(error.code, 'SAMPLE_INVALID');
    assert.match(error.message, /channel/iu);
    assert.match(error.message, /stereo/iu);
    return true;
  });
  // Empty sample.
  await assert.rejects(library.load('F4', 1), (error) => {
    assert.equal(error.code, 'SAMPLE_INVALID');
    assert.match(error.message, /no audio frames/iu);
    return true;
  });

  // Valid 16-bit stereo 48 kHz sample loads as interleaved floats.
  const g4 = await library.load('G4', 1);
  assert.ok(g4 instanceof Float32Array);
  assert.equal(g4.length, 8);
  assert.ok(Math.abs(g4[0] - 0.5) < 1e-9);
  assert.ok(Math.abs(g4[1] + 0.5) < 1e-9);
  assert.equal(g4[2], 0.25);
  assert.equal(g4[3], -0.25);

  // Invalid layer, invalid token, and unconfigured directory.
  await assert.rejects(library.load('G4', 5), /invalid velocity layer/iu);
  await assert.rejects(library.load('H9', 1), (error) => {
    assert.equal(error.code, 'SAMPLE_INVALID_TOKEN');
    return true;
  });
  await assert.rejects(library.load('../C4', 1), (error) => {
    assert.equal(error.code, 'SAMPLE_INVALID_TOKEN');
    return true;
  });
  await assert.rejects(new SampleLibrary('').load('C4', 1), (error) => {
    assert.equal(error.code, 'SAMPLE_DIR_MISSING');
    return true;
  });
});

// ---------------------------------------------------------------------------
// render.js: rendering, stats, determinism, progress, abort, errors
// ---------------------------------------------------------------------------

test('renderScore: renders a 21-note piece with chords, repeats, and all four layers', { skip: SAMPLE_SKIP }, async () => {
  const score = buildShortScore();
  const library = new SampleLibrary(SAMPLE_DIR);
  const progress = [];
  const { wav, stats } = await renderScore({
    score,
    library,
    onProgress: (ratio) => progress.push(ratio),
  });

  // --- WAV/header shape ---------------------------------------------------
  assert.ok(Buffer.isBuffer(wav));
  assert.equal(score.notes.length, 21);
  assert.equal(stats.noteCount, 21);
  assertPcm16Stereo48kWav(wav, stats.frames);
  assert.equal(stats.wavBytes, wav.length);

  // --- timing -------------------------------------------------------------
  assert.equal(stats.compositionSec, 6.25, '10 beats at 96 BPM');
  assert.ok(Math.abs(stats.audioDurationSec - (6.25 + RELEASE_SEC)) <= 0.12, `audio ${stats.audioDurationSec}s vs ~7.05s`);
  assert.ok(stats.audioDurationSec >= 4 && stats.audioDurationSec <= 8, 'short piece in the 4-8 s range');
  assert.equal(stats.frames, Math.round(stats.audioDurationSec * SAMPLE_RATE));
  assert.equal(stats.sampleRate, 48000);
  assert.equal(stats.channels, 2);
  assert.equal(stats.bitDepth, 16);
  assert.equal(stats.releaseSec, 0.8);
  assert.equal(stats.targetPeak, 0.92);

  // --- musical metadata ---------------------------------------------------
  assert.deepEqual(stats.layersUsed, [1, 2, 3, 4], 'the score exercises all four velocity layers');
  assert.deepEqual(stats.noteRange, { low: 'C2', high: 'E5' });
  assert.deepEqual(stats.velocityRange, { min: 20, max: 108 });
  assert.ok(stats.rawPeak > 0);
  assert.ok(stats.normalizationGain > 0);
  assert.ok(Number.isFinite(stats.peak));
  assert.ok(stats.peak >= 0.91 && stats.peak <= 0.95, `final float peak ${stats.peak}`);
  assert.ok(stats.peak <= 0.95, 'output never exceeds the 0.95 safety ceiling');

  // --- decoded output: headroom, no clipping, stereo content --------------
  const decoded = decodeWav(wav);
  assert.equal(decoded.sampleRate, 48000);
  assert.equal(decoded.channels, 2);
  assert.equal(decoded.bitsPerSample, 16);
  assert.equal(decoded.frames, stats.frames);
  assert.equal(decoded.data.length, stats.frames * 2);
  const channels = channelStats(decoded);
  assert.ok(channels.peak <= 0.95, `decoded peak ${channels.peak} must stay below 0.95`);
  assert.ok(channels.peak >= 0.9, `decoded peak ${channels.peak} should be near 0.92`);
  assert.ok(Math.abs(channels.peak - stats.peak) < 0.001, 'stats.peak matches the encoded PCM peak');
  assert.ok(channels.leftPeak > 0.05, `left channel peak ${channels.leftPeak}`);
  assert.ok(channels.rightPeak > 0.05, `right channel peak ${channels.rightPeak}`);
  assert.ok(channels.leftRms > 0.02, `left channel RMS ${channels.leftRms}`);
  assert.ok(channels.rightRms > 0.02, `right channel RMS ${channels.rightRms}`);
  assert.ok(channels.meanAbsDiff > 1e-3, 'left and right channels carry distinct stereo content');
  // No sample sits on the int16 clamps (would indicate clipping).
  let clamped = 0;
  for (let i = 0; i < decoded.frames; i += 1) {
    const l = wav.readInt16LE(WAV_HEADER_BYTES + i * 4);
    const r = wav.readInt16LE(WAV_HEADER_BYTES + i * 4 + 2);
    if (Math.abs(l) >= 32767 || Math.abs(r) >= 32767) clamped += 1;
  }
  assert.equal(clamped, 0, 'no quantised sample hits the int16 clamp');
  // The master fade-out ends at zero (no click at EOF).
  const lastFrame = decoded.frames - 1;
  assert.equal(decoded.data[lastFrame * 2], 0);
  assert.equal(decoded.data[lastFrame * 2 + 1], 0);

  // --- progress -----------------------------------------------------------
  assert.equal(progress.length, score.notes.length + 1, 'progress is reported at 0 and after each note');
  assert.equal(progress[0], 0);
  assert.equal(progress.at(-1), 1);
  for (let i = 0; i < progress.length; i += 1) {
    assert.ok(progress[i] >= 0 && progress[i] <= 1, `progress[${i}] in [0,1]`);
    if (i > 0) assert.ok(progress[i] >= progress[i - 1], `progress[${i}] monotonic`);
  }

  // --- determinism --------------------------------------------------------
  // Render again with a fresh library (cold cache, re-decoded samples).
  const second = await renderScore({ score, library: new SampleLibrary(SAMPLE_DIR) });
  assert.equal(Buffer.compare(wav, second.wav), 0, 'two renders of the same score are byte-identical');
  assert.deepEqual(second.stats, stats, 'stats are identical across renders');

  // Write the WAV to the temp directory and read it back (also proves the
  // output is a self-contained file).
  const outPath = path.join(tmpDir, 'short-piece.wav');
  await writeFile(outPath, wav);
  const fromDisk = await readFile(outPath);
  assert.equal(Buffer.compare(fromDisk, wav), 0);
  assert.equal(fromDisk.length, stats.wavBytes);
});

test('renderScore: velocity maps to the expected layers for single notes', { skip: SAMPLE_SKIP }, async () => {
  const library = new SampleLibrary(SAMPLE_DIR);
  const cases = [
    [20, [1]],
    [31, [1, 2]],
    [48, [2]],
    [63, [2, 3]],
    [80, [3]],
    [95, [3, 4]],
    [110, [4]],
  ];
  for (const [velocity, expectedLayers] of cases) {
    const score = { tempo: 120, notes: [makeNote('C4', 0, 0.25, velocity)] };
    const { stats } = await renderScore({ score, library });
    assert.deepEqual(stats.layersUsed, expectedLayers, `velocity ${velocity}`);
    assert.deepEqual(stats.velocityRange, { min: velocity, max: velocity });
    assert.deepEqual(stats.noteRange, { low: 'C4', high: 'C4' });
    assert.equal(stats.noteCount, 1);
    assert.equal(stats.compositionSec, 0.125);
    assert.ok(stats.peak >= 0.91 && stats.peak <= 0.95, `velocity ${velocity} peak ${stats.peak}`);
  }
});

test('renderScore: note-off enters an 0.8 s release and the attack starts from zero', { skip: SAMPLE_SKIP }, async () => {
  const score = { tempo: 60, notes: [makeNote('C4', 0, 0.5, 80)] };
  const { wav, stats } = await renderScore({ score, library: new SampleLibrary(SAMPLE_DIR) });

  assert.equal(stats.compositionSec, 0.5);
  assert.equal(stats.noteCount, 1);
  assert.deepEqual(stats.layersUsed, [3], 'velocity 80 uses layer 3 only');
  assert.deepEqual(stats.noteRange, { low: 'C4', high: 'C4' });
  assert.deepEqual(stats.velocityRange, { min: 80, max: 80 });
  // 0.5 s note + 0.8 s release (+ small pad); the sample (C4, ~10 s) is long
  // enough that the release, not the sample end, determines the tail.
  assert.ok(stats.audioDurationSec > 0.5 + RELEASE_SEC - 0.08, `audio ${stats.audioDurationSec}s should include the release`);
  assert.ok(stats.audioDurationSec < 0.5 + RELEASE_SEC + 0.12, `audio ${stats.audioDurationSec}s should not run far past the release`);
  assert.ok(stats.audioDurationSec > stats.compositionSec + 0.6, 'release adds a substantial tail');
  assert.ok(stats.peak >= 0.91 && stats.peak <= 0.95);

  const decoded = decodeWav(wav);
  assertPcm16Stereo48kWav(wav, stats.frames);
  // Anti-click attack: first frame is exactly zero, so playback cannot start
  // with a discontinuity.
  assert.equal(decoded.data[0], 0);
  assert.equal(decoded.data[1], 0);
  // Master fade ends at zero; the final 5 ms is effectively silent.
  const lastFrame = decoded.frames - 1;
  assert.equal(decoded.data[lastFrame * 2], 0);
  assert.equal(decoded.data[lastFrame * 2 + 1], 0);
  let tailPeak = 0;
  for (let i = Math.max(0, decoded.frames - 240); i < decoded.frames; i += 1) {
    tailPeak = Math.max(tailPeak, Math.abs(decoded.data[i * 2]), Math.abs(decoded.data[i * 2 + 1]));
  }
  assert.ok(tailPeak < 0.002, `last 5 ms peak ${tailPeak} should be faded out`);
});

test('renderScore: a sample shorter than the note ends naturally (no release tail)', { skip: SAMPLE_SKIP }, async () => {
  // C8 / layer 1 is ~1.96 s, shorter than the 3.5 s note. The sample's natural
  // end must win over the note-off + release schedule (which would be 4.3 s).
  const score = { tempo: 60, notes: [makeNote('C8', 0, 3.5, 20)] };
  const { wav, stats } = await renderScore({ score, library: new SampleLibrary(SAMPLE_DIR) });

  assert.equal(stats.compositionSec, 3.5);
  assert.deepEqual(stats.layersUsed, [1]);
  assert.deepEqual(stats.noteRange, { low: 'C8', high: 'C8' });
  assert.ok(stats.audioDurationSec > 1.8, `audio ${stats.audioDurationSec}s should play most of the 1.96 s sample`);
  assert.ok(stats.audioDurationSec < 2.2, `audio ${stats.audioDurationSec}s should end with the sample, not at 4.3 s`);
  assert.ok(stats.audioDurationSec < stats.compositionSec, 'sample ends before note-off');
  assert.ok(stats.audioDurationSec < stats.compositionSec + RELEASE_SEC, 'no synthetic release after the sample end');
  assert.ok(stats.peak >= 0.91 && stats.peak <= 0.95);
  assertPcm16Stereo48kWav(wav, stats.frames);
  const decoded = decodeWav(wav);
  assert.equal(decoded.frames, stats.frames);
  // The natural end of the dataset samples is already silent, so the file ends
  // without a loud cut regardless of trimming.
  const lastFrame = decoded.frames - 1;
  assert.equal(decoded.data[lastFrame * 2], 0);
  assert.equal(decoded.data[lastFrame * 2 + 1], 0);
});

test('renderScore: targetPeak is capped at 0.95 and custom releaseSec is honoured', { skip: SAMPLE_SKIP }, async () => {
  const score = { tempo: 60, notes: [makeNote('C4', 0, 0.25, 80)] };
  const { wav, stats } = await renderScore({
    score,
    library: new SampleLibrary(SAMPLE_DIR),
    targetPeak: 0.99,
    releaseSec: 0.1,
  });

  assert.equal(stats.targetPeak, 0.95, 'targetPeak above 0.95 is clamped');
  assert.ok(stats.peak <= 0.95 && stats.peak >= 0.94, `stats.peak ${stats.peak}`);
  assert.ok(stats.audioDurationSec < 0.25 + 0.1 + 0.1, `audio ${stats.audioDurationSec}s with a 0.1 s release`);
  assert.ok(stats.audioDurationSec > 0.25 + 0.1 - 0.08, `audio ${stats.audioDurationSec}s should include the 0.1 s release`);
  assertPcm16Stereo48kWav(wav, stats.frames);
  const decoded = decodeWav(wav);
  const channels = channelStats(decoded);
  // The float peak is exactly 0.95; 16-bit rounding can lift the decoded peak by
  // at most half an LSB (+1/65536) to ~0.95002, still far below full scale.
  assert.ok(channels.peak <= 0.95 + 1 / 32768, `decoded peak ${channels.peak} must not clip`);
  let maxInt = 0;
  for (let i = 0; i < decoded.frames; i += 1) {
    maxInt = Math.max(maxInt, Math.abs(wav.readInt16LE(WAV_HEADER_BYTES + i * 4)), Math.abs(wav.readInt16LE(WAV_HEADER_BYTES + i * 4 + 2)));
  }
  assert.ok(maxInt < 32767, `int16 peak ${maxInt} must stay below the clamp`);

  // Default targetPeak is 0.92; releaseSec defaults to 0.8 (RELEASE_SEC).
  const defaults = await renderScore({ score, library: new SampleLibrary(SAMPLE_DIR) });
  assert.equal(defaults.stats.targetPeak, 0.92);
  assert.equal(defaults.stats.releaseSec, RELEASE_SEC);
  assert.equal(defaults.stats.releaseSec, 0.8);
  assert.ok(defaults.stats.peak >= 0.91 && defaults.stats.peak <= 0.93);
});

test('renderScore: aborts promptly with an AbortError (pre-aborted and mid-render)', { skip: SAMPLE_SKIP }, async () => {
  const score = { tempo: 60, notes: [makeNote('C4', 0, 0.5, 48), makeNote('D4', 0.5, 0.5, 48), makeNote('E4', 1, 0.5, 48)] };
  const library = new SampleLibrary(SAMPLE_DIR);

  // Already-aborted signal: reject before touching samples or progress.
  const pre = new AbortController();
  pre.abort();
  let preLoads = 0;
  const preLibrary = { load: (token, layer) => { preLoads += 1; return library.load(token, layer); } };
  let preProgress = 0;
  await assert.rejects(
    renderScore({ score, library: preLibrary, signal: pre.signal, onProgress: () => { preProgress += 1; } }),
    (error) => {
      assert.equal(error.name, 'AbortError');
      assert.equal(error.code, 'ABORTED');
      return true;
    },
  );
  assert.equal(preLoads, 0, 'no sample loads after pre-abort');
  assert.equal(preProgress, 0, 'no progress callbacks after pre-abort');

  // Abort from inside onProgress after the first note completes.
  const mid = new AbortController();
  let loadCalls = 0;
  const progress = [];
  const trackedLibrary = {
    load: (token, layer) => {
      loadCalls += 1;
      return library.load(token, layer);
    },
  };
  await assert.rejects(
    renderScore({
      score,
      library: trackedLibrary,
      signal: mid.signal,
      onProgress: (ratio) => {
        progress.push(ratio);
        if (progress.length === 2) mid.abort(); // after note 1 (0, 1/3)
      },
    }),
    (error) => {
      assert.equal(error.name, 'AbortError');
      assert.equal(error.code, 'ABORTED');
      assert.match(error.message, /abort/iu);
      return true;
    },
  );
  assert.deepEqual(progress, [0, 1 / 3], 'progress stops after the note during which abort fired');
  assert.equal(loadCalls, 1, 'the second note never loads a sample');
});

// These paths are all rejected before any real sample is needed, so this test
// runs even when the dataset directory is unavailable.
test('renderScore: rejects silent mixes, missing samples, and invalid scores/options', async () => {
  const library = new SampleLibrary(SAMPLE_DIR);
  const oneNote = { tempo: 60, notes: [makeNote('C4', 0, 0.5, 80)] };

  // Silent stub library: all-zero samples must be rejected instead of producing
  // an all-silent WAV after normalisation.
  const silentLibrary = { load: async () => new Float32Array(96000) };
  await assert.rejects(renderScore({ score: oneNote, library: silentLibrary }), (error) => {
    assert.equal(error.code, 'SILENT_AUDIO');
    assert.match(error.message, /silent/iu);
    return true;
  });

  // Missing samples: a real SampleLibrary pointed at an empty/nonexistent dir.
  const noSamples = new SampleLibrary(path.join(tmpDir, 'render-no-samples'));
  await assert.rejects(renderScore({ score: oneNote, library: noSamples }), (error) => {
    assert.equal(error.code, 'SAMPLE_NOT_FOUND');
    assert.match(error.message, /INSPiano_Vel03_C4_01\.wav/iu);
    return true;
  });

  // Invalid scores.
  const invalidScores = [
    [null, /score must be an object/iu],
    [{ tempo: 0, notes: [makeNote('C4', 0, 1, 60)] }, /tempo/iu],
    [{ tempo: 60, notes: [] }, /non-empty/iu],
    [{ tempo: 60, notes: 'C4' }, /non-empty/iu],
    [{ tempo: 60, notes: [null] }, /note 1 must be an object/iu],
    [{ tempo: 60, notes: [{ pitch: 'H9', start: 0, duration: 1, velocity: 60 }] }, /no playable pitch/iu],
    [{ tempo: 60, notes: [{ pitch: 'C4', start: -1, duration: 1, velocity: 60 }] }, /invalid start/iu],
    [{ tempo: 60, notes: [{ pitch: 'C4', start: 0, duration: 0, velocity: 60 }] }, /invalid duration/iu],
    [{ tempo: 60, notes: [{ pitch: 'C4', start: 0, duration: 1 }] }, /invalid velocity/iu],
  ];
  for (const [score, pattern] of invalidScores) {
    await assert.rejects(renderScore({ score, library }), (error) => {
      assert.equal(error.code, 'INVALID_SCORE', `score ${JSON.stringify(score)}`);
      assert.match(error.message, pattern);
      return true;
    });
  }

  // Too-long score guard (composition + release > 600 s) rejects before allocating.
  await assert.rejects(
    renderScore({ score: { tempo: 60, notes: [makeNote('C4', 0, 601, 80)] }, library }),
    (error) => {
      assert.equal(error.code, 'SCORE_TOO_LONG');
      assert.match(error.message, /too long/iu);
      return true;
    },
  );

  // Invalid options.
  await assert.rejects(renderScore({ score: oneNote, library, releaseSec: -0.1 }), RangeError);
  await assert.rejects(renderScore({ score: oneNote, library, releaseSec: Number.NaN }), RangeError);
  await assert.rejects(renderScore({ score: oneNote, library, targetPeak: 0 }), RangeError);
  await assert.rejects(renderScore({ score: oneNote, library, targetPeak: 1.5 }), RangeError);
  await assert.rejects(renderScore({ score: oneNote, library, targetPeak: Number.NaN }), RangeError);
  await assert.rejects(renderScore({ score: oneNote, library, onProgress: 'nope' }), TypeError);
  await assert.rejects(renderScore({ score: oneNote, library: null }), TypeError);
  await assert.rejects(renderScore({ score: oneNote, library: {} }), TypeError);
});

test('renderScore: derives the token from midi-only and pitch-only notes', { skip: SAMPLE_SKIP }, async () => {
  const library = new SampleLibrary(SAMPLE_DIR);
  // Three spellings of the same pitch: explicit token, midi only, flat pitch only.
  const score = {
    tempo: 60,
    notes: [
      { token: 'Cs4', midi: 61, pitch: 'C#4', start: 0, duration: 0.25, velocity: 48 },
      { midi: 61, start: 0.25, duration: 0.25, velocity: 48 },
      { pitch: 'Db4', start: 0.5, duration: 0.25, velocity: 48 },
    ],
  };
  const { stats } = await renderScore({ score, library });
  assert.equal(stats.noteCount, 3);
  assert.deepEqual(stats.noteRange, { low: 'C#4', high: 'C#4' });
  assert.deepEqual(stats.layersUsed, [2]);
  assert.ok(stats.peak >= 0.91 && stats.peak <= 0.95);
  // The canonical token is Cs4, so the dataset's Cs4 sample must be what loaded.
  assert.ok(library.cacheSize >= 1);
});
