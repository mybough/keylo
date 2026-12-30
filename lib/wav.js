/**
 * Dependency-free RIFF/WAVE codec for Piano Studio.
 *
 * The Meta Piano dataset stores 48 kHz / 24-bit / stereo PCM inside RIFF files
 * that carry extra chunks (`JUNK`, `bext`, `minf`, `elm1`, `regn`, `umid`,
 * `DGDA`) around `fmt ` and `data`. `decodeWav` therefore walks the RIFF chunk
 * list instead of assuming a canonical 44-byte header; `encodeWav16` writes a
 * clean 44-byte PCM stereo header.
 *
 * Only PCM integer WAVs are supported: 16-, 24-, or 32-bit, mono or stereo
 * (plus WAVE_FORMAT_EXTENSIBLE wrappers whose subformat is PCM). Decoded
 * samples are interleaved Float32 values in roughly [-1, 1].
 */

/** Size of the canonical PCM WAV header written by {@link encodeWav16}. */
export const WAV_HEADER_BYTES = 44;

const WAVE_FORMAT_PCM = 0x0001;
const WAVE_FORMAT_EXTENSIBLE = 0xfffe;

const SCALE_16 = 1 / 32768;
const SCALE_24 = 1 / 8388608;
const SCALE_32 = 1 / 2147483648;

/**
 * Error raised for malformed, truncated, or unsupported WAV input.
 * `code` is one of `WAV_INVALID_INPUT`, `WAV_NOT_WAV`, `WAV_TRUNCATED`,
 * `WAV_INVALID`, `WAV_UNSUPPORTED`.
 */
export class WavError extends Error {
  /**
   * @param {string} code - machine-readable error code.
   * @param {string} message - human-readable explanation.
   */
  constructor(code, message) {
    super(message);
    this.name = 'WavError';
    this.code = code;
  }
}

/**
 * Normalize the accepted input shapes (Buffer, ArrayBuffer, typed array view)
 * into a Buffer without copying when possible.
 * @param {unknown} input
 * @returns {Buffer}
 */
function toBuffer(input) {
  if (Buffer.isBuffer(input)) return input;
  if (input instanceof ArrayBuffer) return Buffer.from(input);
  if (ArrayBuffer.isView(input)) return Buffer.from(input.buffer, input.byteOffset, input.byteLength);
  throw new WavError('WAV_INVALID_INPUT', 'decodeWav expects a Buffer, ArrayBuffer, or typed array');
}

/** Render a chunk id safely for error messages. */
function displayChunkId(id) {
  return JSON.stringify(id.replace(/[^\x20-\x7e]/gu, '?'));
}

/**
 * Parse and validate a `fmt ` chunk body.
 * @param {Buffer} buf
 * @param {number} body - byte offset of the chunk payload.
 * @param {number} size - declared chunk payload size.
 * @returns {{ formatTag: number, channels: number, sampleRate: number, byteRate: number, blockAlign: number, bitsPerSample: number }}
 */
function parseFmt(buf, body, size) {
  if (size < 16) {
    throw new WavError('WAV_INVALID', `WAV "fmt " chunk is too short (${size} bytes; expected at least 16)`);
  }
  let formatTag = buf.readUInt16LE(body);
  const channels = buf.readUInt16LE(body + 2);
  const sampleRate = buf.readUInt32LE(body + 4);
  const byteRate = buf.readUInt32LE(body + 8);
  const blockAlign = buf.readUInt16LE(body + 12);
  const bitsPerSample = buf.readUInt16LE(body + 14);

  if (formatTag === WAVE_FORMAT_EXTENSIBLE) {
    if (size < 40) {
      throw new WavError('WAV_INVALID', `WAV extensible "fmt " chunk is too short (${size} bytes; expected at least 40)`);
    }
    // The first two bytes of the SubFormat GUID hold the actual format tag.
    const subFormatTag = buf.readUInt16LE(body + 24);
    if (subFormatTag !== WAVE_FORMAT_PCM) {
      throw new WavError('WAV_UNSUPPORTED', `Unsupported WAV extensible subformat ${subFormatTag}; only PCM is supported`);
    }
    formatTag = WAVE_FORMAT_PCM;
  }

  if (formatTag !== WAVE_FORMAT_PCM) {
    throw new WavError('WAV_UNSUPPORTED', `Unsupported WAV format tag ${formatTag}; only integer PCM is supported`);
  }
  if (channels !== 1 && channels !== 2) {
    throw new WavError('WAV_UNSUPPORTED', `Unsupported channel count ${channels}; only mono and stereo are supported`);
  }
  if (bitsPerSample !== 16 && bitsPerSample !== 24 && bitsPerSample !== 32) {
    throw new WavError('WAV_UNSUPPORTED', `Unsupported PCM bit depth ${bitsPerSample}; supported depths are 16, 24, and 32`);
  }
  if (!Number.isInteger(sampleRate) || sampleRate <= 0) {
    throw new WavError('WAV_INVALID', `Invalid WAV sample rate: ${sampleRate}`);
  }

  const bytesPerSample = bitsPerSample / 8;
  const expectedAlign = channels * bytesPerSample;
  if (blockAlign !== expectedAlign) {
    throw new WavError(
      'WAV_INVALID',
      `Invalid WAV block align ${blockAlign} for ${channels} channel(s) of ${bitsPerSample}-bit PCM (expected ${expectedAlign})`,
    );
  }
  return { formatTag, channels, sampleRate, byteRate, blockAlign, bitsPerSample };
}

/**
 * Decode little-endian integer PCM frames from a Buffer into interleaved float
 * samples. `src` starts at the first sample of the data chunk.
 * @param {Buffer} buf
 * @param {number} src
 * @param {Float32Array} out
 * @param {number} frames
 * @param {number} channels
 * @param {number} bitsPerSample
 */
function decodePcm(buf, src, out, frames, channels, bitsPerSample) {
  let dst = 0;
  if (bitsPerSample === 16) {
    for (let f = 0; f < frames; f += 1) {
      for (let c = 0; c < channels; c += 1) {
        // Sign-extend the little-endian 16-bit word into [-32768, 32767].
        const value = ((buf[src] | (buf[src + 1] << 8)) << 16) >> 16;
        out[dst] = value * SCALE_16;
        dst += 1;
        src += 2;
      }
    }
  } else if (bitsPerSample === 24) {
    for (let f = 0; f < frames; f += 1) {
      for (let c = 0; c < channels; c += 1) {
        // Sign-extend the little-endian 24-bit word into [-8388608, 8388607].
        let value = buf[src] | (buf[src + 1] << 8) | (buf[src + 2] << 16);
        if ((value & 0x800000) !== 0) value -= 0x1000000;
        out[dst] = value * SCALE_24;
        dst += 1;
        src += 3;
      }
    }
  } else {
    for (let f = 0; f < frames; f += 1) {
      for (let c = 0; c < channels; c += 1) {
        // The 32-bit word already fits a signed JS int32 after sign extension.
        const value = buf[src] | (buf[src + 1] << 8) | (buf[src + 2] << 16) | (buf[src + 3] << 24);
        out[dst] = value * SCALE_32;
        dst += 1;
        src += 4;
      }
    }
  }
}

/**
 * Decode a RIFF/WAVE PCM file into interleaved Float32 samples.
 *
 * Chunks are walked in file order and word-aligned per the RIFF spec, so
 * `JUNK`, `bext`, `LIST`, and other metadata chunks before or after `data` are
 * ignored. `fmt ` and `data` may appear in any order; the first of each is
 * used.
 *
 * @param {Buffer | ArrayBuffer | ArrayBufferView} input - complete WAV bytes.
 * @returns {{
 *   sampleRate: number,
 *   channels: number,
 *   bitsPerSample: number,
 *   frames: number,
 *   data: Float32Array,
 *   formatTag: number,
 *   blockAlign: number,
 *   byteRate: number,
 *   dataBytes: number,
 *   durationSec: number,
 * }} decoded audio; `data` is interleaved `[L, R, L, R, ...]` for stereo.
 * @throws {WavError} for non-WAV input, truncated files, or unsupported encodings.
 */
export function decodeWav(input) {
  const buf = toBuffer(input);
  const length = buf.length;

  if (length < 12) {
    throw new WavError('WAV_TRUNCATED', `WAV is truncated: expected at least 12 bytes, got ${length}`);
  }
  if (buf.toString('latin1', 0, 4) !== 'RIFF' || buf.toString('latin1', 8, 12) !== 'WAVE') {
    throw new WavError('WAV_NOT_WAV', 'Not a RIFF/WAVE file (missing RIFF/WAVE header)');
  }

  const riffSize = buf.readUInt32LE(4);
  if (riffSize < 4) {
    throw new WavError('WAV_INVALID', `Invalid RIFF chunk size: ${riffSize}`);
  }
  const riffEnd = 8 + riffSize;
  if (riffEnd > length) {
    throw new WavError(
      'WAV_TRUNCATED',
      `WAV is truncated: RIFF declares ${riffSize} bytes of content but only ${length - 8} are available`,
    );
  }

  /** @type {ReturnType<typeof parseFmt> | null} */
  let fmt = null;
  /** @type {{ offset: number, size: number } | null} */
  let data = null;
  let offset = 12;

  while (offset + 8 <= riffEnd) {
    const chunkId = buf.toString('latin1', offset, offset + 4);
    const chunkSize = buf.readUInt32LE(offset + 4);
    const body = offset + 8;
    const bodyEnd = body + chunkSize;
    if (bodyEnd > riffEnd) {
      throw new WavError(
        'WAV_TRUNCATED',
        `WAV chunk ${displayChunkId(chunkId)} is truncated: declares ${chunkSize} bytes at offset ${offset}, but only ${riffEnd - body} remain`,
      );
    }
    if (chunkId === 'fmt ' && fmt === null) {
      fmt = parseFmt(buf, body, chunkSize);
    } else if (chunkId === 'data' && data === null) {
      data = { offset: body, size: chunkSize };
    }
    // RIFF chunks are word-aligned: an odd payload is followed by one pad byte.
    offset = bodyEnd + (chunkSize & 1);
    // Tolerate a missing final pad byte on an odd-sized last chunk.
    if (offset > riffEnd) offset = riffEnd;
  }

  if (fmt === null) throw new WavError('WAV_INVALID', 'WAV is missing a "fmt " chunk');
  if (data === null) throw new WavError('WAV_INVALID', 'WAV is missing a "data" chunk');
  if (data.size % fmt.blockAlign !== 0) {
    throw new WavError(
      'WAV_TRUNCATED',
      `WAV data chunk is truncated or misaligned: ${data.size} bytes is not a multiple of block align ${fmt.blockAlign}`,
    );
  }

  const frames = data.size / fmt.blockAlign;
  const samples = new Float32Array(frames * fmt.channels);
  if (frames > 0) decodePcm(buf, data.offset, samples, frames, fmt.channels, fmt.bitsPerSample);

  return {
    sampleRate: fmt.sampleRate,
    channels: fmt.channels,
    bitsPerSample: fmt.bitsPerSample,
    frames,
    data: samples,
    formatTag: fmt.formatTag,
    blockAlign: fmt.blockAlign,
    byteRate: fmt.byteRate,
    dataBytes: data.size,
    durationSec: frames / fmt.sampleRate,
  };
}

/**
 * Convert one float sample to a signed 16-bit integer using the standard
 * `[-1, 1] -> [-32768, 32767]` PCM mapping, clamping out-of-range values.
 * Rounding is `Math.round`; NaN becomes 0 and infinities saturate.
 * @param {number} value
 * @returns {number}
 */
function toInt16(value) {
  const v = Number(value);
  if (Number.isNaN(v)) return 0;
  if (v >= 1) return 32767;
  if (v <= -1) return -32768;
  const scaled = Math.round(v * 32768);
  if (scaled > 32767) return 32767;
  if (scaled < -32768) return -32768;
  return scaled;
}

/**
 * Encode stereo Float32 channels as a 16-bit PCM, 48 kHz WAV (44-byte header).
 *
 * Samples are clamped to [-1, 1] before quantization; finite values at or
 * beyond +/-1 saturate to the int16 limits. The default peak for rendered
 * music is 0.92, so normal output never reaches the clamps.
 *
 * @param {{ left: Float32Array, right: Float32Array, sampleRate?: number, metadata?: { software?: string, artist?: string, comment?: string } }} options
 *   channel buffers of equal length; `sampleRate` defaults to 48000. Optional
 *   `metadata` appends a standard RIFF `LIST/INFO` chunk after the audio data
 *   (the canonical 44-byte header + PCM payload layout stays intact).
 * @returns {Buffer} complete WAV file bytes (RIFF header + interleaved 16-bit stereo data + optional LIST/INFO).
 * @throws {TypeError | RangeError} for missing/mismatched channels or invalid parameters.
 */
export function encodeWav16({ left, right, sampleRate = 48000, metadata = undefined } = {}) {
  if (left == null || right == null || typeof left.length !== 'number' || typeof right.length !== 'number') {
    throw new TypeError('encodeWav16 requires { left, right } Float32Array channels');
  }
  if (left.length !== right.length) {
    throw new RangeError(`encodeWav16 channel lengths differ: left=${left.length}, right=${right.length}`);
  }
  if (!Number.isInteger(sampleRate) || sampleRate <= 0 || sampleRate > 0x3fffffff) {
    throw new RangeError(`encodeWav16 sampleRate must be a positive integer, got ${String(sampleRate)}`);
  }

  const frames = left.length;
  const dataBytes = frames * 4;
  const infoChunk = buildInfoListChunk(metadata);
  const riffSize = 36 + dataBytes + infoChunk.length;
  if (!Number.isSafeInteger(dataBytes) || riffSize > 0xffffffff) {
    throw new RangeError('encodeWav16 audio is too long to encode as a WAV file');
  }

  const out = Buffer.allocUnsafe(WAV_HEADER_BYTES + dataBytes + infoChunk.length);
  out.write('RIFF', 0, 'ascii');
  out.writeUInt32LE(riffSize, 4);
  out.write('WAVE', 8, 'ascii');
  out.write('fmt ', 12, 'ascii');
  out.writeUInt32LE(16, 16); // fmt chunk size
  out.writeUInt16LE(WAVE_FORMAT_PCM, 20);
  out.writeUInt16LE(2, 22); // stereo
  out.writeUInt32LE(sampleRate, 24);
  out.writeUInt32LE(sampleRate * 4, 28); // byte rate = rate * channels * bytes/sample
  out.writeUInt16LE(4, 32); // block align = channels * bytes/sample
  out.writeUInt16LE(16, 34); // bits per sample
  out.write('data', 36, 'ascii');
  out.writeUInt32LE(dataBytes, 40);

  let offset = WAV_HEADER_BYTES;
  for (let i = 0; i < frames; i += 1) {
    out.writeInt16LE(toInt16(left[i]), offset);
    out.writeInt16LE(toInt16(right[i]), offset + 2);
    offset += 4;
  }
  if (infoChunk.length > 0) infoChunk.copy(out, offset);
  return out;
}

/**
 * Build a RIFF `LIST/INFO` chunk for the known metadata keys. Returns an empty
 * Buffer when no metadata is supplied, preserving the legacy 44-byte header
 * exactly for callers that do not ask for tags.
 * @param {{ software?: string, artist?: string, comment?: string }} metadata
 * @returns {Buffer}
 */
function buildInfoListChunk(metadata) {
  if (metadata === null || metadata === undefined || typeof metadata !== 'object') return Buffer.alloc(0);
  const entries = [
    ['ISFT', metadata.software],
    ['IART', metadata.artist],
    ['ICMT', metadata.comment],
  ].filter(([, value]) => typeof value === 'string' && value.length > 0);
  if (entries.length === 0) return Buffer.alloc(0);
  const parts = [Buffer.from('INFO', 'ascii')];
  for (const [id, text] of entries) {
    const data = Buffer.concat([Buffer.from(text, 'utf8'), Buffer.from([0])]);
    const pad = data.length % 2 === 1 ? Buffer.from([0]) : Buffer.alloc(0);
    const head = Buffer.alloc(8);
    head.write(id, 0, 'ascii');
    head.writeUInt32LE(data.length, 4);
    parts.push(head, data, pad);
  }
  const body = Buffer.concat(parts);
  const head = Buffer.alloc(8);
  head.write('LIST', 0, 'ascii');
  head.writeUInt32LE(body.length, 4);
  return Buffer.concat([head, body]);
}
