import { useEffect, useRef, useState } from 'preact/hooks';
import type { AcrylicScene } from './scene3d';
import { design, hoverGap, hoverPiece, knoblessPieces, project, showDropped, showKnoblessPieces, showShortJoints, showThinNecks, smallPieces, status, thinNeckMin, thinNecks, update, view, type View } from '../state';
import type { Connected, Design } from '../pipeline';
import { minKnobJoint } from '../geom/piecing/knobs';
import { borderStock, laidOutNames, nameChoices, nameColors, stockLabel, tapeText, thicknessRules, type Project } from '../model';
import { tongueXs } from '../geom/frame';
import type { Pt, Shape } from '../geom/types';
import type { GapInfo } from '../geom/gaps';
import { applyPlacement } from '../geom/nest';
import { polyLen } from '../geom/piecing/joints';
import { interiorPoint } from '../geom/connect';
import { P, lineD, bboxOf } from './svg';
import { fmtLen } from './controls';
import { LetterEditor, editCounts, justDragged, letterReshaped, resetShape, sendTo, type LetterRef } from './LetterEditor';

/** Fill for pieces before they are coloured (steps 2 and 3). */
export const UNCOLOURED = '#eadfc8';

export function stockColor(p: Project, id: string): string {
  if (!id) return UNCOLOURED;
  const s = p.materials.stock.find((x) => x.id === id);
  if (!s) return '#ccc';
  return s.clear ? '#dfeaf0' : s.color;
}

function part(d: Design, id: string): Shape[] {
  return d.partIndex[id]?.region ?? [];
}

function coverBox(d: Design, pad = 8) {
  const c = d.frame.cover;
  return `${c.x - pad} ${c.y - pad} ${c.w + 2 * pad} ${c.h + 2 * pad}`;
}

/** The cover, strips, backing and L2 frame, drawn under the name (steps 1–3 and the overview). */
function Backdrop({ d }: { d: Design }) {
  const strip = ['s3c-left', 's3c-right', 's3c-top', 's3b-left', 's3b-right', 's3b-top'];
  return (
    <>
      <P shapes={part(d, 'L3')} fill="#f6f9fb" stroke="#9ab" stroke-width="0.4" />
      {strip.map((id) => (
        <P shapes={part(d, id)} fill="#cfe0ea" fill-opacity="0.5" stroke="#9ab" stroke-width="0.25" stroke-dasharray="2 1.5" />
      ))}
      <P shapes={part(d, 'L1')} fill="none" stroke="#7a8" stroke-width="0.3" stroke-dasharray="1 1" />
      <defs>
        <pattern id="emptyHatch" patternUnits="userSpaceOnUse" width="2.2" height="2.2" patternTransform="rotate(45)">
          <rect width="2.2" height="2.2" fill={EMPTY_BG} />
          <line x1="0" y1="0" x2="0" y2="2.2" stroke={EMPTY_LINE} stroke-width="0.5" />
        </pattern>
      </defs>
      {/* the frame's inner rings: the pocket (its holes are filled by the glued-in gaps, drawn over it) and the hanging holes */}
      <P shapes={l2Frame(d).flatMap((s) => s.holes.map((h) => ({ outer: h, holes: [] })))} fill="url(#emptyHatch)" />
      <P shapes={l2Frame(d)} fill={L2_FILL} stroke="#678" stroke-width="0.35" />
      <Gaps d={d} />
      {/* the L4 border, on the cover's front (its pieces, once cut, are drawn over this) */}
      {d.border && (
        <P shapes={[d.border.ring]} fill={stockColor(project.value, d.border.color)} fill-opacity="0.45" stroke="#555" stroke-width="0.3" stroke-dasharray="2 1.5" />
      )}
    </>
  );
}

/** L2's frame (without the glued-in gaps). */
const l2Frame = (d: Design): Shape[] => part(d, 'L2');
/** All of the L2 layer as assembled: the frame and the gaps glued into its pocket. */
const l2Layer = (d: Design): Shape[] => [...part(d, 'L2'), ...(d.gaps ?? []).map((g) => g.shape)];

/** Where a gap sits: inside a letter (a counter) or between letters. */
const gapWhere = (g: GapInfo) => (g.inLetter ? 'inside a letter' : 'between letters');

/** Gaps (the name's holes, between letters and inside them): L2 stock cut out and glued into the pocket, drawn solid with a dashed cut line. */
function Gaps({ d }: { d: Design }) {
  const hover = hoverGap.value;
  return (
    <>
      <defs>
        <pattern id="gapDots" patternUnits="userSpaceOnUse" width="1.8" height="1.8">
          <rect width="1.8" height="1.8" fill={GAP_FILL} />
          <circle cx="0.9" cy="0.9" r="0.28" fill={GAP_LINE} fill-opacity="0.55" />
        </pattern>
      </defs>
      {(d.gaps ?? []).map((g, i) => (
        <P
          shapes={[g.shape]}
          fill="url(#gapDots)"
          stroke={hover === i ? '#000' : GAP_LINE}
          stroke-width={hover === i ? 0.6 : 0.4}
          stroke-dasharray={hover === i ? undefined : '1.2 0.7'}
          onMouseEnter={() => (hoverGap.value = i)}
          onMouseLeave={() => (hoverGap.value = -1)}
        >
          <title>
            Gap {i + 1} {gapWhere(g)}: cut from the L2 sheet and glued into the pocket
          </title>
        </P>
      ))}
    </>
  );
}

const gapThin = (neck: number | null) => neck !== null && neck < (project.value.frame.minWeb || 0);

/** The hovered gap's size and narrowest neck, for a view bar (null when no gap is hovered). */
function gapStatus(d: Design) {
  const g = d.gaps?.[hoverGap.value];
  if (!g) return null;
  return (
    <b class="hoverdims">
      Gap {hoverGap.value + 1} {gapWhere(g)}: {fmtLen(g.w)} × {fmtLen(g.h)} ·{' '}
      {g.neck === null ? (
        `no neck, ${fmtLen(g.thick)} at its thickest`
      ) : (
        <span class={gapThin(g.neck) ? 'warn' : undefined} title={gapThin(g.neck) ? `Thinner than the min frame neck (${fmtLen(project.value.frame.minWeb)}): it may snap` : undefined}>
          narrowest neck {fmtLen(g.neck, 2)}
        </span>
      )}
    </b>
  );
}

/** The hovered gap: its bounding box, and its narrowest neck ringed. */
function GapHover({ d }: { d: Design }) {
  const g = d.gaps?.[hoverGap.value];
  if (!g) return null;
  const fs = d.frame.cover.w / 60;
  return (
    <g pointer-events="none">
      <PieceDims b={bboxOf([g.shape])} fs={fs} />
      {g.neckAt && g.neck !== null && <NeckMark at={g.neckAt} neck={g.neck} color={gapThin(g.neck) ? DROPPED : NECK} fs={fs} label />}
    </g>
  );
}

/** A neck ringed (a circle as wide as the neck, so tiny ones stay visible), optionally labelled with its width. */
function NeckMark({ at, neck, color, fs, label }: { at: Pt; neck: number; color: string; fs: number; label?: boolean }) {
  const r = Math.max(neck / 2, 0.6);
  const halo = { stroke: '#fff', 'stroke-width': fs * 0.25, 'paint-order': 'stroke', 'stroke-linejoin': 'round' } as const;
  return (
    <g pointer-events="none">
      <circle cx={at.x} cy={at.y} r={r} fill={color} fill-opacity="0.35" stroke="#fff" stroke-width="0.9" />
      <circle cx={at.x} cy={at.y} r={r} fill="none" stroke={color} stroke-width="0.45" />
      {label && (
        <text x={at.x} y={at.y + r + fs * 1.05} font-size={fs * 0.85} font-weight="600" text-anchor="middle" fill={color} {...halo}>
          neck {fmtLen(neck, 2)}
        </text>
      )}
    </g>
  );
}

/** The L4 border's glue lines engraved on L3: orange, like their laser layer, apart from the blue text. */
const GLUE_LINE = '#e67e00';

/** The engraving seen through the cover, drawn over the name. */
function Overlay({ d }: { d: Design }) {
  // the text only (not the border's glue lines, which lie under its pieces), as seen from the front
  const frontEngrave = d.text ?? [];
  return (
    <>
      <P shapes={frontEngrave} fill="#3a6fd8" fill-opacity="0.7" />
      {showDropped.value && <DroppedMarks shapes={d.dropped ?? []} />}
      <GapHover d={d} />
    </>
  );
}

/** The thin-necked parts cut out of the L2 frame: filled and ringed, since they can be tiny. */
function DroppedMarks({ shapes }: { shapes: Shape[] }) {
  return (
    <g pointer-events="none">
      <P shapes={shapes} fill={DROPPED} fill-opacity="0.45" stroke="#fff" stroke-width="1.4" />
      <P shapes={shapes} fill="none" stroke={DROPPED} stroke-width="0.7" />
      {shapes.map((s) => {
        const b = bboxOf([s]);
        const diag = Math.hypot(b.w, b.h);
        // only the small ones need a ring to be found
        if (diag > 20) return null;
        const r = Math.max(3.5, diag / 2 + 2);
        return (
          <>
            <circle cx={(b.x0 + b.x1) / 2} cy={(b.y0 + b.y1) / 2} r={r} fill="none" stroke="#fff" stroke-width="1.6" />
            <circle cx={(b.x0 + b.x1) / 2} cy={(b.y0 + b.y1) / 2} r={r} fill="none" stroke={DROPPED} stroke-width="0.8" />
          </>
        );
      })}
    </g>
  );
}

/** Regions (words or pieces) as coloured shapes, with hover dimensions and optional numbers. */
function Regions(props: { d: Design; items: { shapes: Shape[]; color: string }[]; nums: boolean; onClick?: (i: number) => void; dim?: boolean; sel?: number; near?: number[] }) {
  const { d, items, nums } = props;
  const p = project.value;
  const hover = hoverPiece.value;
  const hb = hover >= 0 && items[hover] ? bboxOf(items[hover].shapes) : null;
  return (
    <>
      {items.map((it, i) => (
        <P
          shapes={it.shapes}
          fill={stockColor(p, it.color)}
          fill-opacity={hover === i ? 1 : props.dim ? 0.3 : 0.88}
          stroke={hover === i ? '#000' : '#333'}
          stroke-width={hover === i ? 0.6 : 0.3}
          style={props.onClick ? { cursor: 'pointer' } : undefined}
          onClick={props.onClick && (() => props.onClick!(i))}
          onMouseEnter={() => (hoverPiece.value = i)}
          onMouseLeave={() => (hoverPiece.value = -1)}
        />
      ))}
      {props.sel !== undefined && props.sel >= 0 && items[props.sel] && (
        <g pointer-events="none">
          {(props.near ?? []).map((i) => items[i] && <P shapes={items[i].shapes} fill="none" stroke={SELECT} stroke-width="0.6" stroke-dasharray="1.4 1" />)}
          <P shapes={items[props.sel].shapes} fill="none" stroke="#fff" stroke-width="1.6" />
          <P shapes={items[props.sel].shapes} fill="none" stroke={SELECT} stroke-width="0.9" />
        </g>
      )}
      {hb && <PieceDims b={hb} fs={d.frame.cover.w / 60} />}
      {nums &&
        items.map((it, i) => {
          const b = bboxOf(it.shapes);
          return (
            <text x={(b.x0 + b.x1) / 2} y={(b.y0 + b.y1) / 2} font-size="4" text-anchor="middle" dominant-baseline="middle" pointer-events="none">
              {i + 1}
            </text>
          );
        })}
    </>
  );
}

/** The outer size of each layer's sheet: L1 backing, L2 frame (L1 plus the overhang each side), L3 cover. */
function SheetSizes({ d }: { d: Design }) {
  const l2 = bboxOf(part(d, 'L2'));
  const dims = (w: number, h: number) => `${fmtLen(w)} × ${fmtLen(h)}`;
  return (
    <>
      <span title="L1 backing">L1 {dims(d.W, d.H)}</span> · <span title="L2 frame: L1 plus the overhang on each side">L2 {dims(l2.w, l2.h)}</span> ·{' '}
      <span title="L3 cover: past L2 by the strip each side, the crossbar on top and the tongue strip below">L3 {dims(d.coverSize.w, d.coverSize.h)}</span>
    </>
  );
}

/** Step 1: the names in their pocket, one colour per word. In "edit letters", drag a letter's nodes to reshape it. */
export function WordsView() {
  const d = design.value!;
  const p = project.value;
  const svg = useRef<SVGSVGElement>(null);
  const [editing, setEditing] = useState(false);
  const [sel, setSel] = useState<LetterRef | null>(null);
  const hover = hoverPiece.value;
  const w = d.words[hover];
  const hb = w ? bboxOf(w.shapes) : null;
  const text = (i: number) => {
    const wd = d.words[i];
    const g = d.sil.glyphs.filter((x) => x.name === wd.name && (wd.word < 0 || x.word === wd.word)).map((x) => x.char);
    return g.join('');
  };
  const selGlyph = sel && d.sil.glyphs.find((g) => g.name === sel.name && g.index === sel.index);
  const counts = editCounts(p);
  const status = () => {
    if (!editing)
      return gapStatus(d) ?? (hb ? (
        <b class="hoverdims">
          {text(hover)}: {fmtLen(hb.w)} × {fmtLen(hb.h)}
        </b>
      ) : d.approx ? (
        <span class="warn">quick estimate, working out the exact welds…</span>
      ) : (
        'hover a word or a gap for its size'
      ));
    if (!selGlyph) return 'click a letter to reshape it';
    const l = sel!;
    const act = (label: string, title: string, f: () => void) => (
      <>
        {' · '}
        <button class="linkish" title={title} onClick={f}>
          {label}
        </button>
      </>
    );
    return (
      <>
        <b>“{selGlyph.char}”</b>
        {selGlyph.z > 0 ? ' (in front)' : selGlyph.z < 0 ? ' (behind)' : ''}: drag a node to reshape it · double-click a node to put it back
        {act('send to front', 'Where this letter overlaps others, it is on top: the overlap belongs to its word (and its pieces)', () => sendTo(l, 'front'))}
        {act('send to back', 'Where this letter overlaps others, they are on top: the overlap belongs to their words', () => sendTo(l, 'back'))}
        {letterReshaped(p, l) && act('reset to original shape', "Put every node of this letter back where the font has it", () => resetShape(l))}
      </>
    );
  };
  return (
    <div class="viewwrap">
      <div class="viewbar">
        <label title="Reshape letters by dragging the nodes of their outlines, e.g. to fill a small gap">
          <input
            type="checkbox"
            checked={editing}
            onChange={() => {
              setEditing(!editing);
              setSel(null);
              hoverPiece.value = -1;
            }}
          />{' '}
          edit letters
        </label>
        <span class="muted">
          {d.words.length} word{d.words.length === 1 ? '' : 's'} · <SheetSizes d={d} /> · cap height {fmtLen(d.sil.capHeight)}
          {counts.live > 0 && ` · ${counts.live} letter${counts.live === 1 ? '' : 's'} edited`} · {status()}
        </span>
      </div>
      <svg class="canvas" ref={svg} viewBox={coverBox(d)} preserveAspectRatio="xMidYMid meet" onClick={() => editing && !justDragged() && setSel(null)}>
        <Backdrop d={d} />
        {/* while editing, the letters take the pointer: no word hover */}
        <g pointer-events={editing ? 'none' : undefined}>
          <Regions d={d} items={d.words} nums={false} dim={editing && !!selGlyph} />
        </g>
        {/* letters reshaped by hand: subtle stripes, across the way of the empty-space hatching */}
        <defs>
          <pattern id="reshapedStripe" patternUnits="userSpaceOnUse" width="3" height="3" patternTransform="rotate(-45)">
            <line x1="0" y1="0" x2="0" y2="3" stroke="#fff" stroke-width="0.9" stroke-opacity="0.45" />
          </pattern>
        </defs>
        <P shapes={d.sil.glyphs.flatMap((g) => g.visible ?? [])} fill="url(#reshapedStripe)" pointer-events="none" />
        <Overlay d={d} />
        {editing && <LetterEditor d={d} svg={svg} sel={sel} onSelect={setSel} />}
      </svg>
    </div>
  );
}

/** How many pieces and joints, split into the names' and the L4 border's when the border is on. */
function Counts({ pieces, joints, border }: { pieces: number; joints: number; border: { pieces: number; joints: number } | null }) {
  if (!border)
    return (
      <>
        {pieces} pieces · {joints} joints
      </>
    );
  return (
    <>
      Names: {pieces - border.pieces} pieces · {joints - border.joints} joints · Border: {border.pieces} pieces · {border.joints} joints
    </>
  );
}

/** Step 2: the pieces as cut, before any connectors. Click a piece, then a neighbour, to merge them. */
export function SegmentsView() {
  const d = design.value!;
  const [nums, setNums] = useState(false);
  const [sel, setSel] = useState(-1);
  const seg = d.seg;
  // a selection is an index into the pieces on screen: drop it when they change
  useEffect(() => setSel(-1), [seg]);
  if (!seg) return <Building />;
  const hover = hoverPiece.value;
  const hb = hover >= 0 && seg.pieces[hover] ? bboxOf([seg.pieces[hover].shape]) : null;
  // pieces under the sidebar's small-piece threshold, when that highlight is on
  const small = [...smallPieces(seg.pieces.map((pc) => bboxOf([pc.shape])))];
  // joints too short for any knob (the length the sidebar shows), when that highlight is on
  const minJoint = minKnobJoint({ minNeck: project.value.piecing.knobNeck, minWall: project.value.piecing.minWall, lockMargin: project.value.piecing.lockMargin });
  const shortCuts = showShortJoints.value ? seg.joints.filter((j) => j.length < minJoint).map((j) => j.pts) : [];
  // pieces none of whose joints is long enough for a knob, when that highlight is on
  const knobless = showKnoblessPieces.value ? [...knoblessPieces(seg.joints, minJoint)] : [];
  // pieces the selected one may merge with: its neighbours (of its own name, in single colour mode)
  const sameName = (a: number, b: number) => !project.value.singleColor || seg.pieces[a].name === seg.pieces[b].name;
  const near = sel >= 0 ? seg.neighbors[sel].filter((j) => sameName(sel, j)) : [];
  const click = (i: number) => {
    if (sel < 0 || sel === i || !near.includes(i)) return setSel(sel === i ? -1 : i);
    const pair: [number, number] = [seg.members[sel][0], seg.members[i][0]];
    setSel(-1);
    update((q) => {
      if (q.piecing.mergeKey !== seg.key) {
        q.piecing.merges = [];
        q.piecing.mergeKey = seg.key;
      }
      q.piecing.merges.push(pair);
    });
  };
  const nBorder = seg.pieces.filter((pc) => pc.border).length;
  const hint =
    sel >= 0
      ? `Piece ${sel + 1} selected: click a dashed neighbour to merge them, or it again to let go`
      : 'click a piece, then a neighbour, to merge them · straight cuts for now: connectors come in step 3';
  return (
    <div class="viewwrap">
      <div class="viewbar">
        <label>
          <input type="checkbox" checked={nums} onChange={() => setNums(!nums)} /> piece numbers
        </label>
        <span class="muted">
          <Counts pieces={seg.pieces.length} joints={seg.jointCount} border={nBorder ? { pieces: nBorder, joints: seg.borderJoints } : null} />
          {seg.merged ? ` · ${seg.merged} merged by hand` : ''} · L1 {fmtLen(d.W)} × {fmtLen(d.H)} ·{' '}
          {gapStatus(d) ??
            (hb && sel < 0 ? (
              <b class="hoverdims">
                Piece {hover + 1}: {fmtLen(hb.w)} × {fmtLen(hb.h)}
              </b>
            ) : (
              hint
            ))}
        </span>
      </div>
      <svg class="canvas" viewBox={coverBox(d)} preserveAspectRatio="xMidYMid meet">
        <Backdrop d={d} />
        <Regions
          d={d}
          items={seg.pieces.map((pc) => ({ shapes: [pc.shape], color: pc.color }))}
          nums={nums}
          onClick={click}
          sel={sel}
          near={near}
          dim={small.length > 0 || shortCuts.length > 0 || knobless.length > 0}
        />
        {/* where pieces were merged by hand: the cuts that are gone */}
        <P shapes={seg.seams} fill="none" stroke="#fff" stroke-width="0.35" stroke-opacity="0.9" stroke-dasharray="0.8 0.8" pointer-events="none" />
        {small.length > 0 && (
          <g pointer-events="none">
            <P shapes={small.map((i) => seg.pieces[i].shape)} fill={SMALL_PIECE} fill-opacity="0.35" stroke="#fff" stroke-width="1.4" />
            <P shapes={small.map((i) => seg.pieces[i].shape)} fill="none" stroke={SMALL_PIECE} stroke-width="0.7" />
          </g>
        )}
        {knobless.length > 0 && <PieceMarks shapes={knobless.map((i) => seg.pieces[i].shape)} color={KNOBLESS_PIECE} />}
        <Overlay d={d} />
        <g pointer-events="none">
          {shortCuts.map((c) => (
            <JointMark pts={c} color={SHORT_JOINT} />
          ))}
        </g>
      </svg>
    </div>
  );
}

/** Steps 3 and 4: the final pieces with their connectors, and what the connectors changed. */
/**
 * The final pieces. `connectors` (step 3): uncoloured, with what the connectors left undone.
 * `colours` (step 4): coloured; click a piece to change its colour. `overview` (step 5): both.
 */
export function DesignView({ mode }: { mode: 'connectors' | 'colours' | 'overview' }) {
  const d = design.value as Connected;
  const p = project.value;
  const [nums, setNums] = useState(false);
  const [showFailed, setShowFailed] = useState(false);
  const [showLock, setShowLock] = useState(false);
  const [showPremerge, setShowPremerge] = useState(false);
  const [showClash, setShowClash] = useState(false);
  const r = d.pieceResult;
  const lockPieces = r.lock.movable;
  const noKnob = r.failedCuts.length + r.plainCuts.length;
  const merged = r.premerge.length - d.pieces.length;
  const knobs = mode !== 'colours';
  const colours = mode !== 'connectors' && !!d.minColors;
  const clash = colours ? [...new Set(d.colorConflicts.flat())] : [];
  // the sidebar's highlight checkboxes are in step 3 only: later steps that reuse this view don't show their highlights
  const step3 = mode === 'connectors';
  // joints too short for any knob (the length the sidebar shows), when that highlight is on
  const shortCuts = step3 && showShortJoints.value ? r.shortCuts : [];
  // pieces whose narrowest neck is under the sidebar's threshold, when that highlight is on
  const thin = step3 ? [...thinNecks(r.necks)] : [];
  // pieces none of whose joints is long enough for a knob, when that highlight is on
  const knobless = step3 && showKnoblessPieces.value ? [...knoblessPieces(r.jointLens, r.minJoint)] : [];
  // fade the pieces while a problem overlay is on, so the highlights stand out
  const dim =
    (knobs && ((showFailed && noKnob > 0) || (showLock && lockPieces.length > 0) || shortCuts.length > 0 || thin.length > 0 || knobless.length > 0)) || (showClash && clash.length > 0);
  // step through the colours of the piece's name that none of its neighbours wear (all of them if every one is taken);
  // in single colour mode the whole name changes, through the colours no other name wears
  const cycle = (i: number) => {
    // the border is all one colour: step it through the tinted sheets (the names give up the one it takes)
    if (d.pieces[i].border) {
      const opts = p.materials.stock.filter((s) => !s.clear && !s.tape).map((s) => s.id);
      const next = opts[(opts.indexOf(borderStock(p)) + 1) % opts.length];
      if (next && next !== borderStock(p)) update((q) => void (q.border.color = next));
      return;
    }
    const name = d.pieces[i].name;
    const n = laidOutNames(p)[name] ?? -1;
    // single colour mode steps through every colour the name may wear, not just the one picked for it
    const palette = p.singleColor ? nameChoices(p, n) : nameColors(p, n);
    if (!palette.length) return;
    const cur = d.pieces[i].color;
    const taken = new Set(p.singleColor ? d.pieces.filter((pc) => pc.name !== name).map((pc) => pc.color) : r.neighbors[i].map((j) => d.pieces[j].color));
    const free = palette.filter((c) => !taken.has(c));
    const ring = free.length ? free : palette;
    const at = palette.indexOf(cur);
    let next = cur;
    for (let k = 1; k <= palette.length; k++) {
      const c = palette[(at + k) % palette.length];
      if (ring.includes(c)) {
        next = c;
        break;
      }
    }
    if (next === cur) return;
    // single colour mode: pick it for the name, and every other name the colour it wears now, so only this name changes
    if (p.singleColor) {
      const names = laidOutNames(p);
      update((q) => {
        q.colors.pick = q.names.map((_, k) => q.colors.pick[k] ?? '');
        for (const pc of d.pieces) if (!pc.border && names[pc.name] !== undefined) q.colors.pick[names[pc.name]] = pc.color;
        q.colors.pick[n] = next;
      });
      return;
    }
    // pin every piece to the colour it shows now, so the click changes this piece and nothing else
    update((q) => {
      const mine = (k: number) => (p.singleColor ? d.pieces[k].name === name : k === i);
      q.colors.overrides = Object.fromEntries(d.pieces.map((pc, k) => [String(k), mine(k) ? next : pc.color]));
      q.colors.overrideKey = d.pieceKey;
    });
  };
  const hover = hoverPiece.value;
  const hb = hover >= 0 && d.pieces[hover] ? bboxOf([d.pieces[hover].shape]) : null;
  // the hovered piece's narrowest neck, shown with the connectors (steps 3 and 5)
  const hn = knobs && hb ? r.necks[hover] : null;
  const neckColor = (n: number) => (step3 && showThinNecks.value && n < thinNeckMin.value ? THIN_NECK : NECK);
  const fs = d.frame.cover.w / 60;
  return (
    <div class="viewwrap">
      <div class="viewbar">
        <label>
          <input type="checkbox" checked={nums} onChange={() => setNums(!nums)} /> piece numbers
        </label>
        {knobs && (
          <>
        <Toggle
          on={showFailed}
          set={setShowFailed}
          color={FAILED}
          count={noKnob}
          label={r.failedCuts.length ? `${noKnob} · ${r.failedCuts.length} failed` : undefined}
          title={`Every joint without a knob (hover one for its length). Thick: ${r.failedCuts.length} long enough to need a unique locking knob, but none fits. Thin: ${r.plainCuts.length} cuts that are allowed to stay plain (too short for a knob, between two words, or accepted because every piece is still locked).`}
        >
          no-knob joints
        </Toggle>
        <Toggle on={showLock} set={setShowLock} color={LOCK} count={lockPieces.length} title="Pieces that can slide or turn into an empty space (a hole too small to glue in, or a part of the frame cut away), and the knobless joints beside them">
          movable pieces
        </Toggle>
        <Toggle
          on={showPremerge}
          set={setShowPremerge}
          color={PREMERGE}
          count={merged}
          title="Outlines of the step-2 pieces: where they differ from the pieces here, pieces were merged because a joint between them got no unique locking knob"
        >
          merged
        </Toggle>
          </>
        )}
        {colours && (
          <Toggle on={showClash} set={setShowClash} color={CLASH} count={clash.length} title="Touching pieces that share a colour">
            same-colour neighbours
          </Toggle>
        )}
        <span class="muted">
          <Counts pieces={d.pieces.length} joints={r.jointCount} border={r.border} /> ·{' '}
          {colours && d.minColors && (
            <>
              <span title="Fewest colours that keep every pair of touching pieces different, for this layout">
                min {d.minColors.exact ? '' : '≤ '}
                {d.minColors.k} colours
              </span>{' '}
              ·{' '}
            </>
          )}
          L1 {fmtLen(d.W)} × {fmtLen(d.H)} ·{' '}
          {gapStatus(d) ??
            (hb ? (
              <b class="hoverdims">
                Piece {hover + 1}: {fmtLen(hb.w)} × {fmtLen(hb.h)}
                {hn && (hn.neck === null ? ' · no narrow neck' : <> · narrowest neck <span style={{ color: neckColor(hn.neck) }}>{fmtLen(hn.neck, 2)}</span></>)}
              </b>
            ) : mode === 'colours' ? (
              'click a piece to change its colour'
            ) : mode === 'connectors' ? (
              'pieces are uncoloured until step 4'
            ) : (
              'hover a piece for its size'
            ))}
        </span>
      </div>
      <svg class="canvas" viewBox={coverBox(d)} preserveAspectRatio="xMidYMid meet">
        <Backdrop d={d} />
        <Regions
          d={d}
          items={d.pieces.map((pc) => ({ shapes: [pc.shape], color: colours ? pc.color : '' }))}
          nums={nums}
          onClick={mode === 'colours' ? cycle : undefined}
          dim={dim}
        />
        <Overlay d={d} />
        <g pointer-events="none">
          {showClash && clash.length > 0 && (
            <P shapes={clash.map((i) => d.pieces[i].shape)} fill="none" stroke={CLASH} stroke-width="1" />
          )}
          {knobs && showPremerge && (
            <>
              <P shapes={r.premerge} fill="none" stroke="#fff" stroke-width="1.1" stroke-opacity="0.85" />
              <P shapes={r.premerge} fill="none" stroke={PREMERGE} stroke-width="0.5" stroke-dasharray="1.6 1" />
            </>
          )}
          {knobs && showLock && (
            <>
              <P shapes={lockPieces.map((i) => d.pieces[i]?.shape).filter(Boolean)} fill={LOCK} fill-opacity="0.55" stroke={LOCK} stroke-width="1" />
              {r.lockCuts.map((c) => (
                <JointMark pts={c} color={LOCK} />
              ))}
            </>
          )}
          {knobs &&
            showFailed &&
            r.plainCuts.map((c) => (
              <>
                <path d={lineD(c)} stroke="#fff" stroke-width="1.6" stroke-linecap="round" fill="none" />
                <path d={lineD(c)} stroke={FAILED} stroke-width="0.8" stroke-opacity="0.75" stroke-linecap="round" fill="none" />
              </>
            ))}
          {knobs && showFailed && r.failedCuts.map((c) => <JointMark pts={c} color={FAILED} />)}
          {knobless.length > 0 && <PieceMarks shapes={knobless.map((i) => d.pieces[i].shape)} color={KNOBLESS_PIECE} />}
          {shortCuts.map((c) => (
            <JointMark pts={c} color={SHORT_JOINT} />
          ))}
          {thin.length > 0 && (
            <>
              <P shapes={thin.map((i) => d.pieces[i].shape)} fill={THIN_NECK} fill-opacity="0.35" stroke="#fff" stroke-width="1.4" />
              <P shapes={thin.map((i) => d.pieces[i].shape)} fill="none" stroke={THIN_NECK} stroke-width="0.7" />
              {thin.map((i) => {
                const n = r.necks[i];
                return n.at && n.neck !== null && i !== hover && <NeckMark at={n.at} neck={n.neck} color={THIN_NECK} fs={fs} />;
              })}
            </>
          )}
          {hn?.at && hn.neck !== null && <NeckMark at={hn.at} neck={hn.neck} color={neckColor(hn.neck)} fs={fs} label />}
        </g>
      </svg>
    </div>
  );
}

const FAILED = '#d0108a';
export const SHORT_JOINT = '#00897b';
const SELECT = '#1f5fd6';
const LOCK = '#f07800';
const CLASH = '#e0004d';
const PREMERGE = '#1f5fd6';
export const DROPPED = '#8e24aa';
export const SMALL_PIECE = '#e53935';
export const THIN_NECK = '#c62828';
export const KNOBLESS_PIECE = '#5e35b1';
// design view: the L2 frame is solid; the empty spaces in it are hatched
const L2_FILL = '#dde7ee';
const EMPTY_BG = '#fbfcfd';
const EMPTY_LINE = '#b9c6d0';
// gaps (between letters and inside them): L2 stock glued into the pocket
const GAP_FILL = '#c4d7e6';
const GAP_LINE = '#3d6a8e';
const NECK = '#e0661a';

function Toggle(props: { on: boolean; set: (v: boolean) => void; color: string; count: number; label?: string; title: string; children: preact.ComponentChildren }) {
  const disabled = props.count === 0 && !props.on;
  return (
    <label title={props.title} class={disabled ? 'muted' : undefined}>
      <input type="checkbox" checked={props.on} disabled={disabled} onChange={() => props.set(!props.on)} />{' '}
      <span class="swatch" style={{ background: props.color }} /> {props.children} ({props.label ?? props.count})
    </label>
  );
}

/** Highlighted pieces: a translucent fill with a white halo under a coloured outline. */
function PieceMarks({ shapes, color }: { shapes: Shape[]; color: string }) {
  return (
    <g pointer-events="none">
      <P shapes={shapes} fill={color} fill-opacity="0.35" stroke="#fff" stroke-width="1.4" />
      <P shapes={shapes} fill="none" stroke={color} stroke-width="0.7" />
    </g>
  );
}

/** A joint's cut drawn thick; hover it for its length. */
function JointMark({ pts, color }: { pts: Pt[]; color: string }) {
  const [hot, setHot] = useState(false);
  const d = design.value;
  const m = pts[Math.floor(pts.length / 2)];
  const fs = d ? d.frame.cover.w / 60 : 4;
  return (
    <>
      <path d={lineD(pts)} stroke="#fff" stroke-width={hot ? 3.4 : 2.6} stroke-linecap="round" fill="none" />
      <path d={lineD(pts)} stroke={color} stroke-width={hot ? 2.4 : 1.6} stroke-linecap="round" fill="none" />
      {/* a wider, invisible line to catch the pointer (the overlay group around it ignores the pointer) */}
      <path
        d={lineD(pts)}
        stroke="transparent"
        stroke-width="4"
        stroke-linecap="round"
        fill="none"
        pointer-events="stroke"
        onMouseEnter={() => setHot(true)}
        onMouseLeave={() => setHot(false)}
      />
      {hot && m && (
        <text
          x={m.x}
          y={m.y - fs * 0.9}
          font-size={fs}
          font-weight="600"
          text-anchor="middle"
          fill="#111"
          stroke="#fff"
          stroke-width={fs * 0.25}
          stroke-linejoin="round"
          paint-order="stroke"
          pointer-events="none"
        >
          {fmtLen(polyLen(pts))}
        </text>
      )}
    </>
  );
}

/** Dashed bounding box with width/height labels for the hovered piece. */
function PieceDims({ b, fs }: { b: ReturnType<typeof bboxOf>; fs: number }) {
  const gap = fs * 0.35;
  const halo = { stroke: '#fff', 'stroke-width': fs * 0.25, 'paint-order': 'stroke', 'stroke-linejoin': 'round' } as const;
  return (
    <g pointer-events="none" font-size={fs} fill="#111" font-weight="600">
      <rect x={b.x0} y={b.y0} width={b.w} height={b.h} fill="none" stroke="#111" stroke-width="0.3" stroke-dasharray="1.2 0.8" />
      <text x={(b.x0 + b.x1) / 2} y={b.y0 - gap} text-anchor="middle" {...halo}>
        {fmtLen(b.w)}
      </text>
      <text x={b.x1 + gap} y={(b.y0 + b.y1) / 2} text-anchor="start" dominant-baseline="middle" {...halo}>
        {fmtLen(b.h)}
      </text>
    </g>
  );
}

export function SuncatcherView() {
  const d = design.value!;
  const p = project.value;
  const c = d.frame.cover;
  const holes = d.frame.holes;
  return (
    <div class="viewwrap sun">
      <svg class="canvas" viewBox={`${c.x - 30} ${c.y - 60} ${c.w + 60} ${c.h + 90}`} preserveAspectRatio="xMidYMid meet">
        <defs>
          <radialGradient id="sky" cx="30%" cy="20%" r="90%">
            <stop offset="0%" stop-color="#fffbe6" />
            <stop offset="45%" stop-color="#cfe6f7" />
            <stop offset="100%" stop-color="#7aa7c7" />
          </radialGradient>
          <filter id="glow" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="1.6" result="b" />
            <feMerge>
              <feMergeNode in="b" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
          <linearGradient id="sheen" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#fff" stop-opacity="0.35" />
            <stop offset="40%" stop-color="#fff" stop-opacity="0" />
            <stop offset="100%" stop-color="#fff" stop-opacity="0.12" />
          </linearGradient>
        </defs>
        <rect x={c.x - 30} y={c.y - 60} width={c.w + 60} height={c.h + 90} fill="url(#sky)" />
        {holes.map((h) => (
          <path d={`M${h.x} ${h.y} L${c.x + c.w / 2} ${c.y - 55}`} stroke="#6b5b45" stroke-width="0.6" />
        ))}
        <rect x={c.x} y={c.y} width={c.w} height={c.h} fill="#fff" fill-opacity="0.08" stroke="#fff" stroke-opacity="0.8" stroke-width="0.5" rx="0.6" />
        <P shapes={l2Layer(d)} fill="#fff" fill-opacity="0.12" stroke="#fff" stroke-opacity="0.7" stroke-width="0.35" />
        <g filter="url(#glow)">
          {d.pieces.map((pc) => (
            <P shapes={[pc.shape]} fill={stockColor(p, pc.color)} fill-opacity="0.72" stroke="#fff" stroke-opacity="0.55" stroke-width="0.25" />
          ))}
        </g>
        <rect x={c.x} y={c.y} width={c.w} height={c.h} fill="url(#sheen)" />
        {holes.map((h) => (
          <circle cx={h.x} cy={h.y} r={p.frame.holes.dia / 2} fill="#7aa7c7" stroke="#fff" stroke-width="0.3" />
        ))}
      </svg>
    </div>
  );
}

/** Drag to rotate, scroll to zoom, right-drag to pan. three.js is loaded on first use. */
export function AcrylicView() {
  const d = design.value!;
  const p = project.value;
  const host = useRef<HTMLDivElement>(null);
  const [sc, setSc] = useState<AcrylicScene | null>(null);
  const [failed, setFailed] = useState('');
  const [spin, setSpin] = useState(false);
  const [explode, setExplode] = useState(0);
  useEffect(() => {
    let s: AcrylicScene | null = null;
    let dead = false;
    import('./scene3d')
      .then((m) => {
        if (dead || !host.current) return;
        s = m.createScene(host.current, { autoRotate: spin, explode });
        setSc(s);
      })
      .catch((e) => setFailed(String(e?.message ?? e)));
    return () => {
      dead = true;
      s?.dispose();
    };
  }, []);
  useEffect(() => sc?.setDesign(d, p), [sc, d, p.materials, p.colors]);
  useEffect(() => sc?.setOpts({ autoRotate: spin, explode }), [sc, spin, explode]);
  return (
    <div class="viewwrap acrylic">
      <div class="viewbar">
        <label>
          <input type="checkbox" checked={spin} onChange={() => setSpin(!spin)} /> spin
        </label>
        <label>
          explode <input type="range" min="0" max="1" step="0.01" value={explode} onInput={(e) => setExplode(+(e.target as HTMLInputElement).value)} />
        </label>
        <button onClick={() => sc?.resetView()}>reset view</button>
        <span class="muted">{failed ? `3D failed to load: ${failed}` : sc ? 'drag to rotate · scroll to zoom · right-drag to pan' : 'loading 3D…'}</span>
      </div>
      <div class="scene3d" ref={host} />
    </div>
  );
}

/** Initial camera for the Layers view: tilt (rotateX), spin (rotateZ), zoom. */
const LAYERS_CAM = { tilt: 58, spin: -28, zoom: 1 };

export function LayersView() {
  const d = design.value!;
  const p = project.value;
  const vb = coverBox(d, 4);
  const planes: { label: string; draw: preact.JSX.Element }[] = [
    {
      label: 'Back plane: L1 backing + 3c strips',
      draw: (
        <>
          <P shapes={part(d, 'L1')} fill="#dfeaf0" fill-opacity="0.85" stroke="#567" stroke-width="0.4" />
          {['s3c-left', 's3c-right', 's3c-top'].map((id) => (
            <P shapes={part(d, id)} fill="#b9d0de" stroke="#567" stroke-width="0.4" />
          ))}
        </>
      ),
    },
    {
      label: 'Middle plane: L2 frame + pieces + 3b strips',
      draw: (
        <>
          <P shapes={l2Layer(d)} fill="#dfeaf0" fill-opacity="0.85" stroke="#567" stroke-width="0.4" />
          {d.pieces
            .filter((pc) => !pc.border)
            .map((pc) => (
              <P shapes={[pc.shape]} fill={stockColor(p, pc.color)} stroke="#333" stroke-width="0.3" />
            ))}
          {['s3b-left', 's3b-right', 's3b-top'].map((id) => (
            <P shapes={part(d, id)} fill="#b9d0de" stroke="#567" stroke-width="0.4" />
          ))}
        </>
      ),
    },
    {
      label: 'Front plane: L3 cover (slides down over the body)',
      draw: (
        <>
          <P shapes={part(d, 'L3')} fill="#eef5f9" fill-opacity="0.6" stroke="#567" stroke-width="0.4" />
        </>
      ),
    },
    ...(d.border
      ? [
          {
            label: 'Outer plane: L4 border (glued to the cover’s front)',
            draw: (
              <>
                {d.pieces.some((pc) => pc.border) ? (
                  d.pieces
                    .filter((pc) => pc.border)
                    .map((pc) => <P shapes={[pc.shape]} fill={stockColor(p, pc.color)} stroke="#333" stroke-width="0.3" />)
                ) : (
                  <P shapes={[d.border.ring]} fill={stockColor(p, d.border.color)} fill-opacity="0.6" stroke="#333" stroke-width="0.3" />
                )}
              </>
            ),
          },
        ]
      : []),
  ];
  const [cam, setCam] = useState(LAYERS_CAM);
  const drag = useRef<{ x: number; y: number; tilt: number; spin: number } | null>(null);
  const onDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, tilt: cam.tilt, spin: cam.spin };
  };
  const onMove = (e: PointerEvent) => {
    const g = drag.current;
    if (!g) return;
    const tilt = Math.max(0, Math.min(180, g.tilt - (e.clientY - g.y) * 0.4));
    setCam((c) => ({ ...c, tilt, spin: g.spin - (e.clientX - g.x) * 0.4 }));
  };
  const onUp = () => (drag.current = null);
  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    setCam((c) => ({ ...c, zoom: Math.max(0.3, Math.min(3, c.zoom * Math.exp(-e.deltaY * 0.0015))) }));
  };
  return (
    <div class="viewwrap layers">
      <div class="viewbar">
        <button onClick={() => setCam(LAYERS_CAM)}>reset view</button>
        <span class="muted">drag to rotate · scroll to zoom · double-click to reset</span>
      </div>
      <div
        class="layerstage"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onWheel={onWheel}
        onDblClick={() => setCam(LAYERS_CAM)}
      >
        <div class="stack3d" style={{ transform: `scale(${cam.zoom})` }}>
          {planes.map((pl, i) => (
            <div class="plane" style={{ transform: `rotateX(${cam.tilt}deg) rotateZ(${cam.spin}deg) translateZ(${(i - (planes.length - 1) / 2) * 110}px)` }}>
              <svg viewBox={vb} preserveAspectRatio="xMidYMid meet">
                {pl.draw}
              </svg>
              <div class="planelabel">{pl.label}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function SheetsView() {
  const d = design.value!;
  const p = project.value;
  const stock = (id: string) => p.materials.stock.find((s) => s.id === id);
  const rules = thicknessRules(p, [...new Set(d.pieces.filter((pc) => !pc.border && pc.color).map((pc) => pc.color))], (d.gaps ?? []).length > 0);
  const broken = rules.filter((r) => !r.ok).length;
  return (
    <div class="viewwrap sheets">
      <div class={`thickrules ${broken ? 'bad' : ''}`}>
        <div class="thickhead">
          ⚠ Measure every sheet with calipers before cutting, and enter the thicknesses in Materials.{' '}
          {broken ? `${broken} rule${broken === 1 ? ' is' : 's are'} broken by the thicknesses entered:` : 'These must hold:'}
        </div>
        <ul>
          {rules.map((r) => (
            <li class={r.ok ? 'ok' : 'bad'}>
              <span class="mark">{r.ok ? '✔' : '✖'}</span> <b>{r.rule}</b>
              <div class="muted small">{r.why}</div>
            </li>
          ))}
        </ul>
      </div>
      {d.nests.map((n) =>
        n.result.sheets.map((sh, si) => {
          const st = stock(n.stockId);
          const pls = n.result.placements.filter((pl) => pl.sheet === si);
          return (
            <div class="sheet">
              <div class="sheettitle">
                <b>{st?.name}</b> {st?.thickness} mm · {fmtLen(sh.w)} × {fmtLen(sh.h)} · {Math.round(n.result.utilisation[si] * 100)}% used · {pls.length} parts
                {st?.tape ? (
                  <span
                    class={`tapebadge tape${st.tape.sides}`}
                    title={st.tape.sides === 2 ? 'Laminate the tape to both faces before cutting' : 'Laminate the tape to one face before cutting, and cut it taped face down: the parts are drawn as seen from the front'}
                  >
                    {st.tape.product} on {st.tape.sides === 2 ? 'BOTH sides' : 'ONE side'}
                    {st.tape.sides === 1 ? ' · cut taped face down' : ''}
                  </span>
                ) : (
                  <span class="tapebadge">no tape</span>
                )}
              </div>
              <svg viewBox={`-2 -2 ${sh.w + 4} ${sh.h + 4}`} style={{ width: '100%', maxWidth: '520px' }}>
                <rect x="0" y="0" width={sh.w} height={sh.h} fill={st?.clear ? '#eef4f7' : st?.color} fill-opacity={st?.clear ? 1 : 0.18} stroke="#888" stroke-width="0.6" />
                {pls.map((pl) => {
                  const pt = d.partIndex[pl.id];
                  const tf = (q: { x: number; y: number }) => applyPlacement(q, pl);
                  const shp = pt.region.map((s) => ({ outer: s.outer.map(tf), holes: s.holes.map((h) => h.map(tf)) }));
                  if (pt.role === 'gap') {
                    // a gap between letters: as on the design, labelled so it can be found and glued in
                    const at = interiorPoint(shp[0]);
                    return (
                      <>
                        <P shapes={shp} fill={GAP_FILL} stroke={GAP_LINE} stroke-width="0.35">
                          <title>{pt.label} between letters: glue into the pocket where the design shows it</title>
                        </P>
                        <text
                          x={at.x}
                          y={at.y}
                          font-size="2.6"
                          font-weight="700"
                          text-anchor="middle"
                          dominant-baseline="middle"
                          fill={GAP_LINE}
                          stroke="#fff"
                          stroke-width="0.6"
                          paint-order="stroke"
                          pointer-events="none"
                        >
                          G{pl.id.slice(1)}
                        </text>
                      </>
                    );
                  }
                  const fill = st?.clear ? '#cfe0ea' : st?.color;
                  // engraving as it goes to the laser: the text blue, the border's glue lines orange (a layer of their own)
                  const eng = pt.engrave.map((s) => ({ outer: s.outer.map(tf), holes: s.holes.map((h) => h.map(tf)) }));
                  const glue = (pt.glue ?? []).map((s) => ({ outer: s.outer.map(tf), holes: s.holes.map((h) => h.map(tf)) }));
                  const part = (
                    <>
                      <P shapes={shp} fill={fill} fill-opacity="0.85" stroke="#222" stroke-width="0.35" />
                      {glue.length > 0 && <P shapes={glue} fill={GLUE_LINE} />}
                      {eng.length > 0 && <P shapes={eng} fill="#3a6fd8" />}
                    </>
                  );
                  if (!pt.inner) return part;
                  // the scrap the pocket leaves: seams cut through it, and the name's holes cut out of it.
                  // Those are the gap parts, to be glued back into the pocket, when they are cut from
                  // L2's stock; else (cut from their own sheet) just scrap.
                  const holes = (d.gaps ?? []).map((g, i) => ({ g, i })).filter((x) => x.g.inPocket);
                  const inPlace = holes.filter(({ i }) => d.partIndex[`G${i + 1}`]?.within === 'L2');
                  const scrapOnly = holes.filter((x) => !inPlace.includes(x)).map((x) => x.g.shape);
                  const tfs = (ss: Shape[]) => ss.map((s) => ({ outer: s.outer.map(tf), holes: s.holes.map((h) => h.map(tf)) }));
                  return (
                    <>
                      {part}
                      {scrapOnly.length > 0 && (
                        <P shapes={tfs(scrapOnly)} fill="none" stroke="#222" stroke-width="0.35">
                          <title>A hole in the name: cut out, so the scrap comes away shaped like the letters (its gap part is cut from its own sheet)</title>
                        </P>
                      )}
                      {pt.inner.seams.map((l) => (
                        <polyline points={l.map((q) => tf(q)).map((q) => `${q.x},${q.y}`).join(' ')} fill="none" stroke="#222" stroke-width="0.35">
                          <title>Seam between names: each name's scrap comes away as a piece of its own</title>
                        </polyline>
                      ))}
                      {inPlace.map(({ g, i }) => {
                        const at = tf(interiorPoint(g.shape));
                        return (
                          <>
                            <P shapes={tfs([g.shape])} fill={GAP_FILL} stroke={GAP_LINE} stroke-width="0.35">
                              <title>
                                Gap {i + 1} {gapWhere(g)}: cut in place from the pocket's scrap; glue it into the pocket where the design shows it
                              </title>
                            </P>
                            <text
                              x={at.x}
                              y={at.y}
                              font-size="2.6"
                              font-weight="700"
                              text-anchor="middle"
                              dominant-baseline="middle"
                              fill={GAP_LINE}
                              stroke="#fff"
                              stroke-width="0.6"
                              paint-order="stroke"
                              pointer-events="none"
                            >
                              G{i + 1}
                            </text>
                          </>
                        );
                      })}
                    </>
                  );
                })}
              </svg>
            </div>
          );
        }),
      )}
    </div>
  );
}

export function ProofView() {
  const d = design.value as Connected;
  const r = d.pieceResult;
  const pr = r.proof;
  return (
    <div class="viewwrap proof">
      <h2>{pr.ok && r.lock.ok ? '✅ Certified' : '⚠️ Not certified'}</h2>
      <h3>Global uniqueness (no false fits, flipped or not)</h3>
      <ul>
        <li>
          Knobs placed: <b>{pr.knobs}</b> on {r.jointCount} joints ({r.plainCuts.length} cuts carry no knob and cannot interlock
          {pr.softContacts
            ? `; ${pr.softContacts} of them ${pr.softContacts === 1 ? 'has' : 'have'} no provably unique knob and ${pr.softContacts === 1 ? 'is' : 'are'} accepted because every piece is still locked`
            : ''}
          {pr.wordSeams ? `; ${pr.wordSeams} of them ${pr.wordSeams === 1 ? 'is a cut' : 'are cuts'} between ${project.value.singleColor ? 'names' : 'words'}, knobless by design` : ''}).
        </li>
        <li>Every cut between two pieces is a classic jigsaw edge on a gently bowed line; cuts long enough to lock carry one tab. False-fit tolerance τ = {pr.tau} mm.</li>
        <li>
          Proved at run time: {pr.jointPairs} cut pairs ({pr.jointByInvariant} by invariants, {pr.jointByBnb} by branch-and-bound) and {pr.chiralChecked} self-flip checks.
        </li>
        {r.border && (
          <li>
            L4 border: {r.border.pieces} pieces, {r.border.knobs} knobs on {r.border.joints} joints. Its cuts are proved against each other, not against the names’ (its colour tells
            them apart), and it is glued to the cover, so the lock rule below is about the names.
          </li>
        )}
        {project.value.singleColor && (
          <li>Single colour mode: each cut is proved against the cuts that share a name with it, not against other names' cuts (their colours tell the names apart).</li>
        )}
        <li>
          Branch-and-bound evaluations: {pr.evals.toLocaleString()} · candidate cuts tried: {pr.redraws} · attempt {(pr.variant ?? 0) + 1} · merge rounds {pr.merges}
        </li>
        {!pr.ok && <li class="err">Joints with no provably unique locking knob: {r.failedCuts.length}</li>}
      </ul>
      <h3>Lock rule</h3>
      <ul>
        <li>
          {r.lock.ok
            ? 'No piece can move: with the pocket wall still, no slide or turn of any piece or group of pieces is possible without pressing into a neighbour or the wall (checked to first order over every cut and wall edge).'
            : 'Some pieces can move into an empty space:'}
        </li>
        {r.lock.movable.length > 0 && <li class="err">Can slide or turn (alone or together): pieces {r.lock.movable.map((i) => i + 1).join(', ')}</li>}
      </ul>
      <h3>Method</h3>
      <p class="small">
        A false fit means some rigid motion (rotation, translation, optionally a flip) brings one whole cut (curve plus knob) within τ of another cut, or of its own mirror image (Hausdorff distance). Each pair is proved apart either by
        rotation/flip-invariant bounds (diameter, convex-hull width and perimeter are Lipschitz in Hausdorff distance), or by an exhaustive branch-and-bound over all motions with
        rigorous error bounds (distance-field discretisation, sampling and cell size are all subtracted). Anything not proved is treated as a failure and redrawn.
      </p>
    </div>
  );
}

/** What an assembly figure can draw: each part (or group of parts) of the build. */
type AsmPart = 'L1' | 'L2' | 'gaps' | 'pieces' | 'L3' | 's3b' | 's3c' | 'tongues' | 'border' | 'holes';

/**
 * One step's figure: the parts built so far (`show`, faded) and the ones this step adds (`hi`).
 * `back`: seen from the back (the cover lies front face down while its strips go on), so it is mirrored.
 */
function AsmFigure({ d, show, hi, back }: { d: Design; show: AsmPart[]; hi: AsmPart[]; back?: boolean }) {
  const p = project.value;
  const c = d.frame.cover;
  const t = p.frame.tongue;
  const CLEAR = '#dfeaf0';
  const NEW = '#1f5fd6';
  const layer = (k: AsmPart, el: preact.JSX.Element) =>
    hi.includes(k) ? <g>{el}</g> : show.includes(k) ? <g opacity="0.3">{el}</g> : null;
  const stroke = (k: AsmPart) => (hi.includes(k) ? { stroke: NEW, 'stroke-width': 0.6 } : { stroke: '#567', 'stroke-width': 0.35 });
  const strips = (role: 's3b' | 's3c') =>
    layer(
      role,
      <>
        {['top', 'left', 'right'].map((side) => (
          <P shapes={part(d, `${role}-${side}`)} fill={role === 's3b' ? '#c6dae6' : '#a9c4d6'} {...stroke(role)} />
        ))}
      </>,
    );
  const L3 = layer(
    'L3',
    <>
      <P shapes={part(d, 'L3')} fill="#eef5f9" fill-opacity={back ? 1 : 0.2} {...stroke('L3')} />
      <P shapes={d.partIndex['L3']?.glue ?? []} fill={GLUE_LINE} fill-opacity="0.85" />
      <P shapes={d.partIndex['L3']?.engrave ?? []} fill="#2a6fdb" fill-opacity="0.75" />
    </>,
  );
  const tongues = layer(
    'tongues',
    <>
      {tongueXs(p, d.W).map((x) => (
        <rect x={x - t.width / 2} y={d.H + t.tipGap} width={t.width} height={t.length} fill={LOCK} fill-opacity="0.55" stroke={LOCK} stroke-width="0.5" />
      ))}
    </>,
  );
  const border = d.border
    ? layer(
        'border',
        <>
          {d.pieces
            .filter((pc) => pc.border)
            .map((pc) => (
              <P shapes={[pc.shape]} fill={stockColor(p, pc.color)} fill-opacity="0.85" {...stroke('border')} />
            ))}
        </>,
      )
    : null;
  const holes = layer(
    'holes',
    <>
      {d.frame.holes.map(({ x, y }) => (
        <circle cx={x} cy={y} r={p.frame.holes.dia / 2 + 2.5} fill="none" stroke={LOCK} stroke-width="1" />
      ))}
    </>,
  );
  const body = back ? (
    <>
      {L3}
      {strips('s3b')}
      {strips('s3c')}
      {tongues}
    </>
  ) : (
    <>
      {layer('L1', <P shapes={part(d, 'L1')} fill={CLEAR} {...stroke('L1')} />)}
      {strips('s3c')}
      {layer('L2', <P shapes={l2Frame(d)} fill={L2_FILL} {...stroke('L2')} />)}
      {layer('gaps', <P shapes={(d.gaps ?? []).map((g) => g.shape)} fill={GAP_FILL} {...stroke('gaps')} />)}
      {layer(
        'pieces',
        <>
          {d.pieces
            .filter((pc) => !pc.border)
            .map((pc) => (
              <P shapes={[pc.shape]} fill={stockColor(p, pc.color)} stroke="#333" stroke-width="0.3" />
            ))}
        </>,
      )}
      {strips('s3b')}
      {L3}
      {tongues}
      {border}
      {holes}
    </>
  );
  return (
    <svg class="asmfig" viewBox={coverBox(d, 4)}>
      <g transform={back ? `translate(${2 * c.x + c.w} 0) scale(-1 1)` : undefined}>{body}</g>
    </svg>
  );
}

export function AssemblyView() {
  const d = design.value as Connected;
  const p = project.value;
  const a = p.materials.assign;
  const stock = (id: string) => p.materials.stock.find((s) => s.id === id);
  const sheet = (id: string) => {
    const s = stock(id);
    return s ? stockLabel(s) : '—';
  };
  const tapeOf = (id: string) => stock(id)?.tape?.product;
  const { overhang: o, strip: s } = p.frame;
  const names = d.pieces.filter((pc) => !pc.border);
  const bord = d.pieces.filter((pc) => pc.border);
  const gaps = d.gaps ?? [];
  const inPlace = a.gap === a.L2 ? gaps.filter((g) => g.inPocket).length : 0;
  const counters = gaps.filter((g) => g.inLetter).length;
  const nTongues = tongueXs(p, d.W).length;
  const nHoles = d.frame.holes.length;
  const engraved = p.engrave.some((e) => e.text.trim());
  const borderId = borderStock(p);
  const borderSheet = p.materials.stock.find((x) => x.of === borderId) ?? stock(borderId);
  const byColour = [...names.reduce((m, pc) => m.set(pc.color, (m.get(pc.color) ?? 0) + 1), new Map<string, number>())];
  const colourList = (list: [string, number][]) =>
    list.map(([id, n], i) => (
      <span>
        {i > 0 && ', '}
        <span class="swatch" style={{ background: stockColor(p, id) }} /> {n} {stock(id)?.name ?? '?'}
      </span>
    ));
  const press = 'Lower it from one edge to the other so no air is trapped, then press it down firmly all over.';
  const tapedIds = [a.L2, ...(gaps.length ? [a.gap] : []), a.s3b, ...(d.border && borderSheet ? [borderSheet.id] : [])];
  const taped = [...new Set(tapedIds)].map(stock).filter((x) => x?.tape) as NonNullable<ReturnType<typeof stock>>[];

  const steps: { title: string; body: preact.ComponentChildren; fig?: preact.JSX.Element }[] = [
    {
      title: 'Get the parts ready',
      body: (
        <>
          <p>
            Weed every part out of its sheet and peel the masking film off both faces (a taped part keeps its tape liner until it is stuck down). Wipe off any dust: whatever is trapped
            between the layers shows in the light.
          </p>
          <p>
            The pieces were packed onto the sheets to cut them, so keep each colour together. The assembly map (<i>assembly-map.svg</i> in the export) or the Suncatcher tab shows where
            each one goes. The figure shows the finished suncatcher from the front.
          </p>
        </>
      ),
      fig: <AsmFigure d={d} show={[]} hi={['L1', 'L2', 'gaps', 'pieces', 'L3', 's3b', 's3c', 'border']} />,
    },
    {
      title: 'Stick the L2 frame onto the L1 backing',
      body: (
        <>
          <p>
            Lay L1 flat. Peel the {tapeOf(a.L2) ?? 'tape'} liner off the back of L2 and line it up on L1: top edges flush, centred, so L2 sticks out {fmtLen(o)} past L1 on each side.{' '}
            {press}
          </p>
          <p>Then rub the exposed tape off the back of L2's overhang on both sides: it would drag on the cover's 3c lip when the body slides in.</p>
        </>
      ),
      fig: <AsmFigure d={d} show={[]} hi={['L1', 'L2']} />,
    },
    ...(gaps.length
      ? [
          {
            title: `Stick the ${gaps.length} gap part${gaps.length === 1 ? '' : 's'} into the pocket`,
            body: (
              <>
                <p>
                  The clear gap parts {gaps.length === 1 ? 'G1' : `G1–G${gaps.length}`} fill the name's holes: {gaps.length - counters} between letters and {counters} inside them
                  (counters).
                  {inPlace > 0 && ` ${inPlace === gaps.length ? 'They were' : `${inPlace} of them were`} cut in place from L2's pocket scrap: push them out of the letter-shaped scrap.`}
                </p>
                <p>
                  Peel each one's {tapeOf(a.gap) ?? 'tape'} liner and stick it onto L1 in its own hole in the pocket. Press it down firmly so it sits flush with L2: the pieces push
                  against its edges just as they do against the pocket wall.
                </p>
              </>
            ),
            fig: <AsmFigure d={d} show={['L1', 'L2']} hi={['gaps']} />,
          },
        ]
      : []),
    {
      title: `Put the puzzle together (${names.length} pieces)`,
      body: (
        <>
          <p>
            Lay the pieces into the pocket ({colourList(byColour)}), working inward from the pocket wall and the gap parts. They are loose: do not glue them, the cover holds them in.
          </p>
          <p>
            Every cut is proved unique, even with a piece flipped over, so each piece fits in only one place and only one way up. If one won't drop in flat, it is in the wrong place or
            upside down.
          </p>
          {!d.pieceResult.lock.ok && <p class="err">Not every piece is locked (see the Proof tab): some can slide or turn in the pocket.</p>}
        </>
      ),
      fig: <AsmFigure d={d} show={['L1', 'L2', 'gaps']} hi={['pieces']} />,
    },
    {
      title: 'Stick the 3b strips onto the back of the cover',
      body: (
        <p>
          Lay L3 front face down{engraved ? ' (the engraving then reads the right way round)' : ''}. Peel one liner off each 3b strip ({sheet(a.s3b)}) and stick it to L3: the top stop
          along the top edge and the side strips along the left and right edges, each with its outer edges flush with the cover's. {press}
        </p>
      ),
      fig: <AsmFigure d={d} back show={['L3']} hi={['s3b']} />,
    },
    {
      title: 'Stick the 3c strips onto the 3b strips',
      body: (
        <>
          <p>
            Peel the 3b strips' other liner and lay the 3c strips on top, outer edges flush again: the top stop over 3b's top stop, the sides over 3b's sides.
          </p>
          <p>
            3c's sides are {fmtLen(s + o)} wide to 3b's {fmtLen(s)}, so they reach {fmtLen(o)} further in. That lip is the back of the T-slot that L2's overhang slides in: keep it
            clean and free of tape.
          </p>
        </>
      ),
      fig: <AsmFigure d={d} back show={['L3', 's3b']} hi={['s3c']} />,
    },
    ...(nTongues
      ? [
          {
            title: `Bend the ${nTongues} tongue${nTongues === 1 ? '' : 's'}`,
            body: (
              <>
                <p>
                  The U-cut tongues in the cover's bottom strip are its spring catches. Warm each one along its root (the line between its two round relief holes) with a heat gun or
                  strip heater until it just gives, bend it about 10° toward the back (the side with the strips), and hold it there until it cools. Don't overheat it: acrylic bubbles.
                </p>
                <p>{d.border ? 'Bend them now, before the border goes on over them.' : 'Bend them all the same amount, so they catch together.'}</p>
              </>
            ),
            fig: <AsmFigure d={d} back show={['L3', 's3b', 's3c']} hi={['tongues']} />,
          },
        ]
      : []),
    ...(d.border
      ? [
          {
            title: `Stick on the L4 border (${bord.length} pieces)`,
            body: (
              <>
                <p>
                  Turn the cover front face up. Each border piece's outline is engraved on it, right where the piece goes. Fit the border puzzle together beside it first: its cuts are
                  proved unique too, so it goes together only one way.
                </p>
                <p>
                  Then peel each piece's {borderSheet?.tape?.product ?? 'tape'} liner and stick it inside its outline, corners first, outer edges flush with the cover's. Press each down
                  firmly so the tape beds down over the engraving.
                  {nHoles > 0 && ' The holes in the corner pieces line up with the cover’s hanging holes.'}
                </p>
              </>
            ),
            fig: <AsmFigure d={d} show={['L3']} hi={['border']} />,
          },
        ]
      : []),
    {
      title: 'Slide the body into the cover',
      body: (
        <>
          <p>
            Keep the body flat, pieces up, and hold the cover front face up over it. Slide the body's top edge into the open bottom of the cover, L2's overhang in the slot on each side,
            and push it all the way up until its top edges stop against the crossbar.
            {nTongues > 0 && ' The tongues ride over L2 and snap in behind its bottom edge as it seats.'}
          </p>
          {nTongues > 0 && <p>To open it again, push the tongue tips flat from behind and slide the body out.</p>}
        </>
      ),
      fig: <AsmFigure d={d} show={['L1', 'L2', 'gaps', 'pieces']} hi={['L3', 's3b', 's3c', 'border']} />,
    },
    ...(nHoles
      ? [
          {
            title: 'Hang it',
            body: (
              <p>
                Thread a cord through the {nHoles === 2 ? 'two holes' : `${nHoles} holes`} at the top corners ({fmtLen(p.frame.holes.dia)}): they go through every layer, so while it hangs
                the cord also pins the cover on. Hang it in a window that gets the sun.
              </p>
            ),
            fig: <AsmFigure d={d} show={['L1', 'L2', 'gaps', 'pieces', 'L3', 's3b', 's3c', 'border']} hi={['holes']} />,
          },
        ]
      : []),
  ];

  const parts: [string, number, preact.ComponentChildren][] = [
    ['L1 backing', 1, sheet(a.L1)],
    ['L2 frame', 1, sheet(a.L2)],
    ...(gaps.length ? [['Gap parts', gaps.length, sheet(a.gap)] as [string, number, preact.ComponentChildren]] : []),
    ['Pieces', names.length, colourList(byColour)],
    ['L3 cover', 1, sheet(a.L3)],
    ['3b strips (top stop, left, right)', 3, sheet(a.s3b)],
    ['3c strips (top stop, left, right)', 3, sheet(a.s3c)],
    ...(d.border ? [['L4 border pieces', bord.length, borderSheet ? stockLabel(borderSheet) : '—'] as [string, number, preact.ComponentChildren]] : []),
  ];

  return (
    <div class="viewwrap assembly">
      <h2>Assembly instructions</h2>
      <h3>Parts</h3>
      <table class="asmparts">
        <thead>
          <tr>
            <th>Part</th>
            <th>Qty</th>
            <th>Cut from</th>
          </tr>
        </thead>
        <tbody>
          {parts.map(([label, n, from]) => (
            <tr>
              <td>{label}</td>
              <td class="num">{n}</td>
              <td>{from}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p class="small muted">
        You also need a hard rubber roller (or a cold roll laminator) to press the tape down{taped.length ? ', nitrile gloves, a rubber hand blower, and lint-free wipes (such as Kimwipes) with isopropyl alcohol for any face that gets touched before taping' : ''}{nTongues ? ', a heat gun or strip heater for the tongues' : ''}
        {nHoles ? ' and a cord to hang it by' : ''}.
      </p>
      {taped.length > 0 && (
        <>
          <h3>Laminating the tape</h3>
          <p>
            The tape goes on before the sheets are cut: {taped.map((x, i) => `${i ? '; ' : ''}${x.name} (${tapeText(x.tape!)})`)}. Transfer tape isn't optically clear, and any dust or air trapped under it
            shows as a cloudy, wavy haze when the light comes through, so lay it carefully.
          </p>
          <ul class="asmtips">
            <li>
              Wear nitrile gloves and work somewhere clean, out of any draught. The face under the masking film is already clean, so leave the film on until the tape goes down. Don't
              wipe a clean face: wiping builds up static that pulls in dust.
            </li>
            <li>
              If the face has been touched or smudged, clean it with isopropyl alcohol cut about half and half with water (70% rubbing alcohol is fine) on a lint-free lab wipe such as
              a Kimwipe. Use the wipe damp, never dry, as dry paper scratches acrylic. Wipe in one direction with a fresh wipe each pass and let the face dry fully. Don't use a tack
              cloth: its resin can weaken the bond and smear under the tape.
            </li>
            <li>
              Peel back a few centimetres of the masking film and of the tape's liner and stick that edge down. Then roll toward the far edge in one direction, peeling the film and the
              liner just ahead of the roller, so each bit of the face is bare for only seconds. Puff off any dust just before the tape touches with a rubber hand blower or an
              anti-static brush. Don't lay the whole sheet down at once.
            </li>
            <li>Press hard and evenly. A cold roll laminator is best, then a hard rubber roller; a squeegee or cloth leaves air behind.</li>
            <li>Lay it dry. Soapy water, as used for window film, stops the tape from bonding.</li>
          </ul>
          <p>
            <b>If a joint comes out hazy:</b> give it 1–3 days, as the adhesive keeps flowing into the surface and some of the haze clears by itself. To help it, warm the part gently
            (a hair dryer, no hotter than about 50–60 °C: laser-cut acrylic warps or crazes if it gets hotter) and roll it hard, or clamp it between flat boards overnight. Trapped dust
            won't clear.
            {d.border && ' Silvery lines along the engraving under the border are air left in the grooves: press harder along them while the part is warm.'}
          </p>
        </>
      )}
      <h3>Steps</h3>
      <ol class="asmsteps">
        {steps.map((st) => (
          <li class="asmstep">
            <div class="asmtext">
              <h4>{st.title}</h4>
              {st.body}
            </div>
            {st.fig}
          </li>
        ))}
      </ol>
    </div>
  );
}

function Building() {
  const st = status.value;
  return (
    <div class="viewwrap empty">
      {st.error ? (
        <span class="err">{st.error}</span>
      ) : (
        <span>
          <span class="spin" /> {st.stage || 'Building'}… {st.frac > 0 ? `${Math.round(st.frac * 100)}%` : ''}
        </span>
      )}
    </div>
  );
}

const TABS: Record<3 | 4 | 5, [View, string][]> = {
  3: [
    ['design', 'Pieces'],
    ['proof', 'Proof'],
  ],
  4: [
    ['design', 'Colours'],
    ['suncatcher', 'Suncatcher'],
  ],
  5: [
    ['design', 'Pieces'],
    ['suncatcher', 'Suncatcher'],
    ['3d', '3D'],
    ['layers', 'Layers'],
    ['sheets', 'Cut sheets'],
    ['proof', 'Proof'],
    ['assembly', 'Assembly instructions'],
  ],
};

export function Views() {
  const d = design.value;
  const step = project.value.ui.step;
  // a design built through a later step shows an earlier one too
  if (!d || d.stage < step) return <Building />;
  if (step === 1) return <WordsView />;
  if (step === 2) return <SegmentsView />;
  const tabs = TABS[step];
  const v = tabs.some(([k]) => k === view.value) ? view.value : 'design';
  const body = (() => {
    switch (v) {
      case 'suncatcher':
        return <SuncatcherView />;
      case '3d':
        return <AcrylicView />;
      case 'layers':
        return <LayersView />;
      case 'sheets':
        return <SheetsView />;
      case 'proof':
        return <ProofView />;
      case 'assembly':
        return <AssemblyView />;
      default: {
        const mode = step === 3 ? 'connectors' : step === 4 ? 'colours' : 'overview';
        return <DesignView key={mode} mode={mode} />;
      }
    }
  })();
  return (
    <>
      <nav class="tabs viewtabs">
        {tabs.map(([k, label]) => (
          <button class={v === k ? 'active' : ''} onClick={() => (view.value = k)}>
            {label}
          </button>
        ))}
      </nav>
      {body}
    </>
  );
}
