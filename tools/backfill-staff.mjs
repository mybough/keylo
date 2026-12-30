/**
 * Maintenance tool: add or refresh staff preview/PDF files and the playback
 * timeline for existing pieces. Keeps every existing sidecar field (including
 * raw debugging data) intact. By default existing staff is refreshed only when
 * it lacks a timeline; pass `--force` to re-engrave everything.
 *
 * Usage: node tools/backfill-staff.mjs [outputDir] [--force]
 */
import { readdir, readFile, rename, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { engraveStaff } from '../lib/engrave.js';
import { writeStaffFiles } from '../lib/store.js';

const args = process.argv.slice(2);
const force = args.includes('--force');
const dirArg = args.find((arg) => !arg.startsWith('--'));
const dshHome = process.env.DSH_HOME?.trim() || path.join(homedir(), '.dsh');
const outputDir = path.resolve(dirArg ?? path.join(dshHome, 'piano-studio', 'outputs'));
const AUTO_STYLE = { id: 'auto', nameZh: '自动', nameEn: 'Auto', descriptionZh: '让 AI 根据提示词选择最合适的风格', descriptionEn: 'Let AI choose the best style' };

const entries = await readdir(outputDir);
const ids = entries.filter((name) => /^\d{8}-\d{6}-[0-9a-f]{6}\.json$/u.test(name)).map((name) => name.slice(0, -5));
let updated = 0;
for (const id of ids) {
  const metaPath = path.join(outputDir, `${id}.json`);
  const meta = JSON.parse(await readFile(metaPath, 'utf8'));
  if (!meta.notation || !Array.isArray(meta.notation.notes)) continue;
  if (!force && meta.staff && meta.staff.pdfFile && Array.isArray(meta.staff.timeline)) {
    console.log(`skip ${id}: staff + timeline already present`);
    continue;
  }
  const style = meta.style && typeof meta.style === 'object' ? meta.style : AUTO_STYLE;
  const engraved = await engraveStaff(meta.notation, {
    title: meta.title,
    description: meta.description,
    styleName: style.nameZh ?? style.nameEn ?? '自动',
    createdAt: meta.createdAt,
    durationSec: meta.durationSec,
  }, { previewMaxPages: 1000 });
  await writeStaffFiles(outputDir, id, { previewSvg: engraved.previewSvg, pdf: engraved.pdf });
  meta.staff = {
    svgFile: `${id}.staff.svg`,
    pdfFile: `${id}.staff.pdf`,
    pages: engraved.pages ?? null,
    previewPages: engraved.svgPages ?? null,
    timeline: Array.isArray(engraved.timeline) ? engraved.timeline : null,
  };
  if (!meta.style) meta.style = AUTO_STYLE;
  const tmp = `${metaPath}.tmp`;
  await writeFile(tmp, JSON.stringify(meta, null, 2), 'utf8');
  await rename(tmp, metaPath);
  updated += 1;
  console.log(`updated ${id}: ${meta.title} (${engraved.pages} pages, ${engraved.timeline.length} bars)`);
}
console.log(`done: ${updated} updated, ${ids.length} scanned`);
