import { describe, expect, it } from 'vitest';
import { minColors } from '../src/geom/color';

const cycle = (n: number) => Array.from({ length: n }, (_, i) => [i, (i + 1) % n] as [number, number]);
const wheel = (n: number) => [...cycle(n), ...Array.from({ length: n }, (_, i) => [n, i] as [number, number])];

describe('minColors', () => {
  it('handles trivial graphs', () => {
    expect(minColors(0, [])).toEqual({ k: 0, exact: true });
    expect(minColors(5, [])).toEqual({ k: 1, exact: true });
    expect(minColors(2, [[0, 1]])).toEqual({ k: 2, exact: true });
  });
  it('finds 2 for even cycles and 3 for odd ones', () => {
    expect(minColors(6, cycle(6)).k).toBe(2);
    expect(minColors(7, cycle(7)).k).toBe(3);
  });
  it('needs 4 for an odd wheel and K4, 3 for an even wheel', () => {
    expect(minColors(6, wheel(5)).k).toBe(4);
    expect(minColors(7, wheel(6)).k).toBe(3);
    expect(minColors(4, [[0, 1], [0, 2], [0, 3], [1, 2], [1, 3], [2, 3]]).k).toBe(4);
  });
  it('takes the worst component', () => {
    expect(minColors(9, [...cycle(6), [6, 7], [7, 8], [8, 6]]).k).toBe(3);
  });
  it('solves a large planar grid with diagonals quickly', () => {
    // triangulated 30x30 grid: 3-colourable
    const W = 30;
    const e: [number, number][] = [];
    for (let y = 0; y < W; y++)
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        if (x + 1 < W) e.push([i, i + 1]);
        if (y + 1 < W) e.push([i, i + W]);
        if (x + 1 < W && y + 1 < W) e.push([i, i + W + 1]);
      }
    expect(minColors(W * W, e)).toEqual({ k: 3, exact: true });
  });
});
