import type { Project } from '../model';
import type { Pt, Shape } from './types';
import { buildFrame } from './frame';
import { circle, difference, intersect, offset, rect, shapesBBox, translateShapes } from './clip';
import { svgDocument, type SvgItem } from './svg';
import { classicEdge, type CutParams } from './piecing/knobs';

/** A classic jigsaw edge with a typical tab (tab unit 2.6 mm: about a 4 mm neck). */
const EDGE: CutParams = { tab: { T: 2.6, b: 0.4, c: 0.3, d: -0.4, h: 2.25, v: 3 }, a: 0.6, e: -0.4, p: 0, q: 0, flipSide: false };

/** Offsets tried around the current pocket clearance, in mm. */
export const COUPON_POCKET_DELTAS = [-0.05, 0, 0.05, 0.1];

const GAP = 4; // spacing between coupon parts, mm
const MARGIN = 4;

/**
 * A small test sheet for dialling in kerf and clearances before cutting a whole puzzle:
 *  - a miniature body + cover (L1, L2, L3, 3b/3c strips, one tongue, the hanging holes)
 *    to check the slide fit and the tongue spring at the current settings;
 *  - four L2-style frames whose square pocket uses pocket clearances around the current
 *    setting (marked by 1–4 engraved dots, 2 dots = current), plus one two-piece knob set that
 *    should drop into the right pocket and interlock without play.
 * Everything gets the same kerf compensation as a real export, shelf-packed to the stock width.
 */
export function couponSvg(p: Project): string {
  const kerf = p.fit.kerf;
  const blocks: Block[] = [];

  // mini assembly
  const q: Project = structuredClone(p);
  q.frame.tongue.count = 1;
  const fr = buildFrame(q, 70, 45, [], []);
  for (const part of fr.parts)
    blocks.push(block(offset(part.region, kerf / 2), part.scores, part.engrave, part.label));

  // pocket clearance ladder
  const S = 26; // pocket size
  const F = 8; // frame border
  const pocket: Shape = rect(F, F, S, S);
  COUPON_POCKET_DELTAS.forEach((dl, k) => {
    const cl = Math.max(0, p.fit.pocketGap + dl);
    const frame = difference([rect(0, 0, S + 2 * F, S + 2 * F)], offset([pocket], cl));
    const dots: Shape[] = [];
    for (let i = 0; i <= k; i++) dots.push({ outer: circle(F / 2 + i * 3, F / 2, 0.8, 24), holes: [] });
    blocks.push(block(offset(frame, kerf / 2), [], dots, `pocket clearance ${cl.toFixed(2)} mm`));
  });
  // two-piece knob set
  for (const pc of knobPair(S)) blocks.push(block(offset(offset(pc, -p.fit.pieceGap / 2), kerf / 2), [], [], 'test piece'));

  // shelf-pack to the narrowest stock sheet
  const maxW = Math.min(...p.materials.stock.map((st) => st.w), p.materials.bed.w) - 2 * MARGIN;
  const items: SvgItem[] = [];
  let x = 0,
    y = 0,
    rowH = 0,
    usedW = 0;
  for (const b of blocks) {
    if (x > 0 && x + b.w > maxW) {
      x = 0;
      y += rowH + GAP;
      rowH = 0;
    }
    const dx = MARGIN + x - b.x0,
      dy = MARGIN + y - b.y0;
    const tl = (l: Pt[]) => l.map((pt) => ({ x: pt.x + dx, y: pt.y + dy }));
    items.push({ cut: translateShapes(b.cut, dx, dy), score: b.score.map(tl), engrave: translateShapes(b.engrave, dx, dy), label: b.label });
    x += b.w + GAP;
    usedW = Math.max(usedW, x - GAP);
    rowH = Math.max(rowH, b.h);
  }
  return svgDocument(Math.ceil(usedW + 2 * MARGIN), Math.ceil(y + rowH + 2 * MARGIN), items, undefined, 'NameJig test coupon');
}

interface Block {
  cut: Shape[];
  score: Pt[][];
  engrave: Shape[];
  label: string;
  x0: number;
  y0: number;
  w: number;
  h: number;
}
function block(cut: Shape[], score: Pt[][], engrave: Shape[], label: string): Block {
  const bb = shapesBBox(cut);
  return { cut, score, engrave, label, x0: bb.minX, y0: bb.minY, w: bb.maxX - bb.minX, h: bb.maxY - bb.minY };
}

/** An S×S square split down the middle by a knob joint. */
function knobPair(S: number): [Shape[], Shape[]] {
  const h = S / 2;
  const curve = classicEdge(S, EDGE).pts.map((u): Pt => ({ x: h + u.y, y: u.x }));
  const sq = [rect(0, 0, S, S)];
  const leftPoly: Shape = { outer: [{ x: -1, y: -1 }, { x: h, y: -1 }, ...curve, { x: h, y: S + 1 }, { x: -1, y: S + 1 }], holes: [] };
  const left = intersect(sq, [leftPoly]);
  const right = difference(sq, left);
  return [left, right];
}
