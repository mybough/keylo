/**
 * Piano Studio — composition pipeline (v2).
 *
 * New piece:  plan (theme/structure blueprint) → full score (validated, retried).
 * Refine:     one full-score call that receives the base piece and must return
 *             a complete modified piece (non-diff), never calling the planner.
 *
 * Failure mapping, timeout/abort semantics and validation/retry feedback follow
 * the v1 composer; token usage is accumulated across every `llm.stream` call
 * (plan, score, retries) and attached to both results and thrown errors.
 *
 * Only `node:*` built-ins / local modules may be imported here; no npm
 * dependencies are allowed in the plugin package.
 */
import {
  DEFAULT_DURATION_SEC,
  buildPlanPrompts,
  buildScorePrompts,
  countGuidance,
  extractPlanJson,
} from './prompt.js';
import {
  ScoreError,
  checkLength,
  extractJsonObject,
  normalizeScore,
} from './score.js';
import { isConcreteStyle, resolveStyle } from './styles.js';
import { parsePitch } from './notes.js';

/** Failure raised by the composer; `userMessage` is safe to show in the page. */
export class ComposerError extends Error {
  /**
   * @param {string} userMessage - concise Chinese explanation for the page.
   * @param {{ code?: string, detail?: string, cause?: unknown, usage?: object }} [options]
   */
  constructor(userMessage, { code = 'COMPOSE_FAILED', detail, cause, usage } = {}) {
    super(userMessage, cause === undefined ? undefined : { cause });
    this.name = 'ComposerError';
    this.code = code;
    this.userMessage = userMessage;
    this.detail = detail;
    if (usage !== undefined) this.usage = usage;
  }
}

const DEFAULT_TIMEOUT_MS = 420000;
const DEFAULT_MAX_NOTES = 900;
const DEFAULT_MAX_DURATION_SEC = 300;
const DEFAULT_MAX_TOKENS = 65536;
const DEFAULT_PLAN_MAX_TOKENS = 8192;
const DEFAULT_MAX_ATTEMPTS = 2;
const DEFAULT_PLAN_ATTEMPTS = 2;
const DEFAULT_TEMPERATURE = 0.85;

const SIGN_IN_CODES = new Set([
  'ACCOUNT_SIGN_IN_REQUIRED',
  'ACCOUNT_TOKEN_INVALID',
  'AUTH',
  'UNAUTHORIZED',
  'HTTP_401',
  '401',
  'MISSING_CREDENTIAL',
  'INVALID_CREDENTIAL',
  'NO_CREDENTIAL_STORE',
]);

const BUSY_CODES = new Set(['RATE_LIMIT', 'QUOTA', 'ACCOUNT_QUOTA']);
const MODEL_CODES = new Set(['NO_ADAPTER', 'UNKNOWN_MODEL', 'MODEL_UNSUPPORTED']);
const MAPPED_CODES = new Set([
  ...SIGN_IN_CODES,
  ...BUSY_CODES,
  ...MODEL_CODES,
  'CONTEXT_WINDOW_EXCEEDED',
  'CONTENT_REFUSED',
  'TIMEOUT',
]);

const TIME_SIGNATURES = new Set(['4/4', '3/4', '2/4', '6/8']);
const CONCRETE_IDS_TEXT = 'cinematic、romantic、jazz、minimal、chinese、dreamy、pop';

/* -------------------------------------------------------------------------- */
/* Usage accounting                                                           */
/* -------------------------------------------------------------------------- */

function createUsage() {
  return {
    inputTokens: 0,
    outputTokens: 0,
    totalTokens: 0,
    reasoningTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    calls: 0,
  };
}

function snapshotUsage(usage) {
  return {
    inputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
    totalTokens: usage.totalTokens,
    reasoningTokens: usage.reasoningTokens,
    cacheReadTokens: usage.cacheReadTokens,
    cacheWriteTokens: usage.cacheWriteTokens,
    calls: usage.calls,
  };
}

function firstNumber(...values) {
  for (const value of values) {
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return Math.round(value);
  }
  return 0;
}

/** Accumulate one `{type:'usage', usage}` payload (camelCase or snake_case). */
function addUsage(usage, raw) {
  if (raw === null || typeof raw !== 'object') return;
  const input = firstNumber(
    raw.inputTokens,
    raw.input_tokens,
    raw.promptTokens,
    raw.prompt_tokens,
  );
  const output = firstNumber(
    raw.outputTokens,
    raw.output_tokens,
    raw.completionTokens,
    raw.completion_tokens,
  );
  const reasoning = firstNumber(
    raw.reasoningTokens,
    raw.reasoning_tokens,
    raw.outputTokensDetails?.reasoningTokens,
    raw.output_tokens_details?.reasoning_tokens,
  );
  const cacheRead = firstNumber(
    raw.cacheReadTokens,
    raw.cache_read_tokens,
    raw.inputTokensDetails?.cachedTokens,
    raw.prompt_tokens_details?.cached_tokens,
  );
  const cacheWrite = firstNumber(
    raw.cacheWriteTokens,
    raw.cache_write_tokens,
    raw.cache_creation_input_tokens,
  );
  const totalRaw = raw.totalTokens ?? raw.total_tokens;
  const total =
    typeof totalRaw === 'number' && Number.isFinite(totalRaw) && totalRaw >= 0
      ? Math.round(totalRaw)
      : input + output;
  usage.inputTokens += input;
  usage.outputTokens += output;
  usage.totalTokens += total;
  usage.reasoningTokens += reasoning;
  usage.cacheReadTokens += cacheRead;
  usage.cacheWriteTokens += cacheWrite;
}

/* -------------------------------------------------------------------------- */
/* Error mapping                                                              */
/* -------------------------------------------------------------------------- */

function abortError(usage) {
  const error = new Error('aborted');
  error.name = 'AbortError';
  error.code = 'ABORTED';
  if (usage !== undefined) error.usage = snapshotUsage(usage);
  return error;
}

function timeoutError(usage) {
  return new ComposerError('AI 谱曲超时，请稍后重试或缩短目标时长。', {
    code: 'TIMEOUT',
    detail: 'generation timeout elapsed',
    ...(usage === undefined ? {} : { usage: snapshotUsage(usage) }),
  });
}

/** Map one terminal LLM failure to a friendly page message plus a technical detail. */
function llmFailure(failure, usage) {
  const code = typeof failure?.code === 'string' && failure.code.length > 0 ? failure.code : 'UNKNOWN';
  const status = failure?.status ?? failure?.statusCode;
  const detail = [code, failure?.message, status === undefined ? undefined : `status ${status}`]
    .filter((part) => part !== undefined && part !== null && String(part).length > 0)
    .join(': ');
  const options = { code, detail, ...(usage === undefined ? {} : { usage: snapshotUsage(usage) }) };

  if (SIGN_IN_CODES.has(code) || status === 401) {
    return new ComposerError('DeepSeek 账号尚未登录或登录已失效，请先在 DSH 中登录后再试。', options);
  }
  if (BUSY_CODES.has(code) || status === 429) {
    return new ComposerError('DeepSeek 当前繁忙或额度不足，请稍后重试。', options);
  }
  if (MODEL_CODES.has(code)) {
    return new ComposerError('当前 DSH 默认模型不可用，请检查 DSH 的模型设置后重试。', options);
  }
  if (code === 'CONTEXT_WINDOW_EXCEEDED') {
    return new ComposerError('提示词过长，超出了模型的上下文长度，请精简提示词后重试。', options);
  }
  if (code === 'CONTENT_REFUSED') {
    return new ComposerError('模型拒绝了这次创作请求，请换一种描述后再试。', options);
  }
  if (code === 'TIMEOUT') {
    return new ComposerError('AI 谱曲超时，请稍后重试或缩短目标时长。', options);
  }
  return new ComposerError(`AI 谱曲失败（${code}），请稍后重试。`, options);
}

/** Map a thrown transport/stream error, preserving abort vs timeout semantics. */
function mapThrownError(error, { signal, deadline, usage }) {
  if (signal?.aborted) return abortError(usage);
  if (deadline.timedOut()) return timeoutError(usage);
  if (error instanceof ComposerError) {
    if (error.usage === undefined) error.usage = snapshotUsage(usage);
    return error;
  }
  const message = error instanceof Error ? error.message : String(error);
  const rawCode = error !== null && typeof error === 'object' && typeof error.code === 'string' ? error.code : '';
  const status = error !== null && typeof error === 'object' ? (error.status ?? error.statusCode) : undefined;
  if (rawCode === 'ABORTED' || (error !== null && typeof error === 'object' && error.name === 'AbortError')) {
    return abortError(usage);
  }
  const isTimeoutName = error !== null && typeof error === 'object' && error.name === 'TimeoutError';
  if (MAPPED_CODES.has(rawCode) || status === 401 || status === 429 || isTimeoutName) {
    const code = rawCode.length > 0 && rawCode !== 'TRANSPORT' ? rawCode : (isTimeoutName ? 'TIMEOUT' : 'UNKNOWN');
    return llmFailure({ code, message, status }, usage);
  }
  const code = rawCode.length > 0 ? rawCode : 'TRANSPORT';
  return new ComposerError(`无法连接模型服务（${code}），请稍后重试。`, {
    code,
    detail: `${code}: ${message}`,
    cause: error instanceof Error ? error : undefined,
    usage: snapshotUsage(usage),
  });
}

/* -------------------------------------------------------------------------- */
/* Deadline + streaming                                                       */
/* -------------------------------------------------------------------------- */

/** Combined caller signal + generation deadline (one overall budget). */
function makeDeadline(signal, timeoutMs) {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort(new Error('generation timeout'));
  }, timeoutMs);
  const onAbort = () => controller.abort(signal?.reason ?? new Error('cancelled'));
  if (signal !== undefined && signal !== null) {
    if (signal.aborted) controller.abort(signal.reason);
    else signal.addEventListener('abort', onAbort, { once: true });
  }
  return {
    signal: controller.signal,
    timedOut: () => timedOut,
    dispose: () => {
      clearTimeout(timer);
      if (signal !== undefined && signal !== null) signal.removeEventListener('abort', onAbort);
    },
  };
}

function abortSignalError() {
  const error = new Error('aborted');
  error.name = 'AbortError';
  error.code = 'ABORTED';
  return error;
}

/** Wait for `promise`, rejecting as soon as `signal` aborts. */
function raceWithAbort(promise, signal) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const onAbort = () => {
      if (settled) return;
      settled = true;
      reject(abortSignalError());
    };
    if (signal.aborted) {
      onAbort();
      return;
    }
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        if (settled) return;
        settled = true;
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (error) => {
        if (settled) return;
        settled = true;
        signal.removeEventListener('abort', onAbort);
        reject(error);
      },
    );
  });
}

/**
 * Stream one text answer from llm.stream, collecting text, finish reason and
 * usage. Rejects promptly when the deadline/caller signal aborts.
 * @returns {Promise<{text: string, finish: any}>}
 */
async function streamAnswer({
  llm, provider, model, reasoningEffort, system, user,
  temperature, maxTokens, signal, usage,
}) {
  let text = '';
  let finish;
  let sawFinish = false;
  const streamOptions = {
    provider,
    model,
    system,
    messages: [{ role: 'user', content: [{ type: 'text', text: user }] }],
    ...(temperature === undefined ? {} : { temperature }),
    ...(maxTokens === undefined ? {} : { maxTokens }),
    signal,
    ...(reasoningEffort === undefined ? {} : { reasoningEffort }),
  };

  usage.calls += 1;
  const iterable = llm.stream(streamOptions);
  const iterator = iterable[Symbol.asyncIterator]();
  let exhausted = false;
  let aborted = false;

  const handleChunk = (chunk) => {
    if (chunk === null || typeof chunk !== 'object') return;
    if (chunk.type === 'text-delta' && typeof chunk.text === 'string') {
      text += chunk.text;
      return;
    }
    if (chunk.type === 'usage') {
      addUsage(usage, chunk.usage ?? chunk);
      return;
    }
    if (chunk.type === 'finish') {
      const reason = chunk.reason;
      finish = typeof reason === 'string' ? { kind: reason } : reason;
      sawFinish = true;
      if (chunk.usage !== undefined && chunk.usage !== null) addUsage(usage, chunk.usage);
    }
  };

  try {
    for (;;) {
      if (signal?.aborted) {
        aborted = true;
        throw abortSignalError();
      }
      const next = iterator.next();
      let result;
      if (signal === undefined || signal === null) {
        result = await next;
      } else {
        try {
          result = await raceWithAbort(next, signal);
        } catch (error) {
          if (signal.aborted) aborted = true;
          throw error;
        }
      }
      if (result.done) {
        exhausted = true;
        break;
      }
      handleChunk(result.value);
    }
  } finally {
    if (!exhausted || aborted) {
      // Do not await: an async generator stuck in a slow `next()` must not hold
      // up cancellation; closing it is best-effort cleanup only.
      try {
        const closing = iterator.return?.();
        if (closing !== undefined && closing !== null && typeof closing.catch === 'function') closing.catch(() => {});
      } catch {
        /* ignore */
      }
    }
  }

  if (!sawFinish) {
    return {
      text,
      finish: { kind: 'error', failure: { code: 'STREAM_CLOSED', message: 'model stream ended without a finish chunk' } },
    };
  }
  return { text, finish };
}

/* -------------------------------------------------------------------------- */
/* Plan validation                                                            */
/* -------------------------------------------------------------------------- */

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function previewValue(value) {
  if (value === undefined) return '缺失';
  if (value === null) return 'null';
  let text;
  try {
    text = JSON.stringify(value);
  } catch {
    text = undefined;
  }
  if (text === undefined) text = String(value);
  return text.length > 40 ? `${text.slice(0, 37)}...` : text;
}

function planIssue(problems) {
  const error = new Error(`plan 未通过校验：${problems.join('；')}。请修正后重新输出完整的 plan JSON。`);
  error.code = 'INVALID_PLAN';
  return error;
}

/**
 * Validate and normalize one raw plan object. Throws an Error whose message is
 * actionable Chinese feedback when the blueprint is unusable.
 * @param {unknown} raw
 * @param {{ requestedStyle: { id: string } }} context
 * @returns {{ plan: object, style: object }}
 */
function validatePlan(raw, { requestedStyle }) {
  if (!isPlainObject(raw)) throw planIssue(['plan 顶层必须是一个 JSON 对象（{...}）']);
  const problems = [];
  const requestedId = requestedStyle.id;

  // Style: explicit request wins (never overridden by the plan); auto adopts
  // the concrete style chosen in the plan.
  let styleId = requestedId;
  if (requestedId === 'auto') {
    if (isConcreteStyle(raw.style)) styleId = raw.style;
    else problems.push(`style 必须从具体风格 id（${CONCRETE_IDS_TEXT}）中选择一个，当前为 ${previewValue(raw.style)}`);
  }

  const title = typeof raw.title === 'string' ? raw.title.trim() : '';
  if (title.length === 0) problems.push('title 必须是非空字符串');

  const tempo =
    typeof raw.tempo === 'number' && Number.isFinite(raw.tempo) ? Math.round(raw.tempo) : null;
  if (tempo === null || tempo < 40 || tempo > 160) {
    problems.push(`tempo 必须是 40–160 的整数，当前为 ${previewValue(raw.tempo)}`);
  }

  const timeSignature = typeof raw.timeSignature === 'string' ? raw.timeSignature.trim() : '';
  if (!TIME_SIGNATURES.has(timeSignature)) {
    problems.push(`timeSignature 必须是 ${[...TIME_SIGNATURES].join('、')} 之一，当前为 ${previewValue(raw.timeSignature)}`);
  }

  const key = typeof raw.key === 'string' ? raw.key.trim() : '';
  if (key.length === 0) problems.push('key 必须是非空字符串（如 "D minor"）');

  const totalBeats =
    typeof raw.totalBeats === 'number' && Number.isFinite(raw.totalBeats) && raw.totalBeats > 0
      ? Math.round(raw.totalBeats)
      : null;
  if (totalBeats === null) problems.push(`totalBeats 必须是正数，当前为 ${previewValue(raw.totalBeats)}`);

  // form
  const form = [];
  if (!Array.isArray(raw.form) || raw.form.length === 0) {
    problems.push('form 必须是非空数组（按引子→呈示→发展→高潮→回归/尾声规划段落）');
  } else {
    raw.form.forEach((entry, index) => {
      if (!isPlainObject(entry)) {
        problems.push(`form[${index}] 必须是对象`);
        return;
      }
      const name = typeof entry.name === 'string' ? entry.name.trim() : '';
      const start =
        typeof entry.start === 'number' && Number.isFinite(entry.start) && entry.start >= 0 ? entry.start : null;
      const duration =
        typeof entry.duration === 'number' && Number.isFinite(entry.duration) && entry.duration > 0 ? entry.duration : null;
      if (name.length === 0 || start === null || duration === null) {
        problems.push(`form[${index}] 需包含 name（非空字符串）、start（≥0 数字）、duration（>0 数字）`);
        return;
      }
      let energy = '中';
      if (typeof entry.energy === 'string' && entry.energy.trim().length > 0) energy = entry.energy.trim();
      else if (typeof entry.energy === 'number' && Number.isFinite(entry.energy)) energy = String(entry.energy);
      form.push({
        name,
        start,
        duration,
        energy,
        focus: typeof entry.focus === 'string' ? entry.focus.trim() : '',
      });
    });
  }

  // motif: 4–12 playable notes
  const motif = [];
  if (!Array.isArray(raw.motif)) {
    problems.push('motif 必须是 4–12 个音符的数组');
  } else {
    if (raw.motif.length < 4 || raw.motif.length > 12) {
      problems.push(`motif 必须包含 4–12 个音符，当前为 ${raw.motif.length} 个`);
    }
    raw.motif.forEach((note, index) => {
      if (!isPlainObject(note)) {
        problems.push(`motif[${index}] 必须是对象`);
        return;
      }
      const parsed = parsePitch(note.pitch);
      const start =
        typeof note.start === 'number' && Number.isFinite(note.start) && note.start >= 0 ? note.start : null;
      const duration =
        typeof note.duration === 'number' && Number.isFinite(note.duration) && note.duration > 0 ? note.duration : null;
      const velocity =
        typeof note.velocity === 'number' && Number.isFinite(note.velocity) ? note.velocity : null;
      if (parsed === null || start === null || duration === null || velocity === null) {
        problems.push(
          `motif[${index}] 需包含合法 pitch（A0–C8，如 "D4"）、start（≥0 数字）、duration（>0 数字）、velocity（数字）`,
        );
        return;
      }
      motif.push({
        pitch: parsed.name,
        start: Math.round(start * 1000) / 1000,
        duration: Math.round(duration * 1000) / 1000,
        velocity: Math.min(127, Math.max(1, Math.round(velocity))),
      });
    });
  }

  // theme / climax / ending
  for (const field of ['theme', 'climax', 'ending']) {
    if (typeof raw[field] !== 'string' || raw[field].trim().length === 0) {
      problems.push(`${field} 必须是非空字符串（说明${field === 'theme' ? '主旋律轮廓与重复变奏方式' : field === 'climax' ? '高潮位置与写法' : '结尾收束方式'}）`);
    }
  }

  // harmony
  const harmony = [];
  if (!Array.isArray(raw.harmony) || raw.harmony.length === 0) {
    problems.push('harmony 必须是非空数组（每项含 start、duration、progression）');
  } else {
    raw.harmony.forEach((entry, index) => {
      if (!isPlainObject(entry)) {
        problems.push(`harmony[${index}] 必须是对象`);
        return;
      }
      const progression = typeof entry.progression === 'string' ? entry.progression.trim() : '';
      const start =
        typeof entry.start === 'number' && Number.isFinite(entry.start) && entry.start >= 0 ? entry.start : null;
      const duration =
        typeof entry.duration === 'number' && Number.isFinite(entry.duration) && entry.duration > 0 ? entry.duration : null;
      if (progression.length === 0 || start === null || duration === null) {
        problems.push(`harmony[${index}] 需包含 start（≥0 数字）、duration（>0 数字）、progression（非空字符串）`);
        return;
      }
      harmony.push({ start, duration, progression });
    });
  }

  if (problems.length > 0) throw planIssue(problems);

  const plan = {
    style: styleId,
    title,
    description: typeof raw.description === 'string' ? raw.description.trim() : '',
    tempo,
    timeSignature,
    key,
    totalBeats,
    form,
    motif,
    theme: raw.theme.trim(),
    harmony,
    climax: raw.climax.trim(),
    ending: raw.ending.trim(),
  };
  return { plan, style: resolveStyle(styleId) };
}

/* -------------------------------------------------------------------------- */
/* Main entry                                                                 */
/* -------------------------------------------------------------------------- */

/**
 * Compose or refine one piano score.
 *
 * @param {{
 *   llm: any,
 *   provider?: string,
 *   model?: string,
 *   reasoningEffort?: string,
 *   prompt: string,
 *   style?: string,
 *   durationSec?: number,
 *   maxNotes?: number,
 *   maxTokens?: number,
 *   planMaxTokens?: number,
 *   temperature?: number,
 *   timeoutMs?: number,
 *   maxAttempts?: number,
 *   planAttempts?: number,
 *   maxDurationSec?: number,
 *   base?: object | null,
 *   onStage?: (stage: 'planning' | 'composing' | 'refining') => void,
 *   signal?: AbortSignal,
 *   log?: (message: string, error?: unknown) => void,
 * }} options
 * @returns {Promise<{
 *   score: object, plan: object | null, style: object, rawOutput: string,
 *   systemPrompt: string, userPrompt: string, attempts: number,
 *   planAttempts: number, planningUsed: boolean, refined: boolean,
 *   warnings: string[], usage: object,
 * }>}
 */
export async function composeScore(options) {
  const opts = options !== null && typeof options === 'object' ? options : {};
  const llm = opts.llm;
  const provider = opts.provider;
  const model = opts.model;
  const reasoningEffort = opts.reasoningEffort;
  const prompt = typeof opts.prompt === 'string' ? opts.prompt : '';
  const durationSec =
    Number.isFinite(Number(opts.durationSec)) && Number(opts.durationSec) > 0
      ? Number(opts.durationSec)
      : DEFAULT_DURATION_SEC;
  const maxNotes =
    Number.isFinite(Number(opts.maxNotes)) && Number(opts.maxNotes) > 0
      ? Math.round(Number(opts.maxNotes))
      : DEFAULT_MAX_NOTES;
  const maxTokens =
    Number.isFinite(Number(opts.maxTokens)) && Number(opts.maxTokens) > 0
      ? Math.round(Number(opts.maxTokens))
      : DEFAULT_MAX_TOKENS;
  const planMaxTokens =
    Number.isFinite(Number(opts.planMaxTokens)) && Number(opts.planMaxTokens) > 0
      ? Math.round(Number(opts.planMaxTokens))
      : DEFAULT_PLAN_MAX_TOKENS;
  const temperature = opts.temperature === undefined ? DEFAULT_TEMPERATURE : opts.temperature;
  const timeoutMs =
    Number.isFinite(Number(opts.timeoutMs)) && Number(opts.timeoutMs) > 0
      ? Number(opts.timeoutMs)
      : DEFAULT_TIMEOUT_MS;
  const maxScoreAttempts = Math.max(
    1,
    Math.floor(Number.isFinite(Number(opts.maxAttempts)) ? Number(opts.maxAttempts) : DEFAULT_MAX_ATTEMPTS),
  );
  const maxPlanAttempts = Math.max(
    0,
    Math.floor(Number.isFinite(Number(opts.planAttempts)) ? Number(opts.planAttempts) : DEFAULT_PLAN_ATTEMPTS),
  );
  const maxDurationSec =
    Number.isFinite(Number(opts.maxDurationSec)) && Number(opts.maxDurationSec) > 0
      ? Number(opts.maxDurationSec)
      : DEFAULT_MAX_DURATION_SEC;
  const base = opts.base ?? null;
  const onStage = opts.onStage;
  const signal = opts.signal;
  const log = typeof opts.log === 'function' ? opts.log : undefined;
  const requestedStyle = resolveStyle(opts.style);
  const isRefine = base !== null;
  const guidance = countGuidance(durationSec, maxNotes);
  const toleranceSec = Math.max(5, durationSec * 0.12);

  const usage = createUsage();
  const deadline = makeDeadline(signal, timeoutMs);

  const emit = (stage) => {
    if (typeof onStage !== 'function') return;
    try {
      onStage(stage);
    } catch {
      /* stage callbacks must never break composition */
    }
  };
  const ensureActive = () => {
    if (signal?.aborted) throw abortError(usage);
    if (deadline.timedOut()) throw timeoutError(usage);
  };
  const handleStreamError = (error) => mapThrownError(error, { signal, deadline, usage });

  /**
   * Run the full-score stage (new piece or refine): build prompts, stream,
   * validate, retry with feedback, and return the composed result.
   */
  async function runScoreStage({ effectiveStyle, plan, planningUsed, planAttemptsUsed, refined, warnings }) {
    let feedback;
    let lastIssue;
    for (let attempt = 1; attempt <= maxScoreAttempts; attempt += 1) {
      ensureActive();
      const prompts = buildScorePrompts({
        prompt,
        style: effectiveStyle,
        durationSec,
        maxNotes,
        plan: plan ?? null,
        base: refined ? base : null,
        ...(feedback === undefined ? {} : { feedback }),
      });
      let text;
      let finish;
      try {
        ({ text, finish } = await streamAnswer({
          llm,
          provider,
          model,
          reasoningEffort,
          system: prompts.system,
          user: prompts.user,
          temperature,
          maxTokens,
          signal: deadline.signal,
          usage,
        }));
      } catch (error) {
        throw handleStreamError(error);
      }
      ensureActive();

      // Transport/provider failure: retrying the same prompt usually repeats it.
      if (finish?.kind === 'error') {
        const mapped = llmFailure(finish.failure, usage);
        log?.(`piano-studio: score attempt ${attempt} failed: ${mapped.detail ?? mapped.message}`);
        throw mapped;
      }
      if (finish?.kind === 'aborted') {
        if (signal?.aborted) throw abortError(usage);
        throw llmFailure(finish.failure ?? { code: 'ABORTED', message: '模型中止了输出' }, usage);
      }
      if (finish?.kind === 'max-tokens') {
        lastIssue = { code: 'TRUNCATED', message: '输出在 JSON 结束前被截断（达到输出上限）。' };
        feedback =
          '上一次输出在 JSON 结束前被截断（达到输出上限）。请把音符数量减少到范围下限附近、使用更紧凑的写法，确保输出完整的 JSON。';
        log?.(`piano-studio: score attempt ${attempt} hit max-tokens`);
        if (attempt < maxScoreAttempts) continue;
        throw new ComposerError('AI 输出的乐谱过长被截断，已自动重试仍未成功；请缩短目标时长或再试一次。', {
          code: 'TRUNCATED',
          detail: lastIssue.message,
          usage: snapshotUsage(usage),
        });
      }
      if (finish?.kind !== 'stop') {
        throw new ComposerError(`AI 返回了无法处理的结束状态（${String(finish?.kind ?? 'unknown')}），请重试。`, {
          code: 'BAD_FINISH',
          usage: snapshotUsage(usage),
        });
      }

      try {
        const rawScore = extractJsonObject(text);
        const { score, warnings: normWarnings } = normalizeScore(rawScore, {
          maxNotes,
          minNotes: guidance.minNotes,
          maxDurationSec,
        });
        const length = checkLength(score, durationSec, { toleranceSec });
        if (!length.ok) {
          throw new ScoreError(
            'LENGTH_MISMATCH',
            `实际音乐时长约 ${length.actualSec.toFixed(1)} 秒，目标 ${durationSec} 秒，偏差 ${length.deviationSec > 0 ? '+' : ''}${length.deviationSec.toFixed(1)} 秒（允许约 ±${length.toleranceSec.toFixed(1)} 秒）。请调整 totalBeats 与音符数量，让最后一组音在 totalBeats 附近结束；当前 tempo=${score.tempo}、totalBeats=${score.totalBeats}、实际结束于 ${score.endBeat.toFixed(1)} 拍。`,
            { actualSec: length.actualSec, targetSec: durationSec, toleranceSec: length.toleranceSec },
          );
        }
        const allWarnings = [...warnings, ...normWarnings];
        log?.(
          `piano-studio: score accepted on attempt ${attempt}: ${score.noteCount} notes, ${score.actualSec.toFixed(1)}s, style=${effectiveStyle.id}, planningUsed=${planningUsed}`,
        );
        return {
          score,
          plan: plan ?? null,
          style: effectiveStyle,
          rawOutput: text,
          systemPrompt: prompts.system,
          userPrompt: prompts.user,
          attempts: attempt,
          planAttempts: planAttemptsUsed,
          planningUsed,
          refined,
          warnings: allWarnings,
          usage: snapshotUsage(usage),
        };
      } catch (error) {
        if (signal?.aborted) throw abortError(usage);
        if (deadline.timedOut()) throw timeoutError(usage);
        if (!(error instanceof ScoreError)) throw error;
        lastIssue = { code: error.code, message: error.message };
        feedback = error.message;
        log?.(`piano-studio: score attempt ${attempt} rejected (${error.code}): ${error.message}`);
        if (attempt < maxScoreAttempts) continue;
        throw new ComposerError('AI 返回的乐谱未通过校验，已自动重试仍未通过。请再试一次。', {
          code: error.code,
          detail: error.message,
          cause: error,
          usage: snapshotUsage(usage),
        });
      }
    }
    throw new ComposerError('AI 未能生成可用的乐谱，请重试。', {
      code: lastIssue?.code ?? 'COMPOSE_FAILED',
      detail: lastIssue?.message,
      usage: snapshotUsage(usage),
    });
  }

  try {
    ensureActive();
    if (llm === undefined || llm === null || typeof llm.stream !== 'function') {
      throw new ComposerError('当前 DSH 未提供可用的模型服务，无法谱曲。', {
        code: 'NO_LLM',
        usage: snapshotUsage(usage),
      });
    }

    /* ---- Refine: no planning; one complete modified piece ---------------- */
    if (isRefine) {
      const baseStyleValue = base !== null && typeof base === 'object' ? base.style : undefined;
      const baseStyleId =
        baseStyleValue !== null && typeof baseStyleValue === 'object' ? baseStyleValue.id : baseStyleValue;
      const effectiveStyle =
        requestedStyle.id !== 'auto'
          ? requestedStyle
          : isConcreteStyle(baseStyleId)
            ? resolveStyle(baseStyleId)
            : resolveStyle('auto');
      const plan =
        base !== null && typeof base === 'object' && base.plan !== undefined && base.plan !== null ? base.plan : null;
      emit('refining');
      return await runScoreStage({
        effectiveStyle,
        plan,
        planningUsed: false,
        planAttemptsUsed: 0,
        refined: true,
        warnings: [],
      });
    }

    /* ---- New piece: plan → score ----------------------------------------- */
    let effectiveStyle = requestedStyle.id !== 'auto' ? requestedStyle : resolveStyle('auto');
    let plan = null;
    let planningUsed = false;
    let planAttemptsUsed = 0;
    const warnings = [];

    if (maxPlanAttempts > 0) {
      emit('planning');
      let planFeedback;
      for (let planAttempt = 1; planAttempt <= maxPlanAttempts; planAttempt += 1) {
        planAttemptsUsed = planAttempt;
        ensureActive();
        const prompts = buildPlanPrompts({
          prompt,
          style: requestedStyle,
          durationSec,
          maxNotes,
          ...(planFeedback === undefined ? {} : { feedback: planFeedback }),
        });
        let text;
        let finish;
        try {
          ({ text, finish } = await streamAnswer({
            llm,
            provider,
            model,
            reasoningEffort,
            system: prompts.system,
            user: prompts.user,
            temperature,
            maxTokens: planMaxTokens,
            signal: deadline.signal,
            usage,
          }));
        } catch (error) {
          throw handleStreamError(error);
        }
        ensureActive();

        // Auth / network / timeout failures abort the whole composition and are
        // never treated as a "bad plan" to degrade from.
        if (finish?.kind === 'error') {
          const mapped = llmFailure(finish.failure, usage);
          log?.(`piano-studio: plan attempt ${planAttempt} failed: ${mapped.detail ?? mapped.message}`);
          throw mapped;
        }
        if (finish?.kind === 'aborted') {
          if (signal?.aborted) throw abortError(usage);
          throw llmFailure(finish.failure ?? { code: 'ABORTED', message: '模型中止了输出' }, usage);
        }
        if (finish?.kind === 'max-tokens') {
          planFeedback =
            '上一次 plan 输出在 JSON 结束前被截断（达到输出上限）。请让 form、motif、harmony 更紧凑，确保输出完整的 plan JSON。';
          log?.(`piano-studio: plan attempt ${planAttempt} hit max-tokens`);
          continue;
        }
        if (finish?.kind !== 'stop') {
          planFeedback = `上一次 plan 以异常状态结束（${String(finish?.kind ?? 'unknown')}），请重新输出完整的 plan JSON。`;
          log?.(`piano-studio: plan attempt ${planAttempt} bad finish: ${String(finish?.kind)}`);
          continue;
        }

        try {
          const rawPlan = extractPlanJson(text);
          const validated = validatePlan(rawPlan, { requestedStyle });
          plan = validated.plan;
          effectiveStyle = validated.style;
          planningUsed = true;
          log?.(
            `piano-studio: plan accepted on attempt ${planAttempt}: style=${effectiveStyle.id}, sections=${plan.form.length}, motif=${plan.motif.length}`,
          );
          break;
        } catch (error) {
          planFeedback = error instanceof Error ? error.message : String(error);
          log?.(`piano-studio: plan attempt ${planAttempt} rejected: ${planFeedback}`);
        }
      }
      if (!planningUsed) {
        plan = null;
        effectiveStyle = requestedStyle.id !== 'auto' ? requestedStyle : resolveStyle('auto');
        const warning = `主题规划在 ${planAttemptsUsed} 次尝试后仍未通过校验，已降级为直接创作完整乐谱（未使用 plan 蓝图）。`;
        warnings.push(warning);
        log?.(`piano-studio: ${warning}`);
      }
    }

    emit('composing');
    return await runScoreStage({
      effectiveStyle,
      plan,
      planningUsed,
      planAttemptsUsed,
      refined: false,
      warnings,
    });
  } finally {
    deadline.dispose();
  }
}

export { buildPlanPrompts, buildScorePrompts, extractPlanJson, validatePlan };
