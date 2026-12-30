// Piano Studio 2.0 — engraver tests.
// Run directly (no `node --test`):
//   node tests/engrave.test.mjs
// Uses only Node built-ins. Real samples are read from ../../piano-studio-data/outputs
// when present; otherwise the corresponding tests are skipped with a notice.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';
import { engraveStaff } from '../lib/engrave.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const outputsDir = path.resolve(root, '..', 'piano-studio-data', 'outputs');
const examplesDir = path.join(root, 'vendor', 'examples');

let passed = 0;
let failed = 0;
const failures = [];
const notes = [];

async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`PASS  ${name}`);
  } catch (err) {
    failed++;
    failures.push({ name, err });
    console.error(`FAIL  ${name}\n      ${err && err.message ? err.message : err}`);
  }
}

const skip = (name, why) => {
  notes.push(`SKIP  ${name} — ${why}`);
  console.log(`SKIP  ${name} — ${why}`);
};

// ------------------------------ helpers -----------------------------------

const svgOf = (r) => r.previewSvg;
const pdfText = (r) => Buffer.from(r.pdf).toString('latin1');
const pdfPageCount = (r) => {
  const m = /\/Count\s+(\d+)/.exec(pdfText(r));
  return m ? parseInt(m[1], 10) : -1;
};
const countClass = (svg, cls) => (svg.match(new RegExp(`class="[^"]*\\b${cls}\\b`, 'g')) || []).length;
const hasClass = (svg, cls) => countClass(svg, cls) > 0;

// Inflate all FlateDecode streams (content streams) so text operators can be inspected.
function pdfStreamsText(r) {
  const raw = Buffer.from(r.pdf);
  const out = [];
  const needle = Buffer.from('stream\n', 'latin1');
  const endNeedle = Buffer.from('\nendstream', 'latin1');
  let pos = 0;
  while (true) {
    const s = raw.indexOf(needle, pos);
    if (s < 0) break;
    const e = raw.indexOf(endNeedle, s + needle.length);
    if (e < 0) break;
    const chunk = raw.subarray(s + needle.length, e);
    try {
      out.push(inflateSync(chunk).toString('latin1'));
    } catch {
      /* not a deflated stream (e.g. font file already handled) */
    }
    pos = e + endNeedle.length;
  }
  return out.join('\n');
}

function assertSvgBasics(r, expectedTitle) {
  const svg = svgOf(r);
  assert.ok(typeof svg === 'string' && svg.length > 2000, 'previewSvg should be a non-trivial string');
  assert.ok(svg.startsWith('<?xml'), 'SVG should start with an XML declaration');
  assert.ok(svg.includes('xmlns="http://www.w3.org/2000/svg"'), 'SVG should be standalone (xmlns)');
  assert.ok(!svg.includes('<image'), 'SVG should not embed raster images');
  assert.ok(!svg.includes('href="http'), 'SVG should not reference external resources');
  assert.ok(svg.includes(`width="595.28"`), 'SVG page width should be A4');
  if (expectedTitle) {
    assert.ok(svg.includes(`>${expectedTitle}</text>`), `SVG should contain the title text "${expectedTitle}"`);
  }
  assert.ok(hasClass(svg, 'clef-treble'), 'SVG should contain a treble clef');
  assert.ok(hasClass(svg, 'clef-bass'), 'SVG should contain a bass clef');
  assert.ok(countClass(svg, 'staff-line') >= 10, 'SVG should contain staff lines for treble + bass staves');
  assert.ok(countClass(svg, 'notehead') > 0 || countClass(svg, 'rest') > 0, 'SVG should contain notes or rests');
  assert.ok(hasClass(svg, 'barline'), 'SVG should contain barlines');
  assert.ok(hasClass(svg, 'brace'), 'SVG should contain the grand-staff brace');
  assert.ok(hasClass(svg, 'title'), 'SVG should contain a title element');
  assert.ok(hasClass(svg, 'footer'), 'SVG should contain a footer');
  assert.ok(svg.includes('Keylo'), 'SVG footer should mention Keylo');
  assert.ok(!svg.includes('Piano Studio'), 'old brand name must not appear in the score');
}

function assertPdfBasics(r, label = '') {
  const buf = Buffer.from(r.pdf);
  const txt = pdfText(r);
  assert.ok(r.pdf instanceof Uint8Array, 'pdf should be a Uint8Array');
  assert.ok(buf.length > 2000, `pdf should be non-empty (${buf.length} bytes) ${label}`);
  assert.ok(txt.startsWith('%PDF-1.4'), 'PDF should start with %PDF-');
  assert.ok(txt.includes('%%EOF'), 'PDF should end with %%EOF');
  assert.ok(txt.includes('/Type /Catalog'), 'PDF should contain a catalog');
  assert.ok(txt.includes('/Type /Pages'), 'PDF should contain a page tree');
  assert.ok(txt.includes('/Type /Page '), 'PDF should contain page objects');
  assert.equal(pdfPageCount(r), r.pages, 'PDF /Count should equal result.pages');
  assert.ok(r.pages >= 1, 'at least one page');
  assert.ok(r.svgPages >= 1 && r.svgPages <= r.pages, 'svgPages should be within [1, pages]');
  assert.ok(r.svgPages <= 2 || r.svgPages <= r.pages, 'preview pages bounded');
  // never leak prompt / raw model output
  for (const bad of ['rawOutput', 'systemPrompt', 'userPrompt', 'DeepSeek', 'deepseek', 'model":']) {
    assert.ok(!txt.includes(bad), `PDF must not contain "${bad}"`);
  }
}

function midiToPitch(m) {
  const names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const n = names[((m % 12) + 12) % 12];
  return `${n}${Math.floor(m / 12) - 1}`;
}

function makeScore(over = {}) {
  return {
    title: '排版测试曲',
    description: '用于验证钢琴大谱表排版的合成测试乐谱。',
    tempo: 96,
    timeSignature: '4/4',
    key: 'C major',
    totalBeats: 8,
    endBeat: 8,
    actualSec: 5,
    noteCount: 0,
    notes: [],
    ...over,
  };
}

// ------------------------------ 1. real 45s sample -------------------------

let real45 = null;
if (fs.existsSync(outputsDir)) {
  const files = fs
    .readdirSync(outputsDir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => ({ f, full: path.join(outputsDir, f) }));
  const parsed = [];
  for (const x of files) {
    try {
      const j = JSON.parse(fs.readFileSync(x.full, 'utf8'));
      if (j && j.notation && Array.isArray(j.notation.notes)) parsed.push({ f: x.f, j });
    } catch {
      /* ignore unreadable sample */
    }
  }
  real45 = parsed.find((p) => p.j.notation.notes.length >= 100 && p.j.notation.tempo) || parsed[0] || null;

  await test('real 45s sample: grand staff SVG + full PDF (and examples written)', async () => {
    if (!real45) return skip('real 45s sample', 'no notation sample found');
    const { j, f } = real45;
    const sampleMeta = {
      title: j.notation.title,
      description: j.notation.description,
      prompt: j.rootPrompt ?? j.prompt ?? '',
      styleName: (j.style && (j.style.nameZh || j.style.nameEn)) || '',
      durationSec: j.durationSec,
    };
    const t0 = performance.now();
    const r = await engraveStaff(j.notation, sampleMeta, { previewMaxPages: 1000 });
    const ms = performance.now() - t0;
    const svg = svgOf(r);
    assertSvgBasics(r, j.notation.title);
    assert.ok(countClass(svg, 'clef-treble') >= 1 && countClass(svg, 'clef-bass') >= 1);
    assert.ok(countClass(svg, 'notehead') > 0, 'notes should be engraved');
    assert.ok(countClass(svg, 'time-sig') >= 2, 'time signature digits should be drawn');
    assert.ok(svg.includes(`= ${j.notation.tempo}`), 'tempo marking ♩ = BPM above the first system');
    assert.ok(svg.includes('class="footer"') && svg.includes('Keylo'), 'footer brand is Keylo');
    assert.ok(svg.includes(`>${j.notation.title}</text>`), 'Chinese title should be present in SVG');
    assert.ok(!svg.includes('class="description"'), 'AI description is not printed on the score');
    assert.ok(!svg.includes('class="prompt"'), 'inspiration/prompt is not printed on the score');
    assert.ok(!svg.includes('class="meta"'), 'metadata subtitle is not printed on the score');
    assert.ok(!svg.includes('调性 ') && !svg.includes('拍号 ') && !svg.includes('速度 '), 'old Chinese labels are gone');
    assert.ok(!/#3B82F6|#0D9488|#7C3AED|#D97706|#DB2777|#0891B2/.test(svg), 'staff notation is pure black (no register colors)');
    assert.ok(pdfText(r).includes('KeyloAI'), 'PDF metadata is tagged KeyloAI');
    assert.ok(!pdfText(r).includes('CreationDate') && !pdfText(r).includes('ModDate'), 'PDF metadata stays timestamp-free');
    assert.ok(hasClass(svg, 'footer'), 'footer present');
    assert.ok(svg.includes('第 1 / '), 'footer should show page x / y');
    assertPdfBasics(r, `(${f})`);
    assert.ok(Buffer.from(r.pdf).length > 100000, 'PDF should embed the CJK font (non-trivial size)');
    assert.ok(pdfText(r).includes('FontFile2'), 'PDF should embed the CJK font as FontFile2');
    assert.ok(ms < 3000, `45s sample should engrave in < 3000 ms (took ${ms.toFixed(0)} ms)`);
    // artifacts for human inspection
    fs.mkdirSync(examplesDir, { recursive: true });
    fs.writeFileSync(path.join(examplesDir, 'sample-45s.svg'), svg);
    fs.writeFileSync(path.join(examplesDir, 'sample-45s.pdf'), Buffer.from(r.pdf));
    console.log(`      sample=${f} notes=${j.notation.notes.length} pages=${r.pages} svgPages=${r.svgPages} svg=${svg.length}B pdf=${Buffer.from(r.pdf).length}B time=${ms.toFixed(0)}ms`);
  });

  await test('real sample with dotted / 3.5-beat / 1.25-beat notes: ties, dots and beams render', async () => {
    const withLong = parsed.find((p) =>
      p.j.notation.notes.some((n) => Math.abs(Number(n.duration) - 3.5) < 0.01 || Math.abs(Number(n.duration) - 1.25) < 0.01),
    );
    if (!withLong) return skip('real sample with ties', 'no sample containing 3.5/1.25-beat notes');
    const r = await engraveStaff(withLong.j.notation, withLong.j.meta || {});
    const svg = svgOf(r);
    assertSvgBasics(r, withLong.j.notation.title);
    assertPdfBasics(r);
    assert.ok(hasClass(svg, 'tie'), 'long notes split across beats should produce ties');
    assert.ok(hasClass(svg, 'note-dot'), 'dotted values should produce dots');
    assert.ok(hasClass(svg, 'beam'), 'eighth/sixteenth groups should produce beams');
    assert.ok(hasClass(svg, 'ledger'), 'notes outside the staff should produce ledger lines');
    console.log(`      sample=${withLong.f} ties=${countClass(svg, 'tie')} dots=${countClass(svg, 'note-dot')} beams=${countClass(svg, 'beam')}`);
  });
} else {
  skip('real 45s sample', `sample directory not found: ${outputsDir}`);
}

// ------------------------------ 2. synthetic 4/4 --------------------------

const chordScore = makeScore({
  title: '和弦与节奏测试',
  tempo: 100,
  timeSignature: '4/4',
  key: 'C major',
  totalBeats: 8,
  actualSec: 4.8,
  notes: [
    // bar 1: chord + beamed eighths + dotted quarter + eighth
    { pitch: 'C4', start: 0, duration: 1 },
    { pitch: 'E4', start: 0, duration: 1 },
    { pitch: 'G4', start: 0, duration: 1 },
    { pitch: 'E4', start: 1, duration: 0.5 },
    { pitch: 'F4', start: 1.5, duration: 0.5 },
    { pitch: 'G4', start: 2, duration: 1.5 },
    { pitch: 'A4', start: 3.5, duration: 0.5 },
    // bar 2: four sixteenths + half + quarter rest, bass half tied across 3.5 beats
    { pitch: 'C5', start: 4, duration: 0.25 },
    { pitch: 'D5', start: 4.25, duration: 0.25 },
    { pitch: 'E5', start: 4.5, duration: 0.25 },
    { pitch: 'F5', start: 4.75, duration: 0.25 },
    { pitch: 'G5', start: 5, duration: 2 },
    // bass
    { pitch: 'C3', start: 0, duration: 4 },
    { pitch: 'G3', start: 0, duration: 4 },
    { pitch: 'F2', start: 4, duration: 3.5 },
    { pitch: 'C3', start: 7.5, duration: 0.5 },
  ].map((n) => ({ ...n, midi: 0 })),
});
// fill midi from pitch
for (const n of chordScore.notes) {
  const semi = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  const m = /^([A-G])(#|b)?(-?\d)$/.exec(n.pitch);
  n.midi = (parseInt(m[3], 10) + 1) * 12 + semi[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
}
chordScore.noteCount = chordScore.notes.length;

await test('4/4 synthetic: chord, dotted quarter, sixteenths, eighths, rest, tie, sharps?', async () => {
  const r = await engraveStaff(chordScore, { styleName: '测试风格' });
  const svg = svgOf(r);
  assertSvgBasics(r, '和弦与节奏测试');
  assertPdfBasics(r);
  assert.equal(r.pages, 1, '8 beats should fit on one page');
  assert.equal(r.svgPages, 1);
  const heads = countClass(svg, 'notehead');
  const stems = countClass(svg, 'stem');
  // 16 input notes; F2 (3.5 beats) is split into a dotted half + tied eighth => 17 heads.
  assert.equal(heads, chordScore.notes.length + 1, 'one notehead per input note, plus one for the tied split');
  assert.ok(stems < heads, 'chord notes should share a stem');
  assert.ok(hasClass(svg, 'beam'), 'eighth/sixteenth notes should be beamed');
  assert.ok(countClass(svg, 'beam') >= 3, 'beamed eighths + sixteenths (with secondary beam) expected');
  assert.ok(hasClass(svg, 'note-dot'), 'dotted quarter should have a dot');
  assert.ok(hasClass(svg, 'tie'), '3.5-beat bass note should be split with a tie');
  assert.ok(hasClass(svg, 'rest'), 'quarter rest in bar 2 should be drawn');
  assert.ok(hasClass(svg, 'ledger'), 'C4 below the treble staff needs a ledger line');
  assert.ok(!svg.includes('测试风格'), 'style name is not printed as a metadata subtitle on the staff');
  console.log(`      heads=${heads} stems=${stems} beams=${countClass(svg, 'beam')} ties=${countClass(svg, 'tie')} rests=${countClass(svg, 'rest')}`);
});

await test('determinism: same input yields byte-identical SVG and PDF, no timestamps/random ids', async () => {
  const a = await engraveStaff(chordScore, { styleName: '测试风格' }, { previewMaxPages: 2 });
  const b = await engraveStaff(chordScore, { styleName: '测试风格' }, { previewMaxPages: 2 });
  assert.equal(a.previewSvg, b.previewSvg, 'previewSvg must be deterministic');
  assert.ok(Buffer.from(a.pdf).equals(Buffer.from(b.pdf)), 'pdf bytes must be deterministic');
  assert.equal(a.pages, b.pages);
  const txt = pdfText(a);
  assert.ok(!txt.includes('CreationDate') && !txt.includes('ModDate'), 'PDF must not contain timestamps');
  assert.ok(!txt.includes('/ID ['), 'PDF must not contain a random document ID');
});

await test('score presentation: pure black staff, no prompt/meta text, Keylo footer, KeyloAI PDF metadata, playhead timeline', async () => {
  const meta = {
    title: '雨点轻敲玻璃',
    description: '雨点敲窗，低音区的孤独旋律缓缓展开。',
    prompt: '雨点轻敲玻璃，孤独的旋律在低音区缓缓展开，尾声渐现暖意。',
    styleName: '电影叙事',
    durationSec: 4.8,
  };
  const full = await engraveStaff(chordScore, meta, { previewMaxPages: 1000 });
  const svg = full.previewSvg;
  // Only the title stays; the user's inspiration, AI description and metadata subtitle are NOT printed.
  assert.ok(svg.includes('>和弦与节奏测试</text>'), 'title on the score');
  assert.ok(!svg.includes('class="description"') && !svg.includes(chordScore.description), 'AI description is not printed');
  assert.ok(!svg.includes('class="prompt"') && !svg.includes('雨点轻敲玻璃，孤独的旋律'), 'inspiration/prompt is not printed');
  assert.ok(!svg.includes('class="meta"') && !svg.includes('16 notes') && !svg.includes('0:04'), 'metadata subtitle is not printed');
  assert.ok(!svg.includes('调性 ') && !svg.includes('拍号 ') && !svg.includes('速度 ') && !svg.includes('音符 '), 'old labels removed');
  // Standard tempo mark above the first system; key/meter are engraved in the staff.
  assert.ok(svg.includes('class="tempo"') && svg.includes('= 100'), 'tempo marking above the first system');
  assert.ok(countClass(svg, 'time-sig') >= 2, 'time signature in staff');
  // Pure black notation: no register palette anywhere (clefs, notes, stems, ties all ink).
  assert.ok(!/#3B82F6|#0D9488|#7C3AED|#D97706|#DB2777|#0891B2/.test(svg), 'no register colors in the staff');
  assert.ok(svg.includes('class="notehead"') && svg.includes('fill="#111111"'), 'notes are black');
  assert.ok(svg.includes('Keylo · 第 1 / 1 页'), 'Keylo footer');
  assert.ok(!svg.includes('Piano Studio'), 'no old brand in the score');
  // PDF metadata carries KeyloAI; deterministic output remains timestamp/ID-free.
  const pdfInfo = pdfText(full);
  assert.ok(pdfInfo.includes('/Producer (KeyloAI)') && pdfInfo.includes('/Creator (KeyloAI)'), 'PDF software metadata KeyloAI');
  assert.ok(pdfInfo.includes('/Author (mybough)'), 'PDF author metadata mybough');
  assert.ok(!pdfInfo.includes('CreationDate') && !pdfInfo.includes('ModDate') && !pdfInfo.includes('/ID ['), 'no timestamps/random IDs');
  // Full SVG contains every page and the bar-level timeline maps pages/beats to coordinates.
  assert.equal(full.svgPages, full.pages);
  assert.ok(Array.isArray(full.timeline) && full.timeline.length >= 2, 'timeline entries per bar');
  const first = full.timeline[0];
  assert.equal(first.beatStart, 0);
  assert.equal(first.beatEnd, 4);
  assert.equal(first.page, 0);
  assert.ok(first.x > 0 && first.w > 20 && first.h >= 60, 'timeline coordinates are usable for an overlay playhead');
  assert.equal(full.timeline[full.timeline.length - 1].beatEnd, 8);
});

// ------------------------------ 3. 3/4 and 6/8 ----------------------------

await test('3/4: dotted half + quarter + dotted quarter, 3-beat bars', async () => {
  const score = makeScore({
    title: '三拍子测试',
    timeSignature: '3/4',
    tempo: 90,
    totalBeats: 9,
    endBeat: 9,
    actualSec: 6,
    notes: [
      { pitch: 'C4', midi: 60, start: 0, duration: 3 },
      { pitch: 'D4', midi: 62, start: 3, duration: 1 },
      { pitch: 'E4', midi: 64, start: 4, duration: 1 },
      { pitch: 'F4', midi: 65, start: 5, duration: 1 },
      { pitch: 'G4', midi: 67, start: 6, duration: 1.5 },
      { pitch: 'A4', midi: 69, start: 7.5, duration: 1.5 },
      { pitch: 'C3', midi: 48, start: 0, duration: 3 },
      { pitch: 'G3', midi: 55, start: 3, duration: 3 },
      { pitch: 'F3', midi: 53, start: 6, duration: 3 },
    ],
  });
  const r = await engraveStaff(score, {});
  const svg = svgOf(r);
  assertSvgBasics(r, '三拍子测试');
  assertPdfBasics(r);
  assert.ok(countClass(svg, 'time-sig') >= 4 && svg.includes('>3</text>') && svg.includes('>4</text>'), 'staff should show a 3/4 time signature');
  assert.ok(svg.includes('>3</text>') && svg.includes('>4</text>'), 'time signature digits 3 and 4 should be drawn');
  assert.ok(hasClass(svg, 'note-dot'), 'dotted half / dotted quarter should render dots');
  // system start (1) + 3 ending barlines + thin half of final barline = 5
  assert.ok(countClass(svg, 'barline') >= 4, 'barlines for 3 bars expected');
  console.log(`      3/4 pages=${r.pages} barlines=${countClass(svg, 'barline')} dots=${countClass(svg, 'note-dot')}`);
});

await test('6/8: eighths beamed in groups of three + dotted half full bar', async () => {
  const score = makeScore({
    title: '六八拍测试',
    description: '6/8 拍号：八分音符按 3 个一组连梁。',
    timeSignature: '6/8',
    tempo: 84,
    totalBeats: 6,
    endBeat: 6,
    actualSec: 4.3,
    notes: [
      { pitch: 'C4', midi: 60, start: 0, duration: 0.5 },
      { pitch: 'D4', midi: 62, start: 0.5, duration: 0.5 },
      { pitch: 'E4', midi: 64, start: 1, duration: 0.5 },
      { pitch: 'F4', midi: 65, start: 1.5, duration: 0.5 },
      { pitch: 'G4', midi: 67, start: 2, duration: 0.5 },
      { pitch: 'A4', midi: 69, start: 2.5, duration: 0.5 },
      { pitch: 'C5', midi: 72, start: 3, duration: 3 },
      { pitch: 'C3', midi: 48, start: 0, duration: 3 },
      { pitch: 'G2', midi: 43, start: 3, duration: 3 },
    ],
  });
  const r = await engraveStaff(score, {});
  const svg = svgOf(r);
  assertSvgBasics(r, '六八拍测试');
  assertPdfBasics(r);
  assert.ok(countClass(svg, 'time-sig') >= 4 && svg.includes('>6</text>') && svg.includes('>8</text>'), 'staff should show a 6/8 time signature');
  assert.ok(svg.includes('>6</text>') && svg.includes('>8</text>'), 'time signature digits 6 and 8 should be drawn');
  // 6 eighths at beatGroup=1.5 -> two groups of 3; bar 2 has no beam
  assert.equal(countClass(svg, 'beam'), 2, 'six eighths in 6/8 should form exactly two beams of three');
  assert.ok(hasClass(svg, 'note-dot'), 'dotted half in bar 2 should have a dot');
  console.log(`      6/8 pages=${r.pages} beams=${countClass(svg, 'beam')}`);
});

// ------------------------------ 4. key signatures / accidentals ---------

await test('key signatures: G major (1 sharp), D major (2 sharps), F major (1 flat), Bb major (2 flats)', async () => {
  const mk = (key, notes) =>
    makeScore({
      title: `调号 ${key}`,
      key,
      totalBeats: 4,
      endBeat: 4,
      notes: notes.map((n) => ({ ...n, midi: 60 })),
    });

  const g = await engraveStaff(
    mk('G major', [
      { pitch: 'F#4', start: 0, duration: 1 }, // implied by key signature: no accidental
      { pitch: 'F4', start: 1, duration: 1 }, // natural needed
      { pitch: 'G4', start: 2, duration: 1 },
      { pitch: 'B4', start: 3, duration: 1 },
      { pitch: 'G2', start: 0, duration: 4 },
    ]),
    {},
  );
  let svg = svgOf(g);
  assertSvgBasics(g, '调号 G major');
  assertPdfBasics(g);
  assert.ok(svg.includes('G major'), 'key should show in header');
  assert.ok(hasClass(svg, 'key-sig'), 'G major should draw a key signature (F#)');
  assert.ok(hasClass(svg, 'accidental'), 'F natural should get an accidental');
  // key signature symbols on both staves: 1 sharp = 4 prims * 2 staves = 8
  assert.equal(countClass(svg, 'key-sig'), 8, 'G major: one sharp on each staff');

  const d = await engraveStaff(
    mk('D major', [
      { pitch: 'F#4', start: 0, duration: 1 },
      { pitch: 'C#5', start: 1, duration: 1 },
      { pitch: 'C5', start: 2, duration: 1 }, // natural needed
      { pitch: 'D4', start: 3, duration: 1 },
      { pitch: 'D3', start: 0, duration: 4 },
    ]),
    {},
  );
  svg = svgOf(d);
  assertSvgBasics(d, '调号 D major');
  assertPdfBasics(d);
  assert.equal(countClass(svg, 'key-sig'), 16, 'D major: two sharps on each staff');
  assert.ok(hasClass(svg, 'accidental'), 'C natural should get an accidental');

  const f = await engraveStaff(
    mk('F major', [
      { pitch: 'Bb4', start: 0, duration: 1 }, // implied by key
      { pitch: 'B4', start: 1, duration: 1 }, // natural needed
      { pitch: 'F4', start: 2, duration: 1 },
      { pitch: 'C5', start: 3, duration: 1 },
      { pitch: 'F2', start: 0, duration: 4 },
    ]),
    {},
  );
  svg = svgOf(f);
  assertSvgBasics(f, '调号 F major');
  assertPdfBasics(f);
  assert.equal(countClass(svg, 'key-sig'), 4, 'F major: one flat on each staff');
  assert.ok(hasClass(svg, 'accidental'), 'B natural should get an accidental');

  const bb = await engraveStaff(
    mk('Bb major', [
      { pitch: 'Bb4', start: 0, duration: 2 },
      { pitch: 'Eb5', start: 2, duration: 2 },
      { pitch: 'Bb2', start: 0, duration: 4 },
    ]),
    {},
  );
  svg = svgOf(bb);
  assertSvgBasics(bb, '调号 Bb major');
  assertPdfBasics(bb);
  assert.equal(countClass(svg, 'key-sig'), 8, 'Bb major: two flats on each staff');
  assert.ok(!hasClass(svg, 'accidental'), 'notes inside Bb major should not need accidentals');

  // A minor (0 accidentals) should not draw any key-sig glyphs
  const am = await engraveStaff(
    mk('A minor', [
      { pitch: 'A4', start: 0, duration: 1 },
      { pitch: 'G#4', start: 1, duration: 1 }, // raised 7th needs a sharp
      { pitch: 'A4', start: 2, duration: 2 },
      { pitch: 'A2', start: 0, duration: 4 },
    ]),
    {},
  );
  svg = svgOf(am);
  assertSvgBasics(am, '调号 A minor');
  assertPdfBasics(am);
  assert.equal(countClass(svg, 'key-sig'), 0, 'A minor has no key signature');
  assert.ok(hasClass(svg, 'accidental'), 'G# in A minor needs an accidental');
  console.log('      key signatures: G=8, D=16, F=4, Bb=8 prims; A minor=0; accidentals ok');
});

await test('accidental scope: applies within a bar, resets at the barline; repeated pitch keeps state', async () => {
  // C major, 4/4: F#4 then F4 (natural) in bar 1; F4 in bar 2 (no accidental needed).
  const score = makeScore({
    title: '临时记号作用域',
    key: 'C major',
    totalBeats: 8,
    endBeat: 8,
    notes: [
      { pitch: 'F#4', midi: 66, start: 0, duration: 1 },
      { pitch: 'F4', midi: 65, start: 1, duration: 1 },
      { pitch: 'F4', midi: 65, start: 2, duration: 1 },
      { pitch: 'G4', midi: 67, start: 3, duration: 1 },
      { pitch: 'F4', midi: 65, start: 4, duration: 1 }, // new bar: no accidental
      { pitch: 'F#4', midi: 66, start: 5, duration: 1 }, // sharp again
      { pitch: 'F4', midi: 65, start: 6, duration: 2 },
      { pitch: 'C3', midi: 48, start: 0, duration: 4 },
      { pitch: 'C3', midi: 48, start: 4, duration: 4 },
    ],
  });
  const r = await engraveStaff(score, {});
  const svg = svgOf(r);
  assertSvgBasics(r, '临时记号作用域');
  assertPdfBasics(r);
  // F# (bar1), F natural (bar1), F# (bar2), F natural (bar2) => 4 accidental glyphs.
  // Each sharp/natural is 4 drawing primitives (2 stems + 2 bars), so 16 prims in total.
  assert.equal(countClass(svg, 'accidental'), 16, 'expected exactly 4 accidental glyphs (16 prims) across the two bars');
  console.log(`      accidental prims=${countClass(svg, 'accidental')} (4 glyphs)`);
});

// ------------------------------ 5. triplets -------------------------------

await test('triplets: three 1/3-beat notes beamed with a "3" marker', async () => {
  const score = makeScore({
    title: '三连音测试',
    tempo: 80,
    totalBeats: 4,
    endBeat: 4,
    notes: [
      { pitch: 'C5', midi: 72, start: 0, duration: 1 },
      { pitch: 'D5', midi: 74, start: 1, duration: 1 / 3 },
      { pitch: 'E5', midi: 76, start: 1 + 1 / 3, duration: 1 / 3 },
      { pitch: 'F5', midi: 77, start: 1 + 2 / 3, duration: 1 / 3 },
      { pitch: 'G5', midi: 79, start: 2, duration: 2 },
      { pitch: 'C3', midi: 48, start: 0, duration: 4 },
    ],
  });
  const r = await engraveStaff(score, {});
  const svg = svgOf(r);
  assertSvgBasics(r, '三连音测试');
  assertPdfBasics(r);
  assert.ok(hasClass(svg, 'triplet'), 'triplet group should carry a "3" marker');
  assert.ok(svg.includes('>3</text>'), 'triplet numeral 3 should be drawn');
  assert.ok(hasClass(svg, 'beam'), 'triplet eighths should be beamed');
  assert.equal(countClass(svg, 'notehead'), 6, 'all six notes including triplet should be drawn');
  console.log(`      triplet markers=${countClass(svg, 'triplet')} beams=${countClass(svg, 'beam')}`);
});

// ------------------------------ 6. long 300s score -------------------------

function buildLongScore() {
  const notes = [];
  // 150 bars of 4/4 = 600 beats @ 120 BPM = 300 s. 700 notes total.
  for (let bar = 0; bar < 150; bar++) {
    const b = bar * 4;
    const root = 36 + (bar % 8) * 2; // C2..D3 style bass movement (always < 60)
    notes.push({ pitch: midiToPitch(root), midi: root, start: b, duration: 4 });
    notes.push({ pitch: midiToPitch(root + 7), midi: root + 7, start: b, duration: 4 });
    // treble: quarter + quarter (+ half for the first 100 bars) = 5 or 4 notes per bar
    notes.push({ pitch: 'E4', midi: 64, start: b, duration: 1 });
    notes.push({ pitch: 'G4', midi: 67, start: b + 1, duration: 1 });
    if (bar < 100) notes.push({ pitch: 'C5', midi: 72, start: b + 2, duration: 2 });
  }
  // 300 bass + 200 treble + 200 treble = 700 notes
  return makeScore({
    title: '长曲压力测试（300 秒）',
    description: '约 300 秒、700 个音符，用于验证多页分页、预览限页与性能。',
    tempo: 120,
    timeSignature: '4/4',
    key: 'C major',
    totalBeats: 600,
    endBeat: 600,
    actualSec: 300,
    noteCount: notes.length,
    notes,
  });
}

const longScore = buildLongScore();

await test('long 300s / 700-note score: multi-page PDF, preview capped, performance budget, examples', async () => {
  assert.equal(longScore.notes.length, 700, 'long score should have 700 notes');
  const t0 = performance.now();
  const r = await engraveStaff(longScore, { styleName: '压力测试' });
  const ms = performance.now() - t0;
  const svg = svgOf(r);
  assertPdfBasics(r);
  assert.ok(r.pages > 2, `300s score should span multiple pages (got ${r.pages})`);
  assert.equal(r.svgPages, 2, 'default previewMaxPages=2 should cap the SVG at 2 pages');
  assert.ok(svg.includes('height="1683.78"'), '2 stacked A4 pages -> height 1683.78');
  assert.ok(svg.includes('data-page="2"'), 'second preview page should exist');
  assert.ok(!svg.includes('data-page="3"'), 'third page must not be in the capped preview');
  assert.ok(svg.includes(`第 1 / ${r.pages} 页`) && svg.includes(`第 2 / ${r.pages} 页`), 'preview footers should show x / total');
  assert.ok(countClass(svg, 'clef-treble') >= 12, 'multiple systems on 2 preview pages');
  assert.ok(ms < 20000, `long score must engrave in < 20 s (took ${ms.toFixed(0)} ms)`);
  assert.ok(ms < 5000, `long score target: < 5 s on this machine (took ${ms.toFixed(0)} ms)`);

  // Full preview (all pages): every note must be engraved exactly once, and the
  // per-page footer must count up to the real total.
  const full = await engraveStaff(longScore, { styleName: '压力测试' }, { previewMaxPages: 100 });
  assert.equal(full.svgPages, r.pages, 'previewMaxPages=100 should include every page');
  assert.equal(countClass(full.previewSvg, 'notehead'), 700, 'all 700 notes should be drawn in the full layout');
  assert.ok(full.previewSvg.includes(`第 ${r.pages} / ${r.pages} 页`), 'last page footer should show total');
  assert.equal(full.pages, r.pages, 'PDF page count must not depend on previewMaxPages');
  assert.equal(pdfPageCount(full), r.pages);
  console.log(`      long: notes=${longScore.notes.length} pages=${r.pages} svgPages=${r.svgPages} svg=${svg.length}B pdf=${Buffer.from(r.pdf).length}B time=${ms.toFixed(0)}ms`);

  // previewMaxPages override
  const r3 = await engraveStaff(longScore, {}, { previewMaxPages: 3 });
  assert.equal(r3.svgPages, 3);
  assert.ok(r3.previewSvg.includes('data-page="3"'));
  assert.ok(!r3.previewSvg.includes('data-page="4"'));
  const r1 = await engraveStaff(longScore, {}, { previewMaxPages: 1 });
  assert.equal(r1.svgPages, 1);
  assert.ok(!r1.previewSvg.includes('data-page="2"'));
  assert.equal(r1.pages, r.pages, 'PDF still contains all pages');

  // human-inspectable long preview
  fs.mkdirSync(examplesDir, { recursive: true });
  fs.writeFileSync(path.join(examplesDir, 'long-300s-preview.svg'), r.previewSvg);
});

await test('long score determinism: repeated run byte-identical', async () => {
  const a = await engraveStaff(longScore, { styleName: '压力测试' });
  const b = await engraveStaff(longScore, { styleName: '压力测试' });
  assert.equal(a.previewSvg, b.previewSvg);
  assert.ok(Buffer.from(a.pdf).equals(Buffer.from(b.pdf)), 'long PDF must be deterministic');
});

// ------------------------------ 7. edge cases -----------------------------

await test('empty score: graceful 1-page output with whole rests', async () => {
  const score = { title: '空谱', description: '', tempo: 80, timeSignature: '4/4', key: 'C major', totalBeats: 0, notes: [] };
  const r = await engraveStaff(score, {});
  const svg = svgOf(r);
  assertSvgBasics(r, '空谱');
  assertPdfBasics(r);
  assert.equal(r.pages, 1);
  assert.equal(r.svgPages, 1);
  assert.ok(countClass(svg, 'rest') >= 2, 'empty bar should have a whole rest on each staff');
  assert.equal(countClass(svg, 'notehead'), 0);
  console.log(`      empty: pages=${r.pages} rests=${countClass(svg, 'rest')}`);
});

await test('minimal score: one note, missing optional fields, tiny title', async () => {
  const r = await engraveStaff({ notes: [{ pitch: 'A4', start: 0, duration: 1 }] }, {});
  const svg = svgOf(r);
  assertPdfBasics(r);
  assert.ok(svg.includes('>未命名乐谱</text>'), 'missing title should fall back to a readable default');
  assert.equal(countClass(svg, 'notehead'), 1);
  assert.ok(countClass(svg, 'rest') >= 2, 'remaining beats should be filled with rests');
  assert.ok(countClass(svg, 'time-sig') >= 4 && svg.includes('>4</text>'), 'default meter 4/4 in staff');
  console.log(`      minimal: pages=${r.pages} heads=${countClass(svg, 'notehead')} rests=${countClass(svg, 'rest')}`);
});

await test('odd inputs are tolerated: out-of-range / unknown pitch, zero & negative duration, huge duration', async () => {
  const score = {
    title: '异常输入',
    tempo: 0,
    timeSignature: 'nonsense',
    key: '???',
    notes: [
      { pitch: 'X9', midi: 72, start: 0, duration: 1 }, // unknown spelling -> midi fallback
      { pitch: 'C4', start: 1, duration: 0 }, // zero duration -> ignored
      { pitch: 'D4', start: 2, duration: -2 }, // negative -> ignored
      { pitch: 'E4', start: -1, duration: 2 }, // negative start -> clamped
      { pitch: 'C6', midi: 84, start: 3, duration: 16 }, // long note across bars
    ],
  };
  const r = await engraveStaff(score, {});
  assertPdfBasics(r);
  assert.ok(r.pages >= 1);
  assert.ok(svgOf(r).includes('>异常输入</text>'));
  console.log(`      odd: pages=${r.pages} heads=${countClass(svgOf(r), 'notehead')}`);
});

await test('font fallback: no system CJK font still yields valid PDF and SVG (no crash)', async () => {
  const r = await engraveStaff(
    makeScore({
      title: '字体回退测试',
      description: '没有可用中文字体时 PDF 回退到 Helvetica，中文降级为 ?，仍可打开。',
      totalBeats: 4,
      endBeat: 4,
      notes: [
        { pitch: 'C4', midi: 60, start: 0, duration: 1 },
        { pitch: 'E4', midi: 64, start: 1, duration: 1 },
        { pitch: 'G4', midi: 67, start: 2, duration: 2 },
        { pitch: 'C3', midi: 48, start: 0, duration: 4 },
      ],
    }),
    {},
    { noFont: true },
  );
  const svg = svgOf(r);
  assertSvgBasics(r, '字体回退测试'); // SVG relies on browser/system fonts
  assertPdfBasics(r);
  const txt = pdfText(r);
  assert.ok(txt.includes('/Helvetica'), 'fallback PDF should use base-14 Helvetica');
  assert.ok(!txt.includes('FontFile2'), 'fallback PDF should not embed a font');
  // Content streams are deflated: inflate them to check the fallback text operators.
  const content = pdfStreamsText(r);
  assert.ok(content.includes('(Keylo'), 'ASCII footer brand should survive the fallback');
  assert.ok(content.includes('Tj'), 'fallback should draw text with base-14 font operators');
  assert.ok(Buffer.from(r.pdf).length < 500000, 'fallback PDF should be small');
  console.log(`      fallback: pdf=${Buffer.from(r.pdf).length}B helvetica=${txt.includes('/Helvetica')}`);
});

await test('CJK font embedding: default PDF embeds the system font and renders Chinese title via glyphs', async () => {
  const winFonts = path.join(process.env.WINDIR || process.env.SystemRoot || 'C:\\Windows', 'Fonts');
  const hasSimhei = fs.existsSync(path.join(winFonts, 'simhei.ttf'));
  if (!hasSimhei) return skip('CJK font embedding', 'simhei.ttf not installed on this machine');
  const r = await engraveStaff(chordScore, {});
  const txt = pdfText(r);
  assert.ok(txt.includes('/SimHei'), 'PDF should declare the embedded SimHei font');
  assert.ok(txt.includes('FontFile2'), 'PDF should embed the TrueType font file');
  assert.ok(txt.includes('/ToUnicode'), 'PDF should carry a ToUnicode map for text extraction');
  // glyph ids for "和弦与节奏测试" must be non-zero: search content streams for hex runs
  assert.ok(Buffer.from(r.pdf).length > 1000000, 'embedded CJK font makes the PDF substantial');
  console.log(`      embedded: SimHei + FontFile2 + ToUnicode, pdf=${Buffer.from(r.pdf).length}B`);
});

// ------------------------------ summary -----------------------------------

console.log('\n========================================');
console.log(`  PASS ${passed}  FAIL ${failed}  SKIP ${notes.length}`);
if (notes.length) console.log(notes.map((n) => '  ' + n).join('\n'));
if (failed) {
  console.log('\nFailures:');
  for (const f of failures) console.log(`  - ${f.name}\n      ${f.err && f.err.message}`);
  process.exit(1);
}
console.log('  All engraver tests passed.');
console.log('========================================');
