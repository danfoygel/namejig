import { describe, expect, it } from 'vitest';
import { defaultProject } from '../src/model';
import { colorNames, computeDesign, getFont, silhouetteFor } from '../src/pipeline';
import { makePieces } from '../src/geom/piecing';

describe('single colour mode', () => {
  const project = (single: boolean) => {
    const p = defaultProject();
    p.names = [{ text: 'Ana' }, { text: 'Max' }];
    p.singleColor = single;
    return p;
  };

  it('keeps pieces in their name, puts knobs on cuts between names and proves cuts only within names', async () => {
    const font = await getFont(project(true));
    const run = (single: boolean) => {
      const p = project(single);
      return makePieces(silhouetteFor(font, p), p);
    };
    const one = run(true);
    const cross = one.joints.filter((j) => one.name[j.a] !== one.name[j.b]);
    expect(cross.length).toBeGreaterThan(0);
    expect(cross.some((j) => one.knobs[j.id])).toBe(true);
    expect(one.proof.wordSeams).toBe(0);
    // fewer pairs to prove than with every cut against every other
    const all = run(false);
    expect(all.joints.filter((j) => all.name[j.a] !== all.name[j.b] && all.knobs[j.id])).toEqual([]);
    const pairs = (r: typeof one) => (r.proof.knobs * (r.proof.knobs - 1)) / 2;
    expect(one.proof.jointPairs).toBeLessThan(pairs(one));
    expect(all.proof.jointPairs).toBe(pairs(all));
  });

  it('leaves cuts between names knobless when connectors across names are off', async () => {
    const p = project(true);
    p.piecing.crossNames = false;
    const font = await getFont(p);
    const r = makePieces(silhouetteFor(font, p), p);
    const cross = r.joints.filter((j) => r.name[j.a] !== r.name[j.b]);
    expect(cross.length).toBeGreaterThan(0);
    expect(cross.filter((j) => r.knobs[j.id])).toEqual([]);
    expect(r.proof.wordSeams).toBe(cross.length);
    // cuts inside a name still carry knobs
    expect(r.proof.knobs).toBeGreaterThan(0);
  });

  it('colours every piece of a name alike, and the names apart', async () => {
    const p = project(true);
    const d = await computeDesign(p, () => {});
    expect(d.errors).toEqual([]);
    const byName = new Map<number, Set<string>>();
    for (const pc of d.pieces) byName.set(pc.name, (byName.get(pc.name) ?? new Set()).add(pc.color));
    expect([...byName.values()].map((s) => s.size)).toEqual([1, 1]);
    const [a, b] = [...byName.values()].map((s) => [...s][0]);
    expect(a).not.toBe(b);
    expect(d.colorConflicts).toEqual([]);
  });

  it('gives a name the colour set by hand on any of its pieces', () => {
    const name = [0, 0, 1, 1, 2];
    const edges: [number, number][] = [[0, 1], [1, 2], [2, 3], [3, 4]];
    const r = colorNames(name, edges, ['r', 'g', 'b'], 1, { '3': 'r' }, [['r', 'g', 'b'], ['r', 'g', 'b'], ['r', 'g', 'b']]);
    expect(r.colors[2]).toBe('r');
    expect(r.colors[3]).toBe('r');
    expect(new Set([r.colors[0], r.colors[2], r.colors[4]]).size).toBe(3);
    expect(r.shared).toEqual([]);
    // two colours for three names: the touching ones differ, the other pair shares and is reported
    const two = colorNames(name, edges, ['r', 'g'], 1, {}, [['r', 'g'], ['r', 'g'], ['r', 'g']]);
    expect(two.conflicts).toEqual([]);
    expect(two.shared).toEqual([[0, 2]]);
  });
});
