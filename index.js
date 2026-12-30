/**
 * Piano Studio Host plugin (v2).
 *
 * Chat-first composition: a prompt creates a style-driven, theme-first piece;
 * follow-up messages refine the previous piece. Renders WAV from Meta Piano
 * samples, engraves a staff SVG/PDF, stores everything locally, and returns
 * only user-facing fields to the browser (raw AI output, injected prompts, and
 * the internal plan never leave the Host API).
 */
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import {
  MAX_DURATION_SEC,
  MIN_DURATION_SEC,
  PLUGIN_VERSION,
  resolveConfig,
} from './lib/config.js';
import { composeScore, ComposerError } from './lib/composer.js';
import { engraveStaff } from './lib/engrave.js';
import { countGuidance } from './lib/prompt.js';
import { STYLES, resolveStyle } from './lib/styles.js';
import { renderScore } from './lib/render.js';
import { installSamplePack } from './lib/sample-pack.js';
import { SampleLibrary } from './lib/samples.js';
import {
  audioInfo,
  countPieces,
  ensureOutputDir,
  isPieceId,
  listPieces,
  newPieceId,
  presentPiece,
  readPiece,
  writePiece,
  writeStaffFiles,
} from './lib/store.js';

export const name = 'piano-studio';
export const inject = ['connection', 'llm'];

const ACTIVE_STATUSES = new Set(['queued', 'downloading', 'planning', 'composing', 'refining', 'rendering', 'engraving']);
const ROUTE_BASE = '/api/piano-studio';
const MAX_BODY_BYTES = 32 * 1024;
const JOB_TTL_MS = 60 * 60 * 1000;

class RequestError extends Error {
  constructor(status, code, message, detail) {
    super(message);
    this.name = 'RequestError';
    this.status = status;
    this.code = code;
    this.detail = detail;
  }
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

function failure(status, code, message, detail) {
  return json({ error: { code, message, ...(detail === undefined ? {} : { detail }) } }, status);
}

function textFailure(status, message) {
  return new Response(message, {
    status,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
  });
}

function round(value, digits = 3) {
  const f = 10 ** digits;
  return Math.round(Number(value) * f) / f;
}

/** Display-only style fields; the composition guidance stays server-side. */
function publicStyle(style) {
  if (!style || typeof style !== 'object') return null;
  return {
    id: style.id,
    nameZh: style.nameZh,
    nameEn: style.nameEn,
    descriptionZh: style.descriptionZh,
    descriptionEn: style.descriptionEn,
  };
}

function withTimeout(promise, ms, code = 'TIMEOUT') {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const error = new Error(`timed out after ${ms}ms`);
      error.code = code;
      reject(error);
    }, ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function sanitizePrompt(value, maxChars) {
  if (typeof value !== 'string') return '';
  return value.replace(/\u0000/gu, '').trim().slice(0, maxChars + 1);
}

function sanitizeFilename(title, id, extension = 'wav') {
  const base = String(title ?? '')
    .replace(/[\\/:*?"<>|\u0000-\u001f]/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim()
    .slice(0, 48);
  return base.length > 0 ? `${base}-${id}.${extension}` : `piano-${id}.${extension}`;
}

function contentDisposition(title, id, extension = 'wav', fallbackPrefix = 'piano') {
  const utf8 = encodeURIComponent(sanitizeFilename(title, id, extension)).replace(/['()*]/gu, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="${fallbackPrefix}-${id}.${extension}"; filename*=UTF-8''${utf8}`;
}

/** Parse one HTTP byte range; returns undefined for no Range, null for an unsatisfiable range. */
function parseRange(header, size) {
  if (header === null || header === undefined || header.trim() === '') return undefined;
  const match = /^bytes=(\d*)-(\d*)$/u.exec(header.trim());
  if (match === null) return null;
  let [, startText, endText] = match;
  if (startText === '' && endText === '') return null;
  let start;
  let end;
  if (startText === '') {
    const suffix = Number(endText);
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return null;
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(startText);
    end = endText === '' ? size - 1 : Number(endText);
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end)) return null;
    if (start > end || start >= size) return null;
    end = Math.min(end, size - 1);
  }
  return { start, end };
}

/**
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @param {Record<string, unknown>} rawConfig
 */
export function apply(ctx, rawConfig = {}) {
  const config = resolveConfig(rawConfig);
  const logger = ctx.logger ?? { info() {}, warn() {}, error() {} };
  const library = new SampleLibrary(config.sampleDir);
  /** @type {Map<string, any>} */
  const jobs = new Map();
  let disposed = false;
  let sampleCache = { at: 0, value: null };
  let modelCache = { key: '', at: 0, value: null };
  // First-run sample pack download state (public installs).
  let sampleInstall = {
    active: false, promise: null, receivedBytes: 0, totalBytes: 0, percent: null,
    error: null, startedAt: null, finishedAt: null,
  };
  const sampleListeners = new Set();

  function resolveModel() {
    let selection;
    try {
      selection = ctx.get('agentDefaultModel')?.currentSelection?.();
    } catch {
      selection = undefined;
    }
    const provider = config.provider ?? selection?.provider ?? 'deepseek-account';
    const model = config.model ?? selection?.model ?? 'deepseek-flash';
    const usingDefaultRoute = config.provider === undefined && config.model === undefined;
    const reasoningEffort = usingDefaultRoute && typeof selection?.reasoningEffort === 'string' ? selection.reasoningEffort : undefined;
    return {
      provider,
      model,
      reasoningEffort,
      source: usingDefaultRoute ? (selection !== undefined ? 'default' : 'fallback') : 'config',
    };
  }

  async function getSamples({ force = false } = {}) {
    const fresh = Date.now() - sampleCache.at < 10000;
    if (!force && fresh && sampleCache.value?.ready === true) return sampleCache.value;
    if (!force && fresh && sampleCache.value !== null && Date.now() - sampleCache.at < 1500) return sampleCache.value;
    let value;
    try {
      value = await library.scan();
    } catch (error) {
      value = {
        ready: false,
        dir: config.sampleDir,
        found: 0,
        expected: 352,
        missing: [],
        layers: [1, 2, 3, 4],
        error: error instanceof Error ? error.message : String(error),
      };
    }
    sampleCache = { at: Date.now(), value };
    return value;
  }

  function sampleDownloadView() {
    return {
      configured: Boolean(config.samplePackUrl),
      auto: config.autoDownloadSamples === true,
      active: sampleInstall.active === true,
      receivedBytes: sampleInstall.receivedBytes ?? 0,
      totalBytes: sampleInstall.totalBytes ?? 0,
      percent: sampleInstall.percent ?? null,
      error: sampleInstall.error ?? null,
      ...(sampleInstall.startedAt === null ? {} : { startedAt: sampleInstall.startedAt }),
      ...(sampleInstall.finishedAt === null ? {} : { finishedAt: sampleInstall.finishedAt }),
    };
  }

  function startSampleInstall() {
    if (sampleInstall.promise) return sampleInstall.promise;
    if (!config.samplePackUrl || !config.autoDownloadSamples) return null;
    sampleInstall = {
      active: true, promise: null, receivedBytes: 0, totalBytes: 0, percent: null,
      error: null, startedAt: Date.now(), finishedAt: null,
    };
    const notify = (progress) => {
      sampleInstall.receivedBytes = Number(progress?.receivedBytes) || 0;
      sampleInstall.totalBytes = Number(progress?.totalBytes) || 0;
      sampleInstall.percent = Number.isFinite(progress?.percent) ? progress.percent : null;
      for (const listener of sampleListeners) {
        try { listener(progress); } catch { /* listener failures must not abort the install */ }
      }
    };
    const promise = (async () => {
      try {
        logger.info?.(`piano-studio: downloading sample pack from ${config.samplePackUrl}`);
        await installSamplePack({
          url: config.samplePackUrl,
          sha256: config.samplePackSha256,
          sampleDir: config.sampleDir,
          timeoutMs: config.sampleDownloadTimeoutMs,
          onProgress: notify,
        });
        sampleCache = { at: 0, value: null };
        sampleInstall.active = false;
        sampleInstall.finishedAt = Date.now();
        sampleInstall.percent = 1;
        const samples = await getSamples({ force: true });
        if (!samples.ready) {
          throw new Error(`sample pack extracted but samples are incomplete (${samples.found}/${samples.expected})`);
        }
        logger.info?.(`piano-studio: sample pack installed (${samples.found}/${samples.expected})`);
        return samples;
      } catch (error) {
        sampleInstall.active = false;
        sampleInstall.finishedAt = Date.now();
        sampleInstall.error = error instanceof Error ? error.message : String(error);
        throw error;
      } finally {
        sampleInstall.promise = null;
      }
    })();
    sampleInstall.promise = promise;
    return promise;
  }

  /**
   * Return ready samples; when a sample pack is configured and the local folder
   * is incomplete, start/await the download (optionally reporting progress).
   */
  async function ensureSamples(onProgress) {
    let samples = await getSamples();
    if (samples.ready) return samples;
    if (!config.samplePackUrl || !config.autoDownloadSamples) return samples;
    if (typeof onProgress === 'function') {
      sampleListeners.add(onProgress);
      try {
        onProgress({
          receivedBytes: sampleInstall.receivedBytes ?? 0,
          totalBytes: sampleInstall.totalBytes ?? 0,
          percent: sampleInstall.percent ?? null,
        });
      } catch { /* ignore listener errors */ }
    }
    try {
      const promise = startSampleInstall();
      if (promise) await promise;
    } finally {
      if (typeof onProgress === 'function') sampleListeners.delete(onProgress);
    }
    return getSamples({ force: true });
  }

  async function inspectModel({ force = false } = {}) {
    const selected = resolveModel();
    const key = `${selected.provider}\u0000${selected.model}`;
    const cacheTtl = modelCache.value?.listed === true ? 30000 : 5000;
    if (!force && modelCache.key === key && Date.now() - modelCache.at < cacheTtl && modelCache.value !== null) {
      return modelCache.value;
    }
    let value;
    try {
      const models = await withTimeout(ctx.llm.listModels(selected.provider), 2500, 'MODEL_CHECK_TIMEOUT');
      const found = models.find((entry) => entry.id === selected.model);
      let warningCode;
      let warning;
      if (models.length === 0) {
        warningCode = 'MODEL_EMPTY';
        warning = '未发现可用模型，请确认 DSH 中的 DeepSeek 账号已登录。';
      } else if (found === undefined) {
        warningCode = 'MODEL_MISSING';
        warning = `DSH 默认模型 ${selected.model} 当前不在可用列表中，请检查 DSH 的模型设置。`;
      }
      value = {
        provider: selected.provider,
        model: selected.model,
        name: found?.name ?? selected.model,
        reasoningEffort: selected.reasoningEffort ?? null,
        source: selected.source,
        listed: found !== undefined,
        ...(warningCode === undefined ? {} : { warningCode, warning }),
      };
    } catch (error) {
      const code = error && typeof error === 'object' && typeof error.code === 'string' ? error.code : 'UNKNOWN';
      const signInProblem = ['ACCOUNT_SIGN_IN_REQUIRED', 'ACCOUNT_TOKEN_INVALID', 'AUTH', 'MISSING_CREDENTIAL', 'INVALID_CREDENTIAL', 'NO_CREDENTIAL_STORE'].includes(code);
      value = {
        provider: selected.provider,
        model: selected.model,
        name: selected.model,
        reasoningEffort: selected.reasoningEffort ?? null,
        source: selected.source,
        listed: null,
        ...(signInProblem ? { warningCode: 'SIGN_IN_REQUIRED', warning: 'DeepSeek 账号尚未登录或登录已失效，请先在 DSH 中登录。' } : {}),
      };
    }
    modelCache = { key, at: Date.now(), value };
    return value;
  }

  function cachedModelName(provider, model) {
    if (modelCache.value && modelCache.value.provider === provider && modelCache.value.model === model) return modelCache.value.name;
    return model;
  }

  function cleanupJobs() {
    const now = Date.now();
    for (const [id, job] of jobs) {
      if (!ACTIVE_STATUSES.has(job.status) && job.finishedAt !== undefined && now - job.finishedAt > JOB_TTL_MS) jobs.delete(id);
    }
  }

  function activeJobCount() {
    let count = 0;
    for (const job of jobs.values()) if (ACTIVE_STATUSES.has(job.status)) count += 1;
    return count;
  }

  function jobView(job) {
    return {
      id: job.id,
      status: job.status,
      stage: job.stage,
      progress: job.progress,
      elapsedMs: (job.finishedAt ?? Date.now()) - job.startedAt,
      createdAt: job.createdAt,
      prompt: job.prompt,
      style: job.style,
      durationTargetSec: job.durationSec,
      basePieceId: job.basePieceId ?? null,
      ...(job.result === undefined ? {} : { result: job.result }),
      ...(job.error === undefined ? {} : { error: job.error }),
    };
  }

  function createJob({ prompt, style, durationSec, base, basePieceId, rootPrompt }) {
    const now = Date.now();
    const job = {
      id: newPieceId(),
      prompt,
      style,
      durationSec,
      base,
      basePieceId: basePieceId ?? null,
      rootPrompt,
      status: base ? 'refining' : 'planning',
      stage: base ? 'refining' : 'planning',
      progress: 0,
      startedAt: now,
      createdAt: new Date(now).toISOString(),
      controller: new AbortController(),
    };
    jobs.set(job.id, job);
    return job;
  }

  function buildMetadata({ job, composed, rendered, model, guidance, staff, staffError }) {
    const { score } = composed;
    const { stats } = rendered;
    return {
      version: 2,
      id: job.id,
      createdAt: new Date().toISOString(),
      prompt: job.prompt,
      rootPrompt: job.rootPrompt,
      parentId: job.basePieceId ?? null,
      refined: composed.refined === true,
      durationTargetSec: job.durationSec,
      durationSec: round(stats.compositionSec, 3),
      audioDurationSec: round(stats.audioDurationSec, 3),
      title: score.title,
      description: score.description,
      tempo: score.tempo,
      timeSignature: score.timeSignature,
      key: score.key,
      totalBeats: score.totalBeats,
      endBeat: round(score.endBeat, 3),
      noteCount: score.noteCount,
      style: publicStyle(composed.style),
      model: {
        provider: model.provider,
        model: model.model,
        name: model.name,
        reasoningEffort: model.reasoningEffort ?? null,
      },
      attempts: composed.attempts,
      planAttempts: composed.planAttempts,
      planningUsed: composed.planningUsed === true,
      warnings: composed.warnings ?? [],
      // Internal debugging fields (stripped by presentPiece before reaching the browser).
      plan: composed.plan ?? null,
      notation: score,
      rawOutput: composed.rawOutput,
      systemPrompt: composed.systemPrompt,
      userPrompt: composed.userPrompt,
      usage: composed.usage ?? null,
      audio: {
        file: `${job.id}.wav`,
        bytes: rendered.wav.byteLength,
        sampleRate: stats.sampleRate,
        channels: stats.channels,
        bitDepth: stats.bitDepth,
        durationSec: round(stats.audioDurationSec, 3),
      },
      stats: {
        peak: round(stats.peak, 4),
        noteRange: stats.noteRange,
        velocityRange: stats.velocityRange,
        layersUsed: stats.layersUsed,
        frames: stats.frames,
      },
      staff: staff ?? null,
      ...(staffError === undefined ? {} : { staffError }),
      target: {
        durationSec: job.durationSec,
        minNotes: guidance.minNotes,
        idealMin: guidance.idealMin,
        idealMax: guidance.idealMax,
        maxNotes: guidance.maxNotes,
      },
      generationMs: Date.now() - job.startedAt,
    };
  }

  async function runJob(job) {
    const model = resolveModel();
    const guidance = countGuidance(job.durationSec, config.maxNotes);
    try {
      if (disposed) return;
      job.progress = 0;

      let samples = await getSamples();
      if (!samples.ready && config.samplePackUrl && config.autoDownloadSamples) {
        job.status = 'downloading';
        job.stage = 'downloading';
        job.progress = 0;
        samples = await ensureSamples((progress) => {
          if (job.status !== 'downloading') return;
          if (Number.isFinite(progress?.percent)) job.progress = Math.min(1, Math.max(0, progress.percent));
        });
      }
      if (!samples.ready) {
        throw new ComposerError('钢琴采样尚未就绪，请检查采样目录配置后重试。', {
          code: 'SAMPLES_NOT_READY',
          detail: samples.error ?? `found ${samples.found}/${samples.expected}`,
        });
      }

      job.status = job.base ? 'refining' : 'planning';
      job.stage = job.status;
      const composed = await composeScore({
        llm: ctx.llm,
        provider: model.provider,
        model: model.model,
        reasoningEffort: model.reasoningEffort,
        prompt: job.prompt,
        style: job.style.id,
        durationSec: job.durationSec,
        maxNotes: config.maxNotes,
        maxTokens: config.maxOutputTokens,
        planMaxTokens: config.planMaxTokens,
        temperature: config.temperature,
        timeoutMs: config.generationTimeoutMs,
        maxAttempts: config.maxAttempts,
        planAttempts: config.planAttempts,
        maxDurationSec: config.maxDurationSec,
        base: job.base,
        onStage: (stage) => {
          if (disposed || job.controller.signal.aborted) return;
          if (stage === 'planning' || stage === 'composing' || stage === 'refining') {
            job.status = stage;
            job.stage = stage;
          }
        },
        signal: job.controller.signal,
        log: (message) => logger.info?.(message),
      });
      if (disposed) return;
      if (job.controller.signal.aborted) {
        job.status = 'cancelled';
        job.stage = 'cancelled';
        job.error = { code: 'CANCELLED', message: '已停止生成。' };
        job.finishedAt = Date.now();
        return;
      }

      job.status = 'rendering';
      job.stage = 'rendering';
      job.progress = 0;
      const rendered = await renderScore({
        score: composed.score,
        library,
        releaseSec: config.renderReleaseSec,
        targetPeak: config.targetPeak,
        metadata: { software: 'KeyloAI', artist: 'mybough', comment: 'Generated by KeyloAI' },
        signal: job.controller.signal,
        onProgress: (ratio) => {
          if (job.status === 'rendering' && Number.isFinite(ratio)) job.progress = Math.min(1, Math.max(0, ratio));
        },
      });
      if (disposed) return;
      if (job.controller.signal.aborted) {
        job.status = 'cancelled';
        job.stage = 'cancelled';
        job.error = { code: 'CANCELLED', message: '已停止生成。' };
        job.finishedAt = Date.now();
        return;
      }

      await ensureOutputDir(config.outputDir);

      // Engrave after audio; a staff failure must not discard the rendered WAV.
      let staff = null;
      let staffError;
      if (config.engraveStaff) {
        job.status = 'engraving';
        job.stage = 'engraving';
        job.progress = 1;
        try {
          const styleName = composed.style?.nameZh ?? '自动';
          const engraved = await engraveStaff(
            composed.score,
            {
              title: composed.score.title,
              description: composed.score.description,
              styleName,
              createdAt: new Date().toISOString(),
              durationSec: composed.score.actualSec,
            },
            // Pure black grand staff (no register colours, no prompt/meta text).
            // Store the full SVG: the staff tab shows every page so the playback
            // playhead can follow the music across page breaks.
            { previewMaxPages: 1000 },
          );
          await writeStaffFiles(config.outputDir, job.id, { previewSvg: engraved.previewSvg, pdf: engraved.pdf });
          staff = {
            svgFile: `${job.id}.staff.svg`,
            pdfFile: `${job.id}.staff.pdf`,
            pages: engraved.pages ?? null,
            previewPages: engraved.svgPages ?? null,
            timeline: Array.isArray(engraved.timeline) ? engraved.timeline : null,
          };
        } catch (error) {
          staffError = error instanceof Error ? error.message : String(error);
          logger.warn?.(`piano-studio: staff engraving failed for ${job.id}: ${staffError}`);
        }
      }
      if (disposed) return;
      if (job.controller.signal.aborted) {
        job.status = 'cancelled';
        job.stage = 'cancelled';
        job.error = { code: 'CANCELLED', message: '已停止生成。' };
        job.finishedAt = Date.now();
        return;
      }

      const meta = buildMetadata({
        job,
        composed,
        rendered,
        model: { ...model, name: cachedModelName(model.provider, model.model) },
        guidance,
        staff,
        staffError,
      });
      await writePiece(config.outputDir, job.id, rendered.wav, meta);
      job.piece = meta;
      job.result = presentPiece(meta);
      job.status = 'done';
      job.stage = 'done';
      job.progress = 1;
      job.finishedAt = Date.now();
      logger.info?.(`piano-studio: rendered ${job.id} (${meta.noteCount} notes, ${meta.durationSec}s, style=${meta.style?.id}, attempts=${meta.attempts}, calls=${meta.usage?.calls ?? '?'}, ${job.finishedAt - job.startedAt}ms)`);
    } catch (error) {
      if (disposed) return;
      job.finishedAt = Date.now();
      if (job.controller.signal.aborted || error?.code === 'ABORTED' || error?.name === 'AbortError') {
        job.status = 'cancelled';
        job.stage = 'cancelled';
        job.error = { code: 'CANCELLED', message: '已停止生成。' };
        return;
      }
      if (error instanceof ComposerError) {
        job.status = 'error';
        job.stage = 'error';
        job.error = {
          code: error.code,
          message: error.userMessage,
          ...(error.detail === undefined ? {} : { detail: error.detail }),
          ...(error.usage === undefined ? {} : { usage: error.usage }),
        };
        logger.warn?.(`piano-studio: job ${job.id} failed (${error.code}): ${error.detail ?? error.message}`);
        return;
      }
      job.status = 'error';
      job.stage = 'error';
      job.error = {
        code: error?.code ?? 'INTERNAL',
        message: '生成失败，请稍后重试。',
        detail: error instanceof Error ? error.message : String(error),
      };
      logger.warn?.(`piano-studio: job ${job.id} crashed: ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
    }
  }

  async function readBody(request) {
    const text = await request.text();
    if (Buffer.byteLength(text, 'utf8') > MAX_BODY_BYTES) {
      throw new RequestError(413, 'BODY_TOO_LARGE', '请求内容过大。');
    }
    if (text.trim().length === 0) return {};
    try {
      const parsed = JSON.parse(text);
      if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not an object');
      return parsed;
    } catch {
      throw new RequestError(400, 'INVALID_BODY', '请求格式不正确，需要 JSON 对象。');
    }
  }

  async function parseRequest(body) {
    const prompt = sanitizePrompt(body.prompt, config.maxPromptChars);
    if (prompt.length === 0) throw new RequestError(400, 'PROMPT_REQUIRED', '请先输入你想听的钢琴曲描述，或想怎么修改上一首。');
    if (prompt.length > config.maxPromptChars) {
      throw new RequestError(400, 'PROMPT_TOO_LONG', `提示词过长，最多 ${config.maxPromptChars} 个字符。`);
    }

    let base = null;
    let basePieceId = null;
    if (typeof body.basePieceId === 'string' && body.basePieceId.trim().length > 0) {
      basePieceId = body.basePieceId.trim();
      if (!isPieceId(basePieceId)) throw new RequestError(400, 'INVALID_BASE', '上一首作品编号不正确。');
      const baseMeta = await readPiece(config.outputDir, basePieceId);
      if (baseMeta === undefined) {
        throw new RequestError(404, 'BASE_NOT_FOUND', '要修改的上一首作品不存在，可能已被移除；请开始新作品。');
      }
      if (!baseMeta.notation || !Array.isArray(baseMeta.notation.notes)) {
        throw new RequestError(422, 'BASE_NOT_PLAYABLE', '上一首作品缺少乐谱数据，无法继续修改。');
      }
      const baseStyle = typeof baseMeta.style === 'string'
        ? { id: baseMeta.style, nameZh: baseMeta.style, nameEn: baseMeta.style, descriptionZh: '', descriptionEn: '' }
        : (baseMeta.style ?? null);
      base = {
        id: baseMeta.id,
        title: baseMeta.title,
        prompt: baseMeta.prompt,
        rootPrompt: baseMeta.rootPrompt ?? baseMeta.prompt,
        style: baseStyle,
        plan: baseMeta.plan ?? null,
        notation: baseMeta.notation,
        durationSec: baseMeta.durationTargetSec,
      };
    }

    const requestedStyle = body.style === undefined || body.style === null || body.style === ''
      ? (base?.style?.id ?? 'auto')
      : String(body.style);
    const style = resolveStyle(requestedStyle);

    const numeric = Number(body.durationSec);
    const rawDuration = Number.isFinite(numeric) ? numeric : (base?.durationSec ?? config.defaultDurationSec);
    const durationSec = Math.min(config.maxDurationSec, Math.max(MIN_DURATION_SEC, Math.round(rawDuration)));
    const rootPrompt = base ? base.rootPrompt : prompt;

    return { prompt, style, durationSec, base, basePieceId, rootPrompt };
  }

  async function handleGenerate(request) {
    const body = await readBody(request);
    const parsed = await parseRequest(body);
    const samples = await getSamples();
    const canDownload = Boolean(config.samplePackUrl) && config.autoDownloadSamples === true;
    if (!samples.ready && !canDownload) {
      return failure(503, 'SAMPLES_NOT_READY', '钢琴采样尚未就绪，无法生成。请检查插件配置中的采样目录，或配置 samplePackUrl 让插件自动下载。', samples.error);
    }
    try {
      await ensureOutputDir(config.outputDir);
    } catch (error) {
      return failure(503, 'OUTPUT_NOT_WRITABLE', '输出目录不可写，无法保存作品。请检查插件配置中的输出目录。', error instanceof Error ? error.message : String(error));
    }
    cleanupJobs();
    if (activeJobCount() >= config.maxConcurrentJobs) {
      return failure(429, 'BUSY', '当前已有作品正在生成，请稍候再试。');
    }
    const job = createJob(parsed);
    void runJob(job);
    return json({
      jobId: job.id,
      status: job.status,
      durationSec: job.durationSec,
      style: job.style,
      basePieceId: job.basePieceId ?? null,
    }, 202);
  }

  async function handleJob(request) {
    const id = new URL(request.url).searchParams.get('id');
    if (!isPieceId(id)) return failure(400, 'INVALID_ID', '作品编号不正确。');
    cleanupJobs();
    const job = jobs.get(id);
    if (job === undefined) return failure(404, 'JOB_NOT_FOUND', '没有找到这次生成任务，可能已过期，请重新生成。');
    return json(jobView(job));
  }

  async function handleCancel(request) {
    const body = await readBody(request);
    const id = typeof body.jobId === 'string' ? body.jobId : '';
    if (!isPieceId(id)) return failure(400, 'INVALID_ID', '作品编号不正确。');
    const job = jobs.get(id);
    if (job === undefined) return failure(404, 'JOB_NOT_FOUND', '没有找到这次生成任务。');
    if (ACTIVE_STATUSES.has(job.status)) job.controller.abort(new Error('cancelled by user'));
    return json({ ok: true, id, status: job.status });
  }

  async function handleHistory() {
    const items = await listPieces(config.outputDir, config.historyLimit);
    return json({ items, limit: config.historyLimit });
  }

  async function handlePiece(request) {
    const id = new URL(request.url).searchParams.get('id');
    if (!isPieceId(id)) return failure(400, 'INVALID_ID', '作品编号不正确。');
    const meta = await readPiece(config.outputDir, id);
    if (meta === undefined) return failure(404, 'PIECE_NOT_FOUND', '没有找到这首作品。');
    const info = await audioInfo(config.outputDir, id);
    if (info === undefined) return failure(404, 'AUDIO_NOT_FOUND', '作品音频文件不存在。');
    return json({ piece: presentPiece(meta) });
  }

  async function handleStatus() {
    const [samples, model, historyCount] = await Promise.all([
      getSamples(),
      inspectModel(),
      countPieces(config.outputDir),
    ]);
    if (!samples.ready && config.samplePackUrl && config.autoDownloadSamples) {
      void startSampleInstall().catch((error) => logger.warn?.(`piano-studio: sample pack install failed: ${error instanceof Error ? error.message : String(error)}`));
    }
    return json({
      ok: true,
      version: PLUGIN_VERSION,
      ready: samples.ready === true,
      samples: {
        dir: config.sampleDir,
        found: samples.found,
        expected: samples.expected,
        missingCount: Array.isArray(samples.missing) ? samples.missing.length : 0,
        missing: Array.isArray(samples.missing) ? samples.missing.slice(0, 8) : [],
        layers: samples.layers ?? [1, 2, 3, 4],
        ...(samples.error === undefined ? {} : { error: samples.error }),
        download: sampleDownloadView(),
      },
      model,
      styles: STYLES.map(publicStyle),
      durations: {
        options: config.durationOptions,
        default: config.defaultDurationSec,
        min: MIN_DURATION_SEC,
        max: config.maxDurationSec,
      },
      limits: {
        maxPromptChars: config.maxPromptChars,
        maxNotes: config.maxNotes,
        maxDurationSec: config.maxDurationSec,
        maxConcurrentJobs: config.maxConcurrentJobs,
      },
      features: {
        refine: true,
        themeFirst: true,
        tokenUsage: true,
        staffPdf: config.engraveStaff,
        rollPng: true,
      },
      history: { limit: config.historyLimit, count: historyCount },
      outputDir: config.outputDir,
    });
  }

  async function handleAudio(request) {
    const url = new URL(request.url);
    const id = url.searchParams.get('id');
    if (!isPieceId(id)) return textFailure(400, 'invalid id');
    const download = url.searchParams.get('download') === '1';
    const meta = await readPiece(config.outputDir, id);
    if (meta === undefined) return textFailure(404, 'not found');
    const info = await audioInfo(config.outputDir, id);
    if (info === undefined) return textFailure(404, 'not found');
    let headerSize;
    try {
      headerSize = (await stat(info.file)).size;
    } catch {
      return textFailure(404, 'not found');
    }
    const rangeHeader = request.headers.get('range');
    const range = parseRange(rangeHeader, headerSize);
    if (range === null) {
      return new Response(request.method === 'HEAD' ? null : 'range not satisfiable', {
        status: 416,
        headers: { 'Content-Range': `bytes */${headerSize}`, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' },
      });
    }
    let start = 0;
    let end = headerSize - 1;
    if (range !== undefined) {
      start = range.start;
      end = range.end;
    }
    let bytes;
    try {
      bytes = await readFile(info.file);
    } catch {
      return textFailure(404, 'not found');
    }
    const chunk = bytes.subarray(start, end + 1);
    const headers = {
      'Content-Type': 'audio/wav',
      'Accept-Ranges': 'bytes',
      'Content-Length': String(chunk.byteLength),
      'Cache-Control': 'private, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
      ...(download ? { 'Content-Disposition': contentDisposition(meta.title, id, 'wav') } : {}),
      ...(range === undefined ? {} : { 'Content-Range': `bytes ${start}-${end}/${headerSize}` }),
    };
    return new Response(request.method === 'HEAD' ? null : chunk, {
      status: range === undefined ? 200 : 206,
      headers,
    });
  }

  async function handleStaff(request) {
    const url = new URL(request.url);
    const id = url.searchParams.get('id');
    if (!isPieceId(id)) return textFailure(400, 'invalid id');
    const format = url.searchParams.get('format') === 'pdf' ? 'pdf' : 'svg';
    const download = url.searchParams.get('download') === '1';
    const meta = await readPiece(config.outputDir, id);
    if (meta === undefined || !meta.staff) return textFailure(404, 'not found');
    const file = path.join(config.outputDir, format === 'pdf' ? `${id}.staff.pdf` : `${id}.staff.svg`);
    let info;
    try {
      info = await stat(file);
    } catch {
      return textFailure(404, 'not found');
    }
    let bytes;
    try {
      bytes = await readFile(file);
    } catch {
      return textFailure(404, 'not found');
    }
    const headers = {
      'Content-Type': format === 'pdf' ? 'application/pdf' : 'image/svg+xml; charset=utf-8',
      'Content-Length': String(bytes.byteLength),
      'Cache-Control': 'private, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
      ...(download
        ? { 'Content-Disposition': contentDisposition(meta.title, id, format === 'pdf' ? 'pdf' : 'svg', 'piano-score') }
        : {}),
    };
    return new Response(request.method === 'HEAD' ? null : bytes, { headers });
  }

  function route(handler, label) {
    return async (request) => {
      try {
        return await handler(request);
      } catch (error) {
        if (error instanceof RequestError) return failure(error.status, error.code, error.message, error.detail);
        logger.warn?.(`piano-studio: ${label} failed: ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
        return failure(500, 'INTERNAL', '服务器内部错误，请稍后重试。', error instanceof Error ? error.message : String(error));
      }
    };
  }

  function registerRoute(suffix, methods, handler, label) {
    const routePath = `${ROUTE_BASE}/${suffix}`;
    ctx.effect(
      () => ctx.connection.fetch.register({
        path: routePath,
        methods,
        requestBody: 'buffered',
        fetch: route(handler, label),
      }),
      `piano-studio: ${routePath}`,
    );
  }

  registerRoute('status', ['GET'], handleStatus, 'status');
  registerRoute('generate', ['POST'], handleGenerate, 'generate');
  registerRoute('job', ['GET'], handleJob, 'job');
  registerRoute('cancel', ['POST'], handleCancel, 'cancel');
  registerRoute('history', ['GET'], handleHistory, 'history');
  registerRoute('piece', ['GET'], handlePiece, 'piece');
  registerRoute('audio', ['GET', 'HEAD'], handleAudio, 'audio');
  registerRoute('staff', ['GET', 'HEAD'], handleStaff, 'staff');

  ctx.effect(() => () => {
    disposed = true;
    for (const job of jobs.values()) {
      if (ACTIVE_STATUSES.has(job.status)) {
        try { job.controller.abort(new Error('plugin unloaded')); } catch { /* already aborted */ }
      }
    }
    jobs.clear();
    library.clearCache?.();
  }, 'piano-studio: jobs and sample cache');

  void ensureSamples().catch((error) => logger.warn?.(`piano-studio: sample setup failed: ${error instanceof Error ? error.message : String(error)}`));
  void inspectModel().catch(() => {});
  logger.info?.(`piano-studio: routes ready at ${ROUTE_BASE} (${PLUGIN_VERSION}; samples: ${config.sampleDir})`);
}
