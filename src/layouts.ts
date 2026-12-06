// Comparing piece layouts, for "Try again". Kept out of pipeline.ts so the UI thread can use it
// without pulling in the geometry engine.
import type { Project } from './model';
import type { Design } from './pipeline';

/**
 * How good a layout is, lower is better: joints left without a unique locking knob, then pieces
 * failing the lock rule. [0, 0] means the piecing is certified.
 */
export function layoutScore(r: Design['pieceResult']): [number, number] {
  return [r.proof.failedJoints ?? r.proof.failures.length, r.lock.unlocked.length + r.lock.weak.length];
}

/** True if score a is strictly better than b. */
export function betterScore(a: [number, number], b: [number, number]): boolean {
  return a[0] !== b[0] ? a[0] < b[0] : a[1] < b[1];
}

/** Every project field the piece layout depends on, apart from which layout it is. */
export function pieceBasis(p: Project): string {
  const { layout: _layout, ...piecing } = p.piecing;
  return JSON.stringify([p.names, p.font, p.tracking, p.arrangement, p.lineOverlap, p.slideNames, piecing, p.proof, p.sizing, p.margins, p.frame.holes]);
}
