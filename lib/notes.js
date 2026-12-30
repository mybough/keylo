/**
 * Pitch names, sample-file naming, and the Meta Piano velocity-layer map.
 *
 * The dataset ships every key A0-C8 (MIDI 21-108) in four velocity layers.
 * Its reference SFZ (`meta-piano.sfz`) maps MIDI velocity to layers as
 * 1-31 / 32-63 / 64-95 / 96-127 and equal-power crossfades over 16 steps
 * centred on each split: 24-39, 56-71, 88-103. The layers keep their recorded
 * levels (roughly 20 dB apart, pp to ff) and have no velocity tracking, so the
 * renderer selects/blends layers instead of scaling gain.
 */

export const SAMPLE_RATE = 48000;
export const MIN_MIDI = 21; // A0
export const MAX_MIDI = 108; // C8
export const VELOCITY_LAYERS = Object.freeze([1, 2, 3, 4]);
export const EXPECTED_SAMPLE_COUNT = 88 * VELOCITY_LAYERS.length;
/** Release time from the dataset's reference SFZ (`ampeg_release=0.8`). */
export const RELEASE_SEC = 0.8;

const LETTER_SEMITONES = Object.freeze({ C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 });
const SHARP_TOKENS = Object.freeze(['C', 'Cs', 'D', 'Ds', 'E', 'F', 'Fs', 'G', 'Gs', 'A', 'As', 'B']);
const PITCH_PATTERN = /^([A-Ga-g])([#b♯♭sS]?)(-?\d{1,2})$/u;

/**
 * Parse a scientific pitch name into MIDI, the dataset's file token, and a
 * display name. Accepts sharps as `#`, `s`, or `♯`, and flats as `b` or `♭`.
 * Enharmonic spellings are reduced to the dataset's sharp token.
 * @param {unknown} value - candidate pitch text, such as `C4`, `C#4`, `Db4`, or `Cs4`.
 * @returns {{ midi: number, token: string, name: string } | null}
 */
export function parsePitch(value) {
  if (typeof value !== 'string') return null;
  const text = value.trim().replace(/\s+/gu, '').replace(/[’']/gu, '');
  const match = PITCH_PATTERN.exec(text);
  if (match === null) return null;
  const [, letter, accidental, octaveText] = match;
  let semitone = LETTER_SEMITONES[letter.toUpperCase()];
  if (accidental === '#' || accidental === 's' || accidental === 'S' || accidental === '♯') semitone += 1;
  else if (accidental === 'b' || accidental === '♭') semitone -= 1;
  const midi = (Number(octaveText) + 1) * 12 + semitone;
  if (!Number.isInteger(midi) || midi < MIN_MIDI || midi > MAX_MIDI) return null;
  return pitchInfo(midi);
}

/**
 * Describe one MIDI note in the dataset's vocabulary.
 * @param {number} midi - MIDI note number.
 * @returns {{ midi: number, token: string, name: string } | null}
 */
export function pitchInfo(midi) {
  if (!Number.isInteger(midi) || midi < MIN_MIDI || midi > MAX_MIDI) return null;
  const octave = Math.floor(midi / 12) - 1;
  const token = `${SHARP_TOKENS[midi % 12]}${octave}`;
  return { midi, token, name: token.replace('s', '#') };
}

/**
 * The exact WAV basename the dataset uses for one key and layer.
 * @param {number} layer - velocity layer 1-4.
 * @param {string} token - dataset note token such as `C4` or `Cs5`.
 * @returns {string}
 */
export function sampleFileName(layer, token) {
  if (!VELOCITY_LAYERS.includes(layer)) throw new Error(`invalid velocity layer: ${String(layer)}`);
  return `INSPiano_Vel0${layer}_${token}_01.wav`;
}

/** Equal-power crossfade between two adjacent layers over the inclusive integer range. */
function crossfade(lower, upper, lovel, hivel, velocity) {
  const t = (velocity - lovel) / (hivel - lovel);
  const out = [];
  const lowerGain = Math.cos((t * Math.PI) / 2);
  const upperGain = Math.sin((t * Math.PI) / 2);
  if (lowerGain > 1e-6) out.push({ layer: lower, gain: lowerGain });
  if (upperGain > 1e-6) out.push({ layer: upper, gain: upperGain });
  return out;
}

/**
 * Select one or two velocity layers and their equal-power gains, following the
 * dataset's reference SFZ map. Velocities outside 1-127 are clamped.
 * @param {number} velocity - MIDI velocity 1-127.
 * @returns {{ layer: number, gain: number }[]} one or two nonzero layer contributions.
 */
export function velocityLayerGains(velocity) {
  const v = Math.min(127, Math.max(1, Math.round(Number.isFinite(velocity) ? velocity : 64)));
  if (v < 24) return [{ layer: 1, gain: 1 }];
  if (v <= 39) return crossfade(1, 2, 24, 39, v);
  if (v < 56) return [{ layer: 2, gain: 1 }];
  if (v <= 71) return crossfade(2, 3, 56, 71, v);
  if (v < 88) return [{ layer: 3, gain: 1 }];
  if (v <= 103) return crossfade(3, 4, 88, 103, v);
  return [{ layer: 4, gain: 1 }];
}

/**
 * Every key/layer sample the renderer expects, keyed by `layer:token`.
 * @returns {{ key: string, layer: number, token: string, midi: number, file: string }[]}
 */
export function expectedSamples() {
  const out = [];
  for (const layer of VELOCITY_LAYERS) {
    for (let midi = MIN_MIDI; midi <= MAX_MIDI; midi += 1) {
      const info = pitchInfo(midi);
      out.push({ key: `${layer}:${info.token}`, layer, token: info.token, midi, file: sampleFileName(layer, info.token) });
    }
  }
  return out;
}

/** Whether a MIDI note is a black key (used by the piano-roll presentation). */
export function isBlackKey(midi) {
  return [1, 3, 6, 8, 10].includes(((midi % 12) + 12) % 12);
}

/**
 * Convert quarter-note beats to seconds at a tempo.
 * @param {number} beats
 * @param {number} tempo - quarter-note BPM.
 * @returns {number}
 */
export function beatsToSeconds(beats, tempo) {
  return (beats * 60) / tempo;
}
