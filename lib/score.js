/**
 * Piano Studio — score extraction, normalization, and validation.
 *
 * The model is asked to answer with one fixed-format JSON score (see
 * `lib/prompt.js`). This module turns that raw text into a trusted internal
 * score for the Host and the sampler:
 *
 *   1. `extractJsonObject(text)` pulls one JSON object out of the model reply
 *      (tolerating BOM, prose, Markdown fences, and trailing commas) without
 *      ever evaluating code.
 *   2. `normalizeScore(raw, options)` checks every field, drops or clamps
 *      unusable notes, de-duplicates, enforces note-count / duration /
 *      polyphony safety limits, and returns canonical notes plus warnings.
 *   3. `checkLength(score, targetDurationSec)` compares the final length with
 *      the requested target. The Host turns `ok === false` (and a feedback
 *      string built from `describeScore`/target) into a retry.
 *
 * Failures are reported as `ScoreError`s whose `message` is written in
 * Chinese and can be pasted straight into the retry prompt. Errors are
 * intentionally explicit rather than silently "fixed": the retry loop relies
 * on the model being told exactly what was wrong.
 *
 * Error codes:
 *   - `INVALID_JSON`      no parseable JSON object could be extracted
 *   - `NOTES_MISSING`     root is not an object, or `notes` is missing/empty
 *   - `NO_VALID_NOTES`    notes were present but none of them were usable
 *   - `INVALID_NOTES`     more than 30% of the raw notes were unusable
 *   - `TOO_FEW_NOTES`     fewer than max(4, minNotes) usable distinct notes
 *   - `TOO_MANY_NOTES`    more than maxNotes * 1.5 usable notes (unsafe to cut)
 *   - `TOO_LONG`          every note starts after the duration safety limit
 *   - `TOO_DENSE`         more than 24 notes sound at the same moment
 *   - `INVALID_INPUT`     programmer error in `checkLength` arguments
 *
 * Only `node:*` built-ins / local modules may be imported here; no npm
 * dependencies are allowed in the plugin package.
 */

import { parsePitch } from './notes.js';

/* -------------------------------------------------------------------------- */
/* Constants                                                                  */
/* -------------------------------------------------------------------------- */

const DEFAULT_MAX_NOTES = 260;
const DEFAULT_MIN_NOTES = 0;
const DEFAULT_MAX_DURATION_SEC = 180;
const DEFAULT_TEMPO = 72;
const MIN_TEMPO = 40;
const MAX_TEMPO = 160;
const DEFAULT_TIME_SIGNATURE = '4/4';
const ALLOWED_TIME_SIGNATURES = Object.freeze(['4/4', '3/4', '2/4', '6/8']);
const DEFAULT_TITLE = '未命名钢琴曲';
const DEFAULT_DESCRIPTION = '';
const DEFAULT_KEY = '未指定';
const TITLE_MAX_CHARS = 40;
const DESCRIPTION_MAX_CHARS = 160;
const KEY_MAX_CHARS = 40;

const MIN_START_BEAT = 0;
const MAX_START_BEAT = 2000;
const MIN_DURATION_BEATS = 0.125;
const MAX_DURATION_BEATS = 16;
const MIN_VELOCITY = 1;
const MAX_VELOCITY = 127;
const MIN_VALID_NOTES = 4;
/** Raw notes may contain at most this fraction of unusable entries. */
const MAX_INVALID_RATIO = 0.3;
/** Exact duplicates: same pitch and start beats closer than this. */
const DUPLICATE_START_EPSILON = 0.001;
const POLYPHONY_WARN = 12;
const POLYPHONY_LIMIT = 24;

const DEFAULT_TOLERANCE_FLOOR_SEC = 5;
const DEFAULT_TOLERANCE_RATIO = 0.12;
const SOFT_TOLERANCE_FACTOR = 2.5;

/** A numeric-string tolerance for note fields such as `"64"` or `" 1.5 "`. */
const NUMERIC_TEXT = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/u;

/* -------------------------------------------------------------------------- */
/* Types                                                                      */
/* -------------------------------------------------------------------------- */

/**
 * @typedef {Object} ScoreNote
 * @property {string} pitch - canonical scientific pitch name, e.g. `C#4` (always sharps).
 * @property {string} token - sample-file token used by the renderer, e.g. `Cs4`.
 * @property {number} midi - MIDI note number (21-108 / A0-C8).
 * @property {number} start - start beat, 0-based, rounded to 4 decimals.
 * @property {number} duration - duration in beats, 0.125-16, rounded to 4 decimals.
 * @property {number} velocity - integer 1-127.
 */

/**
 * @typedef {Object} Score
 * @property {string} title
 * @property {string} description
 * @property {number} tempo - rounded integer BPM in 40-160.
 * @property {'4/4'|'3/4'|'2/4'|'6/8'} timeSignature
 * @property {string} key
 * @property {number} totalBeats - declared total length in beats (integer).
 * @property {number} endBeat - `max(start + duration)`, rounded to 4 decimals.
 * @property {number} actualSec - `endBeat * 60 / tempo`.
 * @property {number} noteCount - `notes.length`.
 * @property {ScoreNote[]} notes - sorted by start, then MIDI; duplicates removed.
 */

/**
 * @typedef {Object} NormalizeOptions
 * @property {number} [maxNotes=260] - hard render cap.
 * @property {number} [minNotes=0] - requested minimum; effective minimum is `max(4, minNotes)`.
 * @property {number} [maxDurationSec=180] - hard ceiling for the musical length.
 * @property {number} [toleranceSec] - accepted for Host convenience; unused here.
 */

/**
 * @typedef {Object} NormalizeResult
 * @property {Score} score
 * @property {string[]} warnings - human-readable Chinese notes about repairs/truncation.
 */

/* -------------------------------------------------------------------------- */
/* Errors                                                                     */
/* -------------------------------------------------------------------------- */

/**
 * A validation failure with a machine-readable code and a Chinese message that
 * can be appended to the retry prompt as-is.
 */
export class ScoreError extends Error {
  /**
   * @param {string} code - stable error code (see module header).
   * @param {string} message - actionable Chinese feedback for the model.
   * @param {Record<string, unknown>} [details] - structured diagnostics for logs/tests.
   */
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'ScoreError';
    this.code = code;
    this.details = details;
  }
}

/* -------------------------------------------------------------------------- */
/* Small helpers                                                              */
/* -------------------------------------------------------------------------- */

/** @param {unknown} value */
function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/** @param {unknown} value */
function describeType(value) {
  if (value === null) return 'null';
  if (value === undefined) return '缺失';
  if (Array.isArray(value)) return '数组';
  switch (typeof value) {
    case 'string':
      return '字符串';
    case 'number':
      return '数字';
    case 'boolean':
      return '布尔值';
    case 'object':
      return '对象';
    default:
      return typeof value;
  }
}

/**
 * "类型 + 简短值" for feedback messages, e.g. `字符串 "fast"`, `缺失`, `null`.
 * @param {unknown} value
 */
function describeValue(value) {
  if (value === undefined) return '缺失';
  if (value === null) return 'null';
  return `${describeType(value)} ${preview(value)}`;
}

/**
 * A compact, safe rendering of an arbitrary value for feedback messages.
 * Never throws on cycles; `undefined` is shown as `缺失`.
 * @param {unknown} value
 * @param {number} [maxLength=48]
 */
function preview(value, maxLength = 48) {
  if (value === undefined) return '缺失';
  if (typeof value === 'number' && !Number.isFinite(value)) return String(value);
  if (typeof value === 'bigint') return `${String(value)}n`;
  let text;
  try {
    text = JSON.stringify(value);
  } catch {
    text = undefined;
  }
  if (text === undefined) text = String(value);
  return text.length > maxLength ? `${text.slice(0, maxLength - 3)}...` : text;
}

/**
 * Round a non-negative number to `digits` decimals and normalize `-0` to `0`.
 * @param {number} value
 * @param {number} digits
 */
function roundTo(value, digits) {
  const factor = 10 ** digits;
  const rounded = Math.round(value * factor) / factor;
  return rounded === 0 ? 0 : rounded;
}

/** @param {number} value */
function round4(value) {
  return roundTo(value, 4);
}

/**
 * Format a beat count for messages, keeping at most two decimals.
 * @param {number} value
 */
function formatBeats(value) {
  return String(roundTo(value, 2));
}

/**
 * Parse a numeric field, tolerating numeric strings (`"64"`) but rejecting
 * booleans, null, empty strings, NaN/Infinity, and non-numeric text.
 * @param {unknown} value
 * @returns {number | null}
 */
function toFiniteNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (text.length === 0 || !NUMERIC_TEXT.test(text)) return null;
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Strict finite-number check for metadata fields (`tempo`, `totalBeats`):
 * the fixed format says numbers, so numeric strings are not accepted here.
 * @param {unknown} value
 * @returns {number | null}
 */
function asFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/**
 * Truncate by Unicode code point so astral symbols (e.g. emoji) are not split.
 * @param {string} text
 * @param {number} maxChars
 * @returns {string}
 */
function truncateChars(text, maxChars) {
  const chars = Array.from(text);
  return chars.length <= maxChars ? text : chars.slice(0, maxChars).join('');
}

/**
 * @param {unknown} value
 * @param {number} fallback
 * @returns {number}
 */
function positiveIntegerOption(value, fallback) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 1 ? Math.floor(value) : fallback;
}

/**
 * @param {unknown} value
 * @param {number} fallback
 * @returns {number}
 */
function nonNegativeIntegerOption(value, fallback) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : fallback;
}

/**
 * @param {unknown} value
 * @param {number} fallback
 * @returns {number}
 */
function positiveNumberOption(value, fallback) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback;
}

/* -------------------------------------------------------------------------- */
/* JSON extraction                                                            */
/* -------------------------------------------------------------------------- */

/**
 * Collect every balanced `{...}` slice in `text` using a single stack pass.
 *
 * Unlike a regex this respects JSON strings and backslash escapes, so `}` or
 * `{` inside titles/descriptions cannot terminate a candidate early. Prose
 * braces are harmless: they simply produce candidates that fail `JSON.parse`
 * while the real object still yields its own candidate. A raw newline inside
 * an apparent string resets the string state, which lets a stray ASCII quote
 * in the surrounding explanation not swallow the real JSON that follows
 * (JSON strings themselves may not contain raw newlines).
 *
 * @param {string} text
 * @returns {{ start: number, end: number, source: string }[]} candidates in closing order.
 */
function collectBalancedObjects(text) {
  /** @type {number[]} */
  const stack = [];
  /** @type {{ start: number, end: number, source: string }[]} */
  const candidates = [];
  let inString = false;
  let escaped = false;

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (inString) {
      if (char === '\n' || char === '\r') {
        // A real JSON string cannot span a raw newline; treat this quote as prose.
        inString = false;
        escaped = false;
      } else if (escaped) {
        escaped = false;
      } else if (char === '\\') {
        escaped = true;
      } else if (char === '"') {
        inString = false;
      }
      continue;
    }
    if (char === '"') {
      inString = true;
    } else if (char === '{') {
      stack.push(index);
    } else if (char === '}') {
      const start = stack.pop();
      if (start !== undefined) {
        candidates.push({ start, end: index, source: text.slice(start, index + 1) });
      }
    }
  }
  return candidates;
}

/**
 * Find the `}` that closes the `{` at `start`, respecting strings/escapes.
 * Used only by the fallback scan; returns -1 when the brace is unclosed.
 * @param {string} text
 * @param {number} start - index of an opening `{`.
 * @returns {number}
 */
function findMatchingBrace(text, start) {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = start; index < text.length; index += 1) {
    const char = text[index];
    if (inString) {
      if (char === '\n' || char === '\r') {
        inString = false;
        escaped = false;
      } else if (escaped) {
        escaped = false;
      } else if (char === '\\') {
        escaped = true;
      } else if (char === '"') {
        inString = false;
      }
      continue;
    }
    if (char === '"') {
      inString = true;
    } else if (char === '{') {
      depth += 1;
    } else if (char === '}') {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  return -1;
}

/**
 * Fallback candidate scan: try every `{` as a possible JSON root.
 *
 * The stack pass above can be confused when the *prose* before the JSON leaves
 * an unmatched ASCII `"` on the same line as the JSON (the scanner briefly
 * treats the JSON braces as string content). Restarting the string state at
 * each `{` recovers the real root. This is only run when the primary pass found
 * no notes-bearing object, so the cost is limited to malformed/odd replies.
 * @param {string} text
 * @returns {{ start: number, end: number, source: string }[]}
 */
function collectCandidatesFromEachOpenBrace(text) {
  const candidates = [];
  let opens = 0;
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] !== '{') continue;
    opens += 1;
    if (opens > 4000) break;
    const end = findMatchingBrace(text, index);
    if (end !== -1) candidates.push({ start: index, end, source: text.slice(index, end + 1) });
  }
  return candidates;
}

/**
 * Remove trailing commas before `}` / `]` outside of strings. This is the only
 * "gentle repair" applied before retrying `JSON.parse`; everything else (bad
 * quotes, missing values, unquoted keys, comments, ...) stays a hard error so
 * real format mistakes trigger a retry instead of being papered over.
 * @param {string} source
 * @returns {string}
 */
function stripTrailingCommas(source) {
  let output = '';
  let inString = false;
  let escaped = false;

  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (inString) {
      output += char;
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') {
      inString = true;
      output += char;
      continue;
    }
    if (char === ',') {
      let lookahead = index + 1;
      while (lookahead < source.length && /\s/u.test(source[lookahead])) lookahead += 1;
      if (source[lookahead] === '}' || source[lookahead] === ']') continue;
    }
    output += char;
  }
  return output;
}

/**
 * Try `JSON.parse`, then a trailing-comma repair. Never evaluates code.
 * @param {string} source
 * @returns {{ value: unknown, repaired: boolean, error: Error | null }}
 */
function parseCandidate(source) {
  try {
    return { value: JSON.parse(source), repaired: false, error: null };
  } catch (firstError) {
    const repairedSource = stripTrailingCommas(source);
    if (repairedSource !== source) {
      try {
        return { value: JSON.parse(repairedSource), repaired: true, error: null };
      } catch (secondError) {
        return { value: null, repaired: true, error: secondError };
      }
    }
    return { value: null, repaired: false, error: firstError };
  }
}

/**
 * Rank parsed candidates that own a `notes` array: prefer the one with the
 * most note objects, then the most notes, then the longest source, then the
 * latest occurrence in the text. This makes an inline example score lose to a
 * real full score while still tolerating extra prose objects.
 * @param {{ value: Record<string, unknown>, source: string, start: number }} candidate
 * @returns {number[]}
 */
function rankNotesCandidate(candidate) {
  const notes = /** @type {unknown[]} */ (candidate.value.notes);
  let objectNotes = 0;
  for (const note of notes) {
    if (note !== null && typeof note === 'object' && !Array.isArray(note)) objectNotes += 1;
  }
  return [objectNotes, notes.length, candidate.source.length, candidate.start];
}

/**
 * @param {number[]} left
 * @param {number[]} right
 * @returns {number}
 */
function compareRanks(left, right) {
  for (let index = 0; index < Math.min(left.length, right.length); index += 1) {
    if (left[index] !== right[index]) return left[index] - right[index];
  }
  return 0;
}

/**
 * Extract one JSON object from raw model text.
 *
 * Tolerates a leading BOM, explanatory text before/after, Markdown code fences
 * (```json ... ``` or bare fences), and trailing commas (`[1, 2,]`). When
 * several objects are present, the one containing a `notes` array wins; a
 * larger/real score beats an inline example. `JSON.parse` is the only parser
 * used — the text is never evaluated.
 *
 * @param {string} text - raw model reply.
 * @returns {Record<string, unknown>} the extracted object (not yet validated).
 * @throws {ScoreError} `INVALID_JSON` when no complete object can be parsed.
 */
export function extractJsonObject(text) {
  if (typeof text !== 'string') {
    throw new ScoreError(
      'INVALID_JSON',
      `未找到 JSON 对象：模型输出不是文本或为空（实际为 ${describeType(text)}）。请只输出一个完整的 JSON 对象，以 { 开头、以 } 结尾，不要输出任何解释。`,
      { reason: 'not_text', textType: describeType(text) },
    );
  }

  const cleaned = text.replace(/\uFEFF/gu, '');
  if (cleaned.trim().length === 0) {
    throw new ScoreError(
      'INVALID_JSON',
      '未找到 JSON 对象：模型输出为空。请只输出一个完整的 JSON 对象，以 { 开头、以 } 结尾，不要输出任何解释。',
      { reason: 'empty', textLength: 0 },
    );
  }

  const candidates = collectBalancedObjects(cleaned);

  /** @type {{ start: number, end: number, source: string, value: Record<string, unknown>, repaired: boolean }[]} */
  const parsed = [];
  /** @type {{ start: number, end: number, source: string, error: Error, repaired: boolean }[]} */
  const failures = [];
  let scannedCandidateCount = candidates.length;

  /** @param {{ start: number, end: number, source: string }[]} list */
  const parseInto = (list) => {
    for (const candidate of list) {
      const result = parseCandidate(candidate.source);
      if (
        result.error === null &&
        result.value !== null &&
        typeof result.value === 'object' &&
        !Array.isArray(result.value)
      ) {
        parsed.push({
          ...candidate,
          value: /** @type {Record<string, unknown>} */ (result.value),
          repaired: result.repaired,
        });
      } else if (result.error !== null) {
        failures.push({ ...candidate, error: result.error, repaired: result.repaired });
      }
    }
  };
  parseInto(candidates);

  // Fallback: if the stack pass did not find a notes-bearing object, rescan
  // from every `{` independently. This recovers the JSON when prose quotes on
  // the same line confused the stack scanner. Bounded to keep cost low.
  if (!parsed.some((candidate) => Array.isArray(candidate.value.notes)) && cleaned.length <= 500_000) {
    const known = new Set(candidates.map((candidate) => `${candidate.start}:${candidate.end}`));
    const extra = collectCandidatesFromEachOpenBrace(cleaned).filter(
      (candidate) => !known.has(`${candidate.start}:${candidate.end}`),
    );
    scannedCandidateCount += extra.length;
    if (extra.length > 0) parseInto(extra);
  }

  if (scannedCandidateCount === 0) {
    throw new ScoreError(
      'INVALID_JSON',
      '未找到 JSON 对象：模型输出中没有以 { 开始、以 } 结束的完整结构，不是合法 JSON。请只输出一个 JSON 对象，以 { 开头、以 } 结尾，不要输出 Markdown 代码块、解释或注释。',
      { reason: 'not_found', candidateCount: 0, textLength: cleaned.length },
    );
  }

  // 1) Prefer objects that actually carry a `notes` array.
  const notesArrayCandidates = parsed.filter((candidate) => Array.isArray(candidate.value.notes));
  if (notesArrayCandidates.length > 0) {
    let best = notesArrayCandidates[0];
    let bestRank = rankNotesCandidate(best);
    for (const candidate of notesArrayCandidates.slice(1)) {
      const rank = rankNotesCandidate(candidate);
      if (compareRanks(rank, bestRank) > 0) {
        best = candidate;
        bestRank = rank;
      }
    }
    return best.value;
  }

  // 2) A valid object whose `notes` key exists but is not an array: return it
  //    so normalizeScore() can report the precise NOTES_MISSING reason.
  const notesKeyCandidates = parsed.filter((candidate) =>
    Object.prototype.hasOwnProperty.call(candidate.value, 'notes'),
  );
  if (notesKeyCandidates.length > 0) {
    let best = notesKeyCandidates[0];
    for (const candidate of notesKeyCandidates.slice(1)) {
      if (candidate.source.length > best.source.length) best = candidate;
    }
    return best.value;
  }

  // 3) If the text clearly tried to write `"notes": ...` but no candidate with
  //    that key parsed, do not hand back a nested note object (e.g. from a
  //    truncated root): report malformed JSON so the model retries the root.
  const attemptedNotes = /"notes"\s*:/u.test(cleaned);
  if (parsed.length > 0 && !attemptedNotes) {
    // A syntactically valid object with no `notes` at all: let normalizeScore
    // explain the missing field (NOTES_MISSING) instead of blaming JSON syntax.
    let best = parsed[0];
    for (const candidate of parsed.slice(1)) {
      if (candidate.source.length > best.source.length) best = candidate;
    }
    return best.value;
  }

  // 4) Nothing usable parsed: craft actionable JSON feedback.
  const failurePool = attemptedNotes ? failures.filter((failure) => /"notes"\s*:/u.test(failure.source)) : failures;
  const pool = failurePool.length > 0 ? failurePool : failures;
  /** @type {{ start: number, end: number, source: string, error: Error, repaired: boolean } | undefined} */
  let sampleFailure = pool[0];
  for (const failure of pool.slice(1)) {
    if (sampleFailure === undefined || failure.source.length > sampleFailure.source.length) sampleFailure = failure;
  }
  const sampleMessage = sampleFailure === undefined ? '' : preview(String(sampleFailure.error.message), 160);
  const parseErrors = pool
    .slice(0, 3)
    .map((failure) => ({
      length: failure.source.length,
      repaired: failure.repaired,
      error: preview(String(failure.error.message), 160),
    }));
  const detail = sampleMessage.length > 0 ? `（${sampleMessage}）` : '';

  throw new ScoreError(
    'INVALID_JSON',
    `模型输出不是合法 JSON：找到了 {...} 片段，但无法解析为 JSON 对象${detail}。请检查双引号、逗号与括号配对，只输出一个完整合法的 JSON 对象，以 { 开头、以 } 结尾，不要输出 Markdown 代码块、注释或多余文字。`,
    {
      reason: 'parse_failed',
      candidateCount: scannedCandidateCount,
      parsedObjectCount: parsed.length,
      parseErrors,
    },
  );
}

/* -------------------------------------------------------------------------- */
/* Normalization                                                              */
/* -------------------------------------------------------------------------- */

/**
 * Sort notes by start ascending, then MIDI ascending.
 * @param {ScoreNote} left
 * @param {ScoreNote} right
 * @returns {number}
 */
function compareNotes(left, right) {
  if (left.start !== right.start) return left.start - right.start;
  return left.midi - right.midi;
}

/**
 * Maximum number of notes sounding at once, using half-open intervals
 * `[start, start + duration)`: a note ending exactly when another starts does
 * not count as overlapping. Event times are rounded to 4 decimals (matching
 * note precision) so floating-point sums such as `0.1 + 0.2` do not create
 * phantom overlaps.
 * @param {ScoreNote[]} notes
 * @returns {number}
 */
function computeMaxSimultaneous(notes) {
  /** @type {{ time: number, delta: number }[]} */
  const events = [];
  for (const note of notes) {
    events.push({ time: note.start, delta: 1 });
    events.push({ time: round4(note.start + note.duration), delta: -1 });
  }
  // Ends (-1) sort before starts (+1) at the same instant.
  events.sort((left, right) => left.time - right.time || left.delta - right.delta);
  let active = 0;
  let maximum = 0;
  for (const event of events) {
    active += event.delta;
    if (active > maximum) maximum = active;
  }
  return maximum;
}

/**
 * Validate and normalize a raw score object.
 *
 * Validation order (chosen so feedback stays actionable):
 *   1. root object + non-empty `notes` array;
 *   2. per-note parsing (invalid notes are dropped with reasons; numeric strings
 *      tolerated for start/duration/velocity; clamps applied);
 *   3. sort + exact-duplicate removal (same MIDI and |start delta| < 0.001);
 *   4. count checks: `NO_VALID_NOTES`, `TOO_FEW_NOTES`, `INVALID_NOTES` (>30% raw
 *      notes unusable), then `TOO_MANY_NOTES` / earliest-N truncation;
 *   5. duration safety against `maxDurationSec * tempo / 60` beats (`TOO_LONG`
 *      when nothing remains; otherwise drop/clamp with warnings);
 *   6. polyphony check (>12 warning, >24 `TOO_DENSE`).
 *
 * Metadata fallbacks never abort a score: title/description/key truncate,
 * timeSignature/tempo fall back with warnings, totalBeats falls back to
 * `ceil(endBeat)`. `endBeat` and `actualSec` always describe the notes that
 * actually survived, so the renderer can trust them over `totalBeats`.
 *
 * @param {unknown} raw - parsed JSON object (see `extractJsonObject`).
 * @param {NormalizeOptions} [options]
 * @returns {NormalizeResult}
 * @throws {ScoreError} see module header for codes.
 */
export function normalizeScore(raw, options = {}) {
  const optionBag = options !== null && typeof options === 'object' ? options : {};
  const maxNotes = positiveIntegerOption(optionBag.maxNotes, DEFAULT_MAX_NOTES);
  const minNotes = nonNegativeIntegerOption(optionBag.minNotes, DEFAULT_MIN_NOTES);
  const maxDurationSec = positiveNumberOption(optionBag.maxDurationSec, DEFAULT_MAX_DURATION_SEC);
  // `toleranceSec` is accepted for Host convenience but only checkLength uses it.
  const requiredMinNotes = Math.max(MIN_VALID_NOTES, minNotes);

  /** @type {string[]} */
  const warnings = [];
  /** @param {string} message */
  const warn = (message) => {
    warnings.push(message);
  };

  /* ---- 1. Root and notes array ------------------------------------------ */

  if (!isPlainObject(raw)) {
    throw new ScoreError(
      'NOTES_MISSING',
      `乐谱数据格式错误：顶层必须是一个 JSON 对象（{...}），当前为 ${describeValue(raw)}。请只输出一个包含 notes 数组的 JSON 对象，不要输出数组或纯文本。`,
      { reason: 'root_not_object', rawType: describeType(raw) },
    );
  }

  const rawNotes = raw.notes;
  if (!Array.isArray(rawNotes)) {
    const reason = rawNotes === undefined ? 'notes_not_found' : 'notes_not_array';
    const problem = rawNotes === undefined ? '缺少 "notes" 字段' : `"notes" 必须是数组，当前为 ${describeValue(rawNotes)}`;
    throw new ScoreError(
      'NOTES_MISSING',
      `乐谱缺少有效的音符列表：${problem}。请输出一个 JSON 对象，其中 "notes" 为长度至少 ${requiredMinNotes} 的数组，每个元素形如 {"pitch":"C4","start":0,"duration":1,"velocity":64}。`,
      { reason, notesType: describeType(rawNotes), requiredMinNotes },
    );
  }
  if (rawNotes.length === 0) {
    throw new ScoreError(
      'NOTES_MISSING',
      `"notes" 数组为空，至少需要 ${requiredMinNotes} 个音符。请写入完整的旋律与伴奏音符，每个元素形如 {"pitch":"C4","start":0,"duration":1,"velocity":64}。`,
      { reason: 'notes_empty', rawCount: 0, requiredMinNotes },
    );
  }

  /* ---- Metadata (defaults / clamps + warnings) --------------------------- */

  let title = DEFAULT_TITLE;
  if (typeof raw.title === 'string') {
    const trimmed = raw.title.trim();
    if (trimmed.length > 0) {
      title = truncateChars(trimmed, TITLE_MAX_CHARS);
      if (Array.from(trimmed).length > TITLE_MAX_CHARS) {
        warn(`title 超过 ${TITLE_MAX_CHARS} 个字符，已截断为 ${TITLE_MAX_CHARS} 个字符`);
      }
    }
  } else if (raw.title !== undefined) {
    warn(`title 不是字符串（实际为 ${preview(raw.title)}），已使用默认标题“${DEFAULT_TITLE}”`);
  }

  let description = DEFAULT_DESCRIPTION;
  if (typeof raw.description === 'string') {
    const trimmed = raw.description.trim();
    if (Array.from(trimmed).length > DESCRIPTION_MAX_CHARS) {
      description = truncateChars(trimmed, DESCRIPTION_MAX_CHARS);
      warn(`description 超过 ${DESCRIPTION_MAX_CHARS} 个字符，已截断为 ${DESCRIPTION_MAX_CHARS} 个字符`);
    } else {
      description = trimmed;
    }
  } else if (raw.description !== undefined) {
    warn(`description 不是字符串（实际为 ${preview(raw.description)}），已按空字符串处理`);
  }

  let key = DEFAULT_KEY;
  if (typeof raw.key === 'string') {
    const trimmed = raw.key.trim();
    if (trimmed.length > 0) {
      key = truncateChars(trimmed, KEY_MAX_CHARS);
      if (Array.from(trimmed).length > KEY_MAX_CHARS) {
        warn(`key 超过 ${KEY_MAX_CHARS} 个字符，已截断为 ${KEY_MAX_CHARS} 个字符`);
      }
    }
  } else if (raw.key !== undefined) {
    warn(`key 不是字符串（实际为 ${preview(raw.key)}），已使用默认调性“${DEFAULT_KEY}”`);
  }

  let timeSignature = DEFAULT_TIME_SIGNATURE;
  if (typeof raw.timeSignature === 'string' && ALLOWED_TIME_SIGNATURES.includes(raw.timeSignature.trim())) {
    timeSignature = raw.timeSignature.trim();
  } else if (raw.timeSignature === undefined) {
    warn(`timeSignature 缺失，已回退为 ${DEFAULT_TIME_SIGNATURE}（仅允许 ${ALLOWED_TIME_SIGNATURES.join('、')}）`);
  } else {
    warn(
      `timeSignature ${preview(raw.timeSignature)} 不受支持，已回退为 ${DEFAULT_TIME_SIGNATURE}（仅允许 ${ALLOWED_TIME_SIGNATURES.join('、')}）`,
    );
  }

  let tempo = DEFAULT_TEMPO;
  const rawTempo = asFiniteNumber(raw.tempo);
  if (rawTempo === null) {
    warn(
      raw.tempo === undefined
        ? `tempo 缺失，已回退为 ${DEFAULT_TEMPO} BPM`
        : `tempo ${preview(raw.tempo)} 不是有效数字，已回退为 ${DEFAULT_TEMPO} BPM`,
    );
  } else {
    tempo = Math.round(Math.min(MAX_TEMPO, Math.max(MIN_TEMPO, rawTempo)));
    if (rawTempo < MIN_TEMPO || rawTempo > MAX_TEMPO) {
      warn(`tempo ${preview(rawTempo)} 超出 ${MIN_TEMPO}–${MAX_TEMPO} BPM，已调整为 ${tempo}`);
    }
  }

  /* ---- 2. Per-note parsing ---------------------------------------------- */

  /** @type {ScoreNote[]} */
  const parsedNotes = [];
  /** @type {string[]} */
  const dropDetails = [];
  let startClampCount = 0;
  let durationClampCount = 0;
  let velocityClampCount = 0;

  for (let index = 0; index < rawNotes.length; index += 1) {
    const rawNote = rawNotes[index];
    const position = index + 1;

    if (!isPlainObject(rawNote)) {
      dropDetails.push(`第 ${position} 个音符不是对象（实际为 ${preview(rawNote)}）`);
      continue;
    }

    /** @type {string[]} */
    const issues = [];

    const parsedPitch = parsePitch(rawNote.pitch);
    if (parsedPitch === null) {
      issues.push(
        rawNote.pitch === undefined
          ? '缺少 pitch'
          : `pitch ${preview(rawNote.pitch)} 无法识别（需为 A0–C8 的科学音高，如 C4、F#4、Bb3）`,
      );
    }

    const startValue = toFiniteNumber(rawNote.start);
    if (startValue === null) {
      issues.push(
        rawNote.start === undefined
          ? '缺少 start'
          : `start ${preview(rawNote.start)} 不是有效数字（应为 ≥ 0 的拍数）`,
      );
    }

    const durationValue = toFiniteNumber(rawNote.duration);
    if (durationValue === null) {
      issues.push(
        rawNote.duration === undefined
          ? '缺少 duration'
          : `duration ${preview(rawNote.duration)} 不是有效数字（应为 0.125–16 拍）`,
      );
    }

    const velocityValue = toFiniteNumber(rawNote.velocity);
    if (velocityValue === null) {
      issues.push(
        rawNote.velocity === undefined
          ? '缺少 velocity'
          : `velocity ${preview(rawNote.velocity)} 不是有效数字（应为 1–127 的整数）`,
      );
    }

    if (issues.length > 0) {
      dropDetails.push(`第 ${position} 个音符：${issues.join('；')}`);
      continue;
    }

    // All four fields are numeric / valid now; clamp and round.
    let start = /** @type {number} */ (startValue);
    if (start < MIN_START_BEAT) {
      start = MIN_START_BEAT;
      startClampCount += 1;
    } else if (start > MAX_START_BEAT) {
      start = MAX_START_BEAT;
      startClampCount += 1;
    }
    start = round4(start);

    let duration = /** @type {number} */ (durationValue);
    if (duration < MIN_DURATION_BEATS) {
      duration = MIN_DURATION_BEATS;
      durationClampCount += 1;
    } else if (duration > MAX_DURATION_BEATS) {
      duration = MAX_DURATION_BEATS;
      durationClampCount += 1;
    }
    duration = round4(duration);

    let velocity = /** @type {number} */ (velocityValue);
    if (velocity < MIN_VELOCITY) {
      velocity = MIN_VELOCITY;
      velocityClampCount += 1;
    } else if (velocity > MAX_VELOCITY) {
      velocity = MAX_VELOCITY;
      velocityClampCount += 1;
    }
    velocity = Math.round(velocity);

    parsedNotes.push({
      pitch: /** @type {{ name: string }} */ (parsedPitch).name,
      token: /** @type {{ token: string }} */ (parsedPitch).token,
      midi: /** @type {{ midi: number }} */ (parsedPitch).midi,
      start,
      duration,
      velocity,
    });
  }

  const rawCount = rawNotes.length;
  const parsedCount = parsedNotes.length;
  const invalidCount = rawCount - parsedCount;

  // Warnings for clamped-but-kept notes (invalid notes are summarized below).
  const dropSummary = (limit) => {
    const shown = dropDetails.slice(0, limit).join('；');
    return dropDetails.length > limit ? `${shown}；……另有 ${dropDetails.length - limit} 个` : shown;
  };
  if (dropDetails.length > 0) {
    warn(`已丢弃 ${dropDetails.length} 个无效音符：${dropSummary(8)}`);
  }
  if (startClampCount > 0) {
    warn(`有 ${startClampCount} 个音符的 start 超出 ${MIN_START_BEAT}–${MAX_START_BEAT} 拍，已裁剪到范围内`);
  }
  if (durationClampCount > 0) {
    warn(`有 ${durationClampCount} 个音符的 duration 超出 ${MIN_DURATION_BEATS}–${MAX_DURATION_BEATS} 拍，已裁剪到范围内`);
  }
  if (velocityClampCount > 0) {
    warn(`有 ${velocityClampCount} 个音符的 velocity 超出 ${MIN_VELOCITY}–${MAX_VELOCITY}，已裁剪到范围内`);
  }

  /* ---- 3. Sort and de-duplicate ---------------------------------------- */

  parsedNotes.sort(compareNotes);

  /** @type {ScoreNote[]} */
  const notes = [];
  /** @type {Map<number, ScoreNote>} */
  const lastKeptByMidi = new Map();
  let duplicateCount = 0;

  for (const note of parsedNotes) {
    const previous = lastKeptByMidi.get(note.midi);
    if (previous !== undefined && Math.abs(note.start - previous.start) < DUPLICATE_START_EPSILON) {
      // Same sounding pitch (MIDI equality, so C#4 and Db4 collide) and an
      // effectively identical start: keep the first in sorted order.
      duplicateCount += 1;
      continue;
    }
    notes.push(note);
    lastKeptByMidi.set(note.midi, note);
  }

  if (duplicateCount > 0) {
    warn(`发现并去除了 ${duplicateCount} 个重复音符（同音高且起始拍相差小于 ${DUPLICATE_START_EPSILON} 拍）`);
  }

  const validCount = notes.length;

  /* ---- 4. Count checks -------------------------------------------------- */

  if (parsedCount === 0) {
    throw new ScoreError(
      'NO_VALID_NOTES',
      `所有 ${rawCount} 个音符都无法识别，没有有效音符。请逐项检查：pitch 需为 A0–C8 的科学音高（如 C4、F#4、Bb3），start、duration、velocity 必须为数字，每个音符必须是对象。问题示例：${dropSummary(4)}。`,
      {
        rawCount,
        invalidCount,
        requiredMinNotes,
        dropSamples: dropDetails.slice(0, 12),
      },
    );
  }

  if (validCount < requiredMinNotes) {
    const detailsBits = [];
    if (invalidCount > 0) detailsBits.push(`无效丢弃 ${invalidCount} 个`);
    if (duplicateCount > 0) detailsBits.push(`重复去重 ${duplicateCount} 个`);
    const parenthetical = detailsBits.length > 0 ? `（原始 ${rawCount} 个音符中：${detailsBits.join('、')}）` : '';
    const sample = dropDetails.length > 0 ? `无效原因示例：${dropSummary(3)}。` : '';
    throw new ScoreError(
      'TOO_FEW_NOTES',
      `音符数量为 ${validCount} 个，少于要求的至少 ${requiredMinNotes} 个，请增加旋律与伴奏音符${parenthetical}。${sample}请确保每个音符都包含合法的 pitch、start、duration、velocity，并且不要重复同一音高与起始拍。`,
      {
        validCount,
        requiredMinNotes,
        rawCount,
        invalidCount,
        duplicateCount,
        minNotes,
        maxNotes,
        dropSamples: dropDetails.slice(0, 12),
      },
    );
  }

  // More than 30% unusable raw notes: the model is guessing at the format.
  // (Strictly greater: exactly 30% is accepted with a warning.)
  if (invalidCount > 0 && invalidCount * 10 > rawCount * 3) {
    const percentage = Math.round((invalidCount / rawCount) * 100);
    throw new ScoreError(
      'INVALID_NOTES',
      `原始 ${rawCount} 个音符中有 ${invalidCount} 个无效（约 ${percentage}%），超过 30% 的容错范围，有效音符仅 ${validCount} 个。请按固定格式修正全部音符后重新输出：pitch 使用 A0–C8 的科学音高（如 C4、F#4、Bb3），start、duration、velocity 使用数字。问题示例：${dropSummary(4)}。`,
      {
        rawCount,
        invalidCount,
        validCount,
        invalidRatio: round4(invalidCount / rawCount),
        threshold: MAX_INVALID_RATIO,
        dropSamples: dropDetails.slice(0, 12),
      },
    );
  }

  // Too many notes: truncation is only safe when the overage is modest.
  if (validCount > maxNotes) {
    const hardLimit = maxNotes * 1.5;
    if (validCount > hardLimit) {
      throw new ScoreError(
        'TOO_MANY_NOTES',
        `音符数量为 ${validCount} 个，超过上限 ${maxNotes} 个且超出可自动精简的范围（最多 ${Math.floor(hardLimit)} 个）；请精简到 ${maxNotes} 个以内，保留完整的乐段结构与自然结尾，不要只靠截断。`,
        { validCount, maxNotes, hardLimit, rawCount },
      );
    }
    warn(`音符数量为 ${validCount} 个，超过上限 ${maxNotes} 个，已保留最早的 ${maxNotes} 个音符（结尾可能被截断）`);
    notes.length = maxNotes;
  }

  /* ---- 5. Duration safety ---------------------------------------------- */

  const maxBeats = (maxDurationSec * tempo) / 60;
  const noteCountBeforeDuration = notes.length;
  /** @type {ScoreNote[]} */
  const kept = [];
  let droppedByDuration = 0;
  let clampedByDuration = 0;

  for (const note of notes) {
    if (note.start >= maxBeats) {
      droppedByDuration += 1;
      continue;
    }
    const remaining = maxBeats - note.start;
    if (note.duration > remaining) {
      // Clamp to the remaining room, but never below the 0.125-beat minimum.
      note.duration = round4(Math.max(MIN_DURATION_BEATS, remaining));
      clampedByDuration += 1;
    }
    kept.push(note);
  }

  if (kept.length === 0) {
    throw new ScoreError(
      'TOO_LONG',
      `所有 ${noteCountBeforeDuration} 个音符的起始拍都超过了时长上限：${maxDurationSec} 秒 × ${tempo} BPM ≈ ${formatBeats(maxBeats)} 拍。请降低 totalBeats 或减少音符，使音乐在 ${maxDurationSec} 秒内结束（也可以适当提高 tempo），并保留完整结尾。`,
      {
        maxDurationSec,
        maxBeats: round4(maxBeats),
        tempo,
        noteCount: noteCountBeforeDuration,
        rawCount,
      },
    );
  }

  if (droppedByDuration > 0) {
    warn(
      `有 ${droppedByDuration} 个音符的起始拍超过时长上限（${maxDurationSec} 秒 × ${tempo} BPM ≈ ${formatBeats(maxBeats)} 拍），已丢弃`,
    );
  }
  if (clampedByDuration > 0) {
    warn(`有 ${clampedByDuration} 个音符的时长超出曲尾剩余时长，已截断到时长上限`);
  }

  /** @type {ScoreNote[]} */
  let finalNotes = kept;

  /* ---- 6. Polyphony ----------------------------------------------------- */

  const maxSimultaneous = computeMaxSimultaneous(finalNotes);
  if (maxSimultaneous > POLYPHONY_LIMIT) {
    throw new ScoreError(
      'TOO_DENSE',
      `同时发声的音符最多达到 ${maxSimultaneous} 个，超过上限 ${POLYPHONY_LIMIT} 个。请精简和弦与伴奏声部，使同一时刻通常为 2–8 个音符、最多不超过 ${POLYPHONY_LIMIT} 个。`,
      { maxSimultaneous, warnAt: POLYPHONY_WARN, limit: POLYPHONY_LIMIT },
    );
  }
  if (maxSimultaneous > POLYPHONY_WARN) {
    warn(`最大同时发声数为 ${maxSimultaneous} 个，超过建议上限 ${POLYPHONY_WARN} 个，建议精简和弦/伴奏声部`);
  }

  /* ---- Derived values and final shape ----------------------------------- */

  // `endBeat` is the maximum rounded (start + duration). Rounding here keeps
  // values such as 0.1 + 0.2 clean (0.3 instead of 0.30000000000000004).
  let maxEnd = 0;
  for (const note of finalNotes) {
    const noteEnd = round4(note.start + note.duration);
    if (noteEnd > maxEnd) maxEnd = noteEnd;
  }
  const endBeat = round4(maxEnd);
  const actualSec = (endBeat * 60) / tempo;

  let totalBeats;
  const rawTotalBeats = asFiniteNumber(raw.totalBeats);
  if (rawTotalBeats !== null && rawTotalBeats > 0) {
    totalBeats = Math.max(1, Math.round(rawTotalBeats));
  } else {
    totalBeats = Math.ceil(endBeat);
    warn(
      raw.totalBeats === undefined
        ? `totalBeats 缺失，已按实际结束拍向上取整为 ${totalBeats}`
        : `totalBeats ${preview(raw.totalBeats)} 不是有效的正数，已按实际结束拍向上取整为 ${totalBeats}`,
    );
  }

  /** @type {Score} */
  const score = {
    title,
    description,
    tempo,
    timeSignature,
    key,
    totalBeats,
    endBeat,
    actualSec,
    noteCount: finalNotes.length,
    notes: finalNotes.map((note) => ({
      pitch: note.pitch,
      token: note.token,
      midi: note.midi,
      start: note.start,
      duration: note.duration,
      velocity: note.velocity,
    })),
  };

  return { score, warnings };
}

/* -------------------------------------------------------------------------- */
/* Length check and summary                                                   */
/* -------------------------------------------------------------------------- */

/**
 * Compare a normalized score's actual length with the requested target.
 *
 * `toleranceSec` defaults to `max(5, target * 0.12)` and is the "ok" band.
 * `withinSoft` additionally allows up to `2.5 * toleranceSec`, which the Host
 * may use to decide between accepting and retrying. `deviationSec` is signed
 * (`actual - target`).
 *
 * @param {Score} score - result of `normalizeScore`.
 * @param {number} targetDurationSec - requested length in seconds (> 0).
 * @param {{ toleranceSec?: number }} [options]
 * @returns {{ ok: boolean, actualSec: number, targetSec: number, deviationSec: number, toleranceSec: number, withinSoft: boolean }}
 * @throws {ScoreError} `INVALID_INPUT` when the score/target are unusable.
 */
export function checkLength(score, targetDurationSec, options = {}) {
  const actualSec = score !== null && typeof score === 'object' ? score.actualSec : undefined;
  const targetSec = typeof targetDurationSec === 'number' ? targetDurationSec : Number.NaN;

  if (
    typeof actualSec !== 'number' ||
    !Number.isFinite(actualSec) ||
    actualSec < 0 ||
    !Number.isFinite(targetSec) ||
    targetSec <= 0
  ) {
    throw new ScoreError(
      'INVALID_INPUT',
      `checkLength 需要已规范化的乐谱（含有效 actualSec）和正数目标时长；实际收到 actualSec=${preview(actualSec)}、targetDurationSec=${preview(targetDurationSec)}。`,
      { actualSec: preview(actualSec), targetDurationSec: preview(targetDurationSec) },
    );
  }

  const defaultToleranceSec = Math.max(DEFAULT_TOLERANCE_FLOOR_SEC, targetSec * DEFAULT_TOLERANCE_RATIO);
  const optionTolerance = options !== null && typeof options === 'object' ? options.toleranceSec : undefined;
  const toleranceSec =
    typeof optionTolerance === 'number' && Number.isFinite(optionTolerance) && optionTolerance >= 0
      ? optionTolerance
      : defaultToleranceSec;

  const deviationSec = actualSec - targetSec;
  const absoluteDeviation = Math.abs(deviationSec);
  const ok = absoluteDeviation <= toleranceSec;
  const withinSoft = absoluteDeviation <= toleranceSec * SOFT_TOLERANCE_FACTOR;

  return { ok, actualSec, targetSec, deviationSec, toleranceSec, withinSoft };
}

/**
 * One-line Chinese summary for logs, UI hints, and retry feedback.
 * @param {Score | null | undefined} score
 * @returns {string}
 */
export function describeScore(score) {
  if (score === null || typeof score !== 'object') return '未知乐谱';
  const actualSec = typeof score.actualSec === 'number' && Number.isFinite(score.actualSec) ? score.actualSec : 0;
  const noteCount =
    typeof score.noteCount === 'number' && Number.isFinite(score.noteCount)
      ? score.noteCount
      : Array.isArray(score.notes)
        ? score.notes.length
        : 0;
  const tempo = typeof score.tempo === 'number' && Number.isFinite(score.tempo) ? score.tempo : DEFAULT_TEMPO;
  const key = typeof score.key === 'string' && score.key.trim().length > 0 ? score.key.trim() : DEFAULT_KEY;
  return `约 ${actualSec.toFixed(1)} 秒 · ${noteCount} 个音符 · ${tempo} BPM · ${key}`;
}
