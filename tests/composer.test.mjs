/**
 * Composer v2 tests: plan → score pipeline, auto style selection, refine
 * (no plan), validation retries, plan degradation, truncation, 300s / 900-note
 * pieces, usage accumulation, error mapping and pre-cancellation.
 *
 * Run directly (no test runner needed):
 *   node tests/composer.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { composeScore, ComposerError } from '../lib/composer.js';
import {
  DEFAULT_DURATION_SEC,
  DURATION_OPTIONS,
  MAX_DURATION_SEC,
  MIN_DURATION_SEC,
  buildPlanPrompts,
  buildScorePrompts,
  countGuidance,
  extractPlanJson,
} from '../lib/prompt.js';

/* -------------------------------------------------------------------------- */
/* Fixtures                                                                   */
/* -------------------------------------------------------------------------- */

/** A structurally valid plan; override fields per test. */
function goodPlan(overrides = {}) {
  return {
    style: 'cinematic',
    title: '雨夜窗边',
    description: '细雨敲窗，旋律在低音区缓缓展开。',
    tempo: 60,
    timeSignature: '4/4',
    key: 'D minor',
    totalBeats: 30,
    form: [
      { name: '引子', start: 0, duration: 4, energy: '低', focus: '低音八度与动机' },
      { name: '主题呈示', start: 4, duration: 10, energy: '中', focus: '呈示可哼唱主题' },
      { name: '发展', start: 14, duration: 8, energy: '中高', focus: '动机模进与加厚' },
      { name: '高潮', start: 22, duration: 5, energy: '高', focus: '高音长音与八度' },
      { name: '尾声', start: 27, duration: 3, energy: '低', focus: '主题动机回归' },
    ],
    motif: [
      { pitch: 'D4', start: 0, duration: 1, velocity: 68 },
      { pitch: 'F4', start: 1, duration: 1, velocity: 72 },
      { pitch: 'A4', start: 2, duration: 1, velocity: 76 },
      { pitch: 'G4', start: 3, duration: 1, velocity: 70 },
    ],
    theme: 'D–F–A–G 拱形动机：呈示单音，发展移高八度，高潮以 A5 长音再现。',
    harmony: [
      { start: 0, duration: 15, progression: 'i – VI – III – VII' },
      { start: 15, duration: 15, progression: 'i – iv – V – i' },
    ],
    climax: '第 22 拍起高音 A5 长音，右手八度旋律。',
    ending: '回到低音区主题动机，落在主和弦并留余音。',
    ...overrides,
  };
}

/** A playable score whose last note ends exactly at `durationSec`. */
function makeScore({ durationSec = 30, tempo = 60, noteCount = 45, title = '雨夜测试曲' } = {}) {
  const totalBeats = Math.round((durationSec * tempo) / 60);
  const span = Math.max(0, totalBeats - 1);
  const pitches = ['D2', 'A2', 'D4', 'F4', 'A4', 'C5', 'E4', 'G4'];
  const notes = [];
  for (let i = 0; i < noteCount; i += 1) {
    const start = noteCount <= 1 ? 0 : Math.round((i / (noteCount - 1)) * span * 4) / 4;
    notes.push({
      pitch: pitches[i % pitches.length],
      start,
      duration: i === noteCount - 1 ? 1 : 0.5,
      velocity: 40 + (i % 60),
    });
  }
  return {
    title,
    description: '用于验证作曲管线的测试乐谱。',
    tempo,
    timeSignature: '4/4',
    key: 'D minor',
    totalBeats,
    notes,
  };
}

function classify(options) {
  const system = String(options.system ?? '');
  if (system.includes('主题规划师')) return 'plan';
  if (system.includes('连续修改任务')) return 'refine';
  return 'score';
}

/**
 * Scripted mock llm.stream. `responder({ call, index, kind, calls })` returns:
 *   { json } | { text } | { finish } | { usage } | { throw: {code,message,status} }
 * `call.kind` is 'plan' | 'score' | 'refine', `call.user` is the user text.
 */
function makeLlm(responder) {
  const calls = [];
  const llm = {
    async *stream(options) {
      const index = calls.length;
      const kind = classify(options);
      const call = {
        index,
        kind,
        options,
        system: String(options.system ?? ''),
        user: options.messages?.[0]?.content?.[0]?.text ?? '',
      };
      calls.push(call);
      const reply = await responder({ call, index, kind, calls });
      if (reply.throw !== undefined && reply.throw !== null) {
        const error = new Error(reply.throw.message ?? 'mock failure');
        Object.assign(error, reply.throw);
        throw error;
      }
      const text = typeof reply.text === 'string' ? reply.text : JSON.stringify(reply.json);
      const chunkSize = reply.chunkSize ?? 173;
      for (let at = 0; at < text.length; at += chunkSize) {
        yield { type: 'text-delta', index: 0, text: text.slice(at, at + chunkSize) };
      }
      if (reply.usage !== undefined) yield { type: 'usage', usage: reply.usage };
      yield { type: 'finish', reason: reply.finish ?? { kind: 'stop' } };
    },
  };
  return { llm, calls };
}

function optionsFor(llm, overrides = {}) {
  return {
    llm,
    provider: 'deepseek-account',
    model: 'deepseek-flash',
    prompt: '雨夜窗边，一个人静静听雨',
    style: 'auto',
    durationSec: 30,
    maxNotes: 900,
    maxTokens: 65536,
    planMaxTokens: 8192,
    temperature: 0.85,
    timeoutMs: 20000,
    maxAttempts: 2,
    planAttempts: 2,
    maxDurationSec: 300,
    base: null,
    ...overrides,
  };
}

const USAGE_KEYS = [
  'inputTokens',
  'outputTokens',
  'totalTokens',
  'reasoningTokens',
  'cacheReadTokens',
  'cacheWriteTokens',
  'calls',
];

/* -------------------------------------------------------------------------- */
/* Prompt / guidance unit checks                                              */
/* -------------------------------------------------------------------------- */

test('prompt: duration exports, countGuidance, plan/score/refine prompts', () => {
  assert.deepEqual([...DURATION_OPTIONS], [30, 45, 60, 90, 120, 180, 240, 300]);
  assert.equal(DEFAULT_DURATION_SEC, 45);
  assert.equal(MIN_DURATION_SEC, 15);
  assert.equal(MAX_DURATION_SEC, 300);

  assert.deepEqual(countGuidance(300, 900), { minNotes: 330, idealMin: 600, idealMax: 900, maxNotes: 900 });
  assert.deepEqual(countGuidance(45, 900), { minNotes: 50, idealMin: 90, idealMax: 144, maxNotes: 900 });
  assert.deepEqual(countGuidance(30, 900), { minNotes: 36, idealMin: 60, idealMax: 96, maxNotes: 900 });
  assert.deepEqual(countGuidance(300, 600), { minNotes: 330, idealMin: 600, idealMax: 600, maxNotes: 600 });

  // Plan prompt: style-specific guidance, plan schema, only-JSON rule.
  const planPrompts = buildPlanPrompts({ prompt: '雨夜爵士', style: 'jazz', durationSec: 60, maxNotes: 900 });
  assert.match(planPrompts.system, /主题规划师/);
  assert.match(planPrompts.system, /"motif"/);
  assert.match(planPrompts.system, /"form"/);
  assert.match(planPrompts.system, /"style"/);
  assert.match(planPrompts.system, /4–12/);
  assert.match(planPrompts.system, /只输出一个 JSON 对象/);
  assert.match(planPrompts.system, /爵士夜色/);
  assert.match(planPrompts.system, /walking bass/);
  assert.match(planPrompts.system, /快节奏|十六分/);
  assert.match(planPrompts.user, /<user_prompt>[\s\S]*雨夜爵士[\s\S]*<\/user_prompt>/);
  assert.match(planPrompts.user, /目标时长：约 60 秒/);
  assert.match(planPrompts.user, /不得少于 66 个/);

  // Auto style plan prompt lists concrete styles and forbids "auto".
  const autoPlan = buildPlanPrompts({ prompt: '随便', style: 'auto', durationSec: 30, maxNotes: 900 });
  assert.match(autoPlan.system, /自动风格/);
  assert.match(autoPlan.system, /cinematic/);
  assert.match(autoPlan.system, /不得写 "auto"/);

  // Score prompt: schema, style guidance, melody rules, plan blueprint, feedback.
  const plan = goodPlan();
  const scorePrompts = buildScorePrompts({
    prompt: '雨夜窗边',
    style: 'auto',
    durationSec: 30,
    maxNotes: 900,
    plan,
    feedback: '上一次输出未通过校验：实际时长偏差过大。',
  });
  assert.match(scorePrompts.system, /唯一输出格式/);
  assert.match(scorePrompts.system, /"notes"/);
  assert.match(scorePrompts.system, /A0–C8/);
  assert.match(scorePrompts.system, /同时发声 ≤ 8/);
  assert.match(scorePrompts.system, /高音/);
  assert.match(scorePrompts.system, /十六分/);
  assert.match(scorePrompts.system, /电影叙事/);
  assert.match(scorePrompts.system, /空五度/);
  assert.match(scorePrompts.user, /必须遵循/);
  assert.match(scorePrompts.user, /雨夜窗边/);
  assert.match(scorePrompts.user, /"motif"/);
  assert.match(scorePrompts.user, /目标拍数：约 30 拍/);
  assert.match(scorePrompts.user, /上一次输出未通过校验：实际时长偏差过大/);

  // Refine prompt: complete modified piece, base title / original prompt / notes.
  const base = {
    id: '20260101-000000-abcdef',
    title: '原曲标题',
    prompt: '原始提示词',
    rootPrompt: '最初的提示词',
    style: { id: 'cinematic' },
    plan,
    notation: makeScore({ durationSec: 30, tempo: 60, noteCount: 45 }),
    durationSec: 30,
  };
  const refinePrompts = buildScorePrompts({
    prompt: '把结尾改得更安静',
    style: 'auto',
    durationSec: 30,
    maxNotes: 900,
    plan,
    base,
  });
  assert.match(refinePrompts.system, /修改任务/);
  assert.match(refinePrompts.system, /完整/);
  assert.match(refinePrompts.system, /不是 diff/);
  assert.match(refinePrompts.user, /最初的提示词/);
  assert.match(refinePrompts.user, /把结尾改得更安静/);
  assert.match(refinePrompts.user, /上一版作品标题：原曲标题/);
  assert.match(refinePrompts.user, /"pitch":"D2"/);
  assert.match(refinePrompts.user, /"tempo":60/);
  assert.match(refinePrompts.user, /保留未被要求改变的部分/);

  // extractPlanJson tolerates prose, fences and trailing commas.
  const fenced = '好的，这是 plan：\n```json\n{"style":"jazz","title":"夜","motif":[],"form":[],}\n```\n请查收。';
  assert.equal(extractPlanJson(fenced).style, 'jazz');
  assert.throws(() => extractPlanJson('不是 JSON'), /plan JSON|合法 JSON/);
});

/* -------------------------------------------------------------------------- */
/* New piece: plan → score                                                    */
/* -------------------------------------------------------------------------- */

test('new piece: plan then score; style/plan/usage/stages/onStage applied', async () => {
  const { llm, calls } = makeLlm(({ kind }) => {
    if (kind === 'plan') {
      return {
        json: goodPlan(),
        usage: {
          inputTokens: 200,
          outputTokens: 100,
          totalTokens: 300,
          reasoningTokens: 12,
          cacheReadTokens: 30,
          cacheWriteTokens: 5,
        },
      };
    }
    return { json: makeScore({ durationSec: 30, tempo: 60, noteCount: 45 }), usage: { inputTokens: 500, outputTokens: 400 } };
  });
  const stages = [];
  const result = await composeScore(
    optionsFor(llm, {
      onStage: (stage) => {
        stages.push(stage);
        throw new Error('onStage callback failure must be ignored');
      },
    }),
  );

  assert.deepEqual(calls.map((call) => call.kind), ['plan', 'score']);
  assert.equal(calls[0].options.maxTokens, 8192);
  assert.equal(calls[1].options.maxTokens, 65536);
  assert.equal(calls[0].options.temperature, 0.85);
  assert.equal(calls[0].options.provider, 'deepseek-account');
  assert.equal(calls[0].options.model, 'deepseek-flash');
  assert.equal(calls[0].options.messages[0].role, 'user');
  assert.ok(calls[1].options.signal instanceof AbortSignal);

  // Plan became the blueprint and was injected into the score prompt.
  assert.equal(result.plan.style, 'cinematic');
  assert.equal(result.plan.motif.length, 4);
  assert.equal(result.plan.form.length, 5);
  assert.match(result.userPrompt, /必须遵循/);
  assert.match(result.userPrompt, /"motif"/);
  assert.equal(result.style.id, 'cinematic');
  assert.equal(result.planningUsed, true);
  assert.equal(result.refined, false);
  assert.equal(result.planAttempts, 1);
  assert.equal(result.attempts, 1);
  assert.equal(result.score.noteCount, 45);
  assert.equal(result.score.actualSec, 30);
  assert.equal(result.score.title, '雨夜测试曲');
  assert.match(result.rawOutput, /"title":"雨夜测试曲"/);
  assert.match(result.systemPrompt, /唯一输出格式/);
  assert.deepEqual(stages, ['planning', 'composing']);
  assert.deepEqual(result.warnings, []);

  // Usage accumulated across plan + score; missing totalTokens defaults to input+output.
  assert.deepEqual(Object.keys(result.usage).sort(), [...USAGE_KEYS].sort());
  assert.equal(result.usage.inputTokens, 700);
  assert.equal(result.usage.outputTokens, 500);
  assert.equal(result.usage.totalTokens, 300 + 900);
  assert.equal(result.usage.reasoningTokens, 12);
  assert.equal(result.usage.cacheReadTokens, 30);
  assert.equal(result.usage.cacheWriteTokens, 5);
  assert.equal(result.usage.calls, 2);
});

test('new piece: usage defaults to zeros when the provider emits no usage chunk', async () => {
  const { llm, calls } = makeLlm(({ kind }) => ({
    json: kind === 'plan' ? goodPlan() : makeScore({ durationSec: 30, tempo: 60, noteCount: 45 }),
  }));
  const result = await composeScore(optionsFor(llm));
  assert.equal(calls.length, 2);
  assert.deepEqual(result.usage, {
    inputTokens: 0,
    outputTokens: 0,
    totalTokens: 0,
    reasoningTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    calls: 2,
  });
});

test('auto style: concrete plan.style takes effect; explicit style is never overridden', async () => {
  // auto → jazz from plan
  {
    const { llm, calls } = makeLlm(({ kind }) => {
      if (kind === 'plan') return { json: goodPlan({ style: 'jazz', tempo: 60, totalBeats: 30 }) };
      return { json: makeScore({ durationSec: 30, tempo: 60, noteCount: 45 }) };
    });
    const result = await composeScore(optionsFor(llm, { style: 'auto' }));
    assert.equal(calls.length, 2);
    assert.equal(result.style.id, 'jazz');
    assert.equal(result.plan.style, 'jazz');
    assert.equal(result.planningUsed, true);
    assert.match(result.systemPrompt, /爵士夜色/);
    assert.match(result.systemPrompt, /walking bass/);
    assert.match(calls[0].system, /自动风格/);
    assert.match(calls[0].system, /不得写 "auto"/);
  }
  // explicit romantic wins over plan.style=jazz
  {
    const { llm, calls } = makeLlm(({ kind }) => {
      if (kind === 'plan') return { json: goodPlan({ style: 'jazz', tempo: 60, totalBeats: 30 }) };
      return { json: makeScore({ durationSec: 30, tempo: 60, noteCount: 45 }) };
    });
    const result = await composeScore(optionsFor(llm, { style: 'romantic' }));
    assert.equal(calls.length, 2);
    assert.equal(result.style.id, 'romantic');
    assert.equal(result.plan.style, 'romantic');
    assert.match(result.systemPrompt, /古典浪漫/);
    assert.doesNotMatch(result.systemPrompt, /walking bass 四分音符/);
  }
});

/* -------------------------------------------------------------------------- */
/* Refine                                                                     */
/* -------------------------------------------------------------------------- */

test('refine: single score call with base notes, no plan call, refined=true', async () => {
  const baseScore = makeScore({ durationSec: 30, tempo: 60, noteCount: 45, title: '原曲标题' });
  baseScore.notes = baseScore.notes.map((note, index) => ({
    ...note,
    token: 'D2',
    midi: 38 + index,
  }));
  const base = {
    id: '20260101-000000-abcdef',
    title: '原曲标题',
    prompt: '原始提示词',
    rootPrompt: '最初的提示词',
    style: { id: 'cinematic' },
    plan: goodPlan(),
    notation: baseScore,
    durationSec: 30,
  };
  const { llm, calls } = makeLlm(({ kind }) => {
    assert.equal(kind, 'refine');
    return { json: makeScore({ durationSec: 30, tempo: 60, noteCount: 45, title: '修改后的雨夜' }) };
  });
  const stages = [];
  const result = await composeScore(
    optionsFor(llm, {
      prompt: '把结尾改得更安静',
      style: 'auto',
      base,
      onStage: (stage) => stages.push(stage),
    }),
  );

  assert.equal(calls.length, 1);
  assert.equal(calls[0].kind, 'refine');
  assert.match(calls[0].system, /修改任务/);
  assert.match(calls[0].user, /上一版作品标题：原曲标题/);
  assert.match(calls[0].user, /最初的提示词/);
  assert.match(calls[0].user, /把结尾改得更安静/);
  assert.match(calls[0].user, /保留未被要求改变的部分/);
  assert.match(calls[0].user, /"pitch":"D2"/);
  assert.match(calls[0].user, /"tempo":60/);
  assert.match(calls[0].user, /"totalBeats":30/);
  assert.doesNotMatch(calls[0].user, /"token"/);

  assert.equal(result.refined, true);
  assert.equal(result.planningUsed, false);
  assert.equal(result.planAttempts, 0);
  assert.equal(result.attempts, 1);
  assert.equal(result.style.id, 'cinematic');
  assert.deepEqual(result.plan, base.plan);
  assert.equal(result.score.title, '修改后的雨夜');
  assert.deepEqual(stages, ['refining']);
  assert.equal(result.usage.calls, 1);

  // Explicit style on refine overrides the base style.
  {
    const second = makeLlm(() => ({ json: makeScore({ durationSec: 30, tempo: 60, noteCount: 45 }) }));
    const res = await composeScore(optionsFor(second.llm, { prompt: '改成爵士', style: 'jazz', base }));
    assert.equal(second.calls.length, 1);
    assert.equal(res.style.id, 'jazz');
    assert.match(second.calls[0].user, /爵士夜色/);
  }
});

/* -------------------------------------------------------------------------- */
/* Retries and degradation                                                    */
/* -------------------------------------------------------------------------- */

test('score failure: invalid score is retried once with concrete feedback', async () => {
  let scoreCalls = 0;
  const { llm, calls } = makeLlm(({ kind }) => {
    if (kind === 'plan') return { json: goodPlan() };
    scoreCalls += 1;
    if (scoreCalls === 1) return { text: '这不是合法的 JSON' };
    return { json: makeScore({ durationSec: 30, tempo: 60, noteCount: 45 }) };
  });
  const result = await composeScore(optionsFor(llm));
  assert.deepEqual(calls.map((call) => call.kind), ['plan', 'score', 'score']);
  assert.equal(result.attempts, 2);
  assert.equal(result.planAttempts, 1);
  assert.equal(result.planningUsed, true);
  assert.equal(result.usage.calls, 3);
  const retryUser = calls[2].user;
  assert.match(retryUser, /上一次输出未通过校验/);
  assert.match(retryUser, /未找到 JSON|不是合法 JSON/);
  // The plan blueprint is still present on the retry.
  assert.match(retryUser, /"motif"/);
});

test('plan failure: bad JSON then invalid structure are retried with feedback', async () => {
  let planCalls = 0;
  const { llm, calls } = makeLlm(({ kind }) => {
    if (kind === 'plan') {
      planCalls += 1;
      if (planCalls === 1) return { text: 'not json at all' };
      if (planCalls === 2) {
        return { json: { style: 'cinematic', title: '未完成', tempo: 60, timeSignature: '4/4', key: 'D minor', totalBeats: 30 } };
      }
      return { json: goodPlan() };
    }
    return { json: makeScore({ durationSec: 30, tempo: 60, noteCount: 45 }) };
  });
  const result = await composeScore(optionsFor(llm, { planAttempts: 3 }));
  assert.deepEqual(calls.map((call) => call.kind), ['plan', 'plan', 'plan', 'score']);
  assert.equal(result.planAttempts, 3);
  assert.equal(result.planningUsed, true);
  assert.equal(result.attempts, 1);
  assert.equal(result.plan.style, 'cinematic');
  assert.equal(result.usage.calls, 4);

  // Second plan attempt got parse feedback.
  assert.match(calls[1].user, /上一次 plan 未通过校验/);
  assert.match(calls[1].user, /未找到 plan JSON|plan JSON/);
  // Third plan attempt got structural feedback (missing form/motif/...).
  assert.match(calls[2].user, /上一次 plan 未通过校验/);
  assert.match(calls[2].user, /form/);
  assert.match(calls[2].user, /motif/);
});

test('plan degradation: two bad plans fall back to direct scoring with warning', async () => {
  const { llm, calls } = makeLlm(({ kind }) => {
    if (kind === 'plan') return { text: 'still not a plan' };
    return { json: makeScore({ durationSec: 30, tempo: 60, noteCount: 45 }) };
  });
  const stages = [];
  const result = await composeScore(
    optionsFor(llm, {
      style: 'auto',
      planAttempts: 2,
      onStage: (stage) => stages.push(stage),
    }),
  );
  assert.deepEqual(calls.map((call) => call.kind), ['plan', 'plan', 'score']);
  assert.equal(result.planningUsed, false);
  assert.equal(result.plan, null);
  assert.equal(result.planAttempts, 2);
  assert.equal(result.attempts, 1);
  assert.equal(result.refined, false);
  assert.equal(result.style.id, 'auto');
  assert.equal(calls[0].options.maxTokens, 8192);
  assert.equal(calls[2].options.maxTokens, 65536);
  assert.match(calls[2].user, /没有可用的 plan/);
  assert.equal(result.warnings.length, 1);
  assert.match(result.warnings[0], /降级/);
  assert.deepEqual(stages, ['planning', 'composing']);
  assert.equal(result.usage.calls, 3);
  assert.equal(result.score.noteCount, 45);
});

/* -------------------------------------------------------------------------- */
/* Truncation                                                                 */
/* -------------------------------------------------------------------------- */

test('truncation: max-tokens score is retried with a shorten feedback; final failure is TRUNCATED', async () => {
  // Retry then success.
  {
    let scoreCalls = 0;
    const { llm, calls } = makeLlm(({ kind }) => {
      if (kind === 'plan') return { json: goodPlan() };
      scoreCalls += 1;
      if (scoreCalls === 1) return { text: '{"title":"半截', finish: { kind: 'max-tokens' } };
      return { json: makeScore({ durationSec: 30, tempo: 60, noteCount: 45 }) };
    });
    const result = await composeScore(optionsFor(llm, { maxAttempts: 2 }));
    assert.deepEqual(calls.map((call) => call.kind), ['plan', 'score', 'score']);
    assert.equal(result.attempts, 2);
    assert.match(calls[2].user, /截断/);
    assert.match(calls[2].user, /减少到范围下限|精简|减少音符/);
    assert.equal(result.score.noteCount, 45);
  }
  // Retry also truncated → TRUNCATED with usage.
  {
    const { llm, calls } = makeLlm(({ kind }) => {
      if (kind === 'plan') return { json: goodPlan(), usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 } };
      return { text: '{"title":"半截', finish: { kind: 'max-tokens' }, usage: { inputTokens: 100, outputTokens: 50 } };
    });
    let caught;
    try {
      await composeScore(optionsFor(llm, { maxAttempts: 2 }));
    } catch (error) {
      caught = error;
    }
    assert.ok(caught instanceof ComposerError);
    assert.equal(caught.code, 'TRUNCATED');
    assert.match(caught.userMessage, /截断/);
    assert.equal(caught.usage.calls, 3);
    assert.equal(caught.usage.totalTokens, 15 + 150 + 150);
    assert.equal(caught.usage.inputTokens, 210);
    assert.equal(caught.usage.outputTokens, 105);
    assert.deepEqual(calls.map((call) => call.kind), ['plan', 'score', 'score']);
  }
});

/* -------------------------------------------------------------------------- */
/* Long piece: 300s with 600–900 notes                                        */
/* -------------------------------------------------------------------------- */

test('long piece: 300 seconds with 900 notes is accepted', async () => {
  const plan = goodPlan({ tempo: 60, totalBeats: 300, title: '长夜' });
  const score = makeScore({ durationSec: 300, tempo: 60, noteCount: 900, title: '长夜' });
  const { llm, calls } = makeLlm(({ kind }) => ({ json: kind === 'plan' ? plan : score }));
  const result = await composeScore(
    optionsFor(llm, { prompt: '一首五分钟的钢琴曲', durationSec: 300, maxNotes: 900, timeoutMs: 420000 }),
  );
  assert.equal(calls.length, 2);
  assert.equal(result.attempts, 1);
  assert.equal(result.score.noteCount, 900);
  assert.equal(result.score.endBeat, 300);
  assert.ok(Math.abs(result.score.actualSec - 300) < 0.001, `actual ${result.score.actualSec}`);
  assert.equal(result.usage.calls, 2);
  assert.match(calls[0].user, /不得少于 330 个/);
  assert.match(calls[0].user, /不得超过 900 个/);
  assert.match(calls[1].user, /建议 600–900 个/);
  assert.match(calls[1].user, /目标拍数：约 300 拍/);
});

/* -------------------------------------------------------------------------- */
/* Error mapping + pre-cancel                                                 */
/* -------------------------------------------------------------------------- */

test('error mapping: 401 maps to sign-in message; unknown code keeps raw detail; busy maps', async () => {
  // finish error with ACCOUNT_SIGN_IN_REQUIRED / 401 (on planning call)
  {
    const { llm, calls } = makeLlm(() => ({
      text: '',
      finish: { kind: 'error', failure: { code: 'ACCOUNT_SIGN_IN_REQUIRED', message: '401 Unauthorized', status: 401 } },
    }));
    let caught;
    try {
      await composeScore(optionsFor(llm));
    } catch (error) {
      caught = error;
    }
    assert.ok(caught instanceof ComposerError);
    assert.equal(caught.code, 'ACCOUNT_SIGN_IN_REQUIRED');
    assert.match(caught.userMessage, /登录/);
    assert.match(caught.detail, /401|ACCOUNT_SIGN_IN_REQUIRED/);
    assert.equal(calls.length, 1, 'no retry on auth failure');
    assert.equal(caught.usage.calls, 1);
  }
  // thrown 401 without a known code still maps to sign-in
  {
    const { llm, calls } = makeLlm(() => ({ throw: { code: 'HTTP_401', status: 401, message: '401 Unauthorized' } }));
    let caught;
    try {
      await composeScore(optionsFor(llm));
    } catch (error) {
      caught = error;
    }
    assert.ok(caught instanceof ComposerError);
    assert.match(caught.userMessage, /登录/);
    assert.equal(calls.length, 1);
    assert.equal(caught.usage.calls, 1);
  }
  // unknown finish code → AI 谱曲失败（CODE）... with raw detail
  {
    const { llm } = makeLlm(() => ({
      text: '',
      finish: { kind: 'error', failure: { code: 'WEIRD_CODE', message: 'provider exploded' } },
    }));
    let caught;
    try {
      await composeScore(optionsFor(llm));
    } catch (error) {
      caught = error;
    }
    assert.ok(caught instanceof ComposerError);
    assert.equal(caught.code, 'WEIRD_CODE');
    assert.match(caught.userMessage, /AI 谱曲失败（WEIRD_CODE）/);
    assert.match(caught.detail, /WEIRD_CODE.*provider exploded/);
  }
  // busy/quota mapping
  {
    const { llm } = makeLlm(() => ({
      text: '',
      finish: { kind: 'error', failure: { code: 'RATE_LIMIT', message: 'too many requests' } },
    }));
    let caught;
    try {
      await composeScore(optionsFor(llm));
    } catch (error) {
      caught = error;
    }
    assert.ok(caught instanceof ComposerError);
    assert.equal(caught.userMessage, 'DeepSeek 当前繁忙或额度不足，请稍后重试。');
    assert.equal(caught.code, 'RATE_LIMIT');
  }
});

test('timeout and mid-stream abort: TIMEOUT (with usage) vs ABORTED', async () => {
  // Generation deadline fires while the model is still thinking.
  {
    const { llm, calls } = makeLlm(async () => {
      await new Promise((resolve) => setTimeout(resolve, 80));
      return { json: goodPlan() };
    });
    let caught;
    try {
      await composeScore(optionsFor(llm, { timeoutMs: 25 }));
    } catch (error) {
      caught = error;
    }
    assert.ok(caught instanceof ComposerError);
    assert.equal(caught.code, 'TIMEOUT');
    assert.match(caught.userMessage, /超时/);
    assert.equal(calls.length, 1);
    assert.equal(caught.usage.calls, 1);
  }
  // Caller aborts mid-stream → ABORTED / AbortError.
  {
    const { llm, calls } = makeLlm(async () => {
      await new Promise((resolve) => setTimeout(resolve, 80));
      return { json: goodPlan() };
    });
    const controller = new AbortController();
    setTimeout(() => controller.abort(new Error('user cancelled')), 15);
    let caught;
    try {
      await composeScore(optionsFor(llm, { signal: controller.signal, timeoutMs: 5000 }));
    } catch (error) {
      caught = error;
    }
    assert.ok(caught instanceof Error);
    assert.equal(caught.code, 'ABORTED');
    assert.equal(caught.name, 'AbortError');
    assert.equal(calls.length, 1);
    assert.equal(caught.usage.calls, 1);
  }
});

test('pre-cancelled signal: rejects with ABORTED/AbortError before any model call', async () => {
  const { llm, calls } = makeLlm(() => ({ json: goodPlan() }));
  const controller = new AbortController();
  controller.abort(new Error('cancelled before start'));
  const stages = [];
  let caught;
  try {
    await composeScore(
      optionsFor(llm, {
        signal: controller.signal,
        onStage: (stage) => stages.push(stage),
      }),
    );
  } catch (error) {
    caught = error;
  }
  assert.ok(caught instanceof Error);
  assert.equal(caught.name, 'AbortError');
  assert.equal(caught.code, 'ABORTED');
  assert.equal(calls.length, 0);
  assert.deepEqual(stages, []);
  assert.equal(caught.usage.calls, 0);
  assert.equal(caught.usage.totalTokens, 0);
});
