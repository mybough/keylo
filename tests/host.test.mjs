/**
 * Host v2 integration test: mounts the plugin against a mock Cordis context and
 * a deterministic fake model stream (plan -> score -> refine), then exercises
 * the real routes: status, generate, job, history, piece, staff, range audio,
 * retry/refine, token usage, raw-field stripping, and cleanup.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { apply } from '../index.js';
import { expectedSamples } from '../lib/notes.js';

const SAMPLE_DIR = process.env.PIANO_SAMPLE_DIR
  ?? process.env.KEYLO_SAMPLE_DIR
  ?? path.resolve(process.cwd(), '..', 'piano-studio-data', 'samples');

function makeScore(overrides = {}) {
  const notes = [];
  for (let bar = 0; bar < 7; bar += 1) {
    const base = bar * 4;
    notes.push({ pitch: 'D2', start: base, duration: 2, velocity: 46 });
    notes.push({ pitch: 'A2', start: base + 2, duration: 2, velocity: 42 });
    for (let beat = 0; beat < 4; beat += 1) {
      notes.push({
        pitch: ['D4', 'F4', 'A4', 'C5'][(bar + beat) % 4],
        start: base + beat,
        duration: 0.75,
        velocity: 56 + beat * 9,
      });
    }
  }
  notes.push({ pitch: 'D2', start: 28, duration: 2, velocity: 48 });
  notes.push({ pitch: 'D4', start: 28, duration: 2, velocity: 70 });
  notes.push({ pitch: 'A4', start: 28, duration: 2, velocity: 72 });
  return {
    title: overrides.title ?? '雨夜测试曲',
    description: '用于验证完整生成链路。',
    tempo: 60,
    timeSignature: '4/4',
    key: 'D minor',
    totalBeats: 30,
    notes,
  };
}

function makePlan(style = 'cinematic') {
  return {
    style,
    title: '雨夜测试曲',
    description: '雨声里的主题与回声。',
    tempo: 60,
    timeSignature: '4/4',
    key: 'D minor',
    totalBeats: 30,
    form: [
      { name: '引子', start: 0, duration: 4, energy: '低', focus: '低音动机' },
      { name: '主题', start: 4, duration: 12, energy: '中', focus: '完整主题' },
      { name: '高潮', start: 16, duration: 8, energy: '高', focus: '高音长音' },
      { name: '尾声', start: 24, duration: 6, energy: '低', focus: '主题回归' },
    ],
    motif: [
      { pitch: 'D4', start: 0, duration: 1, velocity: 68 },
      { pitch: 'F4', start: 1, duration: 1, velocity: 72 },
      { pitch: 'A4', start: 2, duration: 1.5, velocity: 76 },
      { pitch: 'G4', start: 3.5, duration: 0.5, velocity: 66 },
    ],
    theme: 'D–F–A–G 的拱形主题，呈示、加花、再现。',
    harmony: [{ start: 0, duration: 30, progression: 'i – VI – III – VII' }],
    climax: '第 16–24 拍高音长音与八度旋律。',
    ending: '主题动机回到低音，落在主和弦。',
  };
}

function mount({ score = makeScore(), retryFirst = false } = {}) {
  const routes = new Map();
  const disposers = [];
  const calls = [];
  let scoreCalls = 0;
  let planCalls = 0;
  const ctx = {
    logger: { info() {}, warn() {}, error() {} },
    effect(fn) {
      const result = fn();
      if (typeof result === 'function') disposers.push(result);
      return result;
    },
    get(name) {
      if (name === 'agentDefaultModel') {
        return { currentSelection: () => ({ provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'low' }) };
      }
      return undefined;
    },
    llm: {
      async listModels() {
        return [{ provider: 'deepseek-account', id: 'deepseek-flash', name: 'DeepSeek-V4.1-Flash' }];
      },
      async *stream(options) {
        calls.push(options);
        const system = String(options.system ?? '');
        const isPlan = system.includes('【唯一输出格式：plan】');
        let text;
        let usage;
        if (isPlan) {
          planCalls += 1;
          text = JSON.stringify(makePlan('cinematic'));
          usage = { inputTokens: 200, outputTokens: 180, totalTokens: 380 };
        } else {
          scoreCalls += 1;
          const invalid = retryFirst && scoreCalls === 1 && calls.length < 4;
          text = invalid ? 'not json at all' : JSON.stringify(score);
          usage = { inputTokens: 900, outputTokens: 1200, totalTokens: 2100 };
        }
        for (let at = 0; at < text.length; at += 137) {
          yield { type: 'text-delta', index: 0, text: text.slice(at, at + 137) };
        }
        yield { type: 'usage', usage };
        yield { type: 'finish', reason: { kind: 'stop' } };
      },
    },
    connection: {
      fetch: {
        register(route) {
          routes.set(route.path, route);
          return async () => { routes.delete(route.path); };
        },
      },
    },
  };
  return {
    ctx, routes, calls, disposers,
    async call(pathname, init) {
      const route = routes.get(pathname.split('?')[0]);
      assert.ok(route, `route ${pathname} is registered`);
      return route.fetch(new Request(`http://127.0.0.1:1${pathname}`, init));
    },
    async dispose() {
      for (const disposer of disposers.reverse()) {
        try { await disposer(); } catch { /* already disposed */ }
      }
    },
  };
}

async function waitForJob(host, jobId, timeoutMs = 45000) {
  const started = Date.now();
  for (;;) {
    const response = await host.call(`/api/piano-studio/job?id=${jobId}`);
    assert.equal(response.status, 200);
    const data = await response.json();
    if (data.status === 'done' || data.status === 'error' || data.status === 'cancelled') return data;
    if (Date.now() - started > timeoutMs) throw new Error(`job ${jobId} did not settle in ${timeoutMs}ms (status ${data.status})`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

const hasSamples = existsSync(SAMPLE_DIR);

test('host v2: plan -> score -> staff -> history -> audio, raw fields stripped', { skip: !hasSamples }, async () => {
  const outputDir = await mkdtemp(path.join(tmpdir(), 'piano-studio-host-'));
  const host = mount();
  try {
    apply(host.ctx, { sampleDir: SAMPLE_DIR, outputDir, maxOutputTokens: 8192, planMaxTokens: 4096, generationTimeoutMs: 30000 });
    const statusResponse = await host.call('/api/piano-studio/status');
    assert.equal(statusResponse.status, 200);
    const status = await statusResponse.json();
    assert.equal(status.version, '1.0.0');
    assert.equal(status.ready, true);
    assert.equal(status.samples.found, 352);
    assert.equal(status.model.name, 'DeepSeek-V4.1-Flash');
    assert.ok(status.styles.some((style) => style.id === 'cinematic'));
    assert.ok(status.durations.options.includes(300));
    assert.equal(status.durations.max, 300);
    assert.equal(status.features.refine, true);
    assert.equal(status.features.staffPdf, true);

    const generate = await host.call('/api/piano-studio/generate', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ prompt: '雨夜窗边，一个人静静听雨', durationSec: 30 }),
    });
    assert.equal(generate.status, 202);
    const { jobId } = await generate.json();
    const job = await waitForJob(host, jobId);
    assert.equal(job.status, 'done', JSON.stringify(job.error));
    assert.equal(job.result.title, '雨夜测试曲');
    assert.equal(job.result.noteCount, 45);
    assert.equal(job.result.durationTargetSec, 30);
    assert.equal(job.result.style.id, 'cinematic', 'auto style resolved from plan');
    assert.equal(job.result.attempts, 1);
    assert.equal(job.result.planAttempts, 1);
    assert.equal(job.result.planningUsed, true);
    assert.equal(job.result.refined, false);
    assert.equal(job.result.usage.totalTokens, 380 + 2100);
    assert.equal(job.result.usage.calls, 2);
    assert.match(job.result.audioUrl, /^api\/piano-studio\/audio\?id=/);
    assert.match(job.result.staffSvgUrl, /^api\/piano-studio\/staff\?id=.*&format=svg/);
    assert.match(job.result.staffPdfUrl, /^api\/piano-studio\/staff\?id=.*&format=pdf&download=1/);
    assert.ok(Array.isArray(job.result.staff.timeline) && job.result.staff.timeline.length >= 8, 'bar playback timeline exposed');
    assert.equal(job.result.staff.pages, job.result.staff.previewPages, 'full SVG stored for the staff tab');
    // Internal debugging fields are not exposed to the browser.
    for (const field of ['rawOutput', 'systemPrompt', 'userPrompt', 'plan']) {
      assert.equal(job.result[field], undefined, `${field} must be stripped from job result`);
    }
    assert.equal(job.result.notation.rawOutput, undefined);

    // Plan call then score call; style prompt and plan injected into the score request.
    assert.equal(host.calls.length, 2);
    assert.match(host.calls[0].system, /【唯一输出格式：plan】/);
    assert.match(host.calls[1].system, /【唯一输出格式：乐谱】/);
    assert.equal(host.calls[0].provider, 'deepseek-account');
    assert.equal(host.calls[0].model, 'deepseek-flash');
    assert.equal(host.calls[0].reasoningEffort, 'low');
    const planUser = host.calls[0].messages[0].content[0].text;
    assert.match(planUser, /<user_prompt>/);
    assert.match(planUser, /雨夜窗边，一个人静静听雨/);
    assert.match(planUser, /目标时长：约 30 秒/);
    const scoreUser = host.calls[1].messages[0].content[0].text;
    assert.match(scoreUser, /创作蓝图/);
    assert.match(scoreUser, /D–F–A–G/);
    assert.match(scoreUser, /雨夜窗边，一个人静静听雨/);

    const wavPath = path.join(outputDir, `${jobId}.wav`);
    const wav = await readFile(wavPath);
    assert.equal(wav.subarray(0, 4).toString('ascii'), 'RIFF');
    assert.equal(wav.subarray(8, 12).toString('ascii'), 'WAVE');
    assert.equal(wav.readUInt16LE(22), 2);
    assert.equal(wav.readUInt32LE(24), 48000);
    assert.equal(wav.readUInt16LE(34), 16);
    const dataEnd = wav.readUInt32LE(40) + 44;
    assert.ok(dataEnd <= wav.length, 'PCM data fits in the file');
    assert.equal(wav.readUInt32LE(4), wav.length - 8, 'RIFF size covers the trailing metadata chunk');
    assert.equal(wav.subarray(dataEnd, dataEnd + 4).toString('ascii'), 'LIST', 'WAV has a LIST metadata chunk after the audio');
    assert.ok(wav.toString('latin1').includes('KeyloAI'), 'WAV metadata is tagged KeyloAI');

    // Staff preview SVG + full PDF, plus auth-protected staff route behavior.
    const svgResponse = await host.call(`/api/piano-studio/staff?id=${jobId}&format=svg`);
    assert.equal(svgResponse.status, 200);
    assert.match(svgResponse.headers.get('content-type'), /image\/svg\+xml/);
    const svgText = await svgResponse.text();
    assert.match(svgText, /<svg/);
    assert.match(svgText, /雨夜测试曲/);
    assert.ok(!svgText.includes('用于验证完整生成链路。') && !svgText.includes('class="description"'), 'AI description is not printed on the staff');
    assert.ok(svgText.includes('class="tempo"'), 'tempo marking engraved');
    assert.ok(svgText.includes('Keylo · 第 1 /'), 'Keylo footer');
    assert.ok(!svgText.includes('雨夜窗边，一个人静静听雨'), 'user prompt/inspiration is not printed on the staff');
    assert.ok(!svgText.includes('class="prompt"') && !svgText.includes('class="meta"'), 'no prompt or metadata subtitle on the staff');
    assert.ok(!/#3B82F6|#0D9488|#7C3AED|#D97706|#DB2777|#0891B2/.test(svgText), 'staff notation is pure black (no register colors)');
    assert.ok(Buffer.from(await (await host.call(`/api/piano-studio/staff?id=${jobId}&format=pdf`)).arrayBuffer()).toString('latin1').includes('KeyloAI'), 'PDF metadata is tagged KeyloAI');
    const pdfResponse = await host.call(`/api/piano-studio/staff?id=${jobId}&format=pdf&download=1`);
    assert.equal(pdfResponse.status, 200);
    assert.equal(pdfResponse.headers.get('content-type'), 'application/pdf');
    assert.match(pdfResponse.headers.get('content-disposition'), /^attachment; filename="piano-score-/);
    const pdfBytes = Buffer.from(await pdfResponse.arrayBuffer());
    assert.equal(pdfBytes.subarray(0, 5).toString('ascii'), '%PDF-');
    assert.ok(pdfBytes.length > 2000);

    // History and piece endpoints expose public fields only.
    const history = await (await host.call('/api/piano-studio/history')).json();
    assert.equal(history.items.length, 1);
    assert.equal(history.items[0].hasStaff, true);
    assert.equal(history.items[0].rawOutput, undefined);
    assert.equal(history.items[0].plan, undefined);
    const piece = await (await host.call(`/api/piano-studio/piece?id=${jobId}`)).json();
    assert.equal(piece.piece.notation.notes.length, 45);
    assert.equal(piece.piece.rawOutput, undefined);
    assert.equal(piece.piece.systemPrompt, undefined);
    assert.equal(piece.piece.userPrompt, undefined);
    assert.equal(piece.piece.plan, undefined);
    // The local JSON sidecar still keeps the debugging fields.
    const meta = JSON.parse(await readFile(path.join(outputDir, `${jobId}.json`), 'utf8'));
    assert.match(meta.rawOutput, /"title":"雨夜测试曲"/);
    assert.match(meta.systemPrompt, /唯一输出格式/);
    assert.ok(meta.plan);
    assert.equal(meta.parentId, null);

    // Audio full/range/HEAD/download + 416.
    const full = await host.call(`/api/piano-studio/audio?id=${jobId}`);
    assert.equal(full.status, 200);
    assert.equal(full.headers.get('content-type'), 'audio/wav');
    assert.equal(Number(full.headers.get('content-length')), wav.length);
    const range = await host.call(`/api/piano-studio/audio?id=${jobId}`, { headers: { range: 'bytes=10-19' } });
    assert.equal(range.status, 206);
    assert.equal(range.headers.get('content-range'), `bytes 10-19/${wav.length}`);
    assert.deepEqual(Buffer.from(await range.arrayBuffer()), wav.subarray(10, 20));
    const download = await host.call(`/api/piano-studio/audio?id=${jobId}&download=1`);
    assert.equal(download.status, 200);
    assert.match(download.headers.get('content-disposition'), /^attachment; filename="piano-/);
    const head = await host.call(`/api/piano-studio/audio?id=${jobId}`, { method: 'HEAD' });
    assert.equal(head.status, 200);
    assert.equal(await head.text(), '');
    const badRange = await host.call(`/api/piano-studio/audio?id=${jobId}`, { headers: { range: 'bytes=999999999-' } });
    assert.equal(badRange.status, 416);

    // Refinement: single score call, base included, parentId/refined set, style inherited.
    const refine = await host.call('/api/piano-studio/generate', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ prompt: '结尾慢一点，更温暖。', basePieceId: jobId }),
    });
    assert.equal(refine.status, 202);
    const refineInfo = await refine.json();
    assert.equal(refineInfo.durationSec, 30);
    const refineJob = await waitForJob(host, refineInfo.jobId);
    assert.equal(refineJob.status, 'done', JSON.stringify(refineJob.error));
    assert.equal(refineJob.result.refined, true);
    assert.equal(refineJob.result.parentId, jobId);
    assert.equal(refineJob.result.style.id, 'cinematic');
    assert.equal(refineJob.result.attempts, 1);
    assert.equal(refineJob.result.planningUsed, false);
    assert.equal(host.calls.length, 3, 'refinement does not call the plan stage');
    const refineUser = host.calls[2].messages[0].content[0].text;
    assert.match(refineUser, /结尾慢一点，更温暖/);
    assert.match(refineUser, /上一首|原始|当前/);
    assert.match(refineUser, /"notes"/);
    assert.equal(refineJob.result.usage.calls, 1);
    assert.equal(refineJob.result.usage.totalTokens, 2100);

    const badBase = await host.call('/api/piano-studio/generate', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ prompt: '改一下', basePieceId: '20260101-000000-abcdef' }),
    });
    assert.equal(badBase.status, 404);
    assert.equal((await badBase.json()).error.code, 'BASE_NOT_FOUND');
  } finally {
    await host.dispose();
    await rm(outputDir, { recursive: true, force: true });
  }
});

test('host v2: malformed first score is retried once with feedback', { skip: !hasSamples }, async () => {
  const outputDir = await mkdtemp(path.join(tmpdir(), 'piano-studio-retry-'));
  const host = mount({ retryFirst: true });
  try {
    apply(host.ctx, { sampleDir: SAMPLE_DIR, outputDir, maxOutputTokens: 8192, planMaxTokens: 4096, generationTimeoutMs: 30000 });
    const generate = await host.call('/api/piano-studio/generate', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ prompt: '清晨薄雾里的森林', durationSec: 30 }),
    });
    assert.equal(generate.status, 202);
    const { jobId } = await generate.json();
    const job = await waitForJob(host, jobId);
    assert.equal(job.status, 'done', JSON.stringify(job.error));
    assert.equal(job.result.attempts, 2);
    assert.equal(job.result.planAttempts, 1);
    assert.equal(host.calls.length, 3, 'plan + failed score + retried score');
    const retryUser = host.calls[2].messages[0].content[0].text;
    assert.match(retryUser, /上一次输出未通过校验/);
    assert.match(retryUser, /不是合法 JSON|未找到 JSON/);
    // Usage includes all three calls.
    assert.equal(job.result.usage.calls, 3);
    assert.equal(job.result.usage.totalTokens, 380 + 2100 + 2100);
  } finally {
    await host.dispose();
    await rm(outputDir, { recursive: true, force: true });
  }
});

function tarHeader(name, size) {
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

function tinyWav() {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(2, 22);
  header.writeUInt32LE(48000, 24);
  header.writeUInt32LE(48000 * 4, 28);
  header.writeUInt16LE(4, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(0, 40);
  return header;
}

function makeSamplePack() {
  const entries = expectedSamples().map((sample) => ({ name: sample.file, data: tinyWav() }));
  entries.push({ name: 'LICENSE', data: Buffer.from('CC0') });
  entries.push({ name: 'meta-piano.sfz', data: Buffer.from('<global>') });
  entries.push({ name: 'SHA256SUMS', data: Buffer.from('') });
  const parts = [];
  for (const entry of entries) {
    parts.push(tarHeader(entry.name, entry.data.length), entry.data, Buffer.alloc((512 - (entry.data.length % 512)) % 512));
  }
  parts.push(Buffer.alloc(1024));
  return gzipSync(Buffer.concat(parts));
}

test('host: first-run sample pack is downloaded on status and becomes ready', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'keylo-first-run-'));
  const pack = makeSamplePack();
  const digest = createHash('sha256').update(pack).digest('hex');
  const server = createServer((request, response) => {
    response.writeHead(200, { 'content-type': 'application/gzip', 'content-length': String(pack.length) });
    response.end(pack);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const host = mount();
  try {
    const sampleDir = path.join(dir, 'samples');
    apply(host.ctx, {
      sampleDir,
      outputDir: path.join(dir, 'outputs'),
      samplePackUrl: `http://127.0.0.1:${port}/keylo-samples.tar.gz`,
      samplePackSha256: digest,
      autoDownloadSamples: true,
    });
    let status;
    const started = Date.now();
    for (;;) {
      const response = await host.call('/api/piano-studio/status');
      assert.equal(response.status, 200);
      status = await response.json();
      if (status.ready === true || Date.now() - started > 15000) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.equal(status.ready, true, `samples did not become ready: ${JSON.stringify(status.samples)}`);
    assert.equal(status.samples.found, 352);
    assert.equal(status.samples.download.configured, true);
    assert.equal(status.samples.download.active, false);
    assert.equal(status.samples.download.error, null);
    assert.equal(await readFile(path.join(sampleDir, 'meta-piano.sfz'), 'utf8'), '<global>');
    assert.equal(await readFile(path.join(sampleDir, 'LICENSE'), 'utf8'), 'CC0');
  } finally {
    await host.dispose();
    await new Promise((resolve) => server.close(resolve));
    await rm(dir, { recursive: true, force: true });
  }
});

test('host v2: request validation and unknown jobs', { skip: !hasSamples }, async () => {
  const outputDir = await mkdtemp(path.join(tmpdir(), 'piano-studio-bad-'));
  const host = mount();
  try {
    apply(host.ctx, { sampleDir: SAMPLE_DIR, outputDir });
    const empty = await host.call('/api/piano-studio/generate', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt: '   ' }),
    });
    assert.equal(empty.status, 400);
    assert.equal((await empty.json()).error.code, 'PROMPT_REQUIRED');
    const badJson = await host.call('/api/piano-studio/generate', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: '{oops',
    });
    assert.equal(badJson.status, 400);
    assert.equal((await badJson.json()).error.code, 'INVALID_BODY');
    const badBase = await host.call('/api/piano-studio/generate', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt: '改一下', basePieceId: 'not-an-id' }),
    });
    assert.equal(badBase.status, 400);
    assert.equal((await badBase.json()).error.code, 'INVALID_BASE');
    const missing = await host.call('/api/piano-studio/job?id=20260101-000000-abcdef');
    assert.equal(missing.status, 404);
    assert.equal((await missing.json()).error.code, 'JOB_NOT_FOUND');
    const badId = await host.call('/api/piano-studio/audio?id=../../etc/passwd');
    assert.equal(badId.status, 400);
    const missingStaff = await host.call('/api/piano-studio/staff?id=20260101-000000-abcdef&format=pdf');
    assert.equal(missingStaff.status, 404);
  } finally {
    await host.dispose();
    await rm(outputDir, { recursive: true, force: true });
  }
});
