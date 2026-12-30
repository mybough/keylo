/**
 * Meta Piano score renderer: mixes real 48 kHz / 24-bit stereo note samples
 * into a 16-bit stereo 48 kHz WAV.
 *
 * Signal flow per note, following the dataset's reference SFZ (`meta-piano.sfz`):
 *   1. `velocityLayerGains(velocity)` selects one layer or an equal-power
 *      crossfade of two adjacent layers. No extra velocity gain is applied and
 *      samples keep their recorded levels (pp..ff differ by ~20 dB).
 *   2. All layers of the note are mixed from sample start. The note is held for
 *      `duration` beats; at the note-off frame a 0.8 s equal-power cosine release
 *      begins. A sample that ends before the release finishes simply ends
 *      naturally.
 *   3. A ~1.5 ms equal-power attack on the first frames prevents clicks.
 *   4. After the mix, the tail below -60 dB relative to the raw peak is trimmed
 *      (with a 30 ms pad and raised-cosine fade-out), then the whole piece is
 *      peak-normalised so the loudest sample equals `targetPeak` (default 0.92,
 *      capped at 0.95 so quantisation can never clip).
 *
 * The render is deterministic: no random pitch/amp jitter, no time or
 * environment dependent values.
 */

import {
  RELEASE_SEC,
  SAMPLE_RATE,
  beatsToSeconds,
  parsePitch,
  pitchInfo,
  velocityLayerGains,
} from './notes.js';
import { encodeWav16 } from './wav.js';

/** Anti-click attack applied to the first frames of every note. */
const ATTACK_SEC = 0.0015;
/** Raw peak at or below this is treated as silence and rejected. */
const SILENCE_PEAK = 1e-6;
/** Tail trimming threshold, relative to the raw mixed peak (-60 dB). */
const TRIM_RATIO = 10 ** (-60 / 20);
/** Extra audio kept after the last audible frame before the master fade. */
const TAIL_PAD_SEC = 0.03;
/** Length of the raised-cosine master fade-out at the end of the file. */
const MASTER_FADE_SEC = 0.03;
/** Extra buffer after composition + release so trimming has silence to cut. */
const BUFFER_TAIL_SEC = 0.5;
/** `targetPeak` values above this are clamped to guarantee a clip-free 16-bit WAV. */
const MAX_TARGET_PEAK = 0.95;
/** Hard safety limit for composition + release, to bound memory use. */
const MAX_TOTAL_SEC = 600;
/** Abort check interval inside the per-sample mixing loops (~21 ms at 48 kHz). */
const ABORT_MASK = 1023;

/**
 * Build an Error with a machine-readable `code`.
 * @param {string} message
 * @param {string} code - `INVALID_SCORE`, `SCORE_TOO_LONG`, `SILENT_AUDIO`, `ABORTED`.
 * @param {unknown} [cause]
 * @returns {Error & { code: string }}
 */
function renderError(message, code, cause) {
  const error = new Error(message, cause === undefined ? undefined : { cause });
  error.code = code;
  return /** @type {Error & { code: string }} */ (error);
}

/** Error thrown when the caller's AbortSignal fires; `name` is `AbortError`. */
function createAbortError() {
  const error = new Error('Render aborted');
  error.name = 'AbortError';
  error.code = 'ABORTED';
  return error;
}

/** Throw immediately if the optional signal is already aborted. */
function checkAbort(signal) {
  if (signal !== null && signal !== undefined && signal.aborted) throw createAbortError();
}

/**
 * Resolve a score note to its dataset pitch description. The sample token is
 * authoritative for which WAV is loaded; `midi` and `pitch` are fallbacks so
 * both `{ token, midi, pitch }` notes and raw prompt notes (`{ pitch }`) work.
 * @param {Record<string, unknown>} note
 * @param {number} index - zero-based note index, for error messages.
 * @returns {{ midi: number, token: string, name: string }}
 */
function resolveNotePitch(note, index) {
  if (typeof note.token === 'string') {
    const info = parsePitch(note.token);
    if (info !== null) return info;
  }
  if (Number.isInteger(note.midi)) {
    const info = pitchInfo(/** @type {number} */ (note.midi));
    if (info !== null) return info;
  }
  if (typeof note.pitch === 'string') {
    const info = parsePitch(note.pitch);
    if (info !== null) return info;
  }
  throw renderError(
    `note ${index + 1} has no playable pitch; expected A0-C8 in "token", "midi", or "pitch"`,
    'INVALID_SCORE',
  );
}

/**
 * Validate and normalise the score before any audio is allocated.
 * @param {unknown} score
 * @returns {{
 *   tempo: number,
 *   compositionSec: number,
 *   notes: {
 *     index: number,
 *     info: { midi: number, token: string, name: string },
 *     velocity: number,
 *     layerGains: { layer: number, gain: number }[],
 *     startFrame: number,
 *     durationFrames: number,
 *   }[],
 *   noteRange: { low: string, high: string },
 *   velocityRange: { min: number, max: number },
 * }}
 */
function normalizeScore(score) {
  if (score === null || typeof score !== 'object') {
    throw renderError('score must be an object with { tempo, notes }', 'INVALID_SCORE');
  }
  const tempo = /** @type {Record<string, unknown>} */ (score).tempo;
  if (!Number.isFinite(tempo) || /** @type {number} */ (tempo) <= 0) {
    throw renderError(`score.tempo must be a positive finite BPM, got ${JSON.stringify(tempo)}`, 'INVALID_SCORE');
  }
  const rawNotes = /** @type {Record<string, unknown>} */ (score).notes;
  if (!Array.isArray(rawNotes) || rawNotes.length === 0) {
    throw renderError('score.notes must be a non-empty array', 'INVALID_SCORE');
  }

  const notes = [];
  let maxEndBeats = 0;
  let lowMidi = Infinity;
  let highMidi = -Infinity;
  let minVelocity = Infinity;
  let maxVelocity = -Infinity;

  for (let index = 0; index < rawNotes.length; index += 1) {
    const raw = rawNotes[index];
    if (raw === null || typeof raw !== 'object') {
      throw renderError(`note ${index + 1} must be an object`, 'INVALID_SCORE');
    }
    const note = /** @type {Record<string, unknown>} */ (raw);
    const info = resolveNotePitch(note, index);
    const start = note.start;
    const duration = note.duration;
    const velocityRaw = note.velocity;
    if (!Number.isFinite(start) || /** @type {number} */ (start) < 0) {
      throw renderError(`note ${index + 1} has an invalid start (${JSON.stringify(start)}); expected a finite beat >= 0`, 'INVALID_SCORE');
    }
    if (!Number.isFinite(duration) || /** @type {number} */ (duration) <= 0) {
      throw renderError(`note ${index + 1} has an invalid duration (${JSON.stringify(duration)}); expected a finite beat count > 0`, 'INVALID_SCORE');
    }
    if (!Number.isFinite(velocityRaw)) {
      throw renderError(`note ${index + 1} has an invalid velocity (${JSON.stringify(velocityRaw)}); expected 1-127`, 'INVALID_SCORE');
    }
    const startBeats = /** @type {number} */ (start);
    const durationBeats = /** @type {number} */ (duration);
    const endBeats = startBeats + durationBeats;
    if (!Number.isFinite(endBeats)) {
      throw renderError(`note ${index + 1} extends beyond the supported time range`, 'INVALID_SCORE');
    }
    const velocity = Math.min(127, Math.max(1, Math.round(/** @type {number} */ (velocityRaw))));
    const startSec = beatsToSeconds(startBeats, /** @type {number} */ (tempo));
    const durationSec = beatsToSeconds(durationBeats, /** @type {number} */ (tempo));

    notes.push({
      index,
      info,
      velocity,
      layerGains: velocityLayerGains(velocity),
      startFrame: Math.round(startSec * SAMPLE_RATE),
      durationFrames: Math.max(1, Math.round(durationSec * SAMPLE_RATE)),
    });

    if (endBeats > maxEndBeats) maxEndBeats = endBeats;
    if (info.midi < lowMidi) lowMidi = info.midi;
    if (info.midi > highMidi) highMidi = info.midi;
    if (velocity < minVelocity) minVelocity = velocity;
    if (velocity > maxVelocity) maxVelocity = velocity;
  }

  const compositionSec = beatsToSeconds(maxEndBeats, /** @type {number} */ (tempo));
  const low = pitchInfo(lowMidi);
  const high = pitchInfo(highMidi);

  return {
    tempo: /** @type {number} */ (tempo),
    compositionSec,
    notes,
    noteRange: { low: low === null ? '' : low.name, high: high === null ? '' : high.name },
    velocityRange: { min: minVelocity, max: maxVelocity },
  };
}

/**
 * Add one layer of one note to the stereo mix.
 *
 * The note plays from sample frame 0. Frames `[0, attackFrames)` get the
 * anti-click attack, `[attackFrames, durationFrames)` are at full layer gain,
 * and `[durationFrames, durationFrames + releaseFrames)` fade out with the
 * equal-power release curve. Playback stops at the sample's natural end, the
 * end of the release, or the buffer end, whichever comes first.
 *
 * @param {{
 *   left: Float32Array,
 *   right: Float32Array,
 *   sample: Float32Array,
 *   startFrame: number,
 *   durationFrames: number,
 *   releaseFrames: number,
 *   releaseCurve: Float32Array,
 *   attackCurve: Float32Array,
 *   gain: number,
 *   abortSignal: AbortSignal | null,
 * }} options
 */
function mixSample({
  left,
  right,
  sample,
  startFrame,
  durationFrames,
  releaseFrames,
  releaseCurve,
  attackCurve,
  gain,
  abortSignal,
}) {
  const available = left.length - startFrame;
  if (available <= 0) return;
  const sampleFrames = sample.length >> 1;
  const playFrames = Math.min(sampleFrames, durationFrames + releaseFrames, available);
  if (playFrames <= 0) return;

  const attackFrames = Math.min(attackCurve.length, durationFrames);
  const attackEnd = Math.min(attackFrames, playFrames);
  const sustainEnd = Math.min(durationFrames, playFrames);
  const abortable = abortSignal !== null;
  let s = 0;

  // Attack: equal-power rise from 0 to the layer gain.
  for (; s < attackEnd; s += 1) {
    if (abortable && (s & ABORT_MASK) === 0 && abortSignal.aborted) throw createAbortError();
    const g = gain * attackCurve[s];
    const src = s << 1;
    const dst = startFrame + s;
    left[dst] += sample[src] * g;
    right[dst] += sample[src + 1] * g;
  }

  // Sustain: constant layer gain (no velocity scaling).
  for (; s < sustainEnd; s += 1) {
    if (abortable && (s & ABORT_MASK) === 0 && abortSignal.aborted) throw createAbortError();
    const src = s << 1;
    const dst = startFrame + s;
    left[dst] += sample[src] * gain;
    right[dst] += sample[src + 1] * gain;
  }

  // Release: cosine / equal-power fade from the layer gain to 0 over releaseFrames.
  for (; s < playFrames; s += 1) {
    if (abortable && (s & ABORT_MASK) === 0 && abortSignal.aborted) throw createAbortError();
    const g = gain * releaseCurve[s - durationFrames];
    const src = s << 1;
    const dst = startFrame + s;
    left[dst] += sample[src] * g;
    right[dst] += sample[src + 1] * g;
  }

  if (abortable && abortSignal.aborted) throw createAbortError();
}

/**
 * Render a validated score with real piano samples.
 *
 * @param {{
 *   score: { tempo: number, notes: { token?: string, midi?: number, pitch?: string, start: number, duration: number, velocity: number }[], [key: string]: unknown },
 *   library: import('./samples.js').SampleLibrary,
 *   releaseSec?: number,
 *   targetPeak?: number,
 *   onProgress?: (ratio: number) => void,
 *   signal?: AbortSignal,
 * }} options
 * @returns {Promise<{
 *   wav: Buffer,
 *   stats: {
 *     compositionSec: number,
 *     audioDurationSec: number,
 *     frames: number,
 *     peak: number,
 *     noteCount: number,
 *     layersUsed: number[],
 *     noteRange: { low: string, high: string },
 *     velocityRange: { min: number, max: number },
 *     sampleRate: number,
 *     channels: number,
 *     bitDepth: number,
 *     releaseSec: number,
 *     targetPeak: number,
 *     rawPeak: number,
 *     normalizationGain: number,
 *     wavBytes: number,
 *   },
 * }>}
 * @throws {Error & { code?: string }} `ABORTED` when aborted, `SILENT_AUDIO` for an
 *   essentially silent mix, `INVALID_SCORE` / `SCORE_TOO_LONG` for bad scores, and
 *   sample-library errors (e.g. `SAMPLE_NOT_FOUND`) when a sample cannot be loaded.
 */
export async function renderScore({
  score,
  library,
  releaseSec = RELEASE_SEC,
  targetPeak = 0.92,
  metadata = undefined,
  onProgress,
  signal,
} = {}) {
  const abortSignal = signal === undefined ? null : signal;
  checkAbort(abortSignal);

  // --- options -----------------------------------------------------------
  if (!Number.isFinite(releaseSec) || releaseSec < 0) {
    throw new RangeError(`releaseSec must be a finite number >= 0, got ${String(releaseSec)}`);
  }
  if (!Number.isFinite(targetPeak) || targetPeak <= 0 || targetPeak > 1) {
    throw new RangeError(`targetPeak must be a finite number in (0, 1], got ${String(targetPeak)}`);
  }
  // Never let quantisation clip: the requested peak is capped at 0.95.
  const effectiveTargetPeak = Math.min(targetPeak, MAX_TARGET_PEAK);
  if (onProgress !== undefined && typeof onProgress !== 'function') {
    throw new TypeError('onProgress must be a function when provided');
  }
  if (library === null || typeof library !== 'object' || typeof library.load !== 'function') {
    throw new TypeError('renderScore requires a SampleLibrary-like object with a load(token, layer) method');
  }
  const reportProgress = onProgress === undefined ? null : onProgress;

  // --- score -------------------------------------------------------------
  const { compositionSec, notes, noteRange, velocityRange } = normalizeScore(score);
  if (!Number.isFinite(compositionSec) || compositionSec <= 0) {
    throw renderError('score has no playable duration', 'INVALID_SCORE');
  }
  if (compositionSec + releaseSec > MAX_TOTAL_SEC) {
    throw renderError(
      `score is too long: composition ${compositionSec.toFixed(2)}s + release ${releaseSec}s exceeds the ${MAX_TOTAL_SEC}s render limit`,
      'SCORE_TOO_LONG',
    );
  }

  const releaseFrames = Math.round(releaseSec * SAMPLE_RATE);
  const releaseCurve = new Float32Array(releaseFrames);
  for (let i = 0; i < releaseFrames; i += 1) {
    // Equal-power fade-out: 1 at note-off, 0 at the end of the release.
    releaseCurve[i] = Math.cos((Math.PI / 2) * (i / releaseFrames));
  }
  const attackFrames = Math.max(1, Math.round(ATTACK_SEC * SAMPLE_RATE));
  const attackCurve = new Float32Array(attackFrames);
  for (let i = 0; i < attackFrames; i += 1) {
    attackCurve[i] = Math.sin((Math.PI / 2) * (i / attackFrames));
  }

  const totalFrames = Math.ceil((compositionSec + releaseSec + BUFFER_TAIL_SEC) * SAMPLE_RATE);
  if (!Number.isSafeInteger(totalFrames) || totalFrames <= 0) {
    throw renderError('score is too long to render', 'SCORE_TOO_LONG');
  }

  /** @type {Float32Array} */
  const left = new Float32Array(totalFrames);
  /** @type {Float32Array} */
  const right = new Float32Array(totalFrames);
  /** @type {Set<number>} */
  const layersUsed = new Set();

  checkAbort(abortSignal);
  if (reportProgress !== null) reportProgress(0);

  // --- mix ---------------------------------------------------------------
  for (let i = 0; i < notes.length; i += 1) {
    const note = notes[i];
    checkAbort(abortSignal);
    for (const { layer, gain } of note.layerGains) {
      checkAbort(abortSignal);
      const sample = await library.load(note.info.token, layer);
      layersUsed.add(layer);
      checkAbort(abortSignal);
      mixSample({
        left,
        right,
        sample,
        startFrame: note.startFrame,
        durationFrames: note.durationFrames,
        releaseFrames,
        releaseCurve,
        attackCurve,
        gain,
        abortSignal,
      });
    }
    if (reportProgress !== null) reportProgress((i + 1) / notes.length);
  }

  checkAbort(abortSignal);

  // --- trim tail, fade out, normalise -------------------------------------
  let rawPeak = 0;
  for (let i = 0; i < totalFrames; i += 1) {
    const al = Math.abs(left[i]);
    if (al > rawPeak) rawPeak = al;
    const ar = Math.abs(right[i]);
    if (ar > rawPeak) rawPeak = ar;
  }
  if (!(rawPeak > SILENCE_PEAK)) {
    throw renderError(
      `rendered audio is essentially silent (raw peak ${rawPeak.toExponential(3)}); check the score and sample files`,
      'SILENT_AUDIO',
    );
  }

  // Last frame still above -60 dB relative to the raw peak; everything after is
  // effectively inaudible and can be cut, leaving a short pad for the fade.
  const audibleThreshold = rawPeak * TRIM_RATIO;
  let lastAudible = -1;
  for (let i = totalFrames - 1; i >= 0; i -= 1) {
    if (Math.abs(left[i]) > audibleThreshold || Math.abs(right[i]) > audibleThreshold) {
      lastAudible = i;
      break;
    }
  }
  if (lastAudible < 0) lastAudible = totalFrames - 1;
  const padFrames = Math.round(TAIL_PAD_SEC * SAMPLE_RATE);
  const endFrame = Math.min(totalFrames, Math.max(1, lastAudible + 1 + padFrames));

  // Raised-cosine master fade-out over the final pad; the last sample is exactly 0.
  const fadeFrames = Math.min(Math.round(MASTER_FADE_SEC * SAMPLE_RATE), endFrame);
  if (fadeFrames > 1) {
    const fadeStart = endFrame - fadeFrames;
    for (let j = 0; j < fadeFrames; j += 1) {
      const g = 0.5 * (1 + Math.cos((Math.PI * j) / (fadeFrames - 1)));
      const index = fadeStart + j;
      left[index] *= g;
      right[index] *= g;
    }
  } else if (fadeFrames === 1) {
    left[endFrame - 1] = 0;
    right[endFrame - 1] = 0;
  }

  let fadePeak = 0;
  for (let i = 0; i < endFrame; i += 1) {
    const al = Math.abs(left[i]);
    if (al > fadePeak) fadePeak = al;
    const ar = Math.abs(right[i]);
    if (ar > fadePeak) fadePeak = ar;
  }
  if (!(fadePeak > SILENCE_PEAK)) {
    throw renderError('rendered audio became silent after trimming; check the score', 'SILENT_AUDIO');
  }

  const normalizationGain = effectiveTargetPeak / fadePeak;
  if (!Number.isFinite(normalizationGain) || normalizationGain <= 0) {
    throw renderError('failed to normalise rendered audio (non-finite gain)', 'SILENT_AUDIO');
  }
  let peak = 0;
  for (let i = 0; i < endFrame; i += 1) {
    const l = left[i] * normalizationGain;
    const r = right[i] * normalizationGain;
    left[i] = l;
    right[i] = r;
    const al = Math.abs(l);
    if (al > peak) peak = al;
    const ar = Math.abs(r);
    if (ar > peak) peak = ar;
  }

  // --- encode ------------------------------------------------------------
  checkAbort(abortSignal);
  const wav = encodeWav16({
    left: left.subarray(0, endFrame),
    right: right.subarray(0, endFrame),
    sampleRate: SAMPLE_RATE,
    metadata,
  });

  const stats = {
    compositionSec,
    audioDurationSec: endFrame / SAMPLE_RATE,
    frames: endFrame,
    peak,
    noteCount: notes.length,
    layersUsed: [...layersUsed].sort((a, b) => a - b),
    noteRange,
    velocityRange,
    sampleRate: SAMPLE_RATE,
    channels: 2,
    bitDepth: 16,
    releaseSec,
    targetPeak: effectiveTargetPeak,
    rawPeak,
    normalizationGain,
    wavBytes: wav.length,
  };

  return { wav, stats };
}
