/** Output-directory persistence: piece WAV, staff SVG/PDF, and JSON metadata. */
import { randomBytes } from 'node:crypto';
import { access, mkdir, readdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';

const ID_PATTERN = /^\d{8}-\d{6}-[0-9a-f]{6}$/u;

/** Fields that stay in the local metadata sidecar for debugging and are never sent to the browser. */
const INTERNAL_FIELDS = ['rawOutput', 'systemPrompt', 'userPrompt', 'plan'];

/** Whether a string is one of our safe piece ids. */
export function isPieceId(value) {
  return typeof value === 'string' && ID_PATTERN.test(value);
}

/** Create a sortable, filesystem-safe local-time piece id. */
export function newPieceId(now = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}`;
  return `${stamp}-${randomBytes(3).toString('hex')}`;
}

/** Create the output directory if needed. */
export async function ensureOutputDir(outputDir) {
  await mkdir(outputDir, { recursive: true });
}

/** Write one WAV and its metadata sidecar atomically; clean up on failure. */
export async function writePiece(outputDir, id, wav, meta) {
  if (!isPieceId(id)) throw new Error(`invalid piece id: ${String(id)}`);
  await ensureOutputDir(outputDir);
  const wavPath = path.join(outputDir, `${id}.wav`);
  const metaPath = path.join(outputDir, `${id}.json`);
  const wavTmp = `${wavPath}.tmp`;
  const metaTmp = `${metaPath}.tmp`;
  let wroteWav = false;
  try {
    await writeFile(wavTmp, wav);
    await writeFile(metaTmp, JSON.stringify(meta, null, 2), 'utf8');
    await rename(wavTmp, wavPath);
    wroteWav = true;
    await rename(metaTmp, metaPath);
  } catch (error) {
    await Promise.allSettled([unlink(wavTmp), unlink(metaTmp), wroteWav ? unlink(wavPath) : Promise.resolve()]);
    throw error;
  }
  return { wavPath, metaPath, bytes: wav.byteLength };
}

/** Write the optional staff preview SVG and full PDF for one piece. */
export async function writeStaffFiles(outputDir, id, { previewSvg, pdf }) {
  if (!isPieceId(id)) throw new Error(`invalid piece id: ${String(id)}`);
  await ensureOutputDir(outputDir);
  const svgPath = path.join(outputDir, `${id}.staff.svg`);
  const pdfPath = path.join(outputDir, `${id}.staff.pdf`);
  const svgTmp = `${svgPath}.tmp`;
  const pdfTmp = `${pdfPath}.tmp`;
  try {
    await writeFile(svgTmp, previewSvg, 'utf8');
    await writeFile(pdfTmp, pdf);
    await rename(svgTmp, svgPath);
    await rename(pdfTmp, pdfPath);
  } catch (error) {
    await Promise.allSettled([unlink(svgTmp), unlink(pdfTmp)]);
    throw error;
  }
  return { svgPath, pdfPath };
}

/** Read one metadata sidecar. Returns undefined when the piece does not exist. */
export async function readPiece(outputDir, id) {
  if (!isPieceId(id)) return undefined;
  try {
    const text = await readFile(path.join(outputDir, `${id}.json`), 'utf8');
    const meta = JSON.parse(text);
    if (meta === null || typeof meta !== 'object' || meta.id !== id) return undefined;
    return meta;
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') return undefined;
    throw error;
  }
}

/** Whether the WAV referenced by metadata exists and its size. */
export async function audioInfo(outputDir, id) {
  if (!isPieceId(id)) return undefined;
  const file = path.join(outputDir, `${id}.wav`);
  try {
    const info = await stat(file);
    if (!info.isFile()) return undefined;
    return { file, size: info.size };
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') return undefined;
    throw error;
  }
}

/** Browser-relative audio, staff, and download URLs for one piece. */
export function pieceUrls(meta) {
  const q = new URLSearchParams({ id: meta.id }).toString();
  const urls = {
    audioUrl: `api/piano-studio/audio?${q}`,
    downloadUrl: `api/piano-studio/audio?${q}&download=1`,
  };
  if (meta && typeof meta === 'object' && meta.staff && meta.staff.pdfFile) {
    urls.staffSvgUrl = `api/piano-studio/staff?${q}&format=svg`;
    urls.staffPdfUrl = `api/piano-studio/staff?${q}&format=pdf&download=1`;
  }
  return urls;
}

/** Older sidecars stored the style as a bare id string; normalize it for the browser. */
function normalizeStoredStyle(style) {
  if (style === null || style === undefined) return null;
  if (typeof style === 'string') {
    if (style === 'auto') return { id: 'auto', nameZh: '自动', nameEn: 'Auto', descriptionZh: '让 AI 根据提示词选择最合适的风格', descriptionEn: 'Let AI choose the best style' };
    return { id: style, nameZh: style, nameEn: style, descriptionZh: '', descriptionEn: '' };
  }
  if (typeof style === 'object' && typeof style.id === 'string') return style;
  return null;
}

/** List-friendly projection of a stored piece (no notation, prompts, raw model output, or plan). */
export function summarizePiece(meta) {
  return {
    id: meta.id,
    title: meta.title,
    description: meta.description,
    prompt: meta.prompt,
    createdAt: meta.createdAt,
    durationTargetSec: meta.durationTargetSec,
    durationSec: meta.durationSec,
    audioDurationSec: meta.audioDurationSec,
    tempo: meta.tempo,
    timeSignature: meta.timeSignature,
    key: meta.key,
    noteCount: meta.noteCount,
    style: normalizeStoredStyle(meta.style),
    usage: meta.usage ?? null,
    refined: meta.refined === true,
    parentId: meta.parentId ?? null,
    hasStaff: Boolean(meta.staff && meta.staff.pdfFile),
    ...pieceUrls(meta),
  };
}

/**
 * Project a stored piece for the browser. Internal debugging fields (raw AI
 * output, injected prompts, and the design plan) are stripped here; they stay
 * in the local JSON sidecar only.
 */
export function presentPiece(meta) {
  const publicMeta = {};
  for (const [key, value] of Object.entries(meta)) {
    if (INTERNAL_FIELDS.includes(key)) continue;
    if (key === 'staff' && value !== null && typeof value === 'object') {
      publicMeta.staff = {
        pages: value.pages ?? null,
        previewPages: value.previewPages ?? null,
        ...(Array.isArray(value.timeline) ? { timeline: value.timeline } : {}),
      };
      continue;
    }
    publicMeta[key] = value;
  }
  publicMeta.style = normalizeStoredStyle(meta.style);
  return {
    ...publicMeta,
    ...pieceUrls(meta),
  };
}

/** Read the newest pieces, newest first. Corrupt sidecars are skipped. */
export async function listPieces(outputDir, limit = 24) {
  let entries;
  try {
    entries = await readdir(outputDir, { withFileTypes: true });
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') return [];
    throw error;
  }
  const ids = entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.json') && isPieceId(entry.name.slice(0, -5)))
    .map((entry) => entry.name.slice(0, -5));
  const results = [];
  for (const id of ids) {
    try {
      const meta = await readPiece(outputDir, id);
      if (!meta) continue;
      const info = await audioInfo(outputDir, id);
      if (!info) continue;
      results.push(summarizePiece(meta));
    } catch {
      // A half-written or foreign sidecar must not break the whole history list.
    }
  }
  results.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  return results.slice(0, limit);
}

/** Count stored pieces (for the status panel); missing outputDir counts as zero. */
export async function countPieces(outputDir) {
  try {
    await access(outputDir);
    const entries = await readdir(outputDir);
    return entries.filter((name) => name.endsWith('.json') && isPieceId(name.slice(0, -5))).length;
  } catch {
    return 0;
  }
}
