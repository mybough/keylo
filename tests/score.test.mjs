/**
 * Tests for lib/score.js — JSON extraction, score normalization/validation,
 * length checking, and the human-readable summary.
 *
 * Run from the piano-studio package root:
 *   node --test tests/score.test.mjs
 *
 * In the restricted DSH Windows sandbox the process-isolated runner cannot
 * spawn its child process (`spawn EPERM`), so run the same tests in-process:
 *   node --test --test-isolation=none tests/score.test.mjs
 *   node tests/score.test.mjs
 *
 * Uses only node:test + node:assert/strict; no npm dependencies.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ScoreError,
  checkLength,
  describeScore,
  extractJsonObject,
  normalizeScore,
} from '../lib/score.js';
import { pitchInfo } from '../lib/notes.js';

/* -------------------------------------------------------------------------- */
/* Helpers                                                                    */
/* -------------------------------------------------------------------------- */

const round4 = (value) => Math.round(value * 1e4) / 1e4;

/** Build a raw note event. */
const note = (pitch, start, duration, velocity = 64) => ({ pitch, start, duration, velocity });

/** Canonical C#/Db-style pitch name for a MIDI number (e.g. 61 -> "C#4"). */
const pitchFor = (midi) => pitchInfo(midi).name;

/** The four-note example from the prompt: D2+A2+F4 chord, then E4. */
const notes4 = () => [
  note('D2', 0, 4, 46),
  note('A2', 0, 4, 42),
  note('F4', 0, 1.5, 68),
  note('E4', 1.5, 1.5, 62),
];

/** A raw score with clean metadata; defaults to the four-note example. */
const makeScore = (overrides = {}) => ({
  title: '雨夜窗边',
  description: '细雨敲窗，旋律在低音区缓缓展开。',
  tempo: 72,
  timeSignature: '4/4',
  key: 'D minor',
  totalBeats: 8,
  notes: notes4(),
  ...overrides,
});

/** Metadata that produces no warnings for a short test score (tempo 60). */
const cleanScore = (notes, overrides = {}) => ({
  title: '测试曲',
  description: '测试说明',
  tempo: 60,
  timeSignature: '4/4',
  key: 'C major',
  totalBeats: 8,
  notes,
  ...overrides,
});

/**
 * Generate `count` valid, non-overlapping notes (C4 upward, 0.5-beat grid).
 * Distinct MIDI numbers avoid duplicate removal; duration 0.5 with step 0.5
 * keeps half-open intervals from overlapping (max polyphony 1).
 */
function validNotes(count, { start = 0, step = 0.5, duration = 0.5, velocity = 64, midiStart = 60 } = {}) {
  return Array.from({ length: count }, (_, index) =>
    note(pitchFor(midiStart + index), round4(start + index * step), duration, velocity),
  );
}

/**
 * Generate `count` valid notes cycling over 13 pitches (C4..C5). Used for the
 * default 260-note cap tests: same pitch repeats every 3.25 beats (step 0.25),
 * so nothing is de-duplicated and no two notes overlap.
 */
function repeatedNotes(count, { start = 0, step = 0.25, duration = 0.25, velocity = 64 } = {}) {
  return Array.from({ length: count }, (_, index) =>
    note(pitchFor(60 + (index % 13)), round4(start + index * step), duration, velocity),
  );
}

/** Deep-freeze a JSON-like value to prove functions do not mutate their input. */
function deepFreeze(value) {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value)) deepFreeze(value[key]);
  }
  return value;
}

/**
 * Assert that `fn` throws a ScoreError with `code` and return it.
 * Also checks the shared contract: instanceof Error, non-empty Chinese-ish
 * message, and an object `details`.
 */
function expectScoreError(fn, code) {
  try {
    fn();
  } catch (error) {
    assert.ok(error instanceof ScoreError, `expected ScoreError, got ${error?.name ?? typeof error}`);
    assert.ok(error instanceof Error);
    assert.equal(error.code, code);
    assert.equal(typeof error.message, 'string');
    assert.ok(error.message.length > 10, 'message should be actionable feedback');
    assert.equal(typeof error.details, 'object');
    assert.notEqual(error.details, null);
    return error;
  }
  assert.fail(`expected ScoreError(${code}) to be thrown`);
}

const tolerance45 = Math.max(5, 45 * 0.12); // 5.3999999999999995 in IEEE-754
const fakeScore = (actualSec) => ({ actualSec });

/* ========================================================================== */
/* extractJsonObject                                                          */
/* ========================================================================== */

test('extractJsonObject: parses a bare JSON object', () => {
  const raw = makeScore();
  assert.deepEqual(extractJsonObject(JSON.stringify(raw)), raw);
});

test('extractJsonObject: tolerates explanatory text before and after', () => {
  const raw = makeScore();
  const text = `好的，这是为你创作的乐谱：\n\n${JSON.stringify(raw)}\n\n希望你喜欢这段音乐。`;
  assert.deepEqual(extractJsonObject(text), raw);
});

test('extractJsonObject: handles Markdown ```json, ```JSON, and bare fences', () => {
  const raw = makeScore();
  const json = JSON.stringify(raw);
  for (const fenced of [
    `\`\`\`json\n${json}\n\`\`\``,
    `\`\`\`JSON\n${json}\n\`\`\``,
    `\`\`\`\n${json}\n\`\`\``,
    `以下是乐谱：\n\`\`\`json\n${json}\n\`\`\`\n演奏愉快！`,
  ]) {
    assert.deepEqual(extractJsonObject(fenced), raw);
  }
});

test('extractJsonObject: strips a BOM (bare and inside a fence)', () => {
  const raw = makeScore();
  const json = JSON.stringify(raw);
  assert.deepEqual(extractJsonObject(`\uFEFF${json}`), raw);
  assert.deepEqual(extractJsonObject(`\uFEFF\`\`\`json\n${json}\n\`\`\``), raw);
});

test('extractJsonObject: balanced-brace scan respects } { " and \\ inside strings', () => {
  const raw = makeScore({
    title: 'a } b { c',
    description: '他说 "你好 }" 然后 \\ 结束，还有一个 { 括号',
  });
  const text = `说明：{这不是 JSON} 但下面的才是：\n${JSON.stringify(raw)}\n结束`;
  const extracted = extractJsonObject(text);
  assert.deepEqual(extracted, raw);
  assert.equal(extracted.title, 'a } b { c');
  assert.equal(extracted.description, '他说 "你好 }" 然后 \\ 结束，还有一个 { 括号');
  assert.equal(extracted.notes.length, 4);
});

test('extractJsonObject: prefers the object with a notes array over prose objects and examples', () => {
  const raw = makeScore();
  const example = { title: '示例', notes: [] };
  const exampleWithNote = {
    title: '单音示例',
    notes: [note('C4', 0, 1, 64)],
  };
  const text = [
    '先看一个普通对象：',
    JSON.stringify({ foo: 1, bar: '}"' }),
    '再来一个空 notes 示例：',
    JSON.stringify(example),
    '一个单音示例：',
    JSON.stringify(exampleWithNote),
    '真正的乐谱如下：',
    JSON.stringify(raw),
  ].join('\n');
  assert.deepEqual(extractJsonObject(text), raw);
});

test('extractJsonObject: ignores prose braces that are not valid JSON', () => {
  const raw = makeScore();
  const text = `注意 {这里不是 JSON}，下面是正式结果：${JSON.stringify(raw)}`;
  assert.deepEqual(extractJsonObject(text), raw);
});

test('extractJsonObject: a stray ASCII quote in prose does not hide the JSON that follows', () => {
  const raw = makeScore();
  const text = `模型说："下面是乐谱\n${JSON.stringify(raw)}\n"`;
  assert.deepEqual(extractJsonObject(text), raw);
});

test('extractJsonObject: falls back to per-brace scanning when an unmatched prose quote sits on the same line', () => {
  const raw = makeScore();
  // No newline after the stray `"`: the stack scanner treats the JSON braces as
  // string content, so the per-`{` fallback has to recover the root object.
  const text = `模型说："这是乐谱：${JSON.stringify(raw)}`;
  assert.deepEqual(extractJsonObject(text), raw);
});

test('extractJsonObject: repairs trailing commas before } and ]', () => {
  const text =
    '{"title":"尾随逗号","description":"测试,]",' +
    '"tempo":72,"timeSignature":"4/4","key":"C major","totalBeats":8,' +
    '"notes":[{"pitch":"C4","start":0,"duration":1,"velocity":64},{"pitch":"D4","start":1,"duration":1,"velocity":64},],}';
  const extracted = extractJsonObject(text);
  assert.equal(extracted.title, '尾随逗号');
  assert.equal(extracted.description, '测试,]');
  assert.equal(extracted.notes.length, 2);
  assert.deepEqual(extracted.notes[1], note('D4', 1, 1, 64));
});

test('extractJsonObject: trailing-comma repair does not touch commas inside strings', () => {
  const text = '{"title":"a,] , }","notes":[],}';
  const extracted = extractJsonObject(text);
  assert.equal(extracted.title, 'a,] , }');
  assert.deepEqual(extracted.notes, []);
});

test('extractJsonObject: a complete object without notes is returned so normalize can report NOTES_MISSING', () => {
  const extracted = extractJsonObject('{"title":"只有标题","tempo":72}');
  assert.deepEqual(extracted, { title: '只有标题', tempo: 72 });
  const error = expectScoreError(() => normalizeScore(extracted), 'NOTES_MISSING');
  assert.equal(error.details.reason, 'notes_not_found');
});

test('extractJsonObject: malformed note value throws INVALID_JSON with actionable feedback', () => {
  const bad = '{"title":"坏 JSON","notes":[{"pitch":"C4","start":}]}';
  const error = expectScoreError(() => extractJsonObject(bad), 'INVALID_JSON');
  assert.equal(error.details.reason, 'parse_failed');
  assert.match(error.message, /不是合法 JSON/);
  assert.match(error.message, /只输出一个完整合法的 JSON 对象/);
  assert.ok(Array.isArray(error.details.parseErrors));
  assert.ok(error.details.parseErrors.length >= 1);
});

test('extractJsonObject: a truncated root does not fall back to a nested note object', () => {
  // The inner note object is balanced and parseable, but the root is missing `]}`.
  const truncated = '{"notes": [{"pitch":"C4","start":0,"duration":1,"velocity":64}';
  const error = expectScoreError(() => extractJsonObject(truncated), 'INVALID_JSON');
  assert.equal(error.details.reason, 'parse_failed');
  assert.match(error.message, /不是合法 JSON/);
});

test('extractJsonObject: no braces at all throws INVALID_JSON "未找到 JSON 对象"', () => {
  for (const text of ['', '   \n\t ', '抱歉，我无法生成这段音乐。', '这里没有大括号也没有 JSON。']) {
    const error = expectScoreError(() => extractJsonObject(text), 'INVALID_JSON');
    assert.match(error.message, /未找到 JSON 对象|不是合法 JSON/);
    assert.equal(error.details.candidateCount ?? 0, 0);
  }
});

test('extractJsonObject: an unclosed opening brace is reported as not found', () => {
  const error = expectScoreError(() => extractJsonObject('{"notes": [{"pitch":"C4"'), 'INVALID_JSON');
  assert.equal(error.details.reason, 'not_found');
  assert.match(error.message, /未找到 JSON 对象/);
});

test('extractJsonObject: non-string input throws INVALID_JSON instead of coercing', () => {
  for (const value of [null, undefined, 123, { notes: [] }, ['{}']]) {
    const error = expectScoreError(() => extractJsonObject(value), 'INVALID_JSON');
    assert.equal(error.details.reason, 'not_text');
    assert.match(error.message, /未找到 JSON 对象/);
  }
});

test('extractJsonObject: never evaluates embedded code (no eval)', () => {
  globalThis.__pianoScorePwned = false;
  const codeInjection =
    '{"notes": (() => { globalThis.__pianoScorePwned = true; return [{pitch:"C4",start:0,duration:1,velocity:64}]; })()}';
  const error = expectScoreError(() => extractJsonObject(codeInjection), 'INVALID_JSON');
  assert.equal(error.details.reason, 'parse_failed');
  assert.equal(globalThis.__pianoScorePwned, false);
  delete globalThis.__pianoScorePwned;
});

/* ========================================================================== */
/* normalizeScore — happy path, ordering, note shape                          */
/* ========================================================================== */

test('normalizeScore: canonical score shape, sorting, derived values, exact keys', () => {
  // Unordered input, same-start notes out of MIDI order, extra fields on a note.
  const rawNotes = [
    note('E4', 1.5, 1.5, 62),
    { ...note('F4', 0, 1.5, 68), extra: 'ignored', name: 'F4' },
    note('A2', 0, 4, 42),
    note('D2', 0, 4, 46),
  ];
  const { score: out, warnings } = normalizeScore(makeScore({ notes: rawNotes }));

  assert.deepEqual(warnings, []);
  assert.deepEqual(Object.keys(out), [
    'title',
    'description',
    'tempo',
    'timeSignature',
    'key',
    'totalBeats',
    'endBeat',
    'actualSec',
    'noteCount',
    'notes',
  ]);
  assert.equal(out.title, '雨夜窗边');
  assert.equal(out.description, '细雨敲窗，旋律在低音区缓缓展开。');
  assert.equal(out.tempo, 72);
  assert.equal(out.timeSignature, '4/4');
  assert.equal(out.key, 'D minor');
  assert.equal(out.totalBeats, 8);
  assert.equal(out.endBeat, 4);
  assert.equal(out.noteCount, 4);
  assert.equal(out.actualSec, (4 * 60) / 72);
  assert.deepEqual(out.notes, [
    { pitch: 'D2', token: 'D2', midi: 38, start: 0, duration: 4, velocity: 46 },
    { pitch: 'A2', token: 'A2', midi: 45, start: 0, duration: 4, velocity: 42 },
    { pitch: 'F4', token: 'F4', midi: 65, start: 0, duration: 1.5, velocity: 68 },
    { pitch: 'E4', token: 'E4', midi: 64, start: 1.5, duration: 1.5, velocity: 62 },
  ]);
  for (const item of out.notes) {
    assert.deepEqual(Object.keys(item), ['pitch', 'token', 'midi', 'start', 'duration', 'velocity']);
    assert.equal(typeof item.pitch, 'string');
    assert.equal(typeof item.token, 'string');
    for (const key of ['midi', 'start', 'duration', 'velocity']) {
      assert.equal(typeof item[key], 'number');
      assert.ok(Number.isFinite(item[key]));
    }
  }
  assert.equal(out.actualSec, (out.endBeat * 60) / out.tempo);
});

test('normalizeScore: sorts by start ascending, then MIDI ascending', () => {
  const raw = cleanScore(
    [note('C4', 2, 1), note('D4', 0, 1), note('E4', 1, 1), note('F4', 0, 2)],
    { tempo: 60, totalBeats: 4 },
  );
  const { score: out, warnings } = normalizeScore(raw);
  assert.deepEqual(
    out.notes.map((item) => item.pitch),
    ['D4', 'F4', 'E4', 'C4'],
  );
  assert.deepEqual(warnings, []);
  assert.equal(out.endBeat, 3);
  assert.equal(out.actualSec, 3);
});

test('normalizeScore: canonicalizes sharp, flat, and "s" pitch spellings', () => {
  const raw = cleanScore(
    [
      note('C#4', 0, 1),
      note('Db4', 1, 1),
      note('Cs4', 2, 1),
      note('Bb3', 3, 1),
      note('F#4', 4, 1),
      note('Gb4', 5, 1),
    ],
    { tempo: 60, totalBeats: 6 },
  );
  const { score: out, warnings } = normalizeScore(raw);
  assert.equal(out.noteCount, 6);
  assert.deepEqual(
    out.notes.map((item) => item.pitch),
    ['C#4', 'C#4', 'C#4', 'A#3', 'F#4', 'F#4'],
  );
  assert.deepEqual(
    out.notes.map((item) => item.token),
    ['Cs4', 'Cs4', 'Cs4', 'As3', 'Fs4', 'Fs4'],
  );
  assert.deepEqual(
    out.notes.map((item) => item.midi),
    [61, 61, 61, 58, 66, 66],
  );
  assert.deepEqual(warnings, []);
});

test('normalizeScore: does not mutate (deep-frozen) raw input', () => {
  const raw = deepFreeze(
    cleanScore(
      [...notes4(), note('C#4', 2, 1, 70), note('C#4', 2.0005, 1, 80), note('H4', 0, 1, 64)],
      { tempo: 72, totalBeats: 8 },
    ),
  );
  const before = JSON.stringify(raw);
  const { score: out, warnings } = normalizeScore(raw);
  assert.equal(JSON.stringify(raw), before);
  assert.equal(out.noteCount, 5); // 5 raw notes + 1 dup + 1 invalid
  assert.equal(warnings.length, 2);
  assert.ok(warnings.some((item) => item.includes('已丢弃 1 个无效音符')));
  assert.ok(warnings.some((item) => item.includes('发现并去除了 1 个重复音符')));
});

/* ========================================================================== */
/* normalizeScore — metadata defaults, trimming, truncation                   */
/* ========================================================================== */

test('normalizeScore: missing metadata falls back to defaults with warnings', () => {
  const { score: out, warnings } = normalizeScore({ notes: notes4() });
  assert.equal(out.title, '未命名钢琴曲');
  assert.equal(out.description, '');
  assert.equal(out.key, '未指定');
  assert.equal(out.timeSignature, '4/4');
  assert.equal(out.tempo, 72);
  assert.equal(out.totalBeats, 4); // ceil(endBeat)
  assert.equal(out.endBeat, 4);
  assert.equal(out.actualSec, (4 * 60) / 72);
  assert.equal(warnings.length, 3);
  assert.ok(warnings.some((item) => item.includes('timeSignature 缺失')));
  assert.ok(warnings.some((item) => item.includes('tempo 缺失')));
  assert.ok(warnings.some((item) => item.includes('totalBeats 缺失')));
  assert.ok(warnings.some((item) => item.includes('向上取整为 4')));
});

test('normalizeScore: trims title/description/key and defaults empty strings silently', () => {
  const trimmed = normalizeScore(makeScore({ title: '  雨夜窗边  ', description: '  细雨敲窗  ', key: '  D minor  ' }));
  assert.equal(trimmed.score.title, '雨夜窗边');
  assert.equal(trimmed.score.description, '细雨敲窗');
  assert.equal(trimmed.score.key, 'D minor');
  assert.deepEqual(trimmed.warnings, []);

  const empty = normalizeScore(makeScore({ title: '   ', description: '   ', key: '   ' }));
  assert.equal(empty.score.title, '未命名钢琴曲');
  assert.equal(empty.score.description, '');
  assert.equal(empty.score.key, '未指定');
  assert.deepEqual(empty.warnings, []);
});

test('normalizeScore: truncates title to 40, description to 160, key to 40 characters', () => {
  const { score: out, warnings } = normalizeScore(
    makeScore({
      title: '题'.repeat(50),
      description: '描'.repeat(200),
      key: '调'.repeat(60),
    }),
  );
  assert.equal(out.title, '题'.repeat(40));
  assert.equal(Array.from(out.title).length, 40);
  assert.equal(out.description, '描'.repeat(160));
  assert.equal(Array.from(out.description).length, 160);
  assert.equal(out.key, '调'.repeat(40));
  assert.equal(Array.from(out.key).length, 40);
  assert.equal(warnings.length, 3);
  assert.ok(warnings.some((item) => item.startsWith('title 超过 40 个字符')));
  assert.ok(warnings.some((item) => item.startsWith('description 超过 160 个字符')));
  assert.ok(warnings.some((item) => item.startsWith('key 超过 40 个字符')));
});

test('normalizeScore: truncation counts code points, not UTF-16 units', () => {
  const { score: out, warnings } = normalizeScore(
    makeScore({ title: '🎹'.repeat(41), description: '🎵'.repeat(161) }),
  );
  assert.equal(out.title, '🎹'.repeat(40));
  assert.equal(out.description, '🎵'.repeat(160));
  assert.equal(warnings.length, 2);
});

test('normalizeScore: non-string title/description/key fall back with warnings', () => {
  const { score: out, warnings } = normalizeScore(
    makeScore({ title: 123, description: null, key: ['C major'] }),
  );
  assert.equal(out.title, '未命名钢琴曲');
  assert.equal(out.description, '');
  assert.equal(out.key, '未指定');
  assert.equal(warnings.length, 3);
  assert.ok(warnings.some((item) => item.includes('title 不是字符串')));
  assert.ok(warnings.some((item) => item.includes('description 不是字符串')));
  assert.ok(warnings.some((item) => item.includes('key 不是字符串')));
});

test('normalizeScore: accepts all four allowed time signatures (after trim)', () => {
  for (const signature of ['4/4', '3/4', '2/4', '6/8']) {
    const { score: out, warnings } = normalizeScore(makeScore({ timeSignature: signature }));
    assert.equal(out.timeSignature, signature);
    assert.deepEqual(warnings, []);
  }
  const trimmed = normalizeScore(makeScore({ timeSignature: ' 6/8 ' }));
  assert.equal(trimmed.score.timeSignature, '6/8');
  assert.deepEqual(trimmed.warnings, []);
});

test('normalizeScore: unsupported timeSignature falls back to 4/4 with a warning', () => {
  for (const bad of ['5/4', '4/3', 'common', 4, null]) {
    const { score: out, warnings } = normalizeScore(makeScore({ timeSignature: bad }));
    assert.equal(out.timeSignature, '4/4');
    assert.equal(warnings.length, 1);
    assert.ok(warnings[0].includes('timeSignature'));
    assert.ok(warnings[0].includes('已回退为 4/4'));
  }
});

test('normalizeScore: tempo clips to 40-160, rounds, and falls back to 72', () => {
  let result = normalizeScore(makeScore({ tempo: 72.6 }));
  assert.equal(result.score.tempo, 73);
  assert.deepEqual(result.warnings, []);

  result = normalizeScore(makeScore({ tempo: 40 }));
  assert.equal(result.score.tempo, 40);
  assert.deepEqual(result.warnings, []);

  result = normalizeScore(makeScore({ tempo: 160 }));
  assert.equal(result.score.tempo, 160);
  assert.deepEqual(result.warnings, []);

  result = normalizeScore(makeScore({ tempo: 39.9 }));
  assert.equal(result.score.tempo, 40);
  assert.equal(result.warnings.length, 1);
  assert.match(result.warnings[0], /tempo 39\.9 超出 40–160 BPM，已调整为 40/);

  result = normalizeScore(makeScore({ tempo: 200 }));
  assert.equal(result.score.tempo, 160);
  assert.equal(result.warnings.length, 1);
  assert.match(result.warnings[0], /tempo 200 超出 40–160 BPM，已调整为 160/);

  for (const [bad, expectedWarning] of [
    ['fast', /tempo "fast" 不是有效数字/],
    ['90', /tempo "90" 不是有效数字/], // metadata is strict: strings are not numbers
    [Number.NaN, /tempo NaN 不是有效数字/],
    [null, /tempo null 不是有效数字/],
  ]) {
    result = normalizeScore(makeScore({ tempo: bad }));
    assert.equal(result.score.tempo, 72);
    assert.equal(result.warnings.length, 1);
    assert.match(result.warnings[0], expectedWarning);
  }
});

test('normalizeScore: totalBeats rounds finite numbers and falls back to ceil(endBeat)', () => {
  let result = normalizeScore(makeScore({ totalBeats: 54.4 }));
  assert.equal(result.score.totalBeats, 54);
  assert.deepEqual(result.warnings, []);

  result = normalizeScore(makeScore({ totalBeats: 54.6 }));
  assert.equal(result.score.totalBeats, 55);
  assert.deepEqual(result.warnings, []);

  for (const [bad, warningPattern] of [
    [0, /totalBeats 0 不是有效的正数/],
    [-5, /totalBeats -5 不是有效的正数/],
    ['54', /totalBeats "54" 不是有效的正数/],
    [Number.NaN, /totalBeats NaN 不是有效的正数/],
  ]) {
    result = normalizeScore(makeScore({ totalBeats: bad }));
    assert.equal(result.score.totalBeats, 4); // ceil(endBeat = 4)
    assert.equal(result.warnings.length, 1);
    assert.match(result.warnings[0], warningPattern);
    assert.match(result.warnings[0], /向上取整为 4/);
  }
});

test('normalizeScore: totalBeats fallback rounds up a fractional endBeat', () => {
  const raw = cleanScore(validNotes(4, { start: 0, step: 0.5, duration: 1.2 }));
  const { score: out, warnings } = normalizeScore({ notes: raw.notes });
  assert.equal(out.endBeat, 2.7);
  assert.equal(out.totalBeats, 3);
  assert.equal(out.actualSec, (2.7 * 60) / 72);
  assert.ok(warnings.some((item) => item.includes('向上取整为 3')));
});

test('normalizeScore: endBeat and actualSec avoid floating-point noise', () => {
  const raw = cleanScore(
    [note('C4', 0.1, 0.2), note('D4', 0.1, 0.2), note('E4', 0.1, 0.2), note('F4', 0.1, 0.2)],
    { tempo: 60, totalBeats: 1 },
  );
  const { score: out, warnings } = normalizeScore(raw);
  // 0.1 + 0.2 === 0.30000000000000004 in IEEE-754; normalized endBeat is 0.3.
  assert.equal(out.endBeat, 0.3);
  assert.equal(out.actualSec, 0.3);
  assert.equal(out.notes[0].start, 0.1);
  assert.equal(out.notes[0].duration, 0.2);
  assert.deepEqual(warnings, []);
});

/* ========================================================================== */
/* normalizeScore — note parsing, filtering, clamping                         */
/* ========================================================================== */

test('normalizeScore: accepts numeric strings for start/duration/velocity', () => {
  const raw = cleanScore(
    [
      note('C4', '0', '1.5', '64'),
      { pitch: 'D4', start: ' 1.5 ', duration: '2', velocity: ' 80 ' },
      { pitch: 'E4', start: '3', duration: '0.5', velocity: '127' },
      { pitch: 'F4', start: '4', duration: '1', velocity: '1' },
    ],
    { tempo: 60, totalBeats: 8 },
  );
  const { score: out, warnings } = normalizeScore(raw);
  assert.deepEqual(warnings, []);
  assert.deepEqual(
    out.notes.map((item) => [item.start, item.duration, item.velocity]),
    [
      [0, 1.5, 64],
      [1.5, 2, 80],
      [3, 0.5, 127],
      [4, 1, 1],
    ],
  );
  for (const item of out.notes) {
    assert.equal(typeof item.start, 'number');
    assert.equal(typeof item.duration, 'number');
    assert.equal(typeof item.velocity, 'number');
  }
  assert.equal(out.endBeat, 5);
  assert.equal(out.actualSec, 5);
});

test('normalizeScore: drops notes with invalid pitch (unknown or out of range) and warns', () => {
  const raw = cleanScore(
    [
      ...validNotes(8),
      note('H4', 0, 1, 64),
      note('C9', 1, 1, 64), // above C8
    ],
    { tempo: 60, totalBeats: 5 },
  );
  const { score: out, warnings } = normalizeScore(raw);
  assert.equal(out.noteCount, 8);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /已丢弃 2 个无效音符/);
  assert.match(warnings[0], /pitch "H4" 无法识别/);
  assert.match(warnings[0], /pitch "C9" 无法识别/);
  assert.match(warnings[0], /A0–C8/);
  assert.ok(out.notes.every((item) => item.pitch !== 'H4' && item.pitch !== 'C9'));
});

test('normalizeScore: drops notes with non-numeric/empty/boolean fields and warns', () => {
  const raw = cleanScore(
    [
      ...validNotes(10),
      { pitch: 'C4', start: 'abc', duration: 1, velocity: 64 },
      { pitch: 'D4', start: 1, duration: 'NaN', velocity: 64 },
      { pitch: 'E4', start: 1, duration: 1, velocity: true },
      { pitch: 'F4', start: '   ', duration: 1, velocity: 64 },
    ],
    { tempo: 60, totalBeats: 6 },
  );
  // 10 valid / 14 raw = 28.6% invalid, inside the 30% tolerance.
  const { score: out, warnings } = normalizeScore(raw);
  assert.equal(out.noteCount, 10);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /已丢弃 4 个无效音符/);
  assert.match(warnings[0], /start "abc" 不是有效数字/);
  assert.match(warnings[0], /duration "NaN" 不是有效数字/);
  assert.match(warnings[0], /velocity true 不是有效数字/);
  assert.match(warnings[0], /start "   " 不是有效数字/);
});

test('normalizeScore: drops notes missing required fields with specific reasons', () => {
  const raw = cleanScore(
    [
      ...validNotes(10),
      { start: 0, duration: 1, velocity: 64 }, // no pitch
      { pitch: 'C4', duration: 1, velocity: 64 }, // no start
      { pitch: 'C4', start: 0, velocity: 64 }, // no duration
      { pitch: 'C4', start: 0, duration: 1 }, // no velocity
    ],
    { tempo: 60, totalBeats: 6 },
  );
  const { score: out, warnings } = normalizeScore(raw);
  assert.equal(out.noteCount, 10);
  assert.equal(warnings.length, 1);
  for (const expected of ['缺少 pitch', '缺少 start', '缺少 duration', '缺少 velocity']) {
    assert.ok(warnings[0].includes(expected), `warning should mention ${expected}`);
  }
});

test('normalizeScore: drops non-object notes (strings, arrays, null) and warns', () => {
  const raw = cleanScore([...validNotes(8), 'oops', [1, 2]], { tempo: 60, totalBeats: 5 });
  const { score: out, warnings } = normalizeScore(raw);
  assert.equal(out.noteCount, 8);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /第 9 个音符不是对象（实际为 "oops"）/);
  assert.match(warnings[0], /第 10 个音符不是对象（实际为 \[1,2\]）/);
});

test('normalizeScore: clamps negative/oversized start, duration, and velocity with warnings', () => {
  const raw = cleanScore(
    [
      note('C4', -3, 0.01, 0), // start -3 -> 0, duration 0.01 -> 0.125, velocity 0 -> 1
      note('D4', 2.34567, 20, 300), // start -> 2.3457, duration -> 16, velocity -> 127
      note('E4', 2500, 1.23456, 63.6), // start -> 2000, duration -> 1.2346, velocity -> 64
      note('F4', 1, 0.125, 1), // exact bounds, untouched
      note('G4', 1, 16, 127), // exact bounds, untouched
      note('A4', 1.5, 1, 127.4), // velocity -> 127
    ],
    { tempo: 72, totalBeats: 2100 },
  );
  // Large enough safety window that the clamped start=2000 note survives.
  const { score: out, warnings } = normalizeScore(raw, { maxDurationSec: 5000 });
  const byPitch = Object.fromEntries(out.notes.map((item) => [item.pitch, item]));

  assert.equal(out.noteCount, 6);
  assert.deepEqual(byPitch.C4, { pitch: 'C4', token: 'C4', midi: 60, start: 0, duration: 0.125, velocity: 1 });
  assert.equal(Object.is(byPitch.C4.start, 0), true);
  assert.deepEqual(byPitch.D4, { pitch: 'D4', token: 'D4', midi: 62, start: 2.3457, duration: 16, velocity: 127 });
  assert.deepEqual(byPitch.E4, { pitch: 'E4', token: 'E4', midi: 64, start: 2000, duration: 1.2346, velocity: 64 });
  assert.equal(byPitch.F4.duration, 0.125);
  assert.equal(byPitch.F4.velocity, 1);
  assert.equal(byPitch.G4.duration, 16);
  assert.equal(byPitch.G4.velocity, 127);
  assert.equal(byPitch.A4.velocity, 127);
  assert.equal(byPitch.A4.start, 1.5);
  assert.ok(byPitch.A4.midi === 69);

  assert.equal(warnings.length, 3);
  assert.match(warnings[0], /有 2 个音符的 start 超出 0–2000 拍，已裁剪到范围内/);
  assert.match(warnings[1], /有 2 个音符的 duration 超出 0\.125–16 拍，已裁剪到范围内/);
  assert.match(warnings[2], /有 3 个音符的 velocity 超出 1–127，已裁剪到范围内/);

  assert.equal(out.endBeat, 2001.2346);
  assert.equal(out.actualSec, (2001.2346 * 60) / 72);
});

/* ========================================================================== */
/* normalizeScore — de-duplication                                            */
/* ========================================================================== */

test('normalizeScore: removes exact duplicates (same pitch, start within 0.001) and warns', () => {
  const raw = cleanScore(
    [
      note('C4', 0, 1, 64),
      note('C4', 0.0005, 1, 90), // duplicate: same pitch, start diff 0.0005 < 0.001
      note('D4', 0.0002, 1, 60), // different pitch, also near start 0: kept
      note('E4', 1, 1, 64),
      note('F4', 2, 1, 64),
      note('G4', 3, 1, 64),
    ],
    { tempo: 60, totalBeats: 4 },
  );
  const { score: out, warnings } = normalizeScore(raw);
  assert.equal(out.noteCount, 5);
  assert.deepEqual(
    out.notes.map((item) => item.pitch),
    ['C4', 'D4', 'E4', 'F4', 'G4'],
  );
  // First in sorted order wins: C4 at 0 with velocity 64 (not the later 90).
  assert.deepEqual(out.notes[0], { pitch: 'C4', token: 'C4', midi: 60, start: 0, duration: 1, velocity: 64 });
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /发现并去除了 1 个重复音符/);
  assert.match(warnings[0], /0\.001/);
});

test('normalizeScore: same pitch at/after the 0.001 boundary is not de-duplicated', () => {
  const raw = cleanScore(
    [note('C4', 0, 1), note('C4', 0.0012, 1), note('E4', 1, 1), note('F4', 2, 1)],
    { tempo: 60, totalBeats: 4 },
  );
  const { score: out, warnings } = normalizeScore(raw);
  assert.equal(out.noteCount, 4);
  assert.equal(out.notes.filter((item) => item.pitch === 'C4').length, 2);
  assert.deepEqual(warnings, []);
});

test('normalizeScore: enharmonic spellings (C#4 vs Db4) count as the same pitch for de-duplication', () => {
  const raw = cleanScore(
    [note('C#4', 0, 1), note('Db4', 0, 1), note('D4', 1, 1), note('E4', 2, 1), note('F4', 3, 1)],
    { tempo: 60, totalBeats: 4 },
  );
  const { score: out, warnings } = normalizeScore(raw);
  assert.equal(out.noteCount, 4);
  assert.equal(out.notes[0].pitch, 'C#4');
  assert.equal(out.notes[0].midi, 61);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /去除了 1 个重复音符/);
});

/* ========================================================================== */
/* normalizeScore — note-count limits                                         */
/* ========================================================================== */

test('normalizeScore: TOO_FEW_NOTES when fewer than max(4, minNotes) usable notes', () => {
  const error = expectScoreError(
    () => normalizeScore(cleanScore(validNotes(3), { tempo: 60, totalBeats: 4 })),
    'TOO_FEW_NOTES',
  );
  assert.equal(error.details.validCount, 3);
  assert.equal(error.details.requiredMinNotes, 4);
  assert.equal(error.details.rawCount, 3);
  assert.equal(error.details.invalidCount, 0);
  assert.match(error.message, /音符数量为 3 个，少于要求的至少 4 个，请增加旋律与伴奏音符/);
});

test('normalizeScore: minNotes raises the required minimum; minNotes below 4 still requires 4', () => {
  const six = cleanScore(validNotes(6), { tempo: 60, totalBeats: 4 });

  const error = expectScoreError(() => normalizeScore(six, { minNotes: 8 }), 'TOO_FEW_NOTES');
  assert.equal(error.details.validCount, 6);
  assert.equal(error.details.requiredMinNotes, 8);
  assert.match(error.message, /音符数量为 6 个，少于要求的至少 8 个/);

  const low = expectScoreError(
    () => normalizeScore(cleanScore(validNotes(3), { tempo: 60, totalBeats: 4 }), { minNotes: 2 }),
    'TOO_FEW_NOTES',
  );
  assert.equal(low.details.requiredMinNotes, 4);
});

test('normalizeScore: TOO_FEW_NOTES message mentions dropped invalid and duplicate notes', () => {
  const raw = cleanScore(
    [
      ...validNotes(2), // C4@0, D4@0.5 (duration 0.5)
      note('C4', 0, 0.5), // duplicate of C4@0
      note('H4', 0, 1), // invalid pitch
    ],
    { tempo: 60, totalBeats: 4 },
  );
  const error = expectScoreError(() => normalizeScore(raw), 'TOO_FEW_NOTES');
  assert.equal(error.details.validCount, 2);
  assert.equal(error.details.duplicateCount, 1);
  assert.equal(error.details.invalidCount, 1);
  assert.equal(error.details.rawCount, 4);
  assert.match(error.message, /重复去重 1 个/);
  assert.match(error.message, /无效丢弃 1 个/);
  assert.match(error.message, /pitch "H4" 无法识别/);
});

test('normalizeScore: NO_VALID_NOTES when every note is unusable', () => {
  const raw = cleanScore(
    [
      note('H4', 0, 1),
      { pitch: 'C4', start: 'x', duration: 1, velocity: 64 },
      'oops',
    ],
    { tempo: 60, totalBeats: 4 },
  );
  const error = expectScoreError(() => normalizeScore(raw), 'NO_VALID_NOTES');
  assert.equal(error.details.rawCount, 3);
  assert.equal(error.details.invalidCount, 3);
  assert.equal(error.details.requiredMinNotes, 4);
  assert.equal(error.details.dropSamples.length, 3);
  assert.match(error.message, /所有 3 个音符都无法识别，没有有效音符/);
  assert.match(error.message, /pitch "H4" 无法识别/);
  assert.match(error.message, /A0–C8/);

  const single = expectScoreError(
    () => normalizeScore(cleanScore([note('H4', 0, 1)], { tempo: 60, totalBeats: 1 })),
    'NO_VALID_NOTES',
  );
  assert.equal(single.details.rawCount, 1);
});

test('normalizeScore: more than 30% invalid raw notes throws INVALID_NOTES', () => {
  const raw = cleanScore(
    [...validNotes(6), ...Array.from({ length: 4 }, (_, index) => note('H4', index, 1))],
    { tempo: 60, totalBeats: 8 },
  ); // 4 invalid / 10 raw = 40%
  const error = expectScoreError(() => normalizeScore(raw), 'INVALID_NOTES');
  assert.equal(error.details.rawCount, 10);
  assert.equal(error.details.invalidCount, 4);
  assert.equal(error.details.validCount, 6);
  assert.equal(error.details.threshold, 0.3);
  assert.equal(error.details.invalidRatio, 0.4);
  assert.match(error.message, /原始 10 个音符中有 4 个无效（约 40%），超过 30% 的容错范围/);
  assert.match(error.message, /pitch "H4" 无法识别/);
});

test('normalizeScore: exactly 30% invalid raw notes is accepted with a warning', () => {
  const raw = cleanScore(
    [...validNotes(7), ...Array.from({ length: 3 }, (_, index) => note('H4', index, 1))],
    { tempo: 60, totalBeats: 5 },
  ); // 3 invalid / 10 raw = 30%
  const { score: out, warnings } = normalizeScore(raw);
  assert.equal(out.noteCount, 7);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /已丢弃 3 个无效音符/);
});

test('normalizeScore: truncates modest overages to the earliest maxNotes notes', () => {
  const raw = cleanScore(validNotes(8, { start: 0, step: 1, duration: 1 }), { tempo: 60, totalBeats: 8 });
  const { score: out, warnings } = normalizeScore(raw, { maxNotes: 6 });
  assert.equal(out.noteCount, 6);
  assert.deepEqual(
    out.notes.map((item) => item.start),
    [0, 1, 2, 3, 4, 5],
  );
  assert.equal(out.endBeat, 6);
  assert.equal(out.actualSec, 6);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /音符数量为 8 个，超过上限 6 个，已保留最早的 6 个音符/);

  // Exactly maxNotes * 1.5 is still truncated, not rejected.
  const boundary = normalizeScore(cleanScore(validNotes(9, { start: 0, step: 1, duration: 1 }), { tempo: 60, totalBeats: 9 }), {
    maxNotes: 6,
  });
  assert.equal(boundary.score.noteCount, 6);
  assert.ok(boundary.warnings.some((item) => item.includes('已保留最早的 6 个音符')));
});

test('normalizeScore: TOO_MANY_NOTES when valid notes exceed maxNotes * 1.5', () => {
  const raw = cleanScore(validNotes(10, { start: 0, step: 1, duration: 1 }), { tempo: 60, totalBeats: 10 });
  const error = expectScoreError(() => normalizeScore(raw, { maxNotes: 6 }), 'TOO_MANY_NOTES');
  assert.equal(error.details.validCount, 10);
  assert.equal(error.details.maxNotes, 6);
  assert.equal(error.details.hardLimit, 9);
  assert.equal(error.details.rawCount, 10);
  assert.match(error.message, /音符数量为 10 个，超过上限 6 个且超出可自动精简的范围（最多 9 个）/);
  assert.match(error.message, /请精简到 6 个以内/);
});

test('normalizeScore: default maxNotes cap (260) truncates 390 notes and rejects 391', () => {
  const under = normalizeScore(cleanScore(repeatedNotes(390), { tempo: 72, totalBeats: 100 }));
  assert.equal(under.score.noteCount, 260);
  assert.equal(under.warnings.length, 1);
  assert.match(under.warnings[0], /音符数量为 390 个，超过上限 260 个，已保留最早的 260 个音符/);

  const over = expectScoreError(
    () => normalizeScore(cleanScore(repeatedNotes(391), { tempo: 72, totalBeats: 100 })),
    'TOO_MANY_NOTES',
  );
  assert.equal(over.details.validCount, 391);
  assert.equal(over.details.maxNotes, 260);
  assert.equal(over.details.hardLimit, 390);
  assert.match(over.message, /超过上限 260 个/);
});

/* ========================================================================== */
/* normalizeScore — duration safety                                           */
/* ========================================================================== */

test('normalizeScore: duration safety drops late notes and clamps overlong durations', () => {
  const raw = cleanScore(
    [
      note('C4', 0, 2),
      note('D4', 1, 2),
      note('E4', 2, 2),
      note('F4', 3, 2), // ends exactly at maxBeats: kept untouched
      note('G4', 4, 3), // clamped to 1
      note('A4', 4.5, 2), // clamped to 0.5
      note('B4', 5, 1), // start == maxBeats: dropped
      note('C5', 6, 1), // start > maxBeats: dropped
    ],
    { tempo: 60, totalBeats: 10 },
  );
  // tempo 60, maxDurationSec 5 -> maxBeats = 5.
  const { score: out, warnings } = normalizeScore(raw, { maxDurationSec: 5 });
  assert.equal(out.noteCount, 6);
  assert.deepEqual(
    out.notes.map((item) => item.pitch),
    ['C4', 'D4', 'E4', 'F4', 'G4', 'A4'],
  );
  assert.deepEqual(
    out.notes.map((item) => item.duration),
    [2, 2, 2, 2, 1, 0.5],
  );
  assert.equal(out.endBeat, 5);
  assert.equal(out.actualSec, 5);
  assert.equal(out.totalBeats, 10); // declared value is preserved; endBeat/actualSec describe the real end
  assert.equal(warnings.length, 2);
  assert.match(warnings[0], /有 2 个音符的起始拍超过时长上限（5 秒 × 60 BPM ≈ 5 拍），已丢弃/);
  assert.match(warnings[1], /有 2 个音符的时长超出曲尾剩余时长，已截断到时长上限/);
});

test('normalizeScore: duration clamp never goes below 0.125 beats (end may exceed maxBeats slightly)', () => {
  const raw = cleanScore(validNotes(4, { start: 4.95, step: 0, duration: 1 }), { tempo: 60, totalBeats: 10 });
  // maxBeats = 5; remaining = 0.05 -> clamped to the 0.125 minimum.
  const { score: out, warnings } = normalizeScore(raw, { maxDurationSec: 5 });
  assert.equal(out.noteCount, 4);
  assert.ok(out.notes.every((item) => item.duration === 0.125));
  assert.equal(out.endBeat, 5.075);
  assert.equal(out.actualSec, 5.075);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /有 4 个音符的时长超出曲尾剩余时长/);
});

test('normalizeScore: duration safety respects tempo when computing maxBeats', () => {
  const raw = cleanScore(
    [
      note('C4', 0, 2),
      note('D4', 5, 2),
      note('E4', 10, 2),
      note('F4', 19, 5), // remaining 1 -> clamped to 1
      note('G4', 20, 1), // start == maxBeats -> dropped
      note('A4', 21, 1), // dropped
    ],
    { tempo: 120, totalBeats: 24 },
  );
  // tempo 120, maxDurationSec 10 -> maxBeats = 20.
  const { score: out, warnings } = normalizeScore(raw, { maxDurationSec: 10 });
  assert.equal(out.noteCount, 4);
  assert.deepEqual(
    out.notes.map((item) => [item.pitch, item.duration]),
    [
      ['C4', 2],
      ['D4', 2],
      ['E4', 2],
      ['F4', 1],
    ],
  );
  assert.equal(out.endBeat, 20);
  assert.equal(out.actualSec, 10);
  assert.equal(warnings.length, 2);
  assert.ok(warnings.some((item) => item.includes('2 个音符的起始拍超过时长上限（10 秒 × 120 BPM ≈ 20 拍）')));
  assert.ok(warnings.some((item) => item.includes('1 个音符的时长超出曲尾剩余时长')));
});

test('normalizeScore: default maxDurationSec (180) drops notes starting at/after 180s', () => {
  const raw = cleanScore(
    [note('C4', 0, 1), note('D4', 100, 1), note('E4', 200, 1), note('F4', 215, 5), note('G4', 216, 1)],
    { tempo: 72, totalBeats: 216 },
  );
  // tempo 72 -> 180s == 216 beats. G4 starts exactly at 216 (dropped); F4 clamped to 1.
  const { score: out, warnings } = normalizeScore(raw);
  assert.equal(out.noteCount, 4);
  assert.deepEqual(
    out.notes.map((item) => item.pitch),
    ['C4', 'D4', 'E4', 'F4'],
  );
  assert.equal(out.notes[3].duration, 1);
  assert.equal(out.endBeat, 216);
  assert.equal(out.actualSec, 180);
  assert.equal(warnings.length, 2);
  assert.ok(warnings.some((item) => item.includes('1 个音符的起始拍超过时长上限（180 秒 × 72 BPM ≈ 216 拍）')));
  assert.ok(warnings.some((item) => item.includes('1 个音符的时长超出曲尾剩余时长')));
});

test('normalizeScore: TOO_LONG when every note falls beyond the duration safety limit', () => {
  const raw = cleanScore(
    [note('C4', 5, 1), note('D4', 6, 1), note('E4', 7, 1), note('F4', 8, 1)],
    { tempo: 60, totalBeats: 10 },
  );
  const error = expectScoreError(() => normalizeScore(raw, { maxDurationSec: 5 }), 'TOO_LONG');
  assert.equal(error.details.maxDurationSec, 5);
  assert.equal(error.details.maxBeats, 5);
  assert.equal(error.details.tempo, 60);
  assert.equal(error.details.noteCount, 4);
  assert.match(error.message, /所有 4 个音符的起始拍都超过了时长上限/);
  assert.match(error.message, /5 秒 × 60 BPM ≈ 5 拍/);
  assert.match(error.message, /请降低 totalBeats 或减少音符/);
});

/* ========================================================================== */
/* normalizeScore — polyphony                                                 */
/* ========================================================================== */

test('normalizeScore: >12 simultaneous notes warns but succeeds (13)', () => {
  const raw = cleanScore(validNotes(13, { start: 0, step: 0, duration: 1 }), { tempo: 60, totalBeats: 1 });
  const { score: out, warnings } = normalizeScore(raw);
  assert.equal(out.noteCount, 13);
  assert.equal(out.endBeat, 1);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /最大同时发声数为 13 个，超过建议上限 12 个/);
});

test('normalizeScore: exactly 12 simultaneous notes is fine; touching intervals do not overlap', () => {
  const first = validNotes(12, { start: 0, step: 0, duration: 1 });
  const second = validNotes(12, { start: 1, step: 0, duration: 1 });
  const raw = cleanScore([...first, ...second], { tempo: 60, totalBeats: 2 });
  const { score: out, warnings } = normalizeScore(raw);
  assert.equal(out.noteCount, 24);
  assert.equal(out.endBeat, 2);
  assert.deepEqual(warnings, []); // ends at beat 1 are processed before starts at beat 1
});

test('normalizeScore: polyphony uses overlapping intervals, not just identical starts', () => {
  const sustained = validNotes(12, { start: 0, step: 0, duration: 2 });
  const extra = note('C4', 1, 1, 64); // joins while all 12 sustained notes still sound
  const raw = cleanScore([...sustained, extra], { tempo: 60, totalBeats: 3 });
  const { score: out, warnings } = normalizeScore(raw);
  assert.equal(out.noteCount, 13);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /最大同时发声数为 13 个，超过建议上限 12 个/);
});

test('normalizeScore: 24 simultaneous notes warns but succeeds', () => {
  const raw = cleanScore(validNotes(24, { start: 0, step: 0, duration: 1 }), { tempo: 60, totalBeats: 1 });
  const { score: out, warnings } = normalizeScore(raw);
  assert.equal(out.noteCount, 24);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /最大同时发声数为 24 个，超过建议上限 12 个/);
});

test('normalizeScore: TOO_DENSE when more than 24 notes sound at once', () => {
  const raw = cleanScore(validNotes(25, { start: 0, step: 0, duration: 1 }), { tempo: 60, totalBeats: 1 });
  const error = expectScoreError(() => normalizeScore(raw), 'TOO_DENSE');
  assert.equal(error.details.maxSimultaneous, 25);
  assert.equal(error.details.warnAt, 12);
  assert.equal(error.details.limit, 24);
  assert.match(error.message, /同时发声的音符最多达到 25 个，超过上限 24 个/);
  assert.match(error.message, /精简和弦与伴奏声部/);
});

/* ========================================================================== */
/* normalizeScore — root / notes structure errors                             */
/* ========================================================================== */

test('normalizeScore: root must be a plain object (NOTES_MISSING)', () => {
  for (const bad of [null, undefined, 'text', 42, true, [], [makeScore()]]) {
    const error = expectScoreError(() => normalizeScore(bad), 'NOTES_MISSING');
    assert.equal(error.details.reason, 'root_not_object');
    assert.match(error.message, /顶层必须是一个 JSON 对象/);
    assert.match(error.message, /不要输出数组或纯文本/);
  }
});

test('normalizeScore: missing or non-array notes throws NOTES_MISSING with a precise reason', () => {
  const missing = expectScoreError(() => normalizeScore({ title: '只有标题' }), 'NOTES_MISSING');
  assert.equal(missing.details.reason, 'notes_not_found');
  assert.match(missing.message, /缺少 "notes" 字段/);

  for (const badNotes of [null, 'abc', {}, 123, true]) {
    const error = expectScoreError(() => normalizeScore({ notes: badNotes }), 'NOTES_MISSING');
    assert.equal(error.details.reason, 'notes_not_array');
    assert.match(error.message, /"notes" 必须是数组/);
    assert.match(error.message, /每个元素形如/);
  }
});

test('normalizeScore: empty notes array throws NOTES_MISSING and reports the required minimum', () => {
  const error = expectScoreError(() => normalizeScore({ notes: [] }), 'NOTES_MISSING');
  assert.equal(error.details.reason, 'notes_empty');
  assert.equal(error.details.requiredMinNotes, 4);
  assert.match(error.message, /"notes" 数组为空，至少需要 4 个音符/);

  const withMin = expectScoreError(() => normalizeScore({ notes: [] }, { minNotes: 12 }), 'NOTES_MISSING');
  assert.equal(withMin.details.requiredMinNotes, 12);
  assert.match(withMin.message, /至少需要 12 个音符/);
});

/* ========================================================================== */
/* checkLength                                                                */
/* ========================================================================== */

test('checkLength: exact match and shape of the result', () => {
  const result = checkLength(fakeScore(45), 45);
  assert.deepEqual(Object.keys(result), [
    'ok',
    'actualSec',
    'targetSec',
    'deviationSec',
    'toleranceSec',
    'withinSoft',
  ]);
  assert.equal(result.ok, true);
  assert.equal(result.actualSec, 45);
  assert.equal(result.targetSec, 45);
  assert.equal(result.deviationSec, 0);
  assert.ok(Math.abs(result.toleranceSec - 5.4) < 1e-9); // max(5, 45 * 0.12)
  assert.equal(result.withinSoft, true);
});

test('checkLength: ok within tolerance, not ok beyond it, soft band is 2.5x', () => {
  // target 45 -> tolerance ~5.4, soft limit ~13.5
  let result = checkLength(fakeScore(50), 45); // deviation +5
  assert.equal(result.ok, true);
  assert.equal(result.deviationSec, 5);
  assert.equal(result.withinSoft, true);

  result = checkLength(fakeScore(50.5), 45); // deviation +5.5
  assert.equal(result.ok, false);
  assert.equal(result.withinSoft, true);

  result = checkLength(fakeScore(58), 45); // deviation +13
  assert.equal(result.ok, false);
  assert.equal(result.withinSoft, true);

  result = checkLength(fakeScore(60), 45); // deviation +15 > 13.5
  assert.equal(result.ok, false);
  assert.equal(result.withinSoft, false);

  result = checkLength(fakeScore(40), 45); // negative deviation -5
  assert.equal(result.ok, true);
  assert.equal(result.deviationSec, -5);
  assert.equal(result.withinSoft, true);
});

test('checkLength: tolerance floor of 5s applies for short targets (30s)', () => {
  const base = checkLength(fakeScore(30), 30);
  assert.equal(base.toleranceSec, 5); // max(5, 30 * 0.12 = 3.6)
  assert.equal(base.ok, true);
  assert.equal(base.withinSoft, true);

  let result = checkLength(fakeScore(35), 30); // deviation +5 == tolerance
  assert.equal(result.ok, true);
  assert.equal(result.withinSoft, true);

  result = checkLength(fakeScore(36), 30); // deviation +6 > 5
  assert.equal(result.ok, false);
  assert.equal(result.withinSoft, true); // 6 <= 12.5

  result = checkLength(fakeScore(42.5), 30); // deviation +12.5 == soft limit
  assert.equal(result.ok, false);
  assert.equal(result.withinSoft, true);

  result = checkLength(fakeScore(42.6), 30); // deviation +12.6 > 12.5
  assert.equal(result.ok, false);
  assert.equal(result.withinSoft, false);

  result = checkLength(fakeScore(17.4), 30); // deviation -12.6
  assert.equal(result.ok, false);
  assert.equal(result.withinSoft, false);
});

test('checkLength: explicit toleranceSec overrides the default', () => {
  let result = checkLength(fakeScore(50), 45, { toleranceSec: 2 });
  assert.equal(result.toleranceSec, 2);
  assert.equal(result.ok, false); // 5 > 2
  assert.equal(result.withinSoft, true); // 5 <= 5

  result = checkLength(fakeScore(50), 45, { toleranceSec: 1 });
  assert.equal(result.ok, false);
  assert.equal(result.withinSoft, false); // 5 > 2.5

  result = checkLength(fakeScore(50), 45, { toleranceSec: 6 });
  assert.equal(result.toleranceSec, 6);
  assert.equal(result.ok, true);

  result = checkLength(fakeScore(45), 45, { toleranceSec: 0 });
  assert.equal(result.toleranceSec, 0);
  assert.equal(result.ok, true);
  assert.equal(result.withinSoft, true);

  result = checkLength(fakeScore(45.1), 45, { toleranceSec: 0 });
  assert.equal(result.ok, false);
  assert.equal(result.withinSoft, false);
});

test('checkLength: invalid score or target throws INVALID_INPUT', () => {
  for (const [score, target] of [
    [null, 45],
    [{}, 45],
    [fakeScore(Number.NaN), 45],
    [fakeScore(45), 0],
    [fakeScore(45), -10],
    [fakeScore(45), Number.NaN],
    [fakeScore(45), '45'],
  ]) {
    const error = expectScoreError(() => checkLength(score, target), 'INVALID_INPUT');
    assert.match(error.message, /checkLength 需要已规范化的乐谱/);
  }
});

/* ========================================================================== */
/* describeScore                                                              */
/* ========================================================================== */

test('describeScore: produces the documented Chinese summary', () => {
  assert.equal(
    describeScore({ actualSec: 45.2, noteCount: 156, tempo: 72, key: 'D minor' }),
    '约 45.2 秒 · 156 个音符 · 72 BPM · D minor',
  );
  assert.equal(
    describeScore({ actualSec: 45.24, noteCount: 2, tempo: 60, key: '  C major  ' }),
    '约 45.2 秒 · 2 个音符 · 60 BPM · C major',
  );
});

test('describeScore: falls back gracefully for partial or missing fields', () => {
  assert.equal(describeScore(null), '未知乐谱');
  assert.equal(describeScore(undefined), '未知乐谱');
  assert.equal(
    describeScore({ actualSec: 10, notes: [{}, {}, {}] }),
    '约 10.0 秒 · 3 个音符 · 72 BPM · 未指定',
  );
  assert.equal(describeScore({}), '约 0.0 秒 · 0 个音符 · 72 BPM · 未指定');
});

/* ========================================================================== */
/* End-to-end: extract → normalize → checkLength → describeScore              */
/* ========================================================================== */

test('integration: a 45-second score survives the full pipeline', () => {
  // 54 quarter-note beats at 72 BPM = 45 seconds; 54 notes satisfies the
  // countGuidance(45, 260).minNotes = 54 requirement the Host passes in.
  const raw = cleanScore(validNotes(54, { start: 0, step: 1, duration: 1, midiStart: 48 }), {
    tempo: 72,
    totalBeats: 54,
    key: 'D minor',
  });
  const modelReply = `好的，下面是完整的 45 秒乐谱：\n\`\`\`json\n${JSON.stringify(raw)}\n\`\`\`\n`;

  const extracted = extractJsonObject(modelReply);
  const { score: out, warnings } = normalizeScore(extracted, { maxNotes: 260, minNotes: 54, maxDurationSec: 180 });
  assert.deepEqual(warnings, []);
  assert.equal(out.endBeat, 54);
  assert.equal(out.actualSec, 45);
  assert.equal(out.noteCount, 54);

  const length = checkLength(out, 45);
  assert.equal(length.ok, true);
  assert.equal(length.actualSec, 45);
  assert.equal(length.targetSec, 45);
  assert.equal(length.deviationSec, 0);
  assert.equal(length.withinSoft, true);
  assert.ok(Math.abs(length.toleranceSec - 5.4) < 1e-9);
  assert.equal(describeScore(out), '约 45.0 秒 · 54 个音符 · 72 BPM · D minor');
});

test('integration: retry feedback from a rejected score names counts and target', () => {
  // 20 seconds of music at 72 BPM = 24 beats, targeting 45 seconds.
  // (minNotes is left at its default: this test focuses on the length check.)
  const raw = cleanScore(
    [note('D2', 0, 4, 46), note('A2', 8, 4, 42), note('F4', 16, 4, 68), note('E4', 20, 4, 62)],
    { tempo: 72, totalBeats: 24, key: 'D minor' },
  );
  const { score: out } = normalizeScore(raw, { maxNotes: 260, maxDurationSec: 180 });
  assert.equal(out.actualSec, 20);
  const length = checkLength(out, 45);
  assert.equal(length.ok, false);
  assert.equal(length.withinSoft, false);
  assert.equal(length.deviationSec, -25);
  assert.equal(describeScore(out), '约 20.0 秒 · 4 个音符 · 72 BPM · D minor');

  // The Host can build feedback from these values; make sure they stay precise.
  const feedback = `${describeScore(out)}，与目标 45 秒偏差约 ${Math.abs(length.deviationSec).toFixed(1)} 秒`;
  assert.match(feedback, /约 20\.0 秒 · 4 个音符 · 72 BPM · D minor/);
  assert.match(feedback, /偏差约 25\.0 秒/);
});
