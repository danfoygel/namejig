// Project parameters (everything the user can set). All lengths in mm.
export type Algorithm = 'letter' | 'stroke' | 'grid' | 'voronoi';
export type SizingMode = 'width' | 'capHeight' | 'panel';
export type Arrangement = 'center' | 'left' | 'right' | 'stagger' | 'cascade';

/** The design steps, walked in order: 1 names & font, 2 pieces, 3 connectors, 4 colours, 5 frame & export. */
export type Step = 1 | 2 | 3 | 4 | 5;

export interface NameEntry {
  text: string;
}

/**
 * Nodes of one letter's outline moved by hand (step 1). It applies only while the name still reads
 * `text` and the font is still `font` ("id@weight"); otherwise it is kept but ignored.
 */
export interface LetterEdit {
  /** index into `names` */
  name: number;
  /** the name's trimmed text when the edit was made */
  text: string;
  /** index of the letter in the trimmed text (code points) */
  index: number;
  font: string;
  /** node index → how far it moved, in em (y down) */
  moves: Record<string, [number, number]>;
  /**
   * stacking order where letters overlap: a letter with a higher z is in front and owns the overlap
   * (it decides which word, and so which pieces, the overlap belongs to). 0 or absent: as laid out,
   * where earlier letters are in front.
   */
  z?: number;
}

/** What a letter edit does to its letter. */
export interface LetterChange {
  moves: Record<string, [number, number]>;
  z: number;
}

export interface Stock {
  id: string;
  name: string;
  /** display colour, e.g. '#e63946'; clear sheets use 'clear' */
  color: string;
  clear: boolean;
  /** measured thickness, mm */
  thickness: number;
  w: number;
  h: number;
  qty: number;
  /** available as a piece colour */
  forPieces: boolean;
  /** backed with adhesive: the sheet the glued-on parts are cut from (L2, 3b, 3c, gap parts, the L4 border) */
  adhesive?: boolean;
  /** for an adhesive sheet added for the L4 border: the tinted sheet (id) it is the adhesive version of */
  of?: string;
}

export interface EngraveText {
  text: string;
  /** cap height mm */
  size: number;
  /** 'bottom': in the cover's strip below the body, between the tongues; 'top': in the margin just below the crossbar */
  where: 'bottom' | 'top';
}

export interface Project {
  /** 2: the glued-on clear parts (L2, 3b, 3c) are cut from the adhesive sheet */
  version: 2;
  names: NameEntry[];
  font: { id: string; family: string; weight: number; ext: boolean };
  tracking: number; // em units
  /** letter outlines reshaped by hand (step 1) */
  letterEdits: LetterEdit[];
  arrangement: Arrangement;
  /** extra overlap between stacked names, in em (beyond the minimum that connects them) */
  lineOverlap: number;
  /** slide each name left/right to maximise contact with the one above (free when centred, a nudge for stagger/cascade, none when flush) */
  slideNames: boolean;
  /**
   * single colour mode (step 1): every piece of a name is the same colour. Pieces never merge across
   * names, cuts between names carry knobs, and each cut is proved unique only against the cuts that
   * share a name with it (different colours tell the names apart).
   */
  singleColor: boolean;
  sizing: { mode: SizingMode; width: number; height: number; capHeight: number };
  margins: { side: number; top: number; bottom: number };
  frame: {
    overhang: number; // o: L2 beyond L1 on each side
    strip: number; // s: cover beyond L2 on each side (3b strip width)
    crossbar: number; // c: top stop height
    /**
     * inset: from the body's side edge to the outer edge of the outermost tongue (the tongues spread between).
     * relief: diameter (mm) of the round hole that ends each slot leg at the tongue's root, so the flex doesn't crack it there (0 = none).
     */
    tongue: { count: number; width: number; length: number; slot: number; relief: number; rootMargin: number; tipGap: number; inset: number };
    holes: { dia: number; insetX: number; insetY: number };
    /** narrowest neck of L2 that may hold up a part of the frame; parts hanging by a thinner one are cut away (0 = keep all) */
    minWeb: number;
    /** radius (mm) the outside corners of the gap parts and of L2 at its pocket are rounded to, so they have no fragile sharp tips (0 = sharp) */
    cornerRadius: number;
  };
  /**
   * splitWords: lay out pieces for each word on its own, so no piece crosses from one word into another.
   * minNeck: narrowest acrylic in step 1 (mm): sets the welds between letters and the sliver checks.
   * knobNeck: narrowest a knob's neck may be (mm); a project saved before it existed takes its minNeck.
   * lockMargin: how much wider a knob's head must be than its neck (mm), so it can't pull out.
   * layout: which connector attempt to build on the step-2 pieces (0 = the first); "Try again" steps it.
   * pieceSize: target piece size for the whole design (mm, approx. square-root of piece area).
   * crossNames: in single colour mode, whether cuts between names may carry knobs (connectors
   * across names); off, they get only the bowed edge, like cuts between words.
   * merges: pieces merged by hand in step 2, as pairs of indices into the pieces as cut; they
   * apply only while the cut is the one they were made on (mergeKey).
   */
  piecing: {
    algorithm: Algorithm;
    seed: number;
    pieceSize: number;
    minNeck: number;
    knobNeck: number;
    minWall: number;
    lockMargin: number;
    splitWords: boolean;
    crossNames: boolean;
    layout: number;
    merges: [number, number][];
    mergeKey: string;
  };
  /** false-fit tolerance (mm) for whole cut curves between pieces */
  proof: { tau: number };
  /**
   * L4 border: a frame of jigsaw pieces, `width` wide, glued round the front of the cover with its
   * outer edge flush with the cover's. Its side pieces are `width` deep and about `pieceSize` long
   * (its own size, apart from the names'), all from one stock sheet (`color`, a stock id; '' = the
   * last piece colour), which the names then don't use. Its cuts are proved unique among themselves.
   */
  border: { on: boolean; width: number; pieceSize: number; color: string };
  fit: { kerf: number; pieceGap: number; pocketGap: number; slideGap: number };
  /**
   * seed: how the colours are dealt out; overrides: pieces coloured by hand (they apply only on the
   * pieces they were made on, overrideKey). off: per name (index into `names`), the piece colours
   * left out for that name's pieces. pick: in single colour mode, per name, the colour chosen for
   * it ('' or missing = dealt out with the rest); `off` doesn't apply in that mode.
   */
  colors: { seed: number; overrides: Record<string, string>; overrideKey: string; off: string[][]; pick: string[] };
  materials: {
    bed: { w: number; h: number };
    stock: Stock[];
    /** the stock each clear part is cut from; `gap`: the gap parts glued into L2's pocket */
    assign: { L1: string; L2: string; L3: string; s3b: string; s3c: string; gap: string };
    spacing: number;
  };
  engrave: EngraveText[];
  /** step: the step on screen; reached: the furthest step the user has walked to since its inputs last changed */
  ui: { units: 'in' | 'mm'; step: Step; reached: Step };
}

const IN = 25.4;
/** Default tongue inset. It was 0.5" when the setting came in; designs saved with that move in with it. */
const TONGUE_INSET = 1.5 * IN;
const OLD_TONGUE_INSET = 0.5 * IN;

/** em size (mm) names are laid out at before they are scaled to fit: letter edits are in em, so they survive resizing */
export const NOMINAL_EM = 100;

export function defaultProject(): Project {
  return {
    version: 2,
    names: [{ text: 'Olivia' }],
    font: { id: 'lilita-one', family: 'Lilita One', weight: 400, ext: true },
    tracking: -0.02,
    letterEdits: [],
    arrangement: 'center',
    lineOverlap: 0,
    slideNames: true,
    singleColor: false,
    sizing: { mode: 'width', width: 10 * IN, height: 6 * IN, capHeight: 3 * IN },
    margins: { side: 0.6 * IN, top: 0.75 * IN, bottom: 0.75 * IN },
    frame: {
      overhang: 0.25 * IN,
      strip: 0.25 * IN,
      crossbar: 0.5 * IN,
      tongue: { count: 2, width: 0.6 * IN, length: 0.9 * IN, slot: 1.2, relief: 2.5, rootMargin: 0.3 * IN, tipGap: 0.6, inset: TONGUE_INSET },
      holes: { dia: 0.16 * IN, insetX: 0.3 * IN, insetY: 0.3 * IN },
      minWeb: 3,
      cornerRadius: 1,
    },
    piecing: { algorithm: 'stroke', seed: 1, pieceSize: 0.9 * IN, minNeck: 3, knobNeck: 3, minWall: 1.6, lockMargin: 1.2, splitWords: true, crossNames: true, layout: 0, merges: [], mergeKey: '' },
    proof: { tau: 0.5 },
    border: { on: false, width: 1 * IN, pieceSize: 0.9 * IN, color: '' },
    fit: { kerf: 0.2, pieceGap: 0.1, pocketGap: 0.1, slideGap: 0.4 },
    colors: { seed: 1, overrides: {}, overrideKey: '', off: [], pick: [] },
    materials: {
      bed: { w: 24 * IN, h: 12 * IN },
      stock: [
        { id: 'clear', name: 'Clear', color: 'clear', clear: true, thickness: 3.0, w: 12 * IN, h: 12 * IN, qty: 2, forPieces: false },
        ADHESIVE_STOCK,
        { id: 'red', name: 'Red', color: '#e63946', clear: false, thickness: 3.0, w: 12 * IN, h: 12 * IN, qty: 1, forPieces: true },
        { id: 'orange', name: 'Orange', color: '#f4a261', clear: false, thickness: 3.0, w: 12 * IN, h: 12 * IN, qty: 1, forPieces: true },
        { id: 'yellow', name: 'Yellow', color: '#ffd166', clear: false, thickness: 3.0, w: 12 * IN, h: 12 * IN, qty: 1, forPieces: true },
        { id: 'green', name: 'Green', color: '#2a9d8f', clear: false, thickness: 3.0, w: 12 * IN, h: 12 * IN, qty: 1, forPieces: true },
        { id: 'blue', name: 'Blue', color: '#277da1', clear: false, thickness: 3.0, w: 12 * IN, h: 12 * IN, qty: 1, forPieces: true },
        { id: 'purple', name: 'Purple', color: '#7b2cbf', clear: false, thickness: 3.0, w: 12 * IN, h: 12 * IN, qty: 1, forPieces: true },
      ],
      // what is glued on is cut from the adhesive sheet: L2 (to L1), 3b (to L3), 3c (to 3b), the gap parts (into the pocket)
      assign: { L1: 'clear', L2: ADHESIVE_STOCK.id, L3: 'clear', s3b: ADHESIVE_STOCK.id, s3c: ADHESIVE_STOCK.id, gap: ADHESIVE_STOCK.id },
      spacing: 1.5,
    },
    engrave: [{ text: '', size: 0.25 * IN, where: 'bottom' }],
    ui: { units: 'in', step: 1, reached: 1 },
  };
}

/** Clear acrylic with an adhesive back, for the clear parts that are glued on: L2, the 3b and 3c strips, and the gap parts. */
export const ADHESIVE_STOCK: Stock = { id: 'clear-adhesive', name: 'Clear with adhesive', color: 'clear', clear: true, thickness: 3.0, w: 12 * IN, h: 12 * IN, qty: 2, forPieces: false, adhesive: true };

/** The clear parts that are glued on, so cut from the adhesive sheet. */
export const GLUED_CLEAR = ['L2', 's3b', 's3c', 'gap'] as const;

/** The adhesive version of tinted sheet `id` (the L4 border is cut from it), if the stock list has one. */
export const adhesiveFor = (p: Project, id: string): Stock | undefined => p.materials.stock.find((s) => s.adhesive && s.of === id);

/**
 * Keep an adhesive version of the L4 border's sheet in the stock list while the border is on (the
 * border is glued to the cover, so it is cut from it), and drop those no longer wanted. Changes `p` in place.
 */
export function syncAdhesiveSheets(p: Project): void {
  const st = p.materials.stock;
  const want = p.border.on ? borderStock(p) : '';
  const base = st.find((s) => s.id === want && !s.adhesive);
  for (let i = st.length - 1; i >= 0; i--) if (st[i].of && st[i].of !== base?.id) st.splice(i, 1);
  if (!base || adhesiveFor(p, base.id)) return;
  let id = `${base.id}-adhesive`;
  while (st.some((s) => s.id === id)) id += '+';
  st.push({ ...base, id, name: `${base.name} with adhesive`, qty: 1, forPieces: false, adhesive: true, of: base.id });
}

/** Fill in fields added after a project was saved. */
export function migrate(p: Partial<Project>): Project {
  const d = defaultProject();
  // Piece size used to be set per name; it is now one value for the whole design (the first name's).
  const old = p.names as (NameEntry & { pieceSize?: number })[] | undefined;
  if (old?.length) {
    const legacy = old.find((n) => typeof n.pieceSize === 'number')?.pieceSize;
    if (legacy !== undefined && p.piecing?.pieceSize === undefined) p = { ...p, piecing: { ...(p.piecing as Project['piecing']), pieceSize: legacy } };
    p = { ...p, names: old.map(({ pieceSize: _drop, ...n }) => n) };
  }
  // The tongues' first default inset put them out near the corners; the default now sits them further in.
  const tg = p.frame?.tongue;
  if (tg && Math.abs(tg.inset - OLD_TONGUE_INSET) < 1e-9) p = { ...p, frame: { ...p.frame!, tongue: { ...tg, inset: TONGUE_INSET } } };
  // The glued-on parts are cut from a clear sheet with an adhesive back: first the gap parts (a
  // project saved before then has no `gap`), then (version 2) L2 and the 3b and 3c strips too. The
  // sheet is added to a saved list that lacks it, as thick as L2's, so the parts sit flush.
  const m = p.materials;
  if (m && (!m.assign?.gap || (p.version ?? 1) < 2)) {
    const assign = { ...d.materials.assign, ...m.assign };
    let stock = m.stock ?? d.materials.stock;
    const l2 = stock.find((s) => s.id === assign.L2);
    for (const r of GLUED_CLEAR) if (r === 'gap' ? !m.assign?.gap : (p.version ?? 1) < 2) assign[r] = ADHESIVE_STOCK.id;
    const sheet = stock.find((s) => s.id === ADHESIVE_STOCK.id);
    // it now carries L2 and the strips as well as the gap parts: two sheets at least
    if (sheet) stock = stock.map((s) => (s === sheet ? { ...s, adhesive: true, qty: Math.max(s.qty, ADHESIVE_STOCK.qty) } : s));
    else stock = [...stock, { ...ADHESIVE_STOCK, ...(l2 ? { thickness: l2.thickness, w: l2.w, h: l2.h } : {}) }];
    p = { ...p, version: 2, materials: { ...m, stock, assign } };
  }
  // Single colour mode used to take each name's colour from its ticks; a name ticked for just one keeps it.
  if (p.singleColor && p.colors && !p.colors.pick && p.materials?.stock) {
    const st = p.materials.stock;
    const pick = (p.names ?? []).map((_, i) => {
      const on = st.filter((s) => s.forPieces && !p.colors!.off?.[i]?.includes(s.id));
      return on.length === 1 ? on[0].id : '';
    });
    p = { ...p, colors: { ...p.colors, pick } };
  }
  // Knobs used to share step 1's min neck; a project saved then keeps that value for its knobs.
  if (p.piecing && p.piecing.knobNeck === undefined && typeof p.piecing.minNeck === 'number') p = { ...p, piecing: { ...p.piecing, knobNeck: p.piecing.minNeck } };
  // Gap parts and L2 used to keep their sharp tips; a project saved then keeps them, so its hand merges
  // (keyed on the gaps and the frame) still apply. The radius was the gap parts' alone for a while.
  if (p.frame && p.frame.cornerRadius === undefined) {
    const { gapRadius, ...frame } = p.frame as typeof p.frame & { gapRadius?: number };
    p = { ...p, frame: { ...frame, cornerRadius: gapRadius ?? 0 } };
  }
  const merge = (a: any, b: any): any => {
    if (Array.isArray(a) || typeof a !== 'object' || a === null) return b === undefined ? a : b;
    const o: any = { ...a };
    for (const k of Object.keys(b ?? {})) o[k] = k in a ? merge(a[k], b[k]) : b[k];
    return o;
  };
  const out: Project = merge(d, p);
  syncAdhesiveSheets(out);
  return out;
}

/** The font a letter edit was made in. */
export const fontKey = (p: Project): string => `${p.font.id}@${p.font.weight}`;

/** Does a letter edit change anything? */
export const editActive = (e: LetterEdit): boolean => Object.keys(e.moves).length > 0 || !!e.z;

/** Does this letter edit still apply (same name text, same font) and change anything? */
export function editApplies(p: Project, e: LetterEdit): boolean {
  return e.font === fontKey(p) && p.names[e.name]?.text.trim() === e.text && editActive(e);
}

/** The letter edits in effect for name `name` (an index into `names`), by letter index. */
export function nameEdits(p: Project, name: number): Map<number, LetterChange> {
  const m = new Map<number, LetterChange>();
  for (const e of p.letterEdits) if (e.name === name && editApplies(p, e)) m.set(e.index, { moves: e.moves, z: e.z ?? 0 });
  return m;
}

/** The letter edits in effect, by name in layout order (blank names skipped) and letter index. */
export const layoutEdits = (p: Project): Map<number, LetterChange>[] => laidOutNames(p).map((i) => nameEdits(p, i));

/** Index into `names` of each name that is laid out (the non-blank ones), in layout order. */
export const laidOutNames = (p: Project): number[] => p.names.flatMap((n, i) => (n.text.trim() ? [i] : []));

/**
 * The piece colours (stock ids) name `name` (an index into `names`) may be given: those ticked for it
 * (in single colour mode, every piece colour), less the L4 border's colour (its own, so its pieces
 * stand apart) unless that would leave none.
 */
export function nameChoices(p: Project, name: number): string[] {
  const all = p.materials.stock.filter((s) => s.forPieces && (p.singleColor || !p.colors.off[name]?.includes(s.id))).map((s) => s.id);
  if (!p.border.on) return all;
  const b = borderStock(p);
  const rest = all.filter((c) => c !== b);
  return rest.length ? rest : all;
}

/** The colour picked for name `name` in single colour mode, if it is still one of its choices ('' if not). */
export function namePick(p: Project, name: number): string {
  const c = p.singleColor ? (p.colors.pick[name] ?? '') : '';
  return c && nameChoices(p, name).includes(c) ? c : '';
}

/** The piece colours on offer to name `name`: its pick in single colour mode, if it has one, else its choices. */
export function nameColors(p: Project, name: number): string[] {
  const c = namePick(p, name);
  return c ? [c] : nameChoices(p, name);
}

/** The stock the L4 border is cut from: the chosen one, else the last piece colour ('' if none). */
export function borderStock(p: Project): string {
  const st = p.materials.stock;
  if (p.border.color && st.some((s) => s.id === p.border.color)) return p.border.color;
  return st.filter((s) => s.forPieces).at(-1)?.id ?? '';
}
