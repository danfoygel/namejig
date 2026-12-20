// Frame / cover parts. Body coords: L1 occupies [0,W]x[0,H].
import type { Project } from '../model';
import type { Pt, Shape } from './types';
import { describeGaps, glyphsBeside, roundTips, splitHoles, type GapInfo } from './gaps';
import { circle, cleanShapes, clipLines, difference, intersect, offset, opening, pointInShape, rect, ringBBox, ringLength, shapeArea, shapesArea, union } from './clip';
import { interiorPoint } from './connect';

/** `gap`: a hole in the name (between letters, or a letter's counter), cut from L2 stock and glued into the pocket */
export type Role = 'L1' | 'L2' | 'L3' | 's3b' | 's3c' | 'piece' | 'gap';

export interface Part {
  id: string;
  label: string;
  role: Role;
  /** for pieces: index into pieces[] */
  piece?: number;
  /** nominal material region after fit clearances (kerf is applied at export) */
  region: Shape[];
  /** filled engrave regions */
  engrave: Shape[];
  /** engraved glue lines (L3: the L4 border pieces' outlines), on a laser layer of their own, in another colour than the text */
  glue?: Shape[];
  /** cut in place inside that part (its id), so it is not nested on its own */
  within?: string;
  /**
   * Cuts inside the part's own holes, splitting what they cut away into tidy scrap (see `scrapCuts`).
   */
  inner?: ScrapCuts;
}

export interface ScrapCuts {
  /**
   * The name's holes (`GapInfo.inPocket`, counters included), cut out of the scrap so it comes away
   * shaped like the letters: closed islands, which the kerf grows like any part. They are the gap
   * parts themselves when those are cut from L2's stock (`Part.within`); else just scrap.
   */
  gaps: Shape[];
  /** where one name's scrap meets another's: open lines, cut along the line */
  seams: Pt[][];
}

export interface FrameGeom {
  parts: Part[];
  /** cover outer rectangle in body coords */
  cover: { x: number; y: number; w: number; h: number };
  overrun: number;
  holes: Pt[];
}

export interface L2Geom {
  /** L2 material */
  region: Shape[];
  /**
   * Parts of the frame that would hang off the rest by a neck thinner than `frame.minWeb`, in a bay
   * of a single letter. They are cut away with the pocket and left empty, so they hold no piece in
   * place. (Those between letters are glued back in: see `gaps`.)
   */
  dropped: Shape[];
  /**
   * The sharp tips of the frame at the pocket edge, trimmed back to `frame.cornerRadius` (see
   * `roundPocketTips`). Left empty: the pocket edges beside them hold no piece.
   */
  trimmed: Shape[];
  holes: Pt[];
  holeShapes: Shape[];
  /** the name's holes (between letters, and counters), cut from L2 stock and glued into the pocket (parts of their own) */
  gaps: GapInfo[];
}

/**
 * L2: the body less the pocket and hanging holes, less any part that hangs by a thin neck. The name's
 * holes come back as islands glued into the pocket: the spaces the letters enclose, the counters
 * inside each letter (`glyphs`: each letter's outline, to tell the two apart), and parts of the
 * frame cut off at a thin neck between two letters. A bay of one letter cut off at a thin neck stays empty.
 */
export function buildL2(p: Project, W: number, H: number, pocket: Shape[], glyphs: Shape[][] = []): L2Geom {
  const o = p.frame.overhang,
    hp = p.frame.holes;
  const holes: Pt[] = [
    { x: hp.insetX, y: hp.insetY },
    { x: W - hp.insetX, y: hp.insetY },
  ];
  const holeShapes: Shape[] = holes.map((h) => ({ outer: circle(h.x, h.y, hp.dia / 2, 72), holes: [] }));
  // pocket = silhouette outer rings (its holes come back as glued-in gaps).
  const pocketFilled: Shape[] = union(pocket.map((sh) => ({ outer: sh.outer, holes: [] })));
  const pocketCut = offset(pocketFilled, p.fit.pocketGap);
  const full = difference([rect(-o, 0, W + 2 * o, H)], [...pocketCut, ...holeShapes]);
  const { kept, dropped } = flimsyParts(full, p.frame.minWeb ?? 0);
  // the frame's and the gap parts' outside corners are rounded, so no sharp tip snaps off
  const r = p.frame.cornerRadius ?? 0;
  const { region, trimmed } = roundPocketTips(kept, pocketCut, r);
  const g = p.fit.pocketGap;
  const between = dropped.filter((s) => glyphsBeside(s, glyphs, g + 0.25) >= 2);
  // a part cut off between letters: cut apart from the frame, with the pocket clearance to it
  const bays = between.length ? difference(between, offset(region, g)) : [];
  const { between: spaces, counters } = splitHoles(pocket, glyphs);
  const gaps = [
    ...describeGaps(roundTips(offset(spaces, -g), r)).map((x) => ({ ...x, inPocket: true })),
    ...describeGaps(roundTips(offset(counters, -g), r)).map((x) => ({ ...x, inPocket: true, inLetter: true })),
    ...describeGaps(roundTips(bays, r)),
  ];
  return { region, dropped: dropped.filter((s) => !between.includes(s)), trimmed, holes, holeShapes, gaps };
}

/**
 * Rounds the frame's outside corners at the pocket edge to radius `r`: the sharp tips of L2 that
 * reach into a letter's notches (between an M's legs, where two letters run together) would char on
 * the laser and snap off when L2 is weeded and peeled. What a morphological opening at 2r takes away
 * within reach of the pocket (`pocket`) is trimmed off, but only where it is a tip: a piece of it that
 * meets the rest of the frame in one place. A strip thinner than 2r that joins the frame at both ends
 * (between a dot's pocket and its stem, say) is a bridge, and stays, so the pocket keeps its shape;
 * so do the frame's outer edges, which are nowhere near the pocket. Returns the frame and what was
 * trimmed from it.
 */
export function roundPocketTips(region: Shape[], pocket: Shape[], r: number): { region: Shape[]; trimmed: Shape[] } {
  const none = { region, trimmed: [] };
  if (!(r > 0) || !region.length || !pocket.length) return none;
  const open = opening(region, 2 * r);
  // what the opening takes within reach of the pocket, less the hairlines it leaves along slanted edges
  // (rounding to the integer grid) and the crumb each polyline vertex of a curve loses
  const lost = opening(intersect(difference(region, open), offset(pocket, 2 * r + 0.05)), 0.02).filter((s) => shapeArea(s) > 1e-3);
  if (!lost.length) return none;
  // where each lost piece meets the frame that stays: a tip meets it once, a bridge twice
  const eps = 0.02;
  const contacts = intersect(offset(lost, eps), open)
    .filter((s) => shapeArea(s) > 1e-4)
    .map((s) => ({ at: interiorPoint(s), bb: ringBBox(s.outer) }));
  const tips = lost.filter((c) => {
    const b = ringBBox(c.outer);
    const grown = offset([c], 2 * eps);
    const n = contacts.filter(({ at, bb }) => bb.minX <= b.maxX + eps && b.minX - eps <= bb.maxX && bb.minY <= b.maxY + eps && b.minY - eps <= bb.maxY && grown.some((s) => pointInShape(at, s))).length;
    return n === 1;
  });
  if (!tips.length) return none;
  // grown a hair, so the cut reaches the pocket edge and leaves no film of frame between the two
  const out = difference(region, offset(tips, eps / 2)).filter((s) => shapeArea(s) > 1e-3);
  // a safety net: trimming tips never splits the frame or joins two of its holes
  const holes = (ss: Shape[]) => ss.reduce((t, s) => t + s.holes.length, 0);
  if (out.length !== region.length || holes(out) !== holes(region)) return none;
  return { region: out, trimmed: tips };
}

/**
 * The parts of `region` not reachable from its main body through material at least `w` wide.
 * A morphological opening at `w` splits the region at every neck thinner than `w`; its largest
 * component is the main body. Each other component is cut off where it comes within w/2 of the
 * main body (so the neck goes with it), and anything left that no longer touches the main body
 * goes too. Sharp tips of the main body are thin but reach no island, so they stay.
 */
function flimsyParts(region: Shape[], w: number): { kept: Shape[]; dropped: Shape[] } {
  const none = { kept: region, dropped: [] };
  if (!(w > 0) || !region.length) return none;
  // The opening only finds where to cut, so a 50 µm outline will do: cleaned to that, L2 has a
  // tenth of the vertices and the offsets take milliseconds instead of hundreds.
  const tol = 0.05;
  const open = opening(cleanShapes(region, tol), w, tol);
  if (open.length < 2) return none;
  const largest = (ss: Shape[]) => ss.reduce((m, s, i) => (shapeArea(s) > shapeArea(ss[m]) ? i : m), 0);
  const main = largest(open);
  const body = [open[main]];
  const islands = open.filter((_, i) => i !== main);
  const islandBB = islands.map((s) => ringBBox(s.outer));
  // most pieces of `region` beyond the body are thin tips nowhere near an island: skip those by bbox
  const touchesIsland = (c: Shape) => {
    const b = ringBBox(c.outer);
    const near = islands.filter((_, i) => b.minX <= islandBB[i].maxX && islandBB[i].minX <= b.maxX && b.minY <= islandBB[i].maxY && islandBB[i].minY <= b.maxY);
    return near.length > 0 && shapesArea(intersect([c], near)) > 1e-6;
  };
  const grown = offset(body, w / 2 + tol, tol);
  const beyond = difference(region, grown);
  const cut = beyond.filter(touchesIsland);
  if (!cut.length) return none;
  // `region` less `cut`, built as the part within reach of the body plus the pieces beyond it that
  // reach no island (subtracting `cut` directly is ten times slower: the two share their edges).
  const rest = union(intersect(region, grown), beyond.filter((c) => !cut.includes(c)));
  // The body is connected and clear of `cut`, so it lies in one piece of `rest`, and that piece is
  // the largest (any other is a sliver within w/2 of the body). The other pieces are orphans.
  const keep = largest(rest);
  return { kept: [rest[keep]], dropped: union(cut, rest.filter((_, i) => i !== keep)) };
}

/**
 * Cuts inside L2's pocket, so that what the pocket cut takes out comes away as tidy scrap rather
 * than one blob: each name a piece of its own, shaped like its letters, with their holes cut out.
 * - `gaps`: the name's holes (the spaces the letters enclose and the counters inside them). When the
 *   gap parts are cut from L2's stock these are those parts (`GapInfo.inPocket`), which saves
 *   cutting them again elsewhere; when they have a stock of their own, just scrap.
 * - `seams`: where one name's scrap meets another's, along the same lines that split the pieces
 *   between names (`names`: each name's exclusive region of the silhouette, in layout order). An
 *   overlap goes to the earlier name; so does the pocket clearance where a seam meets the wall.
 */
export function scrapCuts(p: Project, W: number, H: number, names: Shape[][], l2: L2Geom): ScrapCuts {
  const o = p.frame.overhang,
    g = p.fit.pocketGap;
  const gaps = l2.gaps.filter((x) => x.inPocket).map((x) => x.shape);
  const regions = names.filter((r) => r.length);
  if (regions.length < 2) return { gaps, seams: [] };

  // the scrap: all that L2 cuts away around the name, less the gaps
  const scrap = difference([rect(-o, 0, W + 2 * o, H)], [...l2.region, ...l2.holeShapes, ...gaps]);
  // each name's share: its region grown across the pocket clearance, less what is someone else's
  const cells: Shape[][] = [];
  let taken: Shape[] = [];
  regions.forEach((r, i) => {
    const others = regions.filter((_, j) => j !== i).flat();
    const cell = difference(intersect(offset(r, g + 0.01), scrap), [...others, ...taken]);
    cells.push(cell);
    taken = taken.length ? union(taken, cell) : cell;
  });
  // what no name reached (a part of the frame cut off at a thin neck, the cusp beyond a gap part's
  // rounded tip, however small: left out, it would join two shares round the end of their seam) goes
  // with the one it borders most
  for (const rest of difference(scrap, taken)) {
    if (shapeArea(rest) < 1e-4) continue;
    const grown = offset([rest], 0.05);
    const touch = cells.map((c) => shapesArea(intersect(grown, c)));
    const best = touch.indexOf(Math.max(...touch));
    if (touch[best] > 0) cells[best] = union(cells[best], [rest]);
  }
  // a seam: the edge of a name's share that runs along a later name's share
  const eps = 0.02;
  const closed = (r: Pt[]) => [...r, r[0]];
  const seams: Pt[][] = [];
  for (let i = 0; i + 1 < cells.length; i++) {
    const later = cells.slice(i + 1).flat();
    if (!later.length || !cells[i].length) continue;
    const edges = cells[i].flatMap((s) => [s.outer, ...s.holes].map(closed));
    // drop the stubs where two shares just touch at a corner
    seams.push(...clipLines(edges, offset(later, eps)).filter((l) => ringLength(l, false) > 4 * eps));
  }
  return { gaps, seams };
}

/**
 * How far the cover runs past the body's bottom edge: the strip holding the tongues (and the bottom engraving).
 * It keeps its size with the tongues off, so turning them off or on doesn't move the engraving or the L4 border.
 */
export function coverOverrun(p: Project): number {
  const t = p.frame.tongue;
  return t.tipGap + t.length + t.rootMargin;
}

/**
 * The tongues' centres (x): the outermost `inset` in from the body's sides, the rest spread evenly
 * between, leaving the middle of the strip for the engraving; one tongue sits in the middle.
 */
export function tongueXs(p: Project, W: number): number[] {
  const t = p.frame.tongue;
  if (!t.on || t.count < 1) return [];
  const a = t.inset + t.width / 2,
    b = W - t.inset - t.width / 2;
  if (t.count === 1 || b <= a) return Array.from({ length: t.count }, (_, i) => (W * (i + 1)) / (t.count + 1));
  return Array.from({ length: t.count }, (_, i) => a + ((b - a) * i) / (t.count - 1));
}

export function buildFrame(p: Project, W: number, H: number, pocket: Shape[], engraveShapes: Shape[], l2: L2Geom = buildL2(p, W, H, pocket)): FrameGeom {
  const { overhang: o, strip: s, crossbar: c, tongue: t } = p.frame;
  const g = p.fit.slideGap;
  const overrun = coverOverrun(p);
  const { holes, holeShapes } = l2;

  const parts: Part[] = [];
  parts.push({
    id: 'L1',
    label: 'L1 backing',
    role: 'L1',
    region: difference([rect(0, 0, W, H)], holeShapes),
    engrave: [],
  });

  parts.push({
    id: 'L2',
    label: 'L2 frame',
    role: 'L2',
    region: l2.region,
    engrave: [],
  });
  // the name's holes (between letters and inside them), and frame cut off between letters: each its
  // own part, glued into the pocket. Cut from the gap stock (clear with an adhesive back); only when
  // that is L2's own stock are the holes cut in place from the pocket's scrap.
  const inPlace = p.materials.assign.gap === p.materials.assign.L2;
  l2.gaps.forEach((g, i) =>
    parts.push({ id: `G${i + 1}`, label: `Gap ${i + 1}`, role: 'gap', region: [g.shape], engrave: [], ...(g.inPocket && inPlace ? { within: 'L2' } : {}) }),
  );

  // L3 cover with U-slot tongues.
  const cx0 = -o - s,
    cw = W + 2 * o + 2 * s,
    cy0 = -c,
    ch = c + H + overrun;
  const slots: Shape[] = [];
  const yTip = H + t.tipGap;
  const yRoot = yTip + t.length;
  // Each slot leg ends in a round relief hole centred on the bend line, its inner edge flush with the
  // tongue's side so the root keeps its full width; the round end spreads the flex stress a square end gathers.
  const rr = t.relief > 0 ? Math.max(t.relief, t.slot) / 2 : 0;
  for (const x of tongueXs(p, W)) {
    const l = x - t.width / 2,
      r = x + t.width / 2;
    slots.push(
      ...union([
        rect(l - t.slot, yTip - t.slot, t.slot, yRoot - (yTip - t.slot)),
        rect(r, yTip - t.slot, t.slot, yRoot - (yTip - t.slot)),
        rect(l - t.slot, yTip - t.slot, t.width + 2 * t.slot, t.slot),
        ...(rr ? [{ outer: circle(l - rr, yRoot, rr), holes: [] }, { outer: circle(r + rr, yRoot, rr), holes: [] }] : []),
      ]),
    );
  }
  parts.push({
    id: 'L3',
    label: 'L3 cover',
    role: 'L3',
    region: difference([rect(cx0, cy0, cw, ch)], [...holeShapes, ...slots]),
    // cut front face up: the engraving lands on the front face (under the L4 border at the bottom),
    // already mirrored by the caller so it reads from the back
    engrave: engraveShapes,
  });

  // 3b strips: flank L2 (inner edge at -o - g/2), plus top crossbar.
  const sideH = H + overrun;
  parts.push(
    { id: 's3b-top', label: '3b top stop', role: 's3b', region: [rect(cx0, -c, cw, c)], engrave: [] },
    { id: 's3b-left', label: '3b left', role: 's3b', region: [rect(cx0, 0, s - g / 2, sideH)], engrave: [] },
    { id: 's3b-right', label: '3b right', role: 's3b', region: [rect(W + o + g / 2, 0, s - g / 2, sideH)], engrave: [] },
    // 3c strips: flank L1 (inner edge at -g/2), lip under L2's overhang.
    { id: 's3c-top', label: '3c top stop', role: 's3c', region: [rect(cx0, -c, cw, c)], engrave: [] },
    { id: 's3c-left', label: '3c left', role: 's3c', region: [rect(cx0, 0, s + o - g / 2, sideH)], engrave: [] },
    { id: 's3c-right', label: '3c right', role: 's3c', region: [rect(W + g / 2, 0, s + o - g / 2, sideH)], engrave: [] },
  );

  return { parts, cover: { x: cx0, y: cy0, w: cw, h: ch }, overrun, holes };
}
