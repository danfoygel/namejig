// Frame / cover parts. Body coords: L1 occupies [0,W]x[0,H].
import type { Project } from '../model';
import type { Pt, Shape } from './types';
import { circle, difference, offset, rect, union } from './clip';

export type Role = 'L1' | 'L2' | 'L3' | 's3b' | 's3c' | 'piece';

export interface Part {
  id: string;
  label: string;
  role: Role;
  /** for pieces: index into pieces[] */
  piece?: number;
  /** nominal material region after fit clearances (kerf is applied at export) */
  region: Shape[];
  /** light score lines (open polylines) */
  scores: Pt[][];
  /** filled engrave regions */
  engrave: Shape[];
}

export interface FrameGeom {
  parts: Part[];
  /** cover outer rectangle in body coords */
  cover: { x: number; y: number; w: number; h: number };
  overrun: number;
  holes: Pt[];
}

export function buildFrame(p: Project, W: number, H: number, pocket: Shape[], engraveShapes: Shape[]): FrameGeom {
  const { overhang: o, strip: s, crossbar: c, tongue: t, holes: hp } = p.frame;
  const g = p.fit.slideGap;
  const overrun = t.tipGap + t.length + t.rootMargin;
  const holes: Pt[] = [
    { x: hp.insetX, y: hp.insetY },
    { x: W - hp.insetX, y: hp.insetY },
  ];
  const holeShapes: Shape[] = holes.map((h) => ({ outer: circle(h.x, h.y, hp.dia / 2, 72), holes: [] }));

  const parts: Part[] = [];
  parts.push({
    id: 'L1',
    label: 'L1 backing',
    role: 'L1',
    region: difference([rect(0, 0, W, H)], holeShapes),
    scores: [],
    engrave: [],
  });

  // L2: pocket = silhouette outer rings (counters stay empty: their islands are scrap).
  const pocketFilled: Shape[] = union(pocket.map((sh) => ({ outer: sh.outer, holes: [] })));
  const pocketCut = offset(pocketFilled, p.fit.pocketGap);
  parts.push({
    id: 'L2',
    label: 'L2 frame',
    role: 'L2',
    region: difference([rect(-o, 0, W + 2 * o, H)], [...pocketCut, ...holeShapes]),
    scores: [],
    engrave: [],
  });

  // L3 cover with U-slot tongues.
  const cx0 = -o - s,
    cw = W + 2 * o + 2 * s,
    cy0 = -c,
    ch = c + H + overrun;
  const slots: Shape[] = [];
  const scores: Pt[][] = [];
  const yTip = H + t.tipGap;
  const yRoot = yTip + t.length;
  for (let i = 0; i < t.count; i++) {
    const x = (W * (i + 1)) / (t.count + 1);
    const l = x - t.width / 2,
      r = x + t.width / 2;
    slots.push(
      ...union([
        rect(l - t.slot, yTip - t.slot, t.slot, yRoot - (yTip - t.slot)),
        rect(r, yTip - t.slot, t.slot, yRoot - (yTip - t.slot)),
        rect(l - t.slot, yTip - t.slot, t.width + 2 * t.slot, t.slot),
      ]),
    );
    scores.push([
      { x: l, y: yRoot },
      { x: r, y: yRoot },
    ]);
  }
  parts.push({
    id: 'L3',
    label: 'L3 cover',
    role: 'L3',
    region: difference([rect(cx0, cy0, cw, ch)], [...holeShapes, ...slots]),
    scores,
    // mirrored for engraving the back face (mirror about the cover centre x = W/2)
    engrave: engraveShapes.map((sh) => ({
      outer: sh.outer.map((q) => ({ x: W - q.x, y: q.y })),
      holes: sh.holes.map((h) => h.map((q) => ({ x: W - q.x, y: q.y }))),
    })),
  });

  // 3b strips: flank L2 (inner edge at -o - g/2), plus top crossbar.
  const sideH = H + overrun;
  parts.push(
    { id: 's3b-top', label: '3b top stop', role: 's3b', region: [rect(cx0, -c, cw, c)], scores: [], engrave: [] },
    { id: 's3b-left', label: '3b left', role: 's3b', region: [rect(cx0, 0, s - g / 2, sideH)], scores: [], engrave: [] },
    { id: 's3b-right', label: '3b right', role: 's3b', region: [rect(W + o + g / 2, 0, s - g / 2, sideH)], scores: [], engrave: [] },
    // 3c strips: flank L1 (inner edge at -g/2), lip under L2's overhang.
    { id: 's3c-top', label: '3c top stop', role: 's3c', region: [rect(cx0, -c, cw, c)], scores: [], engrave: [] },
    { id: 's3c-left', label: '3c left', role: 's3c', region: [rect(cx0, 0, s + o - g / 2, sideH)], scores: [], engrave: [] },
    { id: 's3c-right', label: '3c right', role: 's3c', region: [rect(W + g / 2, 0, s + o - g / 2, sideH)], scores: [], engrave: [] },
  );

  return { parts, cover: { x: cx0, y: cy0, w: cw, h: ch }, overrun, holes };
}
