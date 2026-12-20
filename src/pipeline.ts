// End-to-end design pipeline (pure apart from font fetching). Runs in a Web Worker; also used by tests.
import { adhesiveFor, borderStock, laidOutNames, layoutEdits, nameColors, slotFit, stockLabel, tapeLayer, tapeSides, tapeText, thicknessRules, type Arrangement, type Project, type Step, type Tape, type ThicknessRule } from './model';
import type { Pt, Shape } from './geom/types';
import { loadFont, layoutText, type LoadedFont, type TextLayout } from './geom/text';
import { arrange, NOMINAL_EM, reshapeLetters, sizeAndPlace, type Silhouette } from './geom/layout';
import { buildFrame, buildL2, coverOverrun, scrapCuts, tongueXs, type FrameGeom, type Part } from './geom/frame';
import { neckOf, type GapInfo } from './geom/gaps';
import { makePieces, mergeSegments, minJointLen, rawPartition, segment, type PieceResult, type ProofReport, type Progress, type Segmentation } from './geom/piecing';
import { colorPieces, minColors, type MinColors } from './geom/color';
import { nest, applyPlacement, type NestResult } from './geom/nest';
import { difference, intersect, offset, rect, shapeArea, shapesArea, shapesBBox, transformShapes, translateShapes, union } from './geom/clip';
import { svgDocument, type SvgItem } from './geom/svg';
import { borderGeom, insideBox, segmentBorder, type BorderGeom, type Box } from './geom/border';

export const ARRANGEMENTS: Arrangement[] = ['center', 'left', 'right', 'stagger', 'cascade'];
export const ALGORITHMS = ['stroke', 'letter', 'voronoi', 'grid'] as const;

export interface PieceView {
  shape: Shape;
  color: string; // stock id
  name: number;
  /** a piece of the L4 border (these come after every piece of the names) */
  border?: boolean;
}

/** Step 1: one coloured region per word. */
export interface WordView {
  name: number;
  word: number;
  shapes: Shape[];
  color: string; // stock id
}

/** Step 2: the pieces before connectors, with any merged by hand. */
export interface SegView {
  pieces: PieceView[];
  jointCount: number;
  /** the L4 border's share of `jointCount` (0 when it is off) */
  borderJoints: number;
  /** pieces that share a joint, per piece */
  neighbors: number[][];
  /** the pieces as cut (indices into the cut, which `piecing.merges` refers to) in each piece */
  members: number[][];
  /** outlines of the cut pieces inside pieces merged by hand */
  seams: Shape[];
  /** names the cut: hand merges made on another cut do not apply */
  key: string;
  /** hand merges in effect */
  merged: number;
  /** each joint's two pieces, length (mm) and straight cut, for the short-joint and knobless-piece highlights */
  joints: { a: number; b: number; length: number; pts: Pt[] }[];
}

export type PieceSummary = Omit<PieceResult, 'raw' | 'pieces' | 'knobs' | 'cuts' | 'adj' | 'joints' | 'failedJoints'> & {
  jointCount: number;
  /** cut curves of the joints that got no unique locking knob */
  failedCuts: Pt[][];
  /**
   * cut curves of the other knobless joints: too short for a knob, or short enough to be accepted
   * as a plain contact while every piece stays locked
   */
  plainCuts: Pt[][];
  /** cut curves of the knobless joints beside pieces that can move */
  lockCuts: Pt[][];
  /** shortest joint that can take a knob (mm), for the limits this was built with */
  minJoint: number;
  /** cut curves of the joints shorter than minJoint */
  shortCuts: Pt[][];
  /** every joint's two pieces (indices into the pieces) and length (mm), for the knobless-piece highlight */
  jointLens: { a: number; b: number; length: number }[];
  /** pieces that share a joint, per piece (they must differ in colour) */
  neighbors: number[][];
  /** each piece's narrowest neck, for the hover readout and the thin-neck highlight */
  necks: PieceNeck[];
  /** the L4 border's share of the pieces, knobs and joints (its cuts are proved among themselves), if it is on */
  border: { pieces: number; knobs: number; joints: number } | null;
};

/**
 * A piece's narrowest neck: the thinnest material joining two parts of it (a knob's stem, or the
 * wall beside a socket), and where it is. Null when nothing narrower than its thickest part joins two parts.
 */
export interface PieceNeck {
  neck: number | null;
  at: Pt | null;
}

/**
 * Everything built up to `stage` (a later stage includes all of an earlier one). The frame is built
 * at every stage, so each step can show the name in its pocket.
 */
export interface Design {
  stage: Step;
  /** the silhouette is a quick estimate (step 1 only); an exact one follows */
  approx: boolean;
  W: number;
  H: number;
  sil: Silhouette;
  arrangementThumbs: { kind: Arrangement; shapes: Shape[] }[];
  words: WordView[];
  frame: FrameGeom;
  /** parts of the L2 frame cut away because they would hang by a thin neck (left empty) */
  dropped: Shape[];
  /** the engraved text on L3's front face, as seen from the front (mirrored: it reads from the back) */
  text: Shape[];
  /** the L4 border band (glued round the cover's front), when it is on; its pieces are the last in `pieces` */
  border: { ring: Shape; inner: Box; color: string } | null;
  /** the name's holes (between letters, and counters): islands cut from L2 stock and glued into the pocket (parts G1, G2, …) */
  gaps: GapInfo[];
  partIndex: Record<string, Part>;
  coverSize: { w: number; h: number };
  /** stage 2 on */
  algorithmThumbs: { alg: string; pieces: Shape[] }[];
  seg: SegView | null;
  /** stage 3 on (empty or null before); piece colours are '' until stage 4 */
  pieces: PieceView[];
  pieceKey: string;
  pieceResult: PieceSummary | null;
  /** stage 4 on */
  colorConflicts: [number, number][];
  /** fewest colours that keep touching pieces apart, for this layout */
  minColors: MinColors | null;
  /** stage 5 */
  nests: { stockId: string; result: NestResult }[];
  warnings: string[];
  errors: string[];
}

/** A design built through step 3 or later: pieces with connectors. */
export type Connected = Design & { pieceResult: PieceSummary };
export const connected = (d: Design | null): d is Connected => !!d && d.stage >= 3 && !!d.pieceResult;
/** A design built through step 4 or later: pieces with connectors and colours. */
export type Coloured = Connected & { minColors: MinColors };
export const coloured = (d: Design | null): d is Coloured => connected(d) && d.stage >= 4 && !!d.minColors;

const memo = new Map<string, unknown>();
function cached<T>(key: string, f: () => T): T {
  if (memo.has(key)) return memo.get(key) as T;
  const v = f();
  memo.set(key, v);
  if (memo.size > 120) memo.delete(memo.keys().next().value!);
  return v;
}

export async function getFont(p: Project): Promise<LoadedFont> {
  const text = p.names.map((n) => n.text).join('') + p.engrave.map((e) => e.text).join('');
  return loadFont({ id: p.font.id, weight: p.font.weight }, text, p.font.ext);
}

function layouts(font: LoadedFont, p: Project, fast: boolean): TextLayout[] {
  return laidOutNames(p).map((i) => {
    const text = p.names[i].text.trim();
    return cached(`lay|${fast}|${p.font.id}|${p.font.weight}|${p.tracking}|${p.piecing.minNeck}|${text}|${!!font.ext}`, () =>
      layoutText(font, text, NOMINAL_EM, p.tracking, Math.max(3.5, p.piecing.minNeck * 1.2), fast),
    );
  });
}

/** The letter edits in effect, as a cache key. */
const editsKey = (p: Project) => JSON.stringify(layoutEdits(p).map((m) => [...m]));

/**
 * The names laid out and sized. `fast` estimates the welds and stacking from outline profiles (tens
 * of milliseconds instead of seconds), unless the exact layout is already known.
 */
export function silhouetteFor(font: LoadedFont, p: Project, kind: Arrangement = p.arrangement, fast = false): Silhouette {
  const base = (f: boolean) => `${f}|${p.font.id}|${p.font.weight}|${p.tracking}|${p.names.map((n) => n.text).join('/')}|${kind}|${p.lineOverlap}|${p.slideNames}|${p.piecing.minNeck}`;
  // letter edits reshape letters in place: they leave the slow part (welds, stacking) alone
  const key = (f: boolean) => `sil|${base(f)}|${editsKey(p)}|${JSON.stringify(p.sizing)}|${JSON.stringify(p.margins)}|${JSON.stringify(p.frame.holes)}|${p.piecing.splitWords}`;
  if (fast && memo.has(`arr|${base(false)}`)) fast = false;
  return cached(key(fast), () => {
    const ls = layouts(font, p, fast);
    // the slow part (welding and stacking) does not depend on size, margins or word splitting
    const placed = cached(`arr|${base(fast)}`, () => arrange(ls, kind, p.lineOverlap, p.piecing.minNeck * 0.8, p.slideNames, fast));
    // positions and size come from the letters as the font draws them; edits reshape in place
    const sil = sizeAndPlace(p, reshapeLetters(placed, layoutEdits(p)), ls[0]?.capHeight ?? 70, fast, placed);
    const missing = [...new Set(ls.flatMap((l) => l.missing))];
    if (missing.length) sil.warnings.push(`The font has no glyph for: ${missing.join(' ')}`);
    if (fast) sil.approx = true;
    return sil;
  });
}

/** One engraved line of text, laid out as it reads (from the back of the suncatcher), in body coords. */
interface EngraveLine {
  where: 'bottom' | 'top';
  shapes: Shape[];
}

/**
 * The engraved text, as it reads. Bottom lines sit in the cover's strip below the body, between the
 * tongues (and under the L4 border when it is on); top lines in the margin just below the crossbar.
 */
function engraveLines(font: LoadedFont, p: Project, W: number, H: number): EngraveLine[] {
  const out: EngraveLine[] = [];
  const groups = { bottom: p.engrave.filter((e) => e.text.trim() && e.where === 'bottom'), top: p.engrave.filter((e) => e.text.trim() && e.where === 'top') };
  const strip = H + coverOverrun(p);
  for (const where of ['bottom', 'top'] as const) {
    const lines = groups[where];
    if (!lines.length) continue;
    const laid = lines.map((e) => {
      const capNom = layoutText(font, 'H', NOMINAL_EM, 0).capHeight;
      const size = (NOMINAL_EM * e.size) / capNom;
      const l = layoutText(font, e.text, size, 0.02);
      return { l, cap: e.size };
    });
    const gap = 0.5;
    const total = laid.reduce((t, x) => t + x.cap, 0) + gap * laid[0].cap * (laid.length - 1);
    // the bottom strip: the part of it the border covers, when there is one
    const band = where === 'bottom' ? [p.border.on ? Math.max(H, strip - p.border.width) : H, strip] : [0, p.margins.top];
    let y = (band[0] + band[1]) / 2 - total / 2;
    for (const { l, cap } of laid) {
      y += cap;
      const bb = shapesBBox(l.shapes);
      const dx = W / 2 - (bb.minX + bb.maxX) / 2;
      out.push({ where, shapes: translateShapes(l.shapes, dx, y) });
      y += gap * cap;
    }
  }
  return out;
}

/** Mirror about the body's centre line x = W/2: from as it reads from the back to as seen from the front. */
const mirrorX = (ss: Shape[], W: number): Shape[] => transformShapes(ss, (q) => ({ x: W - q.x, y: q.y }));

/** The pairs of names (as in `name`, layout order) whose pieces touch, each once. */
function nameEdges(name: number[], edges: [number, number][]): [number, number][] {
  const seen = new Map<string, [number, number]>();
  for (const [a, b] of edges) {
    const x = Math.min(name[a], name[b]),
      y = Math.max(name[a], name[b]);
    if (x !== y) seen.set(`${x}|${y}`, [x, y]);
  }
  return [...seen.values()];
}

/**
 * Single colour mode: one colour per name (layout order, `offers[k]` the colours ticked for it), every
 * piece of a name taking it. Names get different colours wherever there are enough, touching names
 * first. A name's colour set by hand is the override of any of its pieces. `conflicts` are touching
 * pieces of different names that share a colour; `shared` the pairs of names that share one at all
 * (their connectors were not proved against each other).
 */
export function colorNames(
  name: number[],
  edges: [number, number][],
  palette: string[],
  seed: number,
  overrides: Record<string, string>,
  offers: string[][],
): { colors: string[]; conflicts: [number, number][]; shared: [number, number][] } {
  const n = name.length ? Math.max(...name) + 1 : 0;
  const ov: Record<string, string> = {};
  for (const [k, v] of Object.entries(overrides)) {
    const m = name[Number(k)];
    if (m !== undefined && !(String(m) in ov)) ov[String(m)] = v;
  }
  const allowed = Array.from({ length: n }, (_, k) => offers[k] ?? palette);
  const touch = nameEdges(name, edges);
  const all: [number, number][] = [];
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) all.push([a, b]);
  const clashes = (c: string[]) => touch.filter(([a, b]) => c[a] && c[a] === c[b]).length;
  // every name apart if the colours allow; if they don't, at least the touching ones
  let nc = colorPieces(n, all, palette, seed, ov, allowed).colors;
  if (clashes(nc)) {
    const t = colorPieces(n, touch, palette, seed, ov, allowed).colors;
    if (clashes(t) < clashes(nc)) nc = t;
  }
  const colors = name.map((m) => nc[m] ?? '');
  const conflicts = edges.filter(([a, b]) => a !== b && name[a] !== name[b] && colors[a] && colors[a] === colors[b]);
  const present = new Set(name);
  const shared = all.filter(([a, b]) => present.has(a) && present.has(b) && nc[a] && nc[a] === nc[b]);
  return { colors, conflicts, shared };
}

/** Marks the warning about thin-necked L2 parts, so the UI can offer to highlight them. */
export const DROPPED_NOTE = 'would hang by a neck';

const pieceColors = (p: Project) => p.materials.stock.filter((s) => s.forPieces).map((s) => s.id);

/**
 * Build the design up to `stage`: 1 lays out the names (each word in its own colour), 2 cuts them
 * into pieces, 3 puts connectors on the pieces and proves them, 4 colours the pieces, 5 nests every
 * part for cutting.
 * `fast` (stage 1 only) gives a quick estimate of the layout.
 */
export async function computeDesign(p: Project, progress: Progress = () => {}, opts: { stage?: Step; fast?: boolean } = {}): Promise<Design> {
  const stage: Step = opts.stage ?? 5;
  const fast = stage === 1 && !!opts.fast;
  progress('Loading font', 0);
  const font = await getFont(p);
  const warnings: string[] = [];
  const errors: string[] = [];
  if (!p.names.some((n) => n.text.trim())) throw new Error('Enter at least one name.');
  progress(fast ? 'Laying out names' : 'Welding letters', 0);
  const sil0 = silhouetteFor(font, p, p.arrangement, fast);
  warnings.push(...sil0.warnings);
  // L2 comes first: where it drops a thin-necked part of the frame, the pieces beside it lose their
  // wall, and the lock rule has to know.
  const l2 = buildL2(p, sil0.W, sil0.H, sil0.shapes, sil0.glyphs.map((g) => g.shapes));
  // so are L2's sharp tips, trimmed back to the corner radius: the pocket edges beside them hold nothing
  const voids = offset([...l2.dropped, ...l2.trimmed], p.fit.pocketGap + 0.05);
  // a glued-in gap island (between letters or a counter) holds the pieces around it: its hole in the silhouette is a wall
  const walls = offset(l2.gaps.map((g) => g.shape), p.fit.pocketGap + 0.05);
  const sil: Silhouette = voids.length || walls.length ? { ...sil0, voids, walls } : sil0;
  if (l2.dropped.length)
    warnings.push(
      `${l2.dropped.length} part(s) of the L2 frame ${DROPPED_NOTE} thinner than ${p.frame.minWeb} mm, so they are cut away and left empty (hatched); the pieces beside them are held by their knobs alone.`,
    );

  // Thumbnails are small: the quick layout shows each arrangement just as well.
  const multi = p.names.filter((n) => n.text.trim()).length > 1;
  const arrangementThumbs = multi ? ARRANGEMENTS.map((kind) => ({ kind, shapes: silhouetteFor(font, p, kind, true).shapes })) : [];

  const palette = pieceColors(p);
  if (!palette.length) errors.push('No stock sheet is marked "for pieces".');
  // the colours each name (in layout order) may use
  const named = laidOutNames(p);
  const offers = named.map((i) => nameColors(p, i));
  if (palette.length)
    for (const [k, i] of named.entries()) if (!offers[k].length) errors.push(`No colour is ticked for “${p.names[i].text.trim()}” (step 4).`);
  // each word in its own colour; in single colour mode, each name in its own
  const words: WordView[] = sil.words.map((w, i) => {
    const mine = offers[w.name] ?? palette;
    return { ...w, color: mine[(p.singleColor ? w.name : i) % Math.max(1, mine.length)] ?? '' };
  });

  // L3 is cut front face up and the text engraved on that face, so it goes on mirrored to read from the back
  const lines = engraveLines(font, p, sil.W, sil.H);
  const engrave = mirrorX(lines.flatMap((l) => l.shapes), sil.W);
  const frame = buildFrame(p, sil.W, sil.H, sil.shapes, engrave, l2);
  const bottomText = lines.filter((l) => l.where === 'bottom').flatMap((l) => l.shapes);
  if (bottomText.length) {
    const tb = shapesBBox(bottomText);
    const t = p.frame.tongue;
    // the slot, or its relief hole where that is wider
    const reach = t.width / 2 + Math.max(t.slot, t.relief > 0 ? Math.max(t.relief, t.slot) : 0) + 1;
    if (tongueXs(p, sil.W).some((x) => tb.minX < x + reach && tb.maxX > x - reach))
      warnings.push('The engraving runs into a spring tongue: move the tongues out (Spring tongues → Inset), or make the text smaller or shorter.');
    if (tb.minY < sil.H + 1 || tb.maxY > sil.H + coverOverrun(p) - 1) warnings.push(`The engraving is taller than the strip below the body: make the text smaller${t.on ? ', or the tongues longer' : ''}.`);
  }
  const partIndex: Record<string, Part> = {};
  for (const part of frame.parts) partIndex[part.id] = part;

  // L4 border: a band round the cover's front, pieced on its own; its pieces follow the names'
  const bg = p.border.on ? borderGeom(p, frame.cover, l2.holeShapes, l2.holes, named.length) : null;
  const border: BorderGeom | null = bg && typeof bg !== 'string' ? bg : null;
  if (typeof bg === 'string') errors.push(bg);
  else if (bg) {
    if (!insideBox(shapesBBox(sil.shapes), bg.inner)) warnings.push('The L4 border hides part of the name: make the border narrower or the margins wider.');
    const topText = mirrorX(lines.filter((l) => l.where === 'top').flatMap((l) => l.shapes), sil.W);
    if (topText.length && !insideBox(shapesBBox(topText), bg.inner)) warnings.push('The L4 border hides part of the top engraving.');
    if (bottomText.length && shapesBBox(bottomText).minY < frame.cover.y + frame.cover.h - p.border.width)
      warnings.push('Part of the bottom engraving is above the L4 border, so it is not covered on the front: make the border wider or the text smaller.');
    const tight = bg.holes.filter((h) => shapesArea(difference(offset([h], p.piecing.minWall), [bg.ring])) > 1e-3).length;
    if (tight) warnings.push(`${tight} hanging hole(s) come within ${p.piecing.minWall} mm (min wall) of an edge of the L4 border: move the holes or change the border width.`);
  }
  // the hanging holes go through the border pieces
  const onPiece = (s: Shape, h: Shape) => shapesArea(intersect([s], [h])) > 1e-6;
  const holed = (s: Shape): Shape => {
    const hs = (border?.holes ?? []).filter((h) => onPiece(s, h));
    return hs.length ? (difference([s], hs).sort((x, y) => shapeArea(y) - shapeArea(x))[0] ?? s) : s;
  };

  const design: Design = {
    stage,
    approx: !!sil.approx,
    W: sil.W,
    H: sil.H,
    sil,
    arrangementThumbs,
    words,
    frame,
    dropped: l2.dropped,
    text: engrave,
    border: border && { ring: border.ring, inner: border.inner, color: borderStock(p) },
    gaps: l2.gaps,
    partIndex,
    coverSize: { w: frame.cover.w, h: frame.cover.h },
    algorithmThumbs: [],
    seg: null,
    pieces: [],
    pieceKey: '',
    pieceResult: null,
    colorConflicts: [],
    minColors: null,
    nests: [],
    warnings,
    errors,
  };
  const done = () => {
    design.warnings = [...new Set(warnings)];
    design.errors = [...new Set(errors)];
    return design;
  };
  if (stage === 1) return done();

  // ---------- step 2: pieces ----------
  const voidKey = [...voids, ...walls].map((v) => [Math.round(shapeArea(v)), shapesBBox([v])]);
  const silKey = JSON.stringify([sil.shapes.length, sil.W, sil.H, shapesBBox(sil.shapes), p.names, p.font, p.tracking, p.arrangement, p.lineOverlap, p.slideNames, p.sizing, p.margins, voidKey, editsKey(p)]);
  const { algorithm, seed, pieceSize, splitWords, minNeck } = p.piecing;
  const nameSegKey = JSON.stringify([silKey, algorithm, seed, pieceSize, splitWords, minNeck, p.singleColor]);
  const bKey = border ? JSON.stringify([border.cover, border.width, border.pins, p.frame.holes.dia, seed, p.border.pieceSize, p.piecing.minWall]) : '';
  // the border joins the key only when it is on, so hand merges made without it still apply
  const segKey = border ? JSON.stringify([nameSegKey, bKey]) : nameSegKey;
  progress('Cutting into pieces', 0);
  const cut = cached(`seg|${nameSegKey}`, () => segment(sil, p));
  const bCut = border ? cached(`bseg|${bKey}`, () => segmentBorder(border, p.border.pieceSize, seed, p.piecing.minWall, p.frame.holes.dia / 2)) : null;
  const cutKey = hash(segKey);
  const pairs = p.piecing.mergeKey === cutKey ? p.piecing.merges : [];
  // hand merges index the cut pieces, the border's after the names'; none joins a name to the border
  const nCut = cut.raw.length;
  const namePairs = pairs.filter(([a, b]) => a < nCut && b < nCut);
  const borderPairs = pairs.filter(([a, b]) => a >= nCut && b >= nCut).map(([a, b]) => [a - nCut, b - nCut] as [number, number]);
  const hand = cached(`segm|${nameSegKey}|${JSON.stringify(namePairs)}`, () => mergeSegments(cut, sil, namePairs, p.singleColor));
  const bHand = border && bCut ? cached(`bsegm|${bKey}|${JSON.stringify(borderPairs)}`, () => mergeSegments(bCut, border.sil, borderPairs)) : null;
  const seg = hand.seg;
  design.seg = segView([
    { hand, cut, border: false },
    ...(bHand && bCut ? [{ hand: bHand, cut: bCut, border: true }] : []),
  ], cutKey, holed);
  design.algorithmThumbs = ALGORITHMS.map((alg) => ({
    alg,
    pieces: cached(`thumb|${alg}|${silKey}|${seed}|${pieceSize}|${splitWords}`, () => rawPartition(sil, p, seed, alg).raw),
  }));
  if (stage === 2) return done();

  // ---------- step 3: connectors ----------
  const pieceKey = JSON.stringify([segKey, pairs, p.piecing, p.proof]);
  // the names and the border are cached apart, so changing one leaves the other's connectors alone
  const { merges: _merges, mergeKey: _mergeKey, ...knobOpts } = p.piecing;
  const pr = cached(`pieces|${JSON.stringify([nameSegKey, namePairs, knobOpts, p.proof])}`, () => makePieces(sil, p, progress, seg));
  errors.push(...pr.errors);
  warnings.push(...pr.warnings);
  const bpr =
    border && bHand ? cached(`bpieces|${JSON.stringify([bKey, borderPairs, knobOpts, p.proof])}`, () => makePieces(border.sil, p, (st, f) => progress(`Border: ${st}`, f), bHand.seg)) : null;
  // the border is glued down, so the lock rule (which it passes anyway: both its edges are walls) is not its concern
  const borderErr = (bpr?.errors ?? []).filter((e) => !e.startsWith('Lock rule')).map((e) => `L4 border: ${e}`);
  errors.push(...borderErr);
  warnings.push(...(bpr?.warnings ?? []).map((w) => `L4 border: ${w}`));
  const bPieces = bpr ? bpr.pieces.map(holed) : [];
  if (bpr) {
    const crossed = border!.holes.filter((h) => bpr.pieces.filter((s) => onPiece(s, h)).length > 1).length;
    if (crossed) warnings.push(`${crossed} hanging hole(s) cross a cut between L4 border pieces: Try again, or re-roll the pieces.`);
  }
  if (bpr) {
    // the border pieces' outlines, engraved on L3's front face (under the pieces) to glue them by
    const L3 = partIndex['L3'];
    const glue = cached(`boutline|${JSON.stringify([bKey, borderPairs, knobOpts, p.proof, p.frame, p.engrave, sil.W])}`, () =>
      borderOutline(bpr.pieces, L3.region, lines.map((l) => mirrorX(l.shapes, sil.W))),
    );
    const withLines: Part = { ...L3, glue };
    frame.parts[frame.parts.indexOf(L3)] = withLines;
    partIndex['L3'] = withLines;
  }
  const nP = pr.pieces.length;
  const allPieces = [...pr.pieces, ...bPieces];
  const allName = [...pr.name, ...(bpr?.name ?? [])];
  // Merges grow pieces: say so, per name, when its pieces came out much larger than asked for
  // (here, not in the cached piece result, so the sizes follow the current units).
  const len = (mm: number) => (p.ui.units === 'in' ? `${(mm / 25.4).toFixed(2)}″` : `${mm.toFixed(0)} mm`);
  const coarse = p.names.flatMap((n, i) => {
    const mine = pr.pieces.filter((_, k) => pr.name[k] === i);
    if (!mine.length || !n.text.trim()) return [];
    const avg = Math.sqrt(mine.reduce((a, q) => a + shapeArea(q), 0) / mine.length);
    return avg > 1.4 * p.piecing.pieceSize ? [`${n.text.trim()} ${len(avg)}`] : [];
  });
  if (coarse.length)
    warnings.push(
      `Pieces came out larger than the piece size asks for (average ${coarse.join(', ')}): joints that got no provably unique locking knob were merged. Short joints allow only a few cuts that differ by the false-fit tolerance τ = ${p.proof.tau} mm, so small pieces run out of them; a lower τ, larger pieces or a bolder font leaves more.`,
    );

  // the names' joints (the border's touch no name, and take one colour)
  const edges = pr.joints.map((j) => [j.a, j.b] as [number, number]);
  const bEdges = (bpr?.joints ?? []).map((j) => [j.a + nP, j.b + nP] as [number, number]);
  const adjacent: number[][] = allPieces.map(() => []);
  for (const [a, b] of [...edges, ...bEdges]) if (a !== b && !adjacent[a].includes(b)) (adjacent[a].push(b), adjacent[b].push(a));
  design.pieces = allPieces.map((s, i) => ({ shape: s, color: '', name: allName[i], ...(i >= nP ? { border: true } : {}) }));
  design.pieceKey = hash(pieceKey);
  const minJoint = minJointLen({ minNeck: p.piecing.knobNeck, minWall: p.piecing.minWall, lockMargin: p.piecing.lockMargin });
  progress('Measuring necks', 0);
  const necks = cached(`necks|${pieceKey}`, () =>
    allPieces.map((s, i): PieceNeck => {
      progress('Measuring necks', i / allPieces.length);
      const n = neckOf(s);
      return { neck: n.neck, at: n.neckAt };
    }),
  );
  const runs = bpr ? [pr, bpr] : [pr];
  design.pieceResult = {
    name: allName,
    lock: pr.lock,
    proof: bpr ? addProof(pr.proof, bpr.proof) : pr.proof,
    errors: [...pr.errors, ...borderErr],
    warnings: [...pr.warnings, ...(bpr?.warnings ?? [])],
    jointCount: edges.length + bEdges.length,
    premerge: runs.flatMap((r) => r.premerge),
    failedCuts: runs.flatMap((r) => r.failedJoints.map((id) => r.cuts[id])),
    plainCuts: runs.flatMap((r) => r.joints.filter((j) => !r.knobs[j.id] && !r.failedJoints.includes(j.id) && r.cuts[j.id]).map((j) => r.cuts[j.id])),
    lockCuts: pr.lock.knobless.map((id) => pr.cuts[id]),
    minJoint,
    shortCuts: runs.flatMap((r) => r.joints.filter((j) => j.length < minJoint && r.cuts[j.id]).map((j) => r.cuts[j.id])),
    jointLens: runs.flatMap((r, k) => r.joints.map((j) => ({ a: j.a + k * nP, b: j.b + k * nP, length: j.length }))),
    neighbors: adjacent,
    necks,
    border: bpr && { pieces: bpr.pieces.length, knobs: bpr.proof.knobs, joints: bpr.joints.length },
  };
  if (stage === 3) return done();

  // ---------- step 4: colours ----------
  // hand colours apply to the names' pieces; the border is all its own colour
  const overrides = p.colors.overrideKey === hash(pieceKey) ? Object.fromEntries(Object.entries(p.colors.overrides).filter(([k]) => Number(k) < nP)) : {};
  const col = p.singleColor
    ? colorNames(pr.name, edges, palette, p.colors.seed, overrides, offers)
    : { ...colorPieces(pr.pieces.length, edges, palette, p.colors.seed, overrides, pr.name.map((k) => offers[k] ?? palette)), shared: [] as [number, number][] };
  const need = cached(`mincol|${pieceKey}|${p.singleColor}`, () => (p.singleColor ? minColors(named.length, nameEdges(pr.name, edges)) : minColors(pr.pieces.length, edges)));
  // names with fewer colours ticked than the layout needs, if any (their pieces' neighbours may match)
  const few = named.filter((_, k) => offers[k].length && offers[k].length < need.k).map((i) => `“${p.names[i].text.trim()}”`);
  if (p.singleColor) {
    const clash = new Set(col.conflicts.map(([a, b]) => `${pr.name[a]}|${pr.name[b]}`)).size;
    const label = (k: number) => `“${p.names[named[k]]?.text.trim()}”`;
    if (clash)
      warnings.push(
        `${clash} pair(s) of touching names share a colour.` +
          (palette.length && palette.length < need.k ? ` These names need ${need.k} piece colours and only ${palette.length} are marked “for pieces”.` : ' Tick other colours for them in step 4.'),
      );
    if (col.shared.length)
      warnings.push(
        `${col.shared.map(([a, b]) => `${label(a)} and ${label(b)}`).join(', ')} share a colour: their connectors were proved unique within each name, not against each other, so a piece of one could fit a piece of the other. Give them different colours in step 4.`,
      );
  } else if (col.conflicts.length)
    warnings.push(
      `${col.conflicts.length} pair(s) of neighbouring pieces share a colour.` +
        (palette.length && palette.length < need.k
          ? ` This layout needs ${need.k} piece colours and only ${palette.length} are marked “for pieces”.`
          : few.length
            ? ` This layout needs ${need.k} piece colours; tick more in step 4 for ${few.join(', ')}.`
            : ''),
    );
  const bColor = borderStock(p);
  const colors = [...col.colors, ...bPieces.map(() => bColor)];
  design.pieces.forEach((pc, i) => (pc.color = colors[i]));
  if (bpr) {
    const st = p.materials.stock.find((s) => s.id === bColor);
    if (!st) errors.push('No stock sheet is chosen for the L4 border (step 4).');
    else if (col.colors.includes(bColor))
      warnings.push(
        `The L4 border's colour (${st.name}) is also used by pieces of the names: the border's cuts were proved unique among themselves, not against the names', so a border piece could fit a name piece of that colour. Give the border a colour of its own in step 4.`,
      );
  }
  design.colorConflicts = col.conflicts;
  design.minColors = need;
  if (stage === 4) return done();

  // ---------- step 5: parts and cut sheets ----------
  // L2's pocket leaves its scrap as one piece per name, with the name's holes (the gap parts) cut out in place
  const nameOrder = [...new Set(sil.words.map((w) => w.name))];
  const inner = cached(`scrap|${silKey}|${JSON.stringify([p.fit.pocketGap, p.frame])}`, () =>
    scrapCuts(
      p,
      sil.W,
      sil.H,
      nameOrder.map((n) => union(sil.words.filter((w) => w.name === n).flatMap((w) => w.shapes))),
      l2,
    ),
  );
  const parts: Part[] = frame.parts.map((pt) => (pt.id === 'L2' ? { ...pt, inner } : pt));
  allPieces.forEach((s, i) => {
    parts.push({
      id: `P${i + 1}`,
      label: i < nP ? `Piece ${i + 1}` : `Border piece ${i + 1}`,
      role: 'piece',
      piece: i,
      region: offset([s], -p.fit.pieceGap / 2),
      engrave: [],
    });
  });

  // thickness checks, counting the transfer tape (see slotFit)
  const stock = (id: string) => p.materials.stock.find((s) => s.id === id);
  const th = (id: string) => stock(id)?.thickness ?? NaN;
  const a = p.materials.assign;
  const sides = (id: string) => tapeSides(stock(id));
  const fit = slotFit(p, palette);
  const mm = (x: number) => +x.toFixed(2);
  if (fit.l2Play < -1e-9)
    warnings.push(`L2 (${th(a.L2)} mm) is thicker than the cover's slot (3b ${th(a.s3b)} mm + tape ${mm(fit.tape)} mm = ${mm(fit.slot)} mm): the cover will bind.`);
  if (fit.piecePlay < -1e-9)
    warnings.push(`The pieces (${fit.pieceThickness} mm) are thicker than the room under the cover (${mm(fit.pieceThickness + fit.piecePlay)} mm): the cover will bind.`);
  const l2Face = th(a.L2) + (sides(a.L2) ? tapeLayer(stock(a.L2)) : 0);
  if (fit.pieceThickness > l2Face + 0.05) warnings.push(`Piece sheets (${fit.pieceThickness} mm) are thicker than L2 and its tape (${mm(l2Face)} mm): pieces stand proud.`);
  if (th(a.s3c) + 0.05 < th(a.L1)) warnings.push(`3c strips (${th(a.s3c)} mm) are thinner than L1 (${th(a.L1)} mm): the lip won't seat.`);
  const gapFace = th(a.gap) + (sides(a.gap) ? tapeLayer(stock(a.gap)) : 0);
  if (design.gaps.length && Math.abs(gapFace - l2Face) > 0.05)
    warnings.push(`The gap parts and their tape (${mm(gapFace)} mm) are not as thick as L2 and its tape (${mm(l2Face)} mm): they won't sit flush with the frame.`);
  // every glue line needs tape on one of its faces, and no tape may be left bare where something slides
  if (!sides(a.L2) && !sides(a.L1)) warnings.push('Nothing sticks L2 to L1: cut L2 from a sheet with transfer tape on one side.');
  if (sides(a.L2) > 1) warnings.push("L2's sheet has tape on both sides: the front layer would stick to the cover. Cut it from a sheet taped on one side.");
  if (!sides(a.s3b) && !sides(a.L3)) warnings.push('Nothing sticks the 3b strips to L3: cut them from a sheet with transfer tape on both sides.');
  if (sides(a.s3b) < 2 && !sides(a.s3c)) warnings.push('Nothing sticks the 3c strips to 3b: cut 3b from a sheet with transfer tape on both sides.');
  if (sides(a.s3c))
    warnings.push("The 3c strips' tape is left bare on their lip, where L2 slides: cut 3c from a plain sheet and 3b from one with tape on both sides.");
  if (design.gaps.length && !sides(a.gap)) warnings.push('Nothing sticks the gap parts into the pocket: cut them from a sheet with transfer tape on one side.');
  for (const role of ['L1', 'L2', 'L3', 's3b', 's3c'] as const) if (!stock(a[role])) errors.push(`No stock assigned for ${role}.`);
  if (design.gaps.length && !stock(a.gap)) errors.push('No stock assigned for the gap parts.');
  const tg = p.frame.tongue;
  const reliefR = tg.relief > 0 ? Math.max(tg.relief, tg.slot) / 2 : 0;
  if (tg.on && tg.count > 0 && reliefR + 1.5 > tg.rootMargin)
    warnings.push(`The tongues' relief holes (${tg.relief} mm) leave under 1.5 mm of cover below them: make the root margin bigger or the holes smaller.`);

  // nesting per stock
  progress('Nesting parts on sheets', 0);
  const nests = cached(`nest|${pieceKey}|${JSON.stringify([colors, p.fit, p.materials, p.frame, p.engrave, sil.W, sil.H])}`, () => {
    const byStock = new Map<string, Part[]>();
    for (const part of parts) {
      if (part.within) continue; // cut in place inside another part
      // the L4 border is glued to the cover: cut from the adhesive version of its sheet, when there is one
      const sid =
        part.role === 'piece'
          ? part.piece! >= nP
            ? (adhesiveFor(p, colors[part.piece!])?.id ?? colors[part.piece!])
            : colors[part.piece!]
          : a[part.role as keyof typeof a];
      if (!sid) continue;
      if (!byStock.has(sid)) byStock.set(sid, []);
      byStock.get(sid)!.push(part);
    }
    const out: { stockId: string; result: NestResult }[] = [];
    for (const [sid, ps] of byStock) {
      const s = stock(sid);
      if (!s) continue;
      const bed = p.materials.bed;
      const w = Math.min(s.w, Math.max(bed.w, bed.h)),
        h = Math.min(s.h, Math.max(bed.w, bed.h));
      const items = ps.map((part) => ({
        id: part.id,
        // a part with scrap cuts in its holes keeps them whole: nothing is nested into them
        shape: offset(part.inner ? part.region.map((s) => ({ outer: s.outer, holes: [] })) : part.region, p.fit.kerf / 2),
        rotations: part.role === 'piece' || part.role === 'gap' ? [0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330] : [0, 90],
      }));
      out.push({ stockId: sid, result: nest(items, [{ stockId: sid, w, h, qty: s.qty }], p.materials.spacing) });
    }
    return out;
  });
  for (const n of nests)
    if (n.result.unplaced.length)
      errors.push(`${n.result.unplaced.length} part(s) don't fit on the "${stock(n.stockId)?.name}" sheets: add sheets or enlarge them.`);
  for (const part of parts) partIndex[part.id] = part;
  design.nests = nests;
  return done();
}

/** Step 2's view of the cut pieces: the names' run, then the border's, numbered on from it. */
function segView(runs: { hand: { seg: Segmentation; members: number[][]; applied: number }; cut: Segmentation; border: boolean }[], key: string, holed: (s: Shape) => Shape): SegView {
  const v: SegView = { pieces: [], jointCount: 0, borderJoints: 0, neighbors: [], members: [], seams: [], key, merged: 0, joints: [] };
  let off = 0,
    cutOff = 0;
  for (const { hand, cut, border } of runs) {
    const sg = hand.seg;
    const nb: number[][] = sg.raw.map(() => []);
    for (const j of sg.adj.joints) if (!nb[j.a].includes(j.b)) (nb[j.a].push(j.b), nb[j.b].push(j.a));
    v.pieces.push(...sg.raw.map((shape, i) => ({ shape: border ? holed(shape) : shape, color: '', name: sg.name[i], ...(border ? { border: true } : {}) })));
    v.neighbors.push(...nb.map((l) => l.map((k) => k + off)));
    v.members.push(...hand.members.map((g) => g.map((k) => k + cutOff)));
    v.seams.push(...hand.members.filter((g) => g.length > 1).flatMap((g) => g.map((i) => cut.raw[i])));
    v.jointCount += sg.adj.joints.length;
    if (border) v.borderJoints += sg.adj.joints.length;
    v.merged += hand.applied;
    v.joints.push(...sg.adj.joints.map((j) => ({ a: j.a + off, b: j.b + off, length: j.length, pts: j.pts })));
    off += sg.raw.length;
    cutOff += cut.raw.length;
  }
  return v;
}

/** Width of the engraved line along each L4 border piece's outline (mm). */
export const BORDER_LINE = 0.4;

/** How far the glue lines stay clear of the box round each line of text, every way (mm). */
export const TEXT_CLEAR = 6;

/**
 * The outlines of the border's pieces as thin engrave regions on L3's front face, under the pieces.
 * They stop 1 mm short of L3's own cut edges, where a line adds nothing. A piece that comes within
 * `TEXT_CLEAR` of a line of text gets no outline of its own, rather than a clipped one: its sides are
 * still marked by its neighbours' (whole) outlines, and no line comes nearer the text than that.
 */
function borderOutline(pieces: Shape[], l3: Shape[], text: Shape[][]): Shape[] {
  const h = BORDER_LINE / 2;
  const zones = text.map((t) => {
    const b = shapesBBox(t);
    return rect(b.minX - TEXT_CLEAR, b.minY - TEXT_CLEAR, b.maxX - b.minX + 2 * TEXT_CLEAR, b.maxY - b.minY + 2 * TEXT_CLEAR);
  });
  const bands = pieces.flatMap((s) => {
    const o: Shape = { outer: s.outer, holes: [] };
    if (zones.length && shapesArea(intersect([o], zones)) > 1e-6) return [];
    return difference(offset([o], h), offset([o], -h));
  });
  return intersect(union(bands), offset(l3, -1));
}

/** The names' certificate and the border's, added up. */
function addProof(a: ProofReport, b: ProofReport): ProofReport {
  const sum = (k: 'knobs' | 'jointPairs' | 'jointByInvariant' | 'jointByBnb' | 'chiralChecked' | 'evals' | 'redraws' | 'ms' | 'merges') => a[k] + b[k];
  return {
    ...a,
    ok: a.ok && b.ok,
    knobs: sum('knobs'),
    jointPairs: sum('jointPairs'),
    jointByInvariant: sum('jointByInvariant'),
    jointByBnb: sum('jointByBnb'),
    chiralChecked: sum('chiralChecked'),
    evals: sum('evals'),
    redraws: sum('redraws'),
    ms: sum('ms'),
    merges: sum('merges'),
    failures: [...a.failures, ...b.failures],
    softContacts: (a.softContacts ?? 0) + (b.softContacts ?? 0),
    rejects: { geometry: a.rejects.geometry + b.rejects.geometry, chiral: a.rejects.chiral + b.rejects.chiral, border: a.rejects.border + b.rejects.border },
  };
}

export function hash(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

// ---------- export ----------

export interface ExportFile {
  name: string;
  data: string;
}

function placedItem(part: Part, pl: { rot: number; dx: number; dy: number }, kerf: number): SvgItem {
  const tf = (q: Pt) => applyPlacement(q, pl);
  const tShapes = (ss: Shape[]) => ss.map((s) => ({ outer: s.outer.map(tf), holes: s.holes.map((h) => h.map(tf)) }));
  const islands = tShapes(offset(part.inner?.gaps ?? [], kerf / 2));
  return {
    cut: tShapes(offset(part.region, kerf / 2)),
    innerRings: islands.flatMap((s) => [s.outer, ...s.holes]),
    innerLines: (part.inner?.seams ?? []).map((l) => l.map(tf)),
    engrave: tShapes(part.engrave),
    glue: tShapes(part.glue ?? []),
    label: part.label,
  };
}

export function exportFiles(d: Design, p: Project): ExportFile[] {
  if (d.stage < 5) throw new Error('Export needs the design built through step 5.');
  const files: ExportFile[] = [];
  const stock = (id: string) => p.materials.stock.find((s) => s.id === id);
  let n = 0;
  const list: string[] = [];
  for (const ns of d.nests) {
    ns.result.sheets.forEach((sheet, si) => {
      n++;
      const placed = ns.result.placements.filter((pl) => pl.sheet === si);
      const items = placed.map((pl) => placedItem(d.partIndex[pl.id], pl, p.fit.kerf));
      const st = stock(ns.stockId);
      const tape = st?.tape ? `-${slug(tapeText(st.tape).replace(' on ', ' '))}` : '';
      const name = `sheet-${String(n).padStart(2, '0')}-${slug(st?.name ?? ns.stockId)}-${st?.thickness ?? ''}mm${tape}.svg`;
      files.push({ name, data: svgDocument(sheet.w, sheet.h, items, undefined, `${st ? stockLabel(st) : ns.stockId} ${st?.thickness}mm sheet ${si + 1}`) });
      list.push(
        `${name}`,
        `  ${st?.name ?? ns.stockId}, ${st?.thickness} mm, ${Math.round(sheet.w)} × ${Math.round(sheet.h)} mm`,
        `  ${tapeNote(st?.tape)}`,
        `  ${placed.map((pl) => d.partIndex[pl.id].label).join(', ')}`,
        '',
      );
    });
  }
  const rules = thicknessRules(p, [...new Set(d.pieces.filter((pc) => !pc.border && pc.color).map((pc) => pc.color))], d.gaps.length > 0);
  files.push({ name: 'cut-list.txt', data: cutListText(list, rules) });
  files.push({ name: 'assembly-map.svg', data: assemblyMap(d, p) });
  files.push({ name: 'project.json', data: JSON.stringify(p, null, 2) });
  return files;
}

/** What a sheet needs before it is cut, for the cut list. */
function tapeNote(t: Tape | undefined): string {
  if (!t) return 'No transfer tape.';
  if (t.sides === 2) return `TRANSFER TAPE ON BOTH SIDES: laminate ${t.product} to both faces before cutting.`;
  return `TRANSFER TAPE ON ONE SIDE: laminate ${t.product} to one face before cutting, and cut it taped face down.`;
}

function cutListText(sheets: string[], rules: ThicknessRule[]): string {
  return [
    'NameJig cut list',
    '',
    'CUT ORDER: red lines are cuts inside a part (holes, tongue slots, the pocket scrap); black lines are',
    'the outlines. Put the red layer above black in LightBurn so the insides are cut first.',
    'ENGRAVING: blue is the text; orange is the L4 border glue lines (a layer of its own, for its own settings).',
    '',
    'THICKNESS RULES: measure every sheet with calipers before cutting. These must hold:',
    ...rules.flatMap((r) => [`  [${r.ok ? 'ok' : 'BROKEN'}] ${r.rule}`, `         ${r.why}`]),
    '',
    'Laminate the transfer tape to the sheets marked below before cutting, and cut them with its liner on.',
    'A sheet taped on one side is cut taped face down: the parts are drawn as seen from the front, and',
    'their tape goes on the back. 3b is taped on both sides: to L3 in front and to the plain 3c strips',
    "behind. Once L2 is stuck to L1, rub the tape off L2's overhang (the edges past L1), where it slides",
    "behind 3c's lip.",
    '',
    ...sheets,
  ].join('\n');
}

function slug(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

export function assemblyMap(d: Design, p: Project): string {
  const c = d.frame.cover;
  const pad = 5;
  const w = c.w + 2 * pad,
    h = c.h + 2 * pad;
  const tx = -c.x + pad,
    ty = -c.y + pad;
  const color = (id: string) => p.materials.stock.find((s) => s.id === id)?.color ?? '#ccc';
  const f = (x: number) => (Math.round(x * 100) / 100).toString();
  const ring = (r: Pt[]) => 'M' + r.map((q) => `${f(q.x + tx)} ${f(q.y + ty)}`).join('L') + 'Z';
  const sh = (ss: Shape[]) => ss.map((s) => ring(s.outer) + s.holes.map(ring).join('')).join('');
  const out: string[] = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${f(w)}mm" height="${f(h)}mm" viewBox="0 0 ${f(w)} ${f(h)}">`);
  out.push(`<rect x="${f(pad)}" y="${f(pad)}" width="${f(c.w)}" height="${f(c.h)}" fill="none" stroke="#999" stroke-width="0.3"/>`);
  const L2 = d.partIndex['L2'];
  out.push(`<path d="${sh(L2.region)}" fill="#eef4f8" fill-rule="evenodd" stroke="#888" stroke-width="0.3"/>`);
  // the glued-in gaps (between letters and counters), numbered as on the cut sheets (G1, G2, …)
  d.gaps.forEach((g, i) => {
    out.push(`<path d="${sh([g.shape])}" fill="#c4d7e6" stroke="#3d6a8e" stroke-width="0.25"/>`);
    const bb = shapesBBox([g.shape]);
    out.push(
      `<text x="${f((bb.minX + bb.maxX) / 2 + tx)}" y="${f((bb.minY + bb.maxY) / 2 + ty)}" font-size="2.2" text-anchor="middle" dominant-baseline="middle" font-family="sans-serif" fill="#3d6a8e">G${i + 1}</text>`,
    );
  });
  d.pieces.forEach((pc, i) => {
    out.push(`<path d="${sh([pc.shape])}" fill="${color(pc.color)}" fill-opacity="0.85" stroke="#222" stroke-width="0.25"/>`);
    const bb = shapesBBox([pc.shape]);
    out.push(
      `<text x="${f((bb.minX + bb.maxX) / 2 + tx)}" y="${f((bb.minY + bb.maxY) / 2 + ty)}" font-size="3" text-anchor="middle" dominant-baseline="middle" font-family="sans-serif">${i + 1}</text>`,
    );
  });
  out.push('</svg>');
  return out.join('\n');
}

