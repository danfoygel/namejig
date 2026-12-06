// Measure each font's ink coverage on a sample string and write src/data/coverage.json:
//   { coverage: { id: number }, nonText: { id: reason } }
// coverage = ink area / area of the ink's bounding box, measured at the font's heaviest
// weight (the one the font picker selects), natural spacing (no tracking, no welding).
// nonText lists fonts that don't draw usable letters; the font picker hides them.
// Run: node scripts/measure-coverage.mjs [sample text]
// Downloaded TTFs are cached in $FONT_CACHE (default: node_modules/.cache/fonts).
import { createServer } from 'vite';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const SAMPLE = process.argv[2] ?? 'KevinMeganMaddyTheo';
const CONCURRENCY = 16;
const root = new URL('..', import.meta.url).pathname;
const cacheDir = process.env.FONT_CACHE ?? join(root, 'node_modules/.cache/fonts');
mkdirSync(cacheDir, { recursive: true });

const server = await createServer({ root, server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
const { fontUrl, fontFromBuffer, layoutText } = await server.ssrLoadModule('/src/geom/text.ts');
const { shapesArea, shapesBBox } = await server.ssrLoadModule('/src/geom/clip.ts');
// Fonts whose glyphs aren't letters (or whose letters are holes in solid blocks).
// Found by checking glyph topology (every letter the same shape, rectangular outlines)
// across the catalog and confirming by eye.
const NON_TEXT = [
  [/^flow-(block|rounded|circular)$/, 'placeholder bars'],
  [/^redacted(-script)?$/, 'placeholder scribbles'],
  [/^libre-barcode-/, 'barcode'],
  [/^material-(icons|symbols)/, 'icons'],
  [/^libertinus-keyboard$/, 'keyboard keycaps'],
  [/^(linefont|wavefont)$/, 'graph / waveform glyphs'],
  [/^(honk|zilla-slab-highlight|monofett)$/, 'letters cut out of solid blocks'],
];

const fonts = JSON.parse(readFileSync(join(root, 'src/data/fonts.json'), 'utf8'));

async function fetchFont(id, weight) {
  const file = join(cacheDir, `${id}-${weight}.ttf`);
  if (existsSync(file)) return readFileSync(file);
  const url = fontUrl(id, weight, 'latin');
  for (let attempt = 0; ; attempt++) {
    const r = await fetch(url);
    if (r.ok) {
      const buf = Buffer.from(await r.arrayBuffer());
      writeFileSync(file, buf);
      return buf;
    }
    if (r.status === 404 || attempt >= 3) throw new Error(`HTTP ${r.status}`);
    await new Promise((res) => setTimeout(res, 1000 * (attempt + 1)));
  }
}

function measure(buf) {
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const primary = fontFromBuffer(ab);
  const lay = layoutText({ ref: { id: '', weight: 0 }, primary }, SAMPLE, 100, 0);
  if (lay.missing.length) throw new Error(`missing glyphs: ${lay.missing.join('')}`);
  const b = shapesBBox(lay.shapes);
  const box = (b.maxX - b.minX) * (b.maxY - b.minY);
  if (!(box > 0)) throw new Error('empty layout');
  return shapesArea(lay.shapes) / box;
}

const out = {};
const nonText = {};
const failed = [];
let next = 0,
  done = 0;
async function worker() {
  while (next < fonts.length) {
    const f = fonts[next++];
    const w = Math.max(...f.weights);
    const rule = NON_TEXT.find(([re]) => re.test(f.id));
    if (rule || f.category === 'icons') {
      nonText[f.id] = rule ? rule[1] : 'icons';
      done++;
      continue;
    }
    try {
      out[f.id] = Math.round(measure(await fetchFont(f.id, w)) * 10000) / 10000;
    } catch (e) {
      if (e.message.startsWith('missing glyphs')) nonText[f.id] = e.message;
      else failed.push(`${f.id}@${w}: ${e.message}`);
    }
    if (++done % 100 === 0) console.log(`${done}/${fonts.length}`);
  }
}
await Promise.all(Array.from({ length: CONCURRENCY }, worker));
await server.close();

const coverage = Object.fromEntries(Object.entries(out).sort((a, b) => b[1] - a[1]));
const sortedNonText = Object.fromEntries(Object.entries(nonText).sort());
writeFileSync(join(root, 'src/data/coverage.json'), JSON.stringify({ coverage, nonText: sortedNonText }) + '\n');
console.log(`measured ${Object.keys(out).length}/${fonts.length} fonts on "${SAMPLE}"; ${Object.keys(nonText).length} non-text`);
if (failed.length) console.log(`failed ${failed.length}:\n  ${failed.join('\n  ')}`);
