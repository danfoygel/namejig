// Generates src/data/knobs.json. Run: npm run knob-library
import { it } from 'vitest';
import { writeFileSync, appendFileSync } from 'node:fs';
import { generateLibrary } from '../src/geom/piecing/library';

it.skipIf(!process.env.NJ_GEN_LIBRARY)('generate knob library', () => {
  const target = Number(process.env.NJ_LIB_N ?? 400);
  const tau = Number(process.env.NJ_LIB_TAU ?? 1.0);
  const log = (s: string) => appendFileSync('knob-library.log', s + '\n');
  const lib = generateLibrary(target, tau, 20261205, target * 60, log);
  writeFileSync(new URL('../src/data/knobs.json', import.meta.url), JSON.stringify(lib));
  log(`done: ${lib.count} knobs, ${lib.pairs} pairs (${lib.byInvariant} invariant, ${lib.byBnb} bnb)`);
}, 3_600_000);
