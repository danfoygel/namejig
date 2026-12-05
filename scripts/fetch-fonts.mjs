// Snapshot the Fontsource catalog of Google Fonts into src/data/fonts.json.
// Run: node scripts/fetch-fonts.mjs
import { writeFileSync } from 'node:fs';

const res = await fetch('https://api.fontsource.org/v1/fonts?type=google');
if (!res.ok) throw new Error(`fontsource ${res.status}`);
const all = await res.json();
const fonts = all
  .filter((f) => f.subsets.includes('latin') && f.styles.includes('normal'))
  .map((f) => ({
    id: f.id,
    family: f.family,
    category: f.category,
    weights: f.weights,
    ext: f.subsets.includes('latin-ext') ? 1 : 0,
  }))
  .sort((a, b) => a.family.localeCompare(b.family));
writeFileSync(new URL('../src/data/fonts.json', import.meta.url), JSON.stringify(fonts));
console.log(`wrote ${fonts.length} fonts`);
