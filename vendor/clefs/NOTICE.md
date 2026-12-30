# Clef sources

The treble and bass clef outlines embedded in `lib/engrave.js` are derived from
public-domain SVG files on Wikimedia Commons:

- `GClef.svg` — https://commons.wikimedia.org/wiki/File:GClef.svg
- `Bass_clef.svg` — https://commons.wikimedia.org/wiki/File:Bass_clef.svg

Both are marked public domain on Wikimedia Commons. The files here are kept for
provenance and calibration only; they are **not** loaded at runtime.

- `GClef.svg`, `FClef.svg` — original downloads (bass file downloaded as `Bass_clef.svg`).
- `gclef.path.txt`, `fclef.path.txt` — normalised path data (1 unit = 1 pt, clef scaled
  to staff geometry) that is inlined into `lib/engrave.js` as `TREBLE_CLEF_D` / `BASS_CLEF_D`.
- `normalize.mjs` — the one-off converter that produced the normalised paths (kept for
  reproducibility; not used at runtime).

No music font (Bravura/SMuFL) is required: noteheads, rests, accidentals, flags, beams,
ties and the grand-staff brace are drawn from geometry in `lib/engrave.js`.
