// Piano Studio 2.0 — staff notation engraver.
// Pure Node (no external binaries, no npm deps): lays a normalized score out as a
// grand staff (treble + bass), renders a standalone preview SVG and a full A4 PDF.
// PDF Chinese text is rendered with an embedded system CJK TrueType font
// (simhei.ttf / simkai.ttf / msyh.ttc); if no font can be found it falls back to
// the PDF base-14 Helvetica font and degrades non-ASCII text to '?'.
//
// Public API: engraveStaff(score, meta = {}, options = {}) -> { previewSvg, pdf, pages, svgPages }

import fs from 'node:fs';
import { deflateSync } from 'node:zlib';

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN = { left: 40, right: 40, top: 38, bottom: 30 };
const SPACE = 8; // staff line spacing (pt)
const STAFF_H = 32; // 4 spaces
const BASS_DY = 42; // treble top -> bass top
const SYSTEM_PITCH = 112;
const SYSTEMS_PER_PAGE = 6;
const INK = '#111111';
const MUTED = '#5b6472';
const BRAND = 'Keylo';
const DEFAULT_THEME = '#111111';
// Same low-to-high register palette as the in-page colored roll (blue → teal →
// violet → amber → pink → cyan). Staff lines/clefs stay black; noteheads, stems,
// beams, flags, dots, accidentals and ties take the register colour when
// `options.colorNotes` is enabled.
const NOTE_PALETTE = ['#3B82F6', '#0D9488', '#7C3AED', '#D97706', '#DB2777', '#0891B2'];
function noteColorForMidi(midi) {
  const m = Number(midi);
  if (!Number.isFinite(m)) return INK;
  if (m < 36) return NOTE_PALETTE[0];
  if (m < 48) return NOTE_PALETTE[1];
  if (m < 60) return NOTE_PALETTE[2];
  if (m < 72) return NOTE_PALETTE[3];
  if (m < 84) return NOTE_PALETTE[4];
  return NOTE_PALETTE[5];
}
const SVG_FONT = "'SimHei','Microsoft YaHei','PingFang SC','Noto Sans CJK SC','Source Han Sans SC',sans-serif";

// Clef outlines derived from public-domain Wikimedia Commons SVGs
// (GClef.svg / Bass_clef.svg), normalised to staff units (1 unit = 1 pt here).
const TREBLE_CLEF_D = "M15.66 4.46 C16.04 8.40 13.11 11.60 10.51 14.18 C9.33 15.31 10.31 14.37 9.70 14.93 C9.57 14.33 9.32 12.74 9.34 12.27 C9.51 8.87 12.27 3.95 14.69 2.14 C15.08 2.86 15.41 2.92 15.66 4.46 Z M16.48 24.84 C14.92 23.69 12.88 23.39 11.01 23.72 C10.77 22.14 10.53 20.55 10.28 18.97 C13.25 16.03 16.48 12.61 16.65 8.19 C16.72 5.37 16.30 2.29 14.53 0.00 C12.38 0.16 10.87 2.72 9.73 4.31 C7.85 7.69 8.29 11.78 9.01 15.42 C7.99 16.62 6.57 17.62 5.57 18.87 C2.59 21.79 0.00 25.73 0.51 30.08 C0.74 34.29 3.78 38.20 7.92 39.21 C9.49 39.60 11.16 39.64 12.75 39.33 C13.03 42.17 14.05 45.17 12.87 47.93 C11.98 49.95 9.35 51.72 7.40 50.70 C6.64 50.30 7.25 50.64 6.79 50.38 C8.14 50.06 9.32 49.07 9.65 48.41 C10.70 46.56 9.14 43.81 6.92 44.17 C4.07 44.22 2.90 48.13 4.73 50.08 C6.43 52.00 9.57 51.74 11.59 50.48 C13.88 48.99 14.16 46.01 13.90 43.46 C13.81 42.60 13.39 40.09 13.34 39.18 C14.22 38.87 13.61 39.11 14.85 38.62 C18.21 37.29 20.35 33.24 19.39 29.62 C18.98 27.77 18.07 25.95 16.48 24.84 Z M17.19 32.11 C17.46 34.62 15.86 37.56 13.30 38.37 C13.13 37.36 13.08 37.09 12.97 36.51 C12.36 33.40 12.03 30.21 11.56 27.06 C13.61 26.85 15.93 27.75 16.64 29.82 C16.95 30.55 17.07 31.33 17.19 32.11 Z M10.69 38.67 C7.48 38.84 4.38 36.65 3.57 33.51 C2.63 30.80 2.91 27.67 4.61 25.30 C6.02 23.15 7.90 21.38 9.70 19.57 C9.93 20.99 10.16 22.41 10.39 23.84 C6.61 24.82 4.07 29.80 6.33 33.24 C7.00 34.21 8.83 36.05 9.82 35.31 C8.43 34.44 7.29 32.96 7.54 31.23 C7.43 29.61 9.27 27.56 10.89 27.19 C11.44 30.82 12.07 34.86 12.63 38.49 C11.99 38.61 11.34 38.67 10.69 38.67 Z";
const BASS_CLEF_D = "M-20.66 17.42 C-18.51 15.97 -16.90 14.87 -15.87 14.11 C-14.84 13.36 -13.75 12.43 -12.63 11.32 C-11.52 10.21 -10.58 8.95 -9.82 7.55 C-9.22 6.52 -8.71 5.33 -8.28 3.97 C-7.86 2.63 -7.64 1.33 -7.60 0.09 C-7.60 -1.06 -7.75 -2.16 -8.07 -3.19 C-8.37 -4.23 -8.88 -5.08 -9.62 -5.78 C-10.35 -6.45 -11.30 -6.79 -12.48 -6.79 C-13.63 -6.79 -14.70 -6.56 -15.71 -6.11 C-16.70 -5.65 -17.41 -4.92 -17.80 -3.89 C-17.80 -3.80 -17.86 -3.67 -17.94 -3.50 C-17.91 -3.28 -17.80 -3.12 -17.60 -3.00 C-17.39 -2.88 -17.22 -2.82 -17.05 -2.82 C-16.97 -2.82 -16.74 -2.86 -16.39 -2.94 C-16.02 -3.02 -15.72 -3.08 -15.48 -3.08 C-14.76 -3.08 -14.12 -2.82 -13.53 -2.32 C-12.96 -1.82 -12.68 -1.21 -12.68 -0.49 C-12.68 0.03 -12.82 0.51 -13.11 0.96 C-13.40 1.41 -13.79 1.77 -14.29 2.03 C-14.80 2.30 -15.35 2.43 -15.95 2.43 C-17.04 2.43 -17.96 2.10 -18.73 1.44 C-19.47 0.76 -19.85 -0.10 -19.85 -1.17 C-19.85 -2.54 -19.43 -3.72 -18.60 -4.72 C-17.76 -5.72 -16.70 -6.47 -15.39 -6.97 C-14.10 -7.48 -12.80 -7.73 -11.47 -7.73 C-10.01 -7.73 -8.62 -7.36 -7.33 -6.62 C-6.03 -5.88 -5.01 -4.87 -4.25 -3.61 C-3.48 -2.33 -3.09 -0.98 -3.09 0.49 C-3.09 3.09 -3.96 5.50 -5.70 7.74 C-7.44 9.98 -9.59 11.91 -12.16 13.57 C-13.87 14.69 -16.65 16.21 -20.47 18.12 L-20.66 17.42 Z M-1.77 -3.55 C-1.77 -4.04 -1.59 -4.45 -1.24 -4.77 C-0.90 -5.11 -0.48 -5.27 0.02 -5.27 C0.46 -5.27 0.87 -5.08 1.23 -4.72 C1.60 -4.37 1.78 -3.95 1.78 -3.49 C1.78 -3.00 1.59 -2.58 1.23 -2.24 C0.85 -1.91 0.43 -1.75 -0.04 -1.75 C-0.55 -1.75 -0.96 -1.91 -1.28 -2.28 C-1.61 -2.63 -1.77 -3.05 -1.77 -3.55 Z M-1.77 3.55 C-1.77 3.06 -1.59 2.64 -1.27 2.32 C-0.93 1.98 -0.51 1.82 0.02 1.82 C0.46 1.82 0.85 1.99 1.23 2.36 C1.59 2.72 1.78 3.12 1.78 3.55 C1.78 4.08 1.60 4.50 1.26 4.84 C0.91 5.18 0.50 5.35 0.02 5.35 C-0.51 5.35 -0.93 5.18 -1.27 4.85 C-1.59 4.53 -1.77 4.09 -1.77 3.55 Z";
const TREBLE_G4_Y = 34.3; // y of the G4 line inside the normalised treble glyph
const BASS_BODY_LEFT = 20.7; // dots centre x minus body left edge in the bass glyph

const LETTERS = 'CDEFGAB';
const LETTER_SEMI = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const SHARP_ORDER = ['F', 'C', 'G', 'D', 'A', 'E', 'B'];
const FLAT_ORDER = ['B', 'E', 'A', 'D', 'G', 'C', 'F'];
const MAJOR_SHARPS = { 0: 0, 7: 1, 2: 2, 9: 3, 4: 4, 11: 5, 6: 6, 1: 7 };
const MAJOR_FLATS = { 5: 1, 10: 2, 3: 3, 8: 4, 1: 5, 6: 6, 11: 7 };
const TREBLE_SHARP_Y = [0, 12, -4, 8, 20, 4, 16];
const TREBLE_FLAT_Y = [16, 4, 20, 8, 24, 12, 28];
const BASS_SHARP_Y = [8, 20, 4, 16, 28, 12, 24];
const BASS_FLAT_Y = [24, 12, 28, 16, 32, 20, 36];

const NOTE_VALUES = [
  { v: 4, base: 'whole', dots: 0 },
  { v: 3, base: 'half', dots: 1 },
  { v: 2, base: 'half', dots: 0 },
  { v: 1.5, base: 'quarter', dots: 1 },
  { v: 1, base: 'quarter', dots: 0 },
  { v: 0.75, base: 'eighth', dots: 1 },
  { v: 0.5, base: 'eighth', dots: 0 },
  { v: 0.375, base: '16th', dots: 1 },
  { v: 0.25, base: '16th', dots: 0 },
  { v: 0.125, base: '16th', dots: 0 },
];
const TRIPLET_VALUES = [
  [1 / 6, '16th'],
  [1 / 3, 'eighth'],
  [2 / 3, 'quarter'],
  [4 / 3, 'half'],
];

// ---------------------------------------------------------------------------
// Small utilities
// ---------------------------------------------------------------------------

const r2 = (n) => Math.round(n * 100) / 100;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

function escXml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function hexToRgb(hex) {
  let h = String(hex || '').trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(h)) h = h.split('').map((c) => c + c).join('');
  if (!/^[0-9a-fA-F]{6}$/.test(h)) h = '111111';
  return [parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255];
}

function validThemeColor(v) {
  const s = String(v || '').trim();
  return /^#[0-9a-fA-F]{3}([0-9a-fA-F]{3})?$/.test(s) ? s : null;
}

function noteY(step, staffTop) {
  // treble: top line F5 (step 10); bass: top line A3 (step -2)
  return staffTop + (staffTop === undefined ? 0 : 0) + 0; // placeholder (never used)
}

// ---------------------------------------------------------------------------
// Pitch / key / meter parsing
// ---------------------------------------------------------------------------

function parsePitch(pitch, midiIn) {
  const m = /^([A-Ga-g])([#b♯♭x]*)(-?\d)$/.exec(String(pitch == null ? '' : pitch).trim());
  if (m) {
    const letter = m[1].toUpperCase();
    let alt = 0;
    for (const ch of m[2]) {
      if (ch === '#' || ch === '♯') alt += 1;
      else if (ch === 'b' || ch === '♭') alt -= 1;
      else if (ch === 'x') alt += 2;
    }
    const octave = parseInt(m[3], 10);
    const step = octave * 7 + LETTERS.indexOf(letter) - 28; // C4 = 0
    const computed = 12 * (octave + 1) + LETTER_SEMI[letter] + alt;
    return { letter, alt, octave, step, midi: computed };
  }
  const midi = Number.isFinite(Number(midiIn)) ? Math.round(Number(midiIn)) : 60;
  const names = ['C', 'C', 'D', 'D', 'E', 'F', 'F', 'G', 'G', 'A', 'A', 'B'];
  const letter = names[((midi % 12) + 12) % 12];
  const alt = ['C', 'D', 'F', 'G', 'A'].includes(letter) && [1, 3, 6, 8, 10].includes(((midi % 12) + 12) % 12) ? 1 : 0;
  const octave = Math.floor(midi / 12) - 1;
  return { letter, alt, octave, step: octave * 7 + LETTERS.indexOf(letter) - 28, midi };
}

function keySignature(keyStr) {
  const raw = String(keyStr == null ? '' : keyStr).trim() || 'C major';
  let m = /^([A-Ga-g])([#b♯♭]?)\s*(major|minor|maj|min|m|M)?/.exec(raw);
  let letter = 'C';
  let acc = '';
  let mode = 'major';
  if (m) {
    letter = m[1].toUpperCase();
    acc = m[2] === '♯' ? '#' : m[2] === '♭' ? 'b' : m[2] || '';
    const mm = (m[3] || 'major').toLowerCase();
    mode = mm === 'm' || mm === 'min' || mm === 'minor' ? 'minor' : 'major';
  }
  const tonicPc = (LETTER_SEMI[letter] + (acc === '#' ? 1 : acc === 'b' ? -1 : 0) + 12) % 12;
  const majorPc = mode === 'minor' ? (tonicPc + 3) % 12 : tonicPc;
  const sc = MAJOR_SHARPS[majorPc];
  const fc = MAJOR_FLATS[majorPc];
  let useSharps;
  if (acc === '#') useSharps = true;
  else if (acc === 'b') useSharps = false;
  else if (sc === undefined) useSharps = false;
  else if (fc === undefined) useSharps = true;
  else useSharps = mode === 'major' ? sc <= fc : sc < fc;
  const count = clamp(useSharps ? sc || 0 : fc || 0, 0, 7);
  const altered = useSharps ? SHARP_ORDER.slice(0, count) : FLAT_ORDER.slice(0, count);
  return {
    sharps: useSharps,
    count,
    altered,
    keyAlt(letterName) {
      if (!altered.includes(letterName)) return 0;
      return useSharps ? 1 : -1;
    },
  };
}

function parseTimeSignature(ts) {
  const m = /^(\d+)\s*\/\s*(\d+)$/.exec(String(ts == null ? '' : ts).trim());
  let num = m ? parseInt(m[1], 10) : 4;
  let den = m ? parseInt(m[2], 10) : 4;
  if (!num || !den || num < 1 || num > 16 || den < 1 || den > 16) {
    num = 4;
    den = 4;
  }
  const barBeats = (num * 4) / den;
  const beatGroup = num === 6 && den === 8 ? 1.5 : 1.0;
  const perSystem = barBeats >= 4 ? 4 : barBeats >= 3 ? 5 : 6;
  return { num, den, barBeats, label: `${num}/${den}`, beatGroup, perSystem };
}

// ---------------------------------------------------------------------------
// System font (TTF / TTC) — parsed just enough for PDF embedding
// ---------------------------------------------------------------------------

const FONT_CACHE = new Map();

function fontNameForPath(fp) {
  const base = String(fp).toLowerCase();
  if (base.includes('simhei')) return 'SimHei';
  if (base.includes('simkai')) return 'KaiTi';
  if (base.includes('msyh')) return 'MicrosoftYaHei';
  if (base.includes('simsun')) return 'SimSun';
  if (base.includes('simfang')) return 'FangSong';
  return 'EmbeddedCJK';
}

function loadFontFile(fp) {
  const key = fp;
  if (FONT_CACHE.has(key)) return FONT_CACHE.get(key);
  let info = null;
  try {
    const buf = fs.readFileSync(fp);
    info = parseTTF(buf, fontNameForPath(fp));
    if (info) {
      const compressed = deflateSync(buf, { level: 6 });
      info.bytes = buf;
      info.compressed = compressed;
      info.fileSize = buf.length;
    }
  } catch {
    info = null;
  }
  FONT_CACHE.set(key, info);
  return info;
}

function parseTTF(buf, name) {
  let base = 0;
  if (buf.toString('latin1', 0, 4) === 'ttcf') {
    base = buf.readUInt32BE(12);
  }
  const sfnt = buf.readUInt32BE(base);
  if (sfnt !== 0x00010000 && buf.toString('latin1', base, base + 4) !== 'true') return null;
  const numTables = buf.readUInt16BE(base + 4);
  const tables = {};
  for (let i = 0; i < numTables; i++) {
    const o = base + 12 + i * 16;
    tables[buf.toString('latin1', o, o + 4)] = { offset: buf.readUInt32BE(o + 8), length: buf.readUInt32BE(o + 12) };
  }
  if (!tables.head || !tables.hhea || !tables.maxp || !tables.hmtx || !tables.cmap) return null;
  const head = tables.head.offset;
  const hhea = tables.hhea.offset;
  const unitsPerEm = buf.readUInt16BE(head + 18);
  if (unitsPerEm < 16 || unitsPerEm > 16384) return null;
  const xMin = buf.readInt16BE(head + 36);
  const yMin = buf.readInt16BE(head + 38);
  const xMax = buf.readInt16BE(head + 40);
  const yMax = buf.readInt16BE(head + 42);
  const ascent = buf.readInt16BE(hhea + 4);
  const descent = buf.readInt16BE(hhea + 6);
  const numberOfHMetrics = buf.readUInt16BE(hhea + 34);
  const hmtxOff = tables.hmtx.offset;
  const advance = (gid) => {
    const g = gid < numberOfHMetrics ? gid : numberOfHMetrics - 1;
    if (g < 0 || hmtxOff + g * 4 + 2 > buf.length) return unitsPerEm;
    return buf.readUInt16BE(hmtxOff + g * 4);
  };

  // cmap
  const cmapOff = tables.cmap.offset;
  const nCmap = buf.readUInt16BE(cmapOff + 2);
  let sub4 = -1;
  let sub12 = -1;
  for (let i = 0; i < nCmap; i++) {
    const p = buf.readUInt16BE(cmapOff + 4 + i * 8);
    const e = buf.readUInt16BE(cmapOff + 6 + i * 8);
    const off = cmapOff + buf.readUInt32BE(cmapOff + 8 + i * 8);
    if (off + 4 > buf.length) continue;
    const fmt = buf.readUInt16BE(off);
    if (fmt === 12 && ((p === 3 && e === 10) || (p === 0 && e === 4) || (p === 0 && e === 6))) sub12 = off;
    else if (fmt === 4 && ((p === 3 && e === 1) || (p === 0 && (e === 3 || e === 0)))) {
      if (sub4 < 0 || p === 3) sub4 = off;
    }
  }
  let glyphFor;
  if (sub12 >= 0) {
    const nGroups = buf.readUInt32BE(sub12 + 12);
    const goff = sub12 + 16;
    glyphFor = (cp) => {
      let lo = 0;
      let hi = nGroups - 1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        const o = goff + mid * 12;
        const s = buf.readUInt32BE(o);
        const e = buf.readUInt32BE(o + 4);
        if (cp < s) hi = mid - 1;
        else if (cp > e) lo = mid + 1;
        else return buf.readUInt32BE(o + 8) + (cp - s);
      }
      return 0;
    };
  } else if (sub4 >= 0) {
    const segCount = buf.readUInt16BE(sub4 + 6) >> 1;
    const endBase = sub4 + 14;
    const startBase = endBase + segCount * 2 + 2;
    const deltaBase = startBase + segCount * 2;
    const rangeBase = deltaBase + segCount * 2;
    glyphFor = (cp) => {
      if (cp < 0 || cp > 0xffff) return 0;
      let lo = 0;
      let hi = segCount - 1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        const e = buf.readUInt16BE(endBase + mid * 2);
        if (cp > e) lo = mid + 1;
        else hi = mid - 1;
      }
      if (lo >= segCount) return 0;
      const s = buf.readUInt16BE(startBase + lo * 2);
      if (cp < s) return 0;
      const delta = buf.readInt16BE(deltaBase + lo * 2);
      const ro = buf.readUInt16BE(rangeBase + lo * 2);
      if (ro === 0) return (cp + delta) & 0xffff;
      const addr = rangeBase + lo * 2 + ro + (cp - s) * 2;
      if (addr + 2 > buf.length) return 0;
      let g = buf.readUInt16BE(addr);
      if (g !== 0) g = (g + delta) & 0xffff;
      return g;
    };
  } else {
    return null;
  }
  return {
    name,
    unitsPerEm,
    ascent,
    descent,
    bbox: [xMin, yMin, xMax, yMax],
    numGlyphs: buf.readUInt16BE(tables.maxp.offset + 4),
    advance,
    glyphFor,
    bytes: buf,
    compressed: null,
    fileSize: buf.length,
  };
}

function resolveFont(options) {
  if (options && options.noFont) return null;
  const cands = [];
  if (options && typeof options.fontPath === 'string' && options.fontPath) cands.push(options.fontPath);
  if (process.env.PIANO_STUDIO_FONT) cands.push(process.env.PIANO_STUDIO_FONT);
  const windir = process.env.WINDIR || process.env.SystemRoot || 'C:\\Windows';
  const winFonts = `${windir}\\Fonts`;
  cands.push(
    `${winFonts}\\simhei.ttf`,
    `${winFonts}\\simkai.ttf`,
    `${winFonts}\\msyh.ttc`,
    `${winFonts}\\simsun.ttc`,
    '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc',
    '/usr/share/fonts/truetype/noto/NotoSansCJK-Regular.ttc',
    '/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc',
    '/System/Library/Fonts/PingFang.ttc',
    '/System/Library/Fonts/STHeiti Light.ttc',
  );
  for (const fp of cands) {
    try {
      if (!fs.existsSync(fp)) continue;
      const info = loadFontFile(fp);
      if (info) return info;
    } catch {
      /* try next */
    }
  }
  return null;
}

function measureText(text, size, font) {
  const s = String(text == null ? '' : text);
  let w = 0;
  if (font) {
    for (const ch of s) {
      const cp = ch.codePointAt(0);
      let gid = font.glyphFor(cp);
      if (!gid) gid = font.glyphFor(63) || 0;
      w += font.advance(gid);
    }
    return (w * size) / font.unitsPerEm;
  }
  for (const ch of s) {
    const cp = ch.codePointAt(0);
    if (cp > 0xff) w += 1.0;
    else if (ch === ' ') w += 0.28;
    else if ('.,:;!|\'`'.includes(ch)) w += 0.28;
    else if ('ilI1'.includes(ch)) w += 0.3;
    else w += 0.56;
  }
  return w * size;
}

function wrapText(text, size, font, maxW, maxLines) {
  const s = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
  if (!s) return [];
  const all = [];
  let cur = '';
  for (const ch of s) {
    if (measureText(cur + ch, size, font) <= maxW) cur += ch;
    else {
      if (cur) all.push(cur);
      cur = ch === ' ' ? '' : ch;
    }
  }
  if (cur) all.push(cur);
  if (all.length <= maxLines) return all;
  const out = all.slice(0, maxLines);
  let last = out[maxLines - 1];
  while (last.length && measureText(last + '…', size, font) > maxW) last = last.slice(0, -1);
  out[maxLines - 1] = last + '…';
  return out;
}

// ---------------------------------------------------------------------------
// Path helpers
// ---------------------------------------------------------------------------

function parseSimplePath(d) {
  const toks = d.match(/[a-zA-Z]|-?\d*\.?\d+(?:e[-+]?\d+)?/g) || [];
  const segs = [];
  let i = 0;
  let x = 0;
  let y = 0;
  let sx = 0;
  let sy = 0;
  while (i < toks.length) {
    const t = toks[i];
    if (/^[a-zA-Z]$/.test(t)) {
      if (t === 'M') {
        i++;
        x = +toks[i++];
        y = +toks[i++];
        sx = x;
        sy = y;
        segs.push(['M', x, y]);
      } else if (t === 'L') {
        i++;
        x = +toks[i++];
        y = +toks[i++];
        segs.push(['L', x, y]);
      } else if (t === 'C') {
        i++;
        const a = +toks[i++];
        const b = +toks[i++];
        const c = +toks[i++];
        const d2 = +toks[i++];
        const e = +toks[i++];
        const f = +toks[i++];
        segs.push(['C', a, b, c, d2, e, f]);
        x = e;
        y = f;
      } else if (t === 'Z' || t === 'z') {
        i++;
        segs.push(['Z']);
        x = sx;
        y = sy;
      } else {
        i++;
      }
    } else {
      i++;
    }
  }
  return segs;
}

function translateSegs(segs, dx, dy) {
  return segs.map((s) => {
    if (s[0] === 'Z') return ['Z'];
    const out = [s[0]];
    for (let i = 1; i < s.length; i += 2) {
      out.push(r2(s[i] + dx), r2(s[i + 1] + dy));
    }
    return out;
  });
}

function segsToD(segs) {
  return segs
    .map((s) => {
      if (s[0] === 'Z') return 'Z';
      if (s[0] === 'M' || s[0] === 'L') return `${s[0]}${r2(s[1])} ${r2(s[2])}`;
      return `C${r2(s[1])} ${r2(s[2])} ${r2(s[3])} ${r2(s[4])} ${r2(s[5])} ${r2(s[6])}`;
    })
    .join(' ');
}

const TREBLE_SEGS = parseSimplePath(TREBLE_CLEF_D);
const BASS_SEGS = parseSimplePath(BASS_CLEF_D);

// ---------------------------------------------------------------------------
// Display list primitives
//   line  {t:'line', x1,y1,x2,y2, w, c, cap}
//   rect  {t:'rect', x,y,w,h, fill, rx}
//   path  {t:'path', segs, fill, stroke, sw, fillRule, cap, join}
//   text  {t:'text', x,y, text, size, color, weight, italic, anchor}
// All coordinates are top-down page coordinates in pt.
// ---------------------------------------------------------------------------

const line = (x1, y1, x2, y2, w = 1, c = INK, cap = 'butt', cls = null) => ({ t: 'line', x1, y1, x2, y2, w, c, cap, cls });
const rect = (x, y, w, h, fill = INK, cls = null) => ({ t: 'rect', x, y, w, h, fill, cls });
const pathPrim = (segs, opts = {}) => ({ t: 'path', segs, ...opts });
const textPrim = (x, y, text, size, color = INK, extra = {}) => ({ t: 'text', x, y, text, size, color, ...extra });
function tagFrom(prims, start, cls) {
  for (let i = start; i < prims.length; i++) prims[i].cls = cls;
}

function circleSegs(cx, cy, r) {
  const k = 0.5522847498 * r;
  return [
    ['M', cx + r, cy],
    ['C', cx + r, cy + k, cx + k, cy + r, cx, cy + r],
    ['C', cx - k, cy + r, cx - r, cy + k, cx - r, cy],
    ['C', cx - r, cy - k, cx - k, cy - r, cx, cy - r],
    ['C', cx + k, cy - r, cx + r, cy - k, cx + r, cy],
    ['Z'],
  ];
}

function ellipseSegs(cx, cy, rx, ry, deg) {
  const a = (deg * Math.PI) / 180;
  const ca = Math.cos(a);
  const sa = Math.sin(a);
  const kx = 0.5522847498 * rx;
  const ky = 0.5522847498 * ry;
  const P = (px, py) => [cx + px * ca - py * sa, cy + px * sa + py * ca];
  const segs = [];
  const m = (p) => segs.push(['M', r2(p[0]), r2(p[1])]);
  const c = (p1, p2, p3) => segs.push(['C', r2(p1[0]), r2(p1[1]), r2(p2[0]), r2(p2[1]), r2(p3[0]), r2(p3[1])]);
  m(P(rx, 0));
  c(P(rx, ky), P(kx, ry), P(0, ry));
  c(P(-kx, ry), P(-rx, ky), P(-rx, 0));
  c(P(-rx, -ky), P(-kx, -ry), P(0, -ry));
  c(P(kx, -ry), P(rx, -ky), P(rx, 0));
  segs.push(['Z']);
  return segs;
}

// ---------------------------------------------------------------------------
// Musical glyphs drawn from geometry (no music font needed)
// ---------------------------------------------------------------------------

function drawSharp(prims, x, y, color = INK) {
  prims.push(line(x - 2.2, y - 7.6, x - 2.2, y + 7.6, 1.1, color));
  prims.push(line(x + 2.2, y - 7.6, x + 2.2, y + 7.6, 1.1, color));
  prims.push(line(x - 4.7, y - 2.2, x + 4.7, y - 5.0, 2.0, color));
  prims.push(line(x - 4.7, y + 2.8, x + 4.7, y + 0.0, 2.0, color));
}

function drawFlat(prims, x, y, color = INK) {
  const Y = y - 1.2;
  prims.push(line(x - 0.9, Y - 8.8, x - 0.9, Y + 4.8, 1.2, color));
  prims.push(
    pathPrim(
      [
        ['M', x - 0.9, Y - 1.8],
        ['C', x + 2.4, Y - 3.6, x + 5.3, Y - 2.0, x + 5.0, Y + 0.2],
        ['C', x + 4.7, Y + 2.6, x + 2.4, Y + 4.2, x - 0.9, Y + 4.8],
        ['Z'],
      ],
      { fill: color },
    ),
  );
}

function drawNatural(prims, x, y, color = INK) {
  prims.push(line(x - 2.2, y - 7.6, x - 2.2, y + 1.8, 1.1, color));
  prims.push(line(x + 2.2, y - 1.8, x + 2.2, y + 7.6, 1.1, color));
  prims.push(line(x - 4.5, y - 2.2, x + 4.5, y - 2.2, 2.0, color));
  prims.push(line(x - 4.5, y + 2.2, x + 4.5, y + 2.2, 2.0, color));
}

function drawAccidental(prims, sym, x, y, color = INK) {
  if (!sym) return;
  const n = sym.length;
  for (let i = 0; i < n; i++) {
    const off = (i - (n - 1) / 2) * 6.2;
    const cx = x + off;
    if (sym[i] === '#') drawSharp(prims, cx, y, color);
    else if (sym[i] === 'b') drawFlat(prims, cx, y, color);
    else if (sym[i] === 'n') drawNatural(prims, cx, y, color);
  }
}

function drawNotehead(prims, x, y, base, color = INK) {
  const filled = base !== 'whole' && base !== 'half';
  const rx = base === 'whole' ? 4.35 : 3.85;
  const ry = base === 'whole' ? 2.9 : 2.7;
  const segs = ellipseSegs(x, y, rx, ry, -20);
  if (filled) prims.push(pathPrim(segs, { fill: color, cls: 'notehead' }));
  else prims.push(pathPrim(segs, { fill: '#ffffff', stroke: color, sw: base === 'whole' ? 1.7 : 1.6, cls: 'notehead' }));
}

function drawRest(prims, r, top) {
  const x = r.x;
  const y0 = top + 16;
  if (r.wholeBar) {
    prims.push(rect(x - 4.6, top + 8, 9.2, 4.2, INK));
    return;
  }
  const base = r.base;
  if (base === 'whole') {
    prims.push(rect(x - 4.6, top + 8, 9.2, 4.2, INK));
  } else if (base === 'half') {
    prims.push(rect(x - 4.6, top + 12, 9.2, 4.2, INK));
  } else if (base === 'quarter') {
    prims.push(
      pathPrim(
        [
          ['M', x + 2.8, y0 - 10],
          ['L', x - 2.8, y0 - 4.4],
          ['L', x + 2.8, y0 + 0.6],
          ['L', x - 2.8, y0 + 6.0],
          ['L', x + 2.4, y0 + 10.2],
          ['C', x + 0.8, y0 + 11.5, x - 1.8, y0 + 11.2, x - 2.8, y0 + 10.2],
        ],
        { stroke: INK, sw: 2.4, cap: 'round', join: 'round' },
      ),
    );
  } else if (base === 'eighth') {
    prims.push(pathPrim(circleSegs(x - 1.4, y0 - 5.6, 1.9), { fill: INK }));
    prims.push(line(x + 2.9, y0 - 9.0, x - 2.6, y0 + 5.2, 2.1, INK, 'round'));
    prims.push(
      pathPrim(
        [
          ['M', x + 2.9, y0 - 9.0],
          ['C', x + 4.8, y0 - 8.6, x + 5.6, y0 - 7.0, x + 5.0, y0 - 5.2],
        ],
        { stroke: INK, sw: 1.8, cap: 'round' },
      ),
    );
  } else if (base === '16th') {
    prims.push(pathPrim(circleSegs(x - 1.4, y0 - 7.2, 1.9), { fill: INK }));
    prims.push(pathPrim(circleSegs(x - 1.4, y0 - 1.4, 1.9), { fill: INK }));
    prims.push(line(x + 2.9, y0 - 11.2, x - 2.6, y0 + 2.2, 2.1, INK, 'round'));
    prims.push(line(x + 2.9, y0 - 5.4, x - 2.6, y0 + 8.0, 2.1, INK, 'round'));
    prims.push(
      pathPrim(
        [
          ['M', x + 2.9, y0 - 11.2],
          ['C', x + 4.8, y0 - 10.8, x + 5.6, y0 - 9.2, x + 5.0, y0 - 7.4],
        ],
        { stroke: INK, sw: 1.8, cap: 'round' },
      ),
    );
  }
  if (r.dots) {
    const dy = base === 'whole' || base === 'half' ? top + 12 : top + 12;
    prims.push(pathPrim(circleSegs(x + 8.4, dy, 1.7), { fill: INK }));
  }
}

// ---------------------------------------------------------------------------
// Score model: notes -> chords -> voices -> bar pieces
// ---------------------------------------------------------------------------

function decomposeDuration(seg) {
  let rem = seg;
  const out = [];
  let guard = 0;
  while (rem > 0.02 && guard++ < 60) {
    let trip = null;
    for (const [v, base] of TRIPLET_VALUES) {
      if (Math.abs(rem - v) < 0.021) {
        trip = { v, base };
        break;
      }
    }
    if (trip) {
      out.push({ dur: trip.v, base: trip.base, dots: 0, triplet: true });
      rem -= trip.v;
      if (rem < 0.02) rem = 0;
      continue;
    }
    let pick = null;
    for (const nv of NOTE_VALUES) {
      if (nv.v <= rem + 0.02) {
        pick = nv;
        break;
      }
    }
    if (!pick) pick = { v: rem, base: '16th', dots: 0 };
    const useDur = Math.min(pick.v, rem);
    out.push({ dur: useDur, base: pick.base, dots: pick.dots, triplet: false });
    rem -= pick.v;
    if (rem < 0.02) rem = 0;
  }
  return out;
}

function buildStaff(bars, staffKey, staffNotes, ts, totalBars) {
  const groups = new Map();
  for (const n of staffNotes) {
    const k = `${Math.round(n.start * 48)}|${Math.round(n.duration * 48)}`;
    let g = groups.get(k);
    if (!g) {
      g = { start: n.start, duration: n.duration, notes: [] };
      groups.set(k, g);
    }
    g.notes.push(n);
  }
  const chords = [...groups.values()].sort(
    (a, b) => a.start - b.start || b.duration - a.duration || b.notes[0].midi - a.notes[0].midi,
  );
  // Greedy voice assignment: a voice may not overlap itself. Long notes land in
  // lower voices, short melodic notes in higher voices.
  const voiceEnds = [];
  const MAX_VOICES = 4;
  for (const c of chords) {
    let v = voiceEnds.findIndex((e) => e <= c.start + 0.02);
    if (v === -1) {
      if (voiceEnds.length < MAX_VOICES) {
        v = voiceEnds.length;
        voiceEnds.push(c.start + c.duration);
      } else {
        v = voiceEnds.indexOf(Math.min(...voiceEnds));
        voiceEnds[v] = Math.max(voiceEnds[v], c.start + c.duration);
      }
    } else {
      voiceEnds[v] = c.start + c.duration;
    }
    c.voice = v;
    c.notes.sort((a, b) => b.midi - a.midi);
  }
  for (const c of chords) {
    let cur = c.start;
    const end = c.start + c.duration;
    let prevPiece = null;
    let guard = 0;
    while (cur < end - 1e-6 && guard++ < 80) {
      const bar = clamp(Math.floor((cur + 1e-6) / ts.barBeats), 0, totalBars - 1);
      const barEnd = (bar + 1) * ts.barBeats;
      const segEnd = Math.min(end, barEnd);
      if (segEnd <= cur + 1e-6) break;
      const parts = decomposeDuration(segEnd - cur);
      let t = cur;
      for (const part of parts) {
        if (t >= barEnd - 1e-6) break;
        const b = clamp(Math.floor((t + 1e-6) / ts.barBeats), 0, totalBars - 1);
        const localStart = t - b * ts.barBeats;
        const p = {
          voice: c.voice,
          bar: b,
          start: t,
          dur: part.dur,
          localStart,
          localEnd: localStart + part.dur,
          base: part.base,
          dots: part.dots,
          triplet: part.triplet,
          notes: c.notes.map((n) => ({ ...n, acc: null, dx: 0, y: 0 })),
          tiePrev: null,
          tieNext: null,
          x: 0,
          system: -1,
          _stemDir: 'down',
          _group: null,
          _ys: [],
        };
        if (prevPiece) {
          prevPiece.tieNext = p;
          p.tiePrev = prevPiece;
        }
        const st = bars[b][staffKey];
        if (!st.pieces[c.voice]) st.pieces[c.voice] = [];
        st.pieces[c.voice].push(p);
        prevPiece = p;
        t += part.dur;
        const snapped = Math.round(t * 48) / 48;
        if (Math.abs(t - snapped) < 1e-6) t = snapped;
      }
      cur = segEnd;
    }
  }
}

function assignAccidentals(bars, key) {
  for (const bar of bars) {
    for (const staffKey of ['treble', 'bass']) {
      const st = bar[staffKey];
      const entries = [];
      for (const arr of st.pieces) {
        if (!arr) continue;
        for (const p of arr) {
          for (const n of p.notes) entries.push({ p, n, t: p.localStart, midi: n.midi, tiePrev: !!p.tiePrev });
        }
      }
      entries.sort((a, b) => a.t - b.t || b.midi - a.midi);
      const state = new Map();
      const getState = (n) => {
        const k = n.letter + n.octave;
        if (!state.has(k)) state.set(k, key.keyAlt(n.letter));
        return state.get(k);
      };
      for (const e of entries) {
        const n = e.n;
        const cur = getState(n);
        const k = n.letter + n.octave;
        if (n.alt !== cur) {
          if (!e.tiePrev) {
            if (n.alt === 0) n.acc = 'n';
            else if (n.alt === 1) n.acc = '#';
            else if (n.alt === -1) n.acc = 'b';
            else if (n.alt === 2) n.acc = '##';
            else n.acc = 'bb';
          }
          state.set(k, n.alt);
        }
      }
    }
  }
}

function buildBars(score, ts, key, options) {
  const splitMidi = Number.isFinite(Number(options.splitMidi)) ? Number(options.splitMidi) : 60;
  const raw = Array.isArray(score && score.notes) ? score.notes : [];
  const notes = [];
  for (const n of raw) {
    if (!n || typeof n !== 'object') continue;
    let start = Number(n.start);
    let dur = Number(n.duration);
    if (!Number.isFinite(start) || !Number.isFinite(dur)) continue;
    if (start < 0) {
      dur += start;
      start = 0;
    }
    if (!(dur > 0.02)) continue;
    const p = parsePitch(n.pitch, n.midi);
    start = Math.round(start * 48) / 48;
    dur = Math.round(dur * 48) / 48;
    if (!(dur > 0)) continue;
    notes.push({ ...p, start, duration: dur });
  }
  let endBeat = 0;
  for (const n of notes) endBeat = Math.max(endBeat, n.start + n.duration);
  endBeat = Math.max(endBeat, Number(score && score.endBeat) || 0, Number(score && score.totalBeats) || 0);
  if (!Number.isFinite(endBeat) || endBeat < ts.barBeats) endBeat = ts.barBeats;
  endBeat = Math.min(endBeat, ts.barBeats * 600); // sanity cap
  const totalBars = Math.max(1, Math.ceil(endBeat / ts.barBeats - 1e-6));
  const bars = [];
  for (let i = 0; i < totalBars; i++) {
    bars.push({
      index: i,
      start: i * ts.barBeats,
      end: (i + 1) * ts.barBeats,
      treble: { pieces: [], rests: [] },
      bass: { pieces: [], rests: [] },
      onsets: [],
      x: 0,
      w: 0,
      right: 0,
      pts: [],
    });
  }
  const trebleNotes = notes.filter((n) => n.midi >= splitMidi);
  const bassNotes = notes.filter((n) => n.midi < splitMidi);
  buildStaff(bars, 'treble', trebleNotes, ts, totalBars);
  buildStaff(bars, 'bass', bassNotes, ts, totalBars);
  assignAccidentals(bars, key);

  for (const bar of bars) {
    const map = new Map();
    for (const staffKey of ['treble', 'bass']) {
      for (const arr of bar[staffKey].pieces) {
        if (!arr) continue;
        for (const p of arr) {
          const k = Math.round(p.localStart * 48);
          let o = map.get(k);
          if (!o) {
            o = { t: p.localStart, acc: 0 };
            map.set(k, o);
          }
          for (const n of p.notes) if (n.acc) o.acc++;
        }
      }
    }
    bar.onsets = [...map.values()].sort((a, b) => a.t - b.t);
  }
  return { bars, totalBars, notes };
}

// ---------------------------------------------------------------------------
// Layout
// ---------------------------------------------------------------------------

function allocateWidths(avail, mins, weights) {
  const n = mins.length;
  const sumMin = mins.reduce((a, b) => a + b, 0);
  if (sumMin >= avail) return mins.map((m) => (avail * m) / sumMin);
  const sumW = weights.reduce((a, b) => a + b, 0) || 1;
  return mins.map((m, i) => m + ((avail - sumMin) * weights[i]) / sumW);
}

function timeToX(bar, t) {
  const pts = bar.pts;
  if (!pts || !pts.length) return bar.x + 15;
  if (t <= pts[0].t) return pts[0].x;
  if (t >= pts[pts.length - 1].t) return pts[pts.length - 1].x;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    if (t >= a.t && t <= b.t) {
      if (b.t - a.t < 1e-9) return b.x;
      return a.x + ((t - a.t) / (b.t - a.t)) * (b.x - a.x);
    }
  }
  return pts[pts.length - 1].x;
}

function buildHeader(score, meta, font, theme) {
  const title = String((score && score.title) || (meta && meta.title) || '未命名乐谱').replace(/\s+/g, ' ').trim();
  const maxTitleW = PAGE_W - 2 * MARGIN.left - 24;
  let titleSize = 22;
  while (titleSize > 12 && measureText(title, titleSize, font) > maxTitleW) titleSize -= 1;
  let titleText = title;
  if (measureText(titleText, titleSize, font) > maxTitleW) {
    while (titleText.length > 1 && measureText(titleText + '…', titleSize, font) > maxTitleW) titleText = titleText.slice(0, -1);
    titleText += '…';
  }
  // The staff page carries ONLY the title (plus standard notation marks and the
  // footer). No user prompt, no AI description, no metadata subtitle: those live
  // in the app card and local JSON, not on the printed score.
  const tempo = Number.isFinite(Number(score && score.tempo)) && Number(score.tempo) > 0 ? Math.round(Number(score.tempo)) : 100;
  const titleBase = MARGIN.top + 20;
  const headerBottom = titleBase + 10;
  return {
    titleText,
    titleSize,
    titleBase,
    tempo,
    theme,
    headerBottom,
  };
}

function layoutScore(score, meta, options, font) {
  const ts = parseTimeSignature(score && score.timeSignature);
  const key = keySignature(score && score.key);
  const { bars, totalBars } = buildBars(score, ts, key, options);
  const theme = validThemeColor(options.themeColor) || validThemeColor(meta && meta.themeColor) || DEFAULT_THEME;
  const header = buildHeader(score, meta, font, theme);
  const musicX0 = MARGIN.left + 36 + key.count * 6.8 + 24;
  const contentTop = header.headerBottom + 12;
  const contentBottom = PAGE_H - 44;
  const avail = contentBottom - contentTop;
  const pitch = Math.min(SYSTEM_PITCH, Math.max(84, Math.floor((avail - 82) / (SYSTEMS_PER_PAGE - 1))));
  const availW = PAGE_W - MARGIN.right - musicX0;

  const systemBars = [];
  for (let i = 0; i < bars.length; i += ts.perSystem) systemBars.push(bars.slice(i, i + ts.perSystem));
  const pages = [];
  for (let i = 0; i < systemBars.length; i += SYSTEMS_PER_PAGE) pages.push(systemBars.slice(i, i + SYSTEMS_PER_PAGE));

  pages.forEach((sysList, pageIdx) => {
    sysList.forEach((sysBars, sysIdx) => {
      const top = contentTop + 8 + sysIdx * pitch;
      // shared measure plan for this system
      const mins = sysBars.map((bar) => {
        const on = bar.onsets.length;
        const acc = bar.onsets.reduce((s, o) => s + o.acc, 0);
        return Math.max(40, 22 + on * 8.0 + Math.min(acc, 10) * 2.0);
      });
      const weights = sysBars.map((bar) => {
        const on = bar.onsets.length;
        const acc = bar.onsets.reduce((s, o) => s + o.acc, 0);
        return Math.max(ts.barBeats, on * 1.1, 2) + acc * 0.3;
      });
      const widths = allocateWidths(availW, mins, weights);
      let x = musicX0;
      sysBars.forEach((bar, bi) => {
        bar.x = x;
        bar.w = widths[bi];
        x += widths[bi];
        bar.right = x;
        bar.system = sysIdx;
        bar.page = pageIdx;
      });
      for (const bar of sysBars) {
        // x mapping for this bar
        const startX = bar.x + 15;
        const endX = bar.x + bar.w - 12;
        const inner = Math.max(8, endX - startX);
        const onsets = bar.onsets;
        const lead = onsets.length ? onsets[0].t : 0;
        let totalW = lead;
        const ws = onsets.map((o, i) => {
          const nextT = i + 1 < onsets.length ? onsets[i + 1].t : ts.barBeats;
          const gap = Math.max(0, nextT - o.t);
          const w = Math.max(0.8, gap) + 0.6 * Math.min(2, o.acc);
          totalW += w;
          return w;
        });
        const pts = [{ t: 0, x: startX }];
        let cum = lead;
        for (let i = 0; i < onsets.length; i++) {
          const xo = startX + (cum / totalW) * inner;
          if (onsets[i].t <= 1e-6) pts[0].x = xo;
          else pts.push({ t: onsets[i].t, x: xo });
          cum += ws[i];
        }
        pts.push({ t: ts.barBeats, x: endX });
        bar.pts = pts;
        bar.innerL = startX;
        bar.innerR = endX;
        // assign x to pieces a n d system
        for (const staffKey of ['treble', 'bass']) {
          const st = bar[staffKey];
          for (const arr of st.pieces) {
            if (!arr) continue;
            for (const p of arr) {
              p.x = timeToX(bar, p.localStart);
              p.system = sysIdx;
              p.page = pageIdx;
            }
          }
        }
        // rests
        for (const staffKey of ['treble', 'bass']) {
          bar[staffKey].rests = buildRests(bar, staffKey, ts);
        }
      }
    });
  });

  return { ts, key, theme, header, pages, musicX0, pitch, contentTop, totalBars, colorNotes: Boolean(options.colorNotes) };
}

function buildRests(bar, staffKey, ts) {
  // Rests are derived from the union of all sounding intervals on this staff, so
  // overlapping voices never stack duplicate rests on the same beat.
  const st = bar[staffKey];
  const iv = [];
  for (const arr of st.pieces) {
    if (!arr) continue;
    for (const p of arr) iv.push([p.localStart, p.localEnd]);
  }
  iv.sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const [s, e] of iv) {
    if (merged.length && s <= merged[merged.length - 1][1] + 0.02) {
      merged[merged.length - 1][1] = Math.max(merged[merged.length - 1][1], e);
    } else {
      merged.push([s, e]);
    }
  }
  const rests = [];
  if (!merged.length) {
    rests.push({ x: bar.x + bar.w / 2, voice: 0, wholeBar: true, base: 'whole', dots: 0 });
    return rests;
  }
  const gaps = [];
  let cur = 0;
  for (const [s, e] of merged) {
    if (s > cur + 0.02) gaps.push([cur, s]);
    if (e > cur) cur = e;
  }
  if (cur < ts.barBeats - 0.02) gaps.push([cur, ts.barBeats]);
  for (const [gs, ge] of gaps) {
    if (gs < 0.02 && ge > ts.barBeats - 0.02) {
      rests.push({ x: bar.x + bar.w / 2, voice: 0, wholeBar: true, base: 'whole', dots: 0 });
      continue;
    }
    let t = gs;
    for (const part of decomposeDuration(ge - gs)) {
      rests.push({
        x: timeToX(bar, t),
        voice: 0,
        wholeBar: false,
        base: part.base,
        dots: part.dots,
        triplet: part.triplet,
      });
      t += part.dur;
    }
  }
  return rests;
}

// ---------------------------------------------------------------------------
// Drawing a system
// ---------------------------------------------------------------------------

function isBeamable(p) {
  return p.base === 'eighth' || p.base === '16th';
}

function drawSystem(prims, sysBars, top, key, ts, musicX0, showTime, isFinalSystem, colorNotes = false) {
  const tTop = top;
  const bTop = top + BASS_DY;
  const bBottom = bTop + STAFF_H;
  const systemX = MARGIN.left;
  const clefX = systemX + 9;
  const keyStart = systemX + 36;
  const timeCenterX = keyStart + key.count * 6.8 + 11;
  const rightEdge = PAGE_W - MARGIN.right;

  // staff lines
  for (let i = 0; i < 5; i++) {
    prims.push(line(systemX + 6, tTop + i * SPACE, rightEdge, tTop + i * SPACE, 0.8, INK, 'butt', 'staff-line'));
    prims.push(line(systemX + 6, bTop + i * SPACE, rightEdge, bTop + i * SPACE, 0.8, INK, 'butt', 'staff-line'));
  }
  // left system line
  prims.push(line(musicX0, tTop, musicX0, bBottom, 1.0, INK, 'butt', 'barline'));

  // clefs
  prims.push(pathPrim(translateSegs(TREBLE_SEGS, clefX, tTop + 24 - TREBLE_G4_Y), { fill: INK, cls: 'clef clef-treble' }));
  prims.push(pathPrim(translateSegs(BASS_SEGS, clefX + BASS_BODY_LEFT, bTop + 16), { fill: INK, cls: 'clef clef-bass' }));

  // key signature
  if (key.count > 0) {
    for (let i = 0; i < key.count; i++) {
      const cx = keyStart + 4 + i * 6.8;
      const k0 = prims.length;
      if (key.sharps) {
        drawSharp(prims, cx, tTop + TREBLE_SHARP_Y[i]);
        drawSharp(prims, cx, bTop + BASS_SHARP_Y[i]);
      } else {
        drawFlat(prims, cx, tTop + TREBLE_FLAT_Y[i]);
        drawFlat(prims, cx, bTop + BASS_FLAT_Y[i]);
      }
      tagFrom(prims, k0, 'key-sig');
    }
  }
  // time signature (first system only; space is reserved on every system)
  if (showTime) {
    prims.push(textPrim(timeCenterX, tTop + 14.2, String(ts.num), 15.5, INK, { weight: true, anchor: 'middle', cls: 'time-sig' }));
    prims.push(textPrim(timeCenterX, tTop + 31.6, String(ts.den), 15.5, INK, { weight: true, anchor: 'middle', cls: 'time-sig' }));
    prims.push(textPrim(timeCenterX, bTop + 14.2, String(ts.num), 15.5, INK, { weight: true, anchor: 'middle', cls: 'time-sig' }));
    prims.push(textPrim(timeCenterX, bTop + 31.6, String(ts.den), 15.5, INK, { weight: true, anchor: 'middle', cls: 'time-sig' }));
  }

  // brace
  const braceX = systemX + 3;
  const yT = tTop - 5;
  const yB = bBottom + 5;
  const yM = (yT + yB) / 2;
  prims.push(
    pathPrim(
      [
        ['M', braceX + 2, yT],
        ['C', braceX - 7, yT + 9, braceX - 7, yM - 12, braceX + 4, yM],
        ['C', braceX - 7, yM + 12, braceX - 7, yB - 9, braceX + 2, yB],
      ],
      { stroke: INK, sw: 2.2, cap: 'round', join: 'round', cls: 'brace' },
    ),
  );

  // barlines
  for (let bi = 0; bi < sysBars.length; bi++) {
    const bar = sysBars[bi];
    const lastBar = isFinalSystem && bi === sysBars.length - 1;
    if (lastBar) {
      prims.push(line(bar.right - 5.6, tTop, bar.right - 5.6, bBottom, 1.0, INK, 'butt', 'barline final-barline'));
      prims.push(rect(bar.right - 3.4, tTop, 3.4, bBottom - tTop, INK, 'barline final-barline'));
    } else {
      prims.push(line(bar.right, tTop, bar.right, bBottom, 1.0, INK, 'butt', 'barline'));
    }
  }

  // rests first, then notes
  for (const bar of sysBars) {
    for (const staffKey of ['treble', 'bass']) {
      const sTop = staffKey === 'treble' ? tTop : bTop;
      for (const r of bar[staffKey].rests) {
        const r0 = prims.length;
        drawRest(prims, r, sTop);
        tagFrom(prims, r0, 'rest');
      }
    }
  }
  for (const bar of sysBars) {
    drawStaffNotes(prims, bar, 'treble', tTop, ts, colorNotes);
    drawStaffNotes(prims, bar, 'bass', bTop, ts, colorNotes);
  }
  // ties (drawn last, on top)
  for (const bar of sysBars) {
    for (const staffKey of ['treble', 'bass']) {
      const st = bar[staffKey];
      for (const arr of st.pieces) {
        if (!arr) continue;
        for (const p of arr) {
          const q = p.tieNext;
          if (!q || q.system !== p.system) continue;
          drawTies(prims, p, q, colorNotes);
        }
      }
    }
  }
}

function noteYForStaff(step, staffTop, staffKey) {
  if (staffKey === 'treble') return staffTop + (10 - step) * 4;
  return staffTop + (-2 - step) * 4;
}

function drawTies(prims, p, q, colorNotes = false) {
  const dx = q.x - p.x;
  if (dx < 8) return;
  const below = p._stemDir === 'up';
  for (let i = 0; i < p.notes.length; i++) {
    const n1 = p.notes[i];
    const n2 = q.notes[i];
    if (!n2 || n1.pitch !== n2.pitch) continue;
    const y = n1.y;
    const s = below ? 1 : -1;
    const y1 = y + s * 3.2;
    const y2 = y + s * 3.2;
    const ctl = y + s * 10.5;
    const x1 = p.x + n1.dx + 5.0;
    const x2 = q.x + n2.dx - 5.0;
    if (x2 - x1 < 8) continue;
    const color = colorNotes ? noteColorForMidi(n1.midi) : INK;
    prims.push(
      pathPrim(
        [
          ['M', x1, y1],
          ['C', x1 + (x2 - x1) * 0.28, ctl, x1 + (x2 - x1) * 0.72, ctl, x2, y2],
        ],
        { stroke: color, sw: 1.3, cap: 'round', cls: 'tie' },
      ),
    );
  }
}

function drawStaffNotes(prims, bar, staffKey, top, ts, colorNotes = false) {
  const st = bar[staffKey];
  const midY = top + 16;
  const pieces = [];
  for (const arr of st.pieces) {
    if (!arr) continue;
    for (const p of arr) pieces.push(p);
  }
  if (!pieces.length) return;

  // y coordinates + extents
  for (const p of pieces) {
    p._ys = p.notes.map((n) => noteYForStaff(n.step, top, staffKey));
    for (let i = 0; i < p.notes.length; i++) p.notes[i].y = p._ys[i];
    p._minY = Math.min(...p._ys);
    p._maxY = Math.max(...p._ys);
    p._avgY = p._ys.reduce((a, b) => a + b, 0) / p._ys.length;
    p._group = null;
    const chordMidi = p.notes.reduce((sum, n) => sum + (Number(n.midi) || 60), 0) / Math.max(1, p.notes.length);
    p._color = colorNotes ? noteColorForMidi(chordMidi) : INK;
    for (const n of p.notes) {
      n.dx = 0;
      n._accLevel = 0;
      n._color = colorNotes ? noteColorForMidi(n.midi) : INK;
    }
  }

  // beams: group consecutive beamable pieces within a beat group
  const groups = [];
  for (let v = 0; v < st.pieces.length; v++) {
    const arr = st.pieces[v];
    if (!arr || !arr.length) continue;
    const ps = [...arr].sort((a, b) => a.localStart - b.localStart);
    let i = 0;
    while (i < ps.length) {
      const p = ps[i];
      if (!isBeamable(p)) {
        i++;
        continue;
      }
      const bg = Math.floor((p.localStart + 0.01) / ts.beatGroup);
      const g = [p];
      let j = i + 1;
      let prev = p;
      while (j < ps.length) {
        const q = ps[j];
        if (!isBeamable(q)) break;
        if (Math.abs(q.localStart - prev.localEnd) > 0.03) break;
        if (Math.floor((q.localStart + 0.01) / ts.beatGroup) !== bg) break;
        g.push(q);
        prev = q;
        j++;
      }
      if (g.length >= 2) {
        for (const x of g) x._group = g;
        groups.push(g);
        i = j;
      } else {
        i++;
      }
    }
  }

  // stem directions
  for (const p of pieces) {
    if (p._group) {
      const ys = [];
      for (const g of p._group) for (const yy of g._ys) ys.push(yy);
      const avg = ys.reduce((a, b) => a + b, 0) / ys.length;
      p._stemDir = avg > midY ? 'up' : 'down';
    } else {
      p._stemDir = p._avgY > midY ? 'up' : 'down';
    }
  }

  // second intervals: offset one notehead
  for (const p of pieces) {
    const sorted = [...p.notes].sort((a, b) => a.y - b.y);
    for (let k = 0; k < sorted.length - 1; k++) {
      if (sorted[k + 1].y - sorted[k].y < 5.6) {
        if (p._stemDir === 'up') sorted[k + 1].dx = -3.9;
        else sorted[k].dx = 3.9;
      }
    }
  }

  // accidentals (per-chord level stacking)
  for (const p of pieces) {
    const accNotes = p.notes.filter((n) => n.acc).sort((a, b) => a.y - b.y);
    const used = [];
    for (const n of accNotes) {
      let level = 0;
      while (used[level] !== undefined && Math.abs(used[level] - n.y) < 6) level++;
      used[level] = n.y;
      n._accLevel = level;
    }
  }

  // draw: ledger lines, accidentals, noteheads, dots
  for (const p of pieces) {
    for (const n of p.notes) {
      const nx = p.x + n.dx;
      // ledger lines
      if (n.y < top - 0.1) {
        for (let ly = top - 8; ly >= n.y - 0.1; ly -= 8) prims.push(line(nx - 6.6, ly, nx + 6.6, ly, 1.0, INK, 'butt', 'ledger'));
      } else if (n.y > top + STAFF_H + 0.1) {
        for (let ly = top + STAFF_H + 8; ly <= n.y + 0.1; ly += 8) prims.push(line(nx - 6.6, ly, nx + 6.6, ly, 1.0, INK, 'butt', 'ledger'));
      }
      if (n.acc) {
        const a0 = prims.length;
        drawAccidental(prims, n.acc, nx - 10.6 - n._accLevel * 6.2, n.y, n._color);
        tagFrom(prims, a0, 'accidental');
      }
      drawNotehead(prims, nx, n.y, p.base, n._color);
      if (p.dots) {
        const k = Math.round((n.y - top) / 4);
        const onLine = Math.abs((n.y - top) / 4 - k) < 0.01 && k % 2 === 0;
        const dotY = onLine ? n.y - 4 : n.y;
        prims.push(pathPrim(circleSegs(nx + 8.7, dotY, 1.7), { fill: n._color, cls: 'note-dot' }));
      }
    }
  }

  // beams + stems + flags
  for (const g of groups) {
    const dir = g[0]._stemDir;
    const up = dir === 'up';
    let beamY;
    if (up) {
      let minY = Infinity;
      for (const p of g) minY = Math.min(minY, p._minY);
      beamY = minY - 28;
    } else {
      let maxY = -Infinity;
      for (const p of g) maxY = Math.max(maxY, p._maxY);
      beamY = maxY + 28;
    }
    const beamColor = g[0]._color ?? INK;
    const sx = (p) => p.x + (up ? 3.6 : -3.6);
    for (const p of g) {
      const x = sx(p);
      const color = p._color ?? INK;
      if (up) prims.push(line(x, p._maxY, x, beamY, 1.2, color, 'butt', 'stem'));
      else prims.push(line(x, p._minY, x, beamY, 1.2, color, 'butt', 'stem'));
    }
    const xFirst = sx(g[0]);
    const xLast = sx(g[g.length - 1]);
    const x0 = Math.min(xFirst, xLast);
    const bw = Math.max(4, Math.abs(xLast - xFirst));
    // primary beam
    if (up) prims.push(rect(x0, beamY, bw, 4.4, beamColor, 'beam'));
    else prims.push(rect(x0, beamY - 4.4, bw, 4.4, beamColor, 'beam'));
    // secondary beams for 16ths
    const secY = up ? beamY + 6.6 : beamY - 11.0;
    let k = 0;
    while (k < g.length) {
      if (g[k].base !== '16th') {
        k++;
        continue;
      }
      let runEnd = k;
      while (runEnd + 1 < g.length && g[runEnd + 1].base === '16th') runEnd++;
      if (runEnd > k) {
        const a = sx(g[k]);
        const b = sx(g[runEnd]);
        prims.push(rect(Math.min(a, b), secY, Math.max(4, Math.abs(b - a)), 4.4, beamColor, 'beam'));
      } else {
        const a = sx(g[k]);
        const b = a + (k < g.length - 1 ? 8 : -8);
        prims.push(rect(Math.min(a, b), secY, 8, 4.4, beamColor, 'beam'));
      }
      k = runEnd + 1;
    }
    // triplet marker on beam
    if (g.some((p) => p.triplet)) {
      const tx = (xFirst + xLast) / 2;
      const ty = up ? beamY - 5.5 : beamY + 12.5;
      prims.push(textPrim(tx, ty, '3', 9, INK, { italic: true, anchor: 'middle', cls: 'triplet' }));
    }
  }

  for (const p of pieces) {
    if (p._group) continue;
    const up = p._stemDir === 'up';
    const sx = p.x + (up ? 3.6 : -3.6);
    const color = p._color ?? INK;
    const hasStem = p.base !== 'whole';
    if (!hasStem) continue;
    let tipY;
    if (up) {
      tipY = p._minY - 28;
      prims.push(line(sx, p._maxY, sx, tipY, 1.2, color, 'butt', 'stem'));
    } else {
      tipY = p._maxY + 28;
      prims.push(line(sx, p._minY, sx, tipY, 1.2, color, 'butt', 'stem'));
    }
    if (p.base === 'eighth' || p.base === '16th') {
      // Flag hangs from the stem tip and curls back toward the notehead.
      const s = up ? 1 : -1;
      const flag = (off) => {
        const ty = tipY + off * s;
        prims.push(
          pathPrim(
            [
              ['M', sx, ty],
              ['C', sx + s * 7.2, ty + s * 3.5, sx + s * 8.6, ty + s * 9.5, sx + s * 2.6, ty + s * 15.5],
            ],
            { stroke: color, sw: 2.2, cap: 'round', cls: 'flag' },
          ),
        );
      };
      flag(0);
      if (p.base === '16th') flag(6.4);
    }
    if (p.triplet) {
      const ty = up ? tipY - 5.5 : p._minY - 12;
      prims.push(textPrim(p.x, ty, '3', 9, INK, { italic: true, anchor: 'middle', cls: 'triplet' }));
    }
  }
}

// ---------------------------------------------------------------------------
// Page rendering -> display lists
// ---------------------------------------------------------------------------

function buildPagePrimitives(layout, pageIdx, totalPages) {
  const { ts, key, theme, header, pages, musicX0, pitch, contentTop } = layout;
  const colorNotes = Boolean(layout.colorNotes);
  const prims = [];
  // header: title only (no prompt, no AI description, no metadata subtitle, no
  // register colours in the staff itself).
  prims.push(rect(PAGE_W / 2 - 13, MARGIN.top - 7, 26, 2.6, theme));
  prims.push(textPrim(PAGE_W / 2, header.titleBase, header.titleText, header.titleSize, theme, { weight: true, anchor: 'middle', cls: 'title' }));

  // systems
  const sysList = pages[pageIdx] || [];
  sysList.forEach((sysBars, sysIdx) => {
    const top = contentTop + 8 + sysIdx * pitch;
    const showTime = pageIdx === 0 && sysIdx === 0;
    const isFinal = pageIdx === totalPages - 1 && sysIdx === sysList.length - 1;
    if (showTime) {
      // Standard tempo marking: drawn quarter note + "= 72" above the first bar.
      const tx = musicX0 + 3;
      const ty = top - 8;
      const iconCx = tx + 4.2;
      const iconCy = ty - 3.4;
      prims.push(pathPrim(ellipseSegs(iconCx, iconCy, 3.0, 2.2, -20), { fill: INK }));
      prims.push(line(iconCx + 2.8, iconCy - 0.6, iconCx + 2.8, iconCy - 10.5, 1.2, INK));
      prims.push(textPrim(tx + 11, ty, `= ${header.tempo}`, 10, INK, { anchor: 'start', cls: 'tempo' }));
    }
    drawSystem(prims, sysBars, top, key, ts, musicX0, showTime, isFinal, colorNotes);
  });

  // footer
  const footer = `${BRAND} · 第 ${pageIdx + 1} / ${totalPages} 页`;
  prims.push(line(MARGIN.left, PAGE_H - 38, PAGE_W - MARGIN.right, PAGE_H - 38, 0.6, '#d8dde6'));
  prims.push(textPrim(PAGE_W / 2, PAGE_H - 24, footer, 8.5, MUTED, { anchor: 'middle', cls: 'footer' }));
  return prims;
}

// ---------------------------------------------------------------------------
// SVG renderer
// ---------------------------------------------------------------------------

function svgPrim(p, ox, oy) {
  const cls = p.cls ? ` class="${p.cls}"` : '';
  if (p.t === 'line') {
    return `<line${cls} x1="${r2(p.x1)}" y1="${r2(p.y1 + oy)}" x2="${r2(p.x2)}" y2="${r2(p.y2 + oy)}" stroke="${p.c}" stroke-width="${r2(p.w)}"${p.cap && p.cap !== 'butt' ? ` stroke-linecap="${p.cap}"` : ''}/>`;
  }
  if (p.t === 'rect') {
    return `<rect${cls} x="${r2(p.x)}" y="${r2(p.y + oy)}" width="${r2(p.w)}" height="${r2(p.h)}" fill="${p.fill}"/>`;
  }
  if (p.t === 'path') {
    const d = segsToD(p.segs.map((s) => (s[0] === 'Z' ? s : s.map((v, i) => (i === 0 || i % 2 === 1 ? v : r2(v + oy))))));
    let attrs = `d="${d}" fill="${p.fill || 'none'}"`;
    if (p.stroke) attrs += ` stroke="${p.stroke}" stroke-width="${r2(p.sw || 1)}" stroke-linecap="${p.cap || 'round'}" stroke-linejoin="${p.join || 'round'}"`;
    if (p.fillRule === 'evenodd') attrs += ' fill-rule="evenodd"';
    return `<path${cls} ${attrs}/>`;
  }
  if (p.t === 'text') {
    const anchor = p.anchor || 'start';
    let attrs = `x="${r2(p.x)}" y="${r2(p.y + oy)}" font-family="${SVG_FONT}" font-size="${r2(p.size)}" fill="${p.color}"`;
    if (p.weight) attrs += ' font-weight="700"';
    if (p.italic) attrs += ' font-style="italic"';
    if (anchor !== 'start') attrs += ` text-anchor="${anchor}"`;
    return `<text${cls} ${attrs}>${escXml(p.text)}</text>`;
  }
  return '';
}

function renderSvg(pageLists, svgPages, title) {
  const height = PAGE_H * svgPages;
  const parts = [];
  parts.push(`<?xml version="1.0" encoding="UTF-8"?>`);
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${r2(PAGE_W)}" height="${r2(height)}" viewBox="0 0 ${r2(PAGE_W)} ${r2(height)}" role="img" aria-label="${escXml(title)}">`,
  );
  parts.push(`<title>${escXml(title)} — ${BRAND}</title>`);
  parts.push(`<rect x="0" y="0" width="${r2(PAGE_W)}" height="${r2(height)}" fill="#ffffff"/>`);
  for (let i = 0; i < svgPages; i++) {
    const oy = i * PAGE_H;
    parts.push(`<g class="page" data-page="${i + 1}" transform="translate(0 ${r2(oy)})">`);
    for (const p of pageLists[i] || []) parts.push(svgPrim(p, 0, 0));
    parts.push('</g>');
    if (i < svgPages - 1) {
      parts.push(`<line x1="0" y1="${r2((i + 1) * PAGE_H)}" x2="${r2(PAGE_W)}" y2="${r2((i + 1) * PAGE_H)}" stroke="#e2e8f0" stroke-width="1"/>`);
    }
  }
  parts.push('</svg>');
  return parts.join('\n');
}

// ---------------------------------------------------------------------------
// PDF writer
// ---------------------------------------------------------------------------

function pdfNum(n) {
  return (Math.round(n * 1000) / 1000).toString();
}

function pdfColor(hex) {
  const [r, g, b] = hexToRgb(hex);
  return `${pdfNum(r)} ${pdfNum(g)} ${pdfNum(b)}`;
}

function pdfLiteral(str) {
  let out = '';
  for (const ch of String(str)) {
    const cp = ch.codePointAt(0);
    if (ch === '\\') out += '\\\\';
    else if (ch === '(') out += '\\(';
    else if (ch === ')') out += '\\)';
    else if (cp >= 0x20 && cp <= 0x7e) out += ch;
    else if (cp >= 0xa0 && cp <= 0xff) out += '\\' + cp.toString(8).padStart(3, '0');
    else out += '?';
  }
  return out;
}

function buildPdf(pageLists, font) {
  const usedGids = new Set();
  const gidToUnicode = new Map();
  const FONT_RES = 'F1';

  function encodeText(text, size, x, y, color, opts) {
    const anchor = opts.anchor || 'start';
    const w = measureText(text, size, font);
    let x0 = x;
    if (anchor === 'middle') x0 = x - w / 2;
    else if (anchor === 'end') x0 = x - w;
    const yPdf = PAGE_H - y;
    let s = 'BT\n';
    s += `${pdfColor(color)} rg\n`;
    if (opts.weight) {
      s += `${pdfColor(color)} RG\n${pdfNum(Math.max(0.22, size * 0.016))} w\n2 Tr\n`;
    } else {
      s += '0 Tr\n';
    }
    s += `/${FONT_RES} ${pdfNum(size)} Tf\n`;
    if (opts.italic) s += `1 0 0.2 1 ${pdfNum(x0)} ${pdfNum(yPdf)} Tm\n`;
    else s += `1 0 0 1 ${pdfNum(x0)} ${pdfNum(yPdf)} Tm\n`;
    if (font) {
      let hex = '';
      for (const ch of text) {
        const cp = ch.codePointAt(0);
        let gid = font.glyphFor(cp);
        if (!gid) {
          gid = font.glyphFor(63) || 0;
          if (gid && !gidToUnicode.has(gid)) gidToUnicode.set(gid, 63);
        } else if (!gidToUnicode.has(gid)) {
          gidToUnicode.set(gid, cp);
        }
        usedGids.add(gid);
        hex += gid.toString(16).padStart(4, '0');
      }
      s += `<${hex}> Tj\n`;
    } else {
      s += `(${pdfLiteral(text)}) Tj\n`;
    }
    s += 'ET\n';
    return s;
  }

  function emitPrim(p) {
    let s = '';
    if (p.t === 'line') {
      s += `${pdfColor(p.c)} RG\n${pdfNum(p.w)} w\n${p.cap === 'round' ? '1 J' : '0 J'}\n`;
      s += `${pdfNum(p.x1)} ${pdfNum(PAGE_H - p.y1)} m ${pdfNum(p.x2)} ${pdfNum(PAGE_H - p.y2)} l S\n`;
      return s;
    }
    if (p.t === 'rect') {
      s += `${pdfColor(p.fill)} rg\n${pdfNum(p.x)} ${pdfNum(PAGE_H - p.y - p.h)} ${pdfNum(p.w)} ${pdfNum(p.h)} re f\n`;
      return s;
    }
    if (p.t === 'text') {
      return encodeText(p.text, p.size, p.x, p.y, p.color, p);
    }
    if (p.t === 'path') {
      for (const seg of p.segs) {
        if (seg[0] === 'M') s += `${pdfNum(seg[1])} ${pdfNum(PAGE_H - seg[2])} m\n`;
        else if (seg[0] === 'L') s += `${pdfNum(seg[1])} ${pdfNum(PAGE_H - seg[2])} l\n`;
        else if (seg[0] === 'C') {
          s += `${pdfNum(seg[1])} ${pdfNum(PAGE_H - seg[2])} ${pdfNum(seg[3])} ${pdfNum(PAGE_H - seg[4])} ${pdfNum(seg[5])} ${pdfNum(PAGE_H - seg[6])} c\n`;
        } else if (seg[0] === 'Z') s += 'h\n';
      }
      const hasFill = !!p.fill && p.fill !== 'none';
      const hasStroke = !!p.stroke;
      if (hasFill) s += `${pdfColor(p.fill)} rg\n`;
      if (hasStroke) {
        s += `${pdfColor(p.stroke)} RG\n${pdfNum(p.sw || 1)} w\n${p.cap === 'butt' ? '0 J' : '1 J'}\n${p.join === 'miter' ? '0 j' : '1 j'}\n`;
      }
      if (p.fillRule === 'evenodd') s += hasFill && hasStroke ? 'B*\n' : hasFill ? 'f*\n' : 'S\n';
      else s += hasFill && hasStroke ? 'B\n' : hasFill ? 'f\n' : 'S\n';
      return s;
    }
    return s;
  }

  const contentStreams = [];
  for (const prims of pageLists) {
    let s = '';
    for (const p of prims) s += emitPrim(p);
    contentStreams.push(Buffer.from(s, 'latin1'));
  }

  // object numbering
  const objBodies = new Map();
  let nextId = 1;
  const catalogId = nextId++;
  const pagesId = nextId++;
  let fontId = 0;
  let cidFontId = 0;
  let descId = 0;
  let fileId = 0;
  let toUniId = 0;
  if (font) {
    fontId = nextId++;
    cidFontId = nextId++;
    descId = nextId++;
    fileId = nextId++;
    toUniId = nextId++;
  } else {
    fontId = nextId++;
  }
  const pageIds = [];
  const contentIds = [];
  for (let i = 0; i < pageLists.length; i++) {
    pageIds.push(nextId++);
    contentIds.push(nextId++);
  }
  const infoId = nextId++;
  const totalObjs = nextId - 1;

  // Font objects
  if (font) {
    const upm = font.unitsPerEm;
    const to1000 = (v) => Math.round((v * 1000) / upm);
    const bbox = font.bbox.map(to1000);
    const asc = to1000(font.ascent);
    const desc = to1000(font.descent);
    // /W widths for used glyphs
    const gids = [...usedGids].sort((a, b) => a - b);
    let wArr = '';
    for (const g of gids) wArr += `${g} [${to1000(font.advance(g))}] `;
    // ToUnicode
    let toUni = '/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n';
    toUni += '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n';
    toUni += '/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n';
    toUni += '1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n';
    const entries = [...gidToUnicode.entries()].sort((a, b) => a[0] - b[0]);
    for (let i = 0; i < entries.length; i += 100) {
      const chunk = entries.slice(i, i + 100);
      toUni += `${chunk.length} beginbfchar\n`;
      for (const [g, cp] of chunk) {
        let u;
        if (cp > 0xffff) {
          const c = cp - 0x10000;
          u = (0xd800 + (c >> 10)).toString(16).padStart(4, '0') + (0xdc00 + (c & 0x3ff)).toString(16).padStart(4, '0');
        } else {
          u = cp.toString(16).padStart(4, '0');
        }
        toUni += `<${g.toString(16).padStart(4, '0')}> <${u}>\n`;
      }
      toUni += 'endbfchar\n';
    }
    toUni += 'endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend\n';
    const toUniBuf = deflateSync(Buffer.from(toUni, 'latin1'));
    const fontFileBuf = font.compressed;

    objBodies.set(fontId, Buffer.from(`<< /Type /Font /Subtype /Type0 /BaseFont /${font.name} /Encoding /Identity-H /DescendantFonts [${cidFontId} 0 R] /ToUnicode ${toUniId} 0 R >>`, 'latin1'));
    objBodies.set(
      cidFontId,
      Buffer.from(
        `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${font.name} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${descId} 0 R /DW 1000 /W [${wArr}] /CIDToGIDMap /Identity >>`,
        'latin1',
      ),
    );
    objBodies.set(
      descId,
      Buffer.from(
        `<< /Type /FontDescriptor /FontName /${font.name} /Flags 4 /FontBBox [${bbox.join(' ')}] /ItalicAngle 0 /Ascent ${asc} /Descent ${desc} /CapHeight ${Math.round(asc * 0.72)} /StemV 80 /FontFile2 ${fileId} 0 R >>`,
        'latin1',
      ),
    );
    objBodies.set(fileId, streamObj(fontFileBuf, ` /Length1 ${font.bytes.length}`));
    objBodies.set(toUniId, streamObj(toUniBuf));
  } else {
    objBodies.set(fontId, Buffer.from('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>', 'latin1'));
  }

  // Page objects
  for (let i = 0; i < pageLists.length; i++) {
    const contentBuf = deflateSync(contentStreams[i]);
    objBodies.set(contentIds[i], streamObj(contentBuf));
    objBodies.set(
      pageIds[i],
      Buffer.from(
        `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${pdfNum(PAGE_W)} ${pdfNum(PAGE_H)}] /Resources << /Font << /${FONT_RES} ${fontId} 0 R >> /ProcSet [/PDF /Text] >> /Contents ${contentIds[i]} 0 R >>`,
        'latin1',
      ),
    );
  }
  const kids = pageIds.map((id) => `${id} 0 R`).join(' ');
  objBodies.set(pagesId, Buffer.from(`<< /Type /Pages /Kids [${kids}] /Count ${pageLists.length} >>`, 'latin1'));
  objBodies.set(catalogId, Buffer.from(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`, 'latin1'));
  // Document metadata: brand only. No timestamps / random IDs (deterministic output).
  objBodies.set(infoId, Buffer.from('<< /Producer (KeyloAI) /Creator (KeyloAI) /Author (mybough) /Subject (KeyloAI) >>', 'latin1'));

  // assemble
  const chunks = [];
  let offset = 0;
  const push = (buf) => {
    chunks.push(buf);
    offset += buf.length;
  };
  push(Buffer.from('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n', 'latin1'));
  const offsets = new Array(totalObjs + 1).fill(0);
  for (let id = 1; id <= totalObjs; id++) {
    const body = objBodies.get(id);
    if (!body) throw new Error(`engrave: missing PDF object ${id}`);
    offsets[id] = offset;
    push(Buffer.from(`${id} 0 obj\n`, 'latin1'));
    push(body);
    push(Buffer.from('\nendobj\n', 'latin1'));
  }
  const xrefPos = offset;
  let xref = `xref\n0 ${totalObjs + 1}\n0000000000 65535 f \n`;
  for (let id = 1; id <= totalObjs; id++) xref += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
  xref += `trailer\n<< /Size ${totalObjs + 1} /Root ${catalogId} 0 R /Info ${infoId} 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  push(Buffer.from(xref, 'latin1'));
  return Buffer.concat(chunks);
}

function streamObj(data, extra = '') {
  return Buffer.concat([
    Buffer.from(`<< /Length ${data.length}${extra} /Filter /FlateDecode >>\nstream\n`, 'latin1'),
    data,
    Buffer.from('\nendstream', 'latin1'),
  ]);
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Engrave a normalized score as a piano grand staff.
 * @param {object} score normalized notation ({title, description, tempo, timeSignature, key, totalBeats, endBeat, actualSec, noteCount, notes})
 * @param {object} meta {title, description, styleName, createdAt, durationSec}
 * @param {object} options { previewMaxPages=2, splitMidi=60, themeColor, fontPath, noFont }
 * @returns {Promise<{previewSvg:string, pdf:Uint8Array, pages:number, svgPages:number}>}
 */
export async function engraveStaff(score, meta = {}, options = {}) {
  const safeScore = score && typeof score === 'object' ? score : {};
  const safeMeta = meta && typeof meta === 'object' ? meta : {};
  const opts = options && typeof options === 'object' ? options : {};
  const font = resolveFont(opts);
  const layout = layoutScore(safeScore, safeMeta, opts, font);
  layout._font = font;
  const totalPages = layout.pages.length;
  const pageLists = [];
  for (let i = 0; i < totalPages; i++) pageLists.push(buildPagePrimitives(layout, i, totalPages));
  const maxPreview = Number.isFinite(Number(opts.previewMaxPages)) ? Math.max(1, Math.floor(Number(opts.previewMaxPages))) : 2;
  const svgPages = Math.min(totalPages, maxPreview);
  const previewSvg = renderSvg(pageLists, svgPages, layout.header.titleText);
  const pdfBuf = buildPdf(pageLists, font);
  const pdf = new Uint8Array(pdfBuf.buffer, pdfBuf.byteOffset, pdfBuf.byteLength);
  return { previewSvg, pdf, pages: totalPages, svgPages, timeline: buildTimeline(layout) };
}

/**
 * Bar-level playback map for the browser playhead: one entry per engraved bar
 * with its absolute beat range and A4 coordinates (page/system/x/width/top).
 */
function buildTimeline(layout) {
  const entries = [];
  (layout.pages || []).forEach((sysList, pageIdx) => {
    (sysList || []).forEach((sysBars, sysIdx) => {
      const top = layout.contentTop + 8 + sysIdx * layout.pitch;
      for (const bar of sysBars) {
        entries.push({
          page: pageIdx,
          system: sysIdx,
          beatStart: bar.start,
          beatEnd: bar.end,
          x: Math.round(bar.x * 100) / 100,
          w: Math.round(bar.w * 100) / 100,
          y: Math.round(top * 100) / 100,
          h: BASS_DY + STAFF_H,
        });
      }
    });
  });
  return entries;
}

export default engraveStaff;


