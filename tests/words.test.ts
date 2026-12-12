import { describe, expect, it } from 'vitest';
import { defaultProject } from '../src/model';
import { computeDesign, getFont, silhouetteFor } from '../src/pipeline';
import { makePieces } from '../src/geom/piecing';
import { intersect, shapesArea } from '../src/geom/clip';

describe('word boundaries', () => {
  const project = (splitWords: boolean) => {
    const p = defaultProject();
    p.names = [{ text: 'Ana Bo' }, { text: 'Max' }];
    p.piecing.splitWords = splitWords;
    return p;
  };

  it('gives each word its own region when on, one per name when off', async () => {
    const font = await getFont(project(true));
    expect(silhouetteFor(font, project(true)).regions.map((r) => [r.name, r.word])).toEqual([
      [0, 0],
      [0, 1],
      [1, -1],
    ]);
    expect(silhouetteFor(font, project(false)).regions.map((r) => [r.name, r.word])).toEqual([
      [0, -1],
      [1, -1],
    ]);
  });

  it('keeps every piece inside one word, and colours touching pieces apart across words', async () => {
    const p = project(true);
    const font = await getFont(p);
    const sil = silhouetteFor(font, p);
    const pr = makePieces(sil, p);
    for (const piece of pr.raw) {
      const inside = sil.regions.filter((r) => shapesArea(intersect([piece], r.shapes)) > 0.5);
      expect(inside.length).toBe(1);
    }
    // some joints run between words
    const unitOf = (i: number) => sil.regions.findIndex((r) => shapesArea(intersect([pr.raw[i]], r.shapes)) > 0.5);
    const seams = pr.joints.filter((j) => unitOf(j.a) !== unitOf(j.b));
    expect(seams.length).toBeGreaterThan(0);
    // cuts between words carry no knob, and the puzzle still locks without them
    expect(seams.filter((j) => pr.knobs[j.id])).toEqual([]);
    expect(pr.proof.wordSeams).toBe(seams.length);
    expect(pr.lock.ok).toBe(true);

    const d = await computeDesign(p, () => {});
    expect(d.errors).toEqual([]);
    expect(d.colorConflicts).toEqual([]);
  });
});
