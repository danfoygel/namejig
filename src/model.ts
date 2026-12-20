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
  /** transfer tape laminated to the sheet before it is cut: the sheets the glued-on parts are cut from (L2 and the gap parts, 3b, the L4 border) */
  tape?: Tape;
  /** saved before version 3, when a glued-on sheet was just "adhesive"; `migrate` turns it into `tape` */
  adhesive?: boolean;
  /** for a taped sheet added for the L4 border: the tinted sheet (id) it is the taped version of */
  of?: string;
}

/** 3M adhesive transfer tapes, by thickness (mm): 467MP is 2 mil, 468MP 5 mil. */
export const TAPES = { '467MP': 0.05, '468MP': 0.13 } as const;
export type TapeProduct = keyof typeof TAPES;
/** Transfer tape on a sheet: which tape, on one face or both. */
export interface Tape {
  product: TapeProduct;
  sides: 1 | 2;
}

/** "467MP on one side", "468MP on both sides". */
export const tapeText = (t: Tape): string => `${t.product} on ${t.sides === 2 ? 'both sides' : 'one side'}`;

/** A sheet's name with its tape, if it has any: "Clear · 468MP on both sides". */
export const stockLabel = (s: Stock): string => (s.tape ? `${s.name} · ${tapeText(s.tape)}` : s.name);

/** How many faces of a sheet carry tape (0 for a plain sheet). */
export const tapeSides = (s: Stock | undefined): number => s?.tape?.sides ?? 0;

/** The thickness of one layer of a sheet's tape, mm (0 for a plain sheet). */
export const tapeLayer = (s: Stock | undefined): number => (s?.tape ? TAPES[s.tape.product] : 0);

export interface EngraveText {
  text: string;
  /** cap height mm */
  size: number;
  /** 'bottom': in the cover's strip below the body, between the tongues; 'top': in the margin just below the crossbar */
  where: 'bottom' | 'top';
}

export interface Project {
  /** 3: each glued-on sheet names its transfer tape and how many faces carry it; 3b is taped both sides, 3c is plain */
  version: number;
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
     * on: cut the tongues at all; off, the cover keeps its strip below the body (for the bottom engraving) but has no slots.
     */
    tongue: { on: boolean; count: number; width: number; length: number; slot: number; relief: number; rootMargin: number; tipGap: number; inset: number };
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
    version: 4,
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
      tongue: { on: true, count: 2, width: 0.6 * IN, length: 0.9 * IN, slot: 1.2, relief: 2.5, rootMargin: 0.3 * IN, tipGap: 0.6, inset: TONGUE_INSET },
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
        { id: 'clear', name: 'Clear', color: 'clear', clear: true, thickness: 3.0, w: 12 * IN, h: 12 * IN, qty: 3, forPieces: false },
        TAPE_467,
        TAPE_468,
        { id: 'red', name: 'Red', color: '#e63946', clear: false, thickness: 3.0, w: 12 * IN, h: 12 * IN, qty: 1, forPieces: true },
        { id: 'orange', name: 'Orange', color: '#f4a261', clear: false, thickness: 3.0, w: 12 * IN, h: 12 * IN, qty: 1, forPieces: true },
        { id: 'yellow', name: 'Yellow', color: '#ffd166', clear: false, thickness: 3.0, w: 12 * IN, h: 12 * IN, qty: 1, forPieces: true },
        { id: 'green', name: 'Green', color: '#2a9d8f', clear: false, thickness: 3.0, w: 12 * IN, h: 12 * IN, qty: 1, forPieces: true },
        { id: 'blue', name: 'Blue', color: '#277da1', clear: false, thickness: 3.0, w: 12 * IN, h: 12 * IN, qty: 1, forPieces: true },
        { id: 'purple', name: 'Purple', color: '#7b2cbf', clear: false, thickness: 3.0, w: 12 * IN, h: 12 * IN, qty: 1, forPieces: true },
      ],
      // what is glued on is cut from a taped sheet: L2 (to L1) and the gap parts (into the pocket) from
      // 467MP on one side; 3b from 468MP on both sides (to L3 in front, 3c behind), so 3c is plain and
      // its lip, where L2 slides, has no tape on it
      assign: { L1: 'clear', L2: TAPE_467.id, L3: 'clear', s3b: TAPE_468.id, s3c: 'clear', gap: TAPE_467.id },
      spacing: 1.5,
    },
    engrave: [{ text: '', size: 0.25 * IN, where: 'bottom' }],
    ui: { units: 'in', step: 1, reached: 1 },
  };
}

/** Clear acrylic with 467MP on one face, for L2 (stuck to L1) and the gap parts (stuck into the pocket). */
export const TAPE_467: Stock = { id: 'clear-467', name: 'Clear', color: 'clear', clear: true, thickness: 3.0, w: 12 * IN, h: 12 * IN, qty: 1, forPieces: false, tape: { product: '467MP', sides: 1 } };

/**
 * Clear acrylic with 468MP on both faces, for the 3b strips: stuck to L3 in front and to the plain 3c
 * strips behind. The two 5 mil layers deepen the cover's slot past 3b's own thickness, which is the
 * play L2's overhang slides in.
 */
export const TAPE_468: Stock = { id: 'clear-468', name: 'Clear', color: 'clear', clear: true, thickness: 3.0, w: 12 * IN, h: 12 * IN, qty: 1, forPieces: false, tape: { product: '468MP', sides: 2 } };

/** The one adhesive sheet of versions 1 and 2, which carried every glued-on clear part. */
const LEGACY_ADHESIVE: Stock = { id: 'clear-adhesive', name: 'Clear with adhesive', color: 'clear', clear: true, thickness: 3.0, w: 12 * IN, h: 12 * IN, qty: 2, forPieces: false, adhesive: true };

/**
 * The tape on the L4 border's sheet: glued to the cover's front. Its thickness enters no fit, so it
 * takes the thicker 468MP, which beds down over the glue lines and text engraved on L3 without
 * trapping air (that shows through the tinted border) and holds the small pieces harder.
 */
export const BORDER_TAPE: Tape = { product: '468MP', sides: 1 };

/** The taped version of tinted sheet `id` (the L4 border is cut from it), if the stock list has one. */
export const adhesiveFor = (p: Project, id: string): Stock | undefined => p.materials.stock.find((s) => s.tape && s.of === id);

/**
 * Keep a taped version of the L4 border's sheet in the stock list while the border is on (the
 * border is glued to the cover, so it is cut from it), and drop those no longer wanted. Changes `p` in place.
 */
export function syncAdhesiveSheets(p: Project): void {
  const st = p.materials.stock;
  const want = p.border.on ? borderStock(p) : '';
  const base = st.find((s) => s.id === want && !s.tape);
  for (let i = st.length - 1; i >= 0; i--) if (st[i].of && st[i].of !== base?.id) st.splice(i, 1);
  if (!base || adhesiveFor(p, base.id)) return;
  let id = `${base.id}-adhesive`;
  while (st.some((s) => s.id === id)) id += '+';
  st.push({ ...base, id, qty: 1, forPieces: false, tape: { ...BORDER_TAPE }, of: base.id });
}

/**
 * How the backing fits the cover's slot, front to back (mm). L2's overhang slides between L3's back
 * face and the front of 3c's lip; that slot is 3b plus the tape between L3 and the lip (on 3b's faces,
 * and on 3c's front if it has any). The pieces sit on L1 in the pocket, behind L2's tape. `pieces`:
 * the piece sheets in use.
 */
export function slotFit(p: Project, pieces: string[]): { slot: number; tape: number; l2Play: number; piecePlay: number; pieceThickness: number } {
  const st = (id: string) => p.materials.stock.find((s) => s.id === id);
  const a = p.materials.assign;
  const b = st(a.s3b),
    c = st(a.s3c);
  const tape = tapeLayer(b) * tapeSides(b) + (tapeSides(c) ? tapeLayer(c) : 0);
  const slot = (b?.thickness ?? NaN) + tape;
  const l2 = st(a.L2);
  const pieceThickness = pieces.length ? Math.max(...pieces.map((id) => st(id)?.thickness ?? NaN)) : 0;
  return {
    slot,
    tape,
    l2Play: slot - (l2?.thickness ?? NaN),
    piecePlay: slot + (tapeSides(l2) ? tapeLayer(l2) : 0) - pieceThickness,
    pieceThickness,
  };
}

/** One thickness rule for the cut list: `rule` in a line, `why` and the measured numbers, and whether it holds. */
export interface ThicknessRule {
  rule: string;
  why: string;
  ok: boolean;
}

/**
 * Which sheets must be no thicker than which others, with the tape counted, checked against the
 * measured thicknesses (the same limits as the build's warnings). `pieces`: the names' piece sheets
 * in use; `gaps`: whether there are gap parts.
 */
export function thicknessRules(p: Project, pieces: string[], gaps: boolean): ThicknessRule[] {
  const st = (id: string) => p.materials.stock.find((s) => s.id === id);
  const a = p.materials.assign;
  const th = (id: string) => st(id)?.thickness ?? NaN;
  const mm = (x: number) => (Number.isFinite(x) ? `${x.toFixed(2)} mm` : '?');
  const face = (id: string) => th(id) + (tapeSides(st(id)) ? tapeLayer(st(id)) : 0);
  const f = slotFit(p, pieces);
  const l2Tape = face(a.L2) - th(a.L2);
  const thickest = pieces.reduce((m, id) => (th(id) > th(m) ? id : m), pieces[0] ?? '');
  const pieceName = thickest ? `${st(thickest)?.name} ${mm(th(thickest))}` : 'none';
  const out: ThicknessRule[] = [
    {
      rule: `L2 frame ≤ 3b strips + ${mm(f.tape)}`,
      why: `L2 slides in the cover's slot: 3b plus the tape between L3 and 3c's lip. L2 ${mm(th(a.L2))}, slot ${mm(f.slot)}: ${mm(f.l2Play)} of play. Thicker, and the cover binds.`,
      ok: f.l2Play >= -1e-9,
    },
  ];
  if (pieces.length)
    out.push(
      {
        rule: `Every piece sheet ≤ 3b strips + ${mm(f.tape + (tapeSides(st(a.L2)) ? tapeLayer(st(a.L2)) : 0))}`,
        why: `The pieces sit on L1 under the cover, behind L2's tape. Thickest piece sheet ${pieceName}, room ${mm(f.pieceThickness + f.piecePlay)}. Thicker, and the cover binds.`,
        ok: f.piecePlay >= -1e-9,
      },
      {
        rule: `Every piece sheet ≤ L2 frame + ${mm(l2Tape + 0.05)}`,
        why: `L2's tape${l2Tape ? ` (${mm(l2Tape)})` : ''} plus 0.05 mm. Thickest piece sheet ${pieceName}, L2 ${mm(th(a.L2))}. Thicker, and the pieces stand proud of the frame.`,
        ok: f.pieceThickness <= face(a.L2) + 0.05,
      },
    );
  if (gaps)
    out.push({
      rule: 'Gap-part sheet = L2 frame, to within 0.05 mm (tape included)',
      why: `The gap parts sit in the pocket level with the frame and hold the pieces like its wall. Gap parts and tape ${mm(face(a.gap))}, L2 and tape ${mm(face(a.L2))}.`,
      ok: Math.abs(face(a.gap) - face(a.L2)) <= 0.05,
    });
  out.push({
    rule: 'L1 backing ≤ 3c strips + 0.05 mm',
    why: `3c flanks L1 and its lip hooks behind L2. L1 ${mm(th(a.L1))}, 3c ${mm(th(a.s3c))}. Thicker, and the lip won't seat.`,
    ok: th(a.s3c) + 0.05 >= th(a.L1),
  });
  return out;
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
    for (const r of ['L2', 's3b', 's3c', 'gap'] as const) if (r === 'gap' ? !m.assign?.gap : (p.version ?? 1) < 2) assign[r] = LEGACY_ADHESIVE.id;
    const sheet = stock.find((s) => s.id === LEGACY_ADHESIVE.id);
    // it now carries L2 and the strips as well as the gap parts: two sheets at least
    if (sheet) stock = stock.map((s) => (s === sheet ? { ...s, adhesive: true, qty: Math.max(s.qty, LEGACY_ADHESIVE.qty) } : s));
    else stock = [...stock, { ...LEGACY_ADHESIVE, ...(l2 ? { thickness: l2.thickness, w: l2.w, h: l2.h } : {}) }];
    p = { ...p, version: 2, materials: { ...m, stock, assign } };
  }
  // Version 3: a glued-on sheet names its tape. An "adhesive" sheet becomes 467MP on one side (L2 and
  // the gap parts stay on it); 3b moves to a sheet with 468MP on both sides, as thick as the one it was
  // on, and 3c to a plain sheet (L1's), so no tape is left bare on its lip.
  const m3 = p.materials;
  if (m3?.stock && (p.version ?? 1) < 3) {
    const assign = { ...d.materials.assign, ...m3.assign };
    let stock: Stock[] = m3.stock.map(({ adhesive, ...s }) =>
      adhesive && !s.tape ? { ...s, name: s.name.replace(/ with adhesive$/, ''), tape: { ...(s.of ? BORDER_TAPE : TAPE_467.tape!) } } : s,
    );
    const at = (id: string) => stock.find((s) => s.id === id);
    const was3b = at(assign.s3b);
    if (was3b?.tape) {
      let two = stock.find((s) => s.tape?.product === '468MP' && s.tape.sides === 2 && Math.abs(s.thickness - was3b.thickness) < 1e-9);
      if (!two) {
        let id = TAPE_468.id;
        while (at(id)) id += '+';
        two = { ...TAPE_468, id, thickness: was3b.thickness, w: was3b.w, h: was3b.h };
        stock = [...stock, two];
      }
      assign.s3b = two.id;
    }
    if (at(assign.s3c)?.tape) {
      const plain = [at(assign.L1), ...stock].find((s) => s && s.clear && !s.tape);
      if (plain) assign.s3c = plain.id;
    }
    p = { ...p, version: 3, materials: { ...m3, stock, assign } };
  }
  // Version 4: the L4 border's sheet moved from 467MP to 468MP on one side. One saved on the old default
  // moves with it; a sheet given some other tape by hand keeps it.
  const m4 = p.materials;
  if (m4?.stock && (p.version ?? 1) < 4) {
    const stock = m4.stock.map((s) => (s.of && s.tape?.product === '467MP' && s.tape.sides === 1 ? { ...s, tape: { ...BORDER_TAPE } } : s));
    p = { ...p, version: 4, materials: { ...m4, stock } };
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

/** Marks a settings file (as opposed to a whole project). */
export const SETTINGS_KIND = 'namejig-settings';

/** A settings file: the project's settings, from every step, without the design itself. */
export interface SettingsFile {
  kind: typeof SETTINGS_KIND;
  version: number;
  settings: Partial<Project>;
}

/**
 * The project's settings, without what belongs to this one design: the names, the letters reshaped
 * by hand, the pieces merged or coloured by hand (they are keyed to the pieces they were made on),
 * and where the user is in the steps (the units are kept).
 */
function settingsOf(p: Partial<Project>): Partial<Project> {
  const { names: _n, letterEdits: _e, ...s } = structuredClone(p);
  if (s.piecing) {
    const { merges: _m, mergeKey: _mk, ...piecing } = s.piecing;
    s.piecing = piecing as Project['piecing'];
  }
  if (s.colors) {
    const { overrides: _o, overrideKey: _ok, ...colors } = s.colors;
    s.colors = colors as Project['colors'];
  }
  if (s.ui) s.ui = { units: s.ui.units } as Project['ui'];
  return s;
}

/** The settings file for project `p`. */
export function exportSettings(p: Project): SettingsFile {
  return { kind: SETTINGS_KIND, version: p.version, settings: settingsOf(p) };
}

/** Is `data` a settings file (rather than a whole project)? */
export const isSettingsFile = (data: unknown): data is SettingsFile =>
  !!data && typeof data === 'object' && (data as SettingsFile).kind === SETTINGS_KIND && typeof (data as SettingsFile).settings === 'object';

/**
 * Project `cur` with the settings read from `data`: a settings file, or a whole project (a saved
 * project.json, whose names and hand edits are then left out). `cur` keeps its names, its letter,
 * merge and colour edits, and its place in the steps. A setting the file lacks takes its default,
 * and a file saved by an older version is brought up to date as a project would be.
 */
export function applySettings(cur: Project, data: unknown): Project {
  let s: Partial<Project>;
  if (isSettingsFile(data)) s = { version: data.version, ...data.settings };
  else if (data && typeof data === 'object' && !Array.isArray(data) && ['font', 'piecing', 'materials', 'frame'].some((k) => k in data)) s = data as Partial<Project>;
  else throw new Error('this is not a NameJig settings or project file');
  const out = migrate({ ...settingsOf(s), names: structuredClone(cur.names), letterEdits: structuredClone(cur.letterEdits) });
  out.piecing.merges = structuredClone(cur.piecing.merges);
  out.piecing.mergeKey = cur.piecing.mergeKey;
  out.colors.overrides = structuredClone(cur.colors.overrides);
  out.colors.overrideKey = cur.colors.overrideKey;
  out.ui.step = cur.ui.step;
  out.ui.reached = cur.ui.reached;
  syncAdhesiveSheets(out);
  return out;
}
