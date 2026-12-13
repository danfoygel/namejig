// Comparing piece layouts, for "Try again". Kept out of pipeline.ts so the UI thread can use it
// without pulling in the geometry engine.
import type { Project } from './model';
import type { PieceSummary } from './pipeline';

/**
 * How good a layout is, lower is better: joints left without a unique locking knob, then pieces
 * that can move (the lock rule). [0, 0] means the piecing is certified.
 */
export function layoutScore(r: PieceSummary): [number, number] {
  return [r.failedCuts.length, r.lock.movable.length];
}

/** True if score a is strictly better than b. */
export function betterScore(a: [number, number], b: [number, number]): boolean {
  return a[0] !== b[0] ? a[0] < b[0] : a[1] < b[1];
}

/** Every project field the piece layout depends on, apart from which layout it is. */
export function pieceBasis(p: Project): string {
  const { layout: _layout, ...piecing } = p.piecing;
  return JSON.stringify([p.names, p.font, p.tracking, p.letterEdits, p.arrangement, p.lineOverlap, p.slideNames, p.singleColor, piecing, p.proof, p.sizing, p.margins, p.frame.holes, borderBasis(p)]);
}

/** What the L4 border's pieces depend on beyond the names': its width and piece size, and the cover it runs round. */
function borderBasis(p: Project): unknown {
  if (!p.border.on) return null;
  const { overhang, strip, crossbar, tongue } = p.frame;
  return [p.border.width, p.border.pieceSize, overhang, strip, crossbar, tongue.tipGap, tongue.length, tongue.rootMargin];
}

/**
 * What each step decides: the inputs of steps 1..k. A change to step k's basis undoes the user's
 * walk past step k (they go forward again to see what it does to the later steps).
 */
export function stepBasis(p: Project, k: 1 | 2 | 3 | 4): string {
  const { algorithm, seed, pieceSize, splitWords, crossNames, minNeck, knobNeck, minWall, lockMargin, layout, merges } = p.piecing;
  const s1 = [p.names, p.font, p.tracking, p.letterEdits, p.arrangement, p.lineOverlap, p.slideNames, p.singleColor, p.sizing, p.margins, minNeck, p.frame.holes];
  const s2 = [algorithm, seed, pieceSize, splitWords, merges, borderBasis(p)];
  const s3 = [knobNeck, minWall, lockMargin, p.proof, layout, p.singleColor && crossNames];
  // the piece colours on offer, and how they are dealt out
  const s4 = [p.colors, p.materials.stock.filter((s) => s.forPieces).map((s) => [s.id, s.color]), p.border.on && p.border.color];
  return JSON.stringify([s1, s2, s3, s4].slice(0, k));
}
