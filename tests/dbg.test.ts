import { it } from 'vitest';
import { writeFileSync, mkdirSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { defaultProject } from '../src/model';
import { getFont, silhouetteFor } from '../src/pipeline';
import { makePieces } from '../src/geom/piecing';
import { debugSvg } from './debug';

const OUT = process.env.NAMEJIG_OUT;
it.skipIf(!OUT)('debug render', async () => {
  const p = defaultProject();
  if (process.env.NJ_NAMES) p.names = process.env.NJ_NAMES.split(',').map((t) => ({ text: t, pieceSize: 23 }));
  if (process.env.NJ_ALG) p.piecing.algorithm = process.env.NJ_ALG as never;
  const font = await getFont(p);
  const sil = silhouetteFor(font, p);
  const pr = makePieces(sil, p);
  mkdirSync(OUT!, { recursive: true });
  writeFileSync(`${OUT}/debug.json`, JSON.stringify({ pieces: pr.pieces.length, joints: pr.joints.length, proof: pr.proof, lock: pr.lock, errors: pr.errors }));
  const failed = pr.joints.filter((j) => !pr.knobs[j.id]).map((j) => j.pts);

  const svg = debugSvg(sil.W, sil.H, [
    { shapes: sil.shapes, fill: '#eee', stroke: '#999' },
    { shapes: pr.pieces, fill: '#cde', stroke: '#036', width: 0.25 },
    { lines: pr.joints.map((j) => j.pts), stroke: '#0a0', width: 0.15 },
    { lines: failed, stroke: '#f00', width: 1.2 },
    { shapes: pr.raw, stroke: '#f80', width: 0.1 },
  ], [0, -(sil.W - sil.H) / 2, sil.W, sil.W]);
  writeFileSync(`${OUT}/debug.svg`, svg);
  execSync(`cd ${OUT} && qlmanage -t -s 1400 -o . debug.svg >/dev/null 2>&1`);
});
