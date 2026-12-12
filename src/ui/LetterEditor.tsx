// Step 1: reshape letters by hand. Click a letter to show its outline's nodes, then drag them.
import type { RefObject } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { project, update } from '../state';
import type { Design } from '../pipeline';
import { editActive, editApplies, fontKey, laidOutNames, NOMINAL_EM, type Project } from '../model';
import type { Outline } from '../geom/text';
import type { Pt } from '../geom/types';
import { P } from './svg';

let lastDragEnd = 0;
/** Did a node drag just end? The click it ends with is not a click on the canvas (which lets go of the letter). */
export const justDragged = () => Date.now() - lastDragEnd < 400;

/** A letter of the design: its name (in layout order) and its index in that name's text. */
export interface LetterRef {
  name: number;
  index: number;
}

const ACCENT = '#1f6feb';
const r2 = (n: number) => Math.round(n * 100) / 100;
const pt = (q: Pt) => `${r2(q.x)} ${r2(q.y)}`;

export function outlineD(o: Outline): string {
  return o
    .map((c) => {
      let d = `M${pt(c[0])}`;
      for (let i = 0; i < c.length; i++) {
        const a = c[i],
          b = c[(i + 1) % c.length];
        d += a.outH || b.inH ? `C${pt(a.outH ?? a)} ${pt(b.inH ?? b)} ${pt(b)}` : `L${pt(b)}`;
      }
      return d + 'Z';
    })
    .join('');
}

/** `o` with node k (counted through all contours) and its handles moved by (dx, dy). */
function moveNode(o: Outline, k: number, dx: number, dy: number): Outline {
  let i = 0;
  return o.map((c) =>
    c.map((n) => {
      if (i++ !== k) return n;
      const t = (q?: Pt) => q && { x: q.x + dx, y: q.y + dy };
      return { x: n.x + dx, y: n.y + dy, inH: t(n.inH), outH: t(n.outH) };
    }),
  );
}

/** A node is smooth when its handles point opposite ways along one line. */
function smooth(n: Outline[number][number]): boolean {
  if (!n.inH || !n.outH) return false;
  const ax = n.inH.x - n.x,
    ay = n.inH.y - n.y,
    bx = n.outH.x - n.x,
    by = n.outH.y - n.y;
  const la = Math.hypot(ax, ay),
    lb = Math.hypot(bx, by);
  return la > 1e-9 && lb > 1e-9 && Math.abs(ax * by - ay * bx) < 0.02 * la * lb && ax * bx + ay * by < 0;
}

/** The edit for a letter, as the project stands (creating it when `make`). */
function editFor(q: Project, l: LetterRef, make: boolean) {
  const name = laidOutNames(q)[l.name];
  if (name === undefined) return undefined;
  const text = q.names[name].text.trim();
  const font = fontKey(q);
  let e = q.letterEdits.find((x) => x.name === name && x.index === l.index && x.text === text && x.font === font);
  if (!e && make) {
    e = { name, text, index: l.index, font, moves: {} };
    q.letterEdits.push(e);
  }
  return e;
}

function dropEmpty(q: Project) {
  q.letterEdits = q.letterEdits.filter(editActive);
}

/** Put a letter back in the shape the font gives it (its place in front or behind stays). */
export function resetShape(l: LetterRef) {
  update((q) => {
    const e = editFor(q, l, false);
    if (e) e.moves = {};
    dropEmpty(q);
  });
}

/**
 * Send a letter in front of (or behind) every other letter, where they overlap. The letter in front
 * owns the overlap: it decides which word, and so which pieces, the overlap belongs to.
 */
export function sendTo(l: LetterRef, where: 'front' | 'back') {
  update((q) => {
    const e = editFor(q, l, true)!;
    const others = q.letterEdits.filter((x) => x !== e && editApplies(q, x)).map((x) => x.z ?? 0);
    e.z = where === 'front' ? Math.max(0, ...others) + 1 : Math.min(0, ...others) - 1;
    dropEmpty(q);
  });
}

/** Has this letter been reshaped (by an edit that applies)? */
export function letterReshaped(p: Project, l: LetterRef): boolean {
  const e = editFor(p, l, false);
  return !!e && editApplies(p, e) && Object.keys(e.moves).length > 0;
}

/** The letters as click targets, and the selected letter's nodes to drag. Drawn over the words. */
export function LetterEditor(props: { d: Design; svg: RefObject<SVGSVGElement | null>; sel: LetterRef | null; onSelect: (l: LetterRef | null) => void }) {
  const { d, sel } = props;
  const [hover, setHover] = useState(-1);
  // the node being dragged; after the drop it stays (done) until the design with the edit arrives
  const [drag, setDrag] = useState<{ k: number; from: Pt; to: Pt; done: boolean } | null>(null);
  useEffect(() => setDrag(null), [d]);

  const glyphs = d.sil.glyphs;
  const gi = sel ? glyphs.findIndex((g) => g.name === sel.name && g.index === sel.index) : -1;
  const g = glyphs[gi];
  const outline = g && drag ? moveNode(g.outline, drag.k, drag.to.x - drag.from.x, drag.to.y - drag.from.y) : g?.outline;
  const r = d.frame.cover.w / 230;

  const toSvg = (e: PointerEvent): Pt => {
    const m = props.svg.current?.getScreenCTM();
    if (!m) return { x: 0, y: 0 };
    const q = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    return { x: q.x, y: q.y };
  };

  const down = (k: number) => (e: PointerEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const q = toSvg(e);
    setDrag({ k, from: q, to: q, done: false });
  };
  // follow the pointer anywhere on the page until it is let go
  useEffect(() => {
    const el = window;
    if (!drag || drag.done) return;
    const move = (e: PointerEvent) => setDrag((s) => (s && !s.done ? { ...s, to: toSvg(e) } : s));
    const up = (e: PointerEvent) => {
      const to = toSvg(e);
      const dx = to.x - drag.from.x,
        dy = to.y - drag.from.y;
      if (Math.hypot(dx, dy) < r / 4 || !sel) return setDrag(null);
      lastDragEnd = Date.now();
      setDrag({ ...drag, to, done: true });
      // body mm → em of the letter as laid out
      const em = d.sil.scale * NOMINAL_EM;
      const round = (v: number) => Math.round(v * 1e5) / 1e5;
      update((q) => {
        const ed = editFor(q, sel, true)!;
        const m = ed.moves[drag.k] ?? [0, 0];
        ed.moves[drag.k] = [round(m[0] + dx / em), round(m[1] + dy / em)];
        if (!ed.moves[drag.k][0] && !ed.moves[drag.k][1]) delete ed.moves[drag.k];
        dropEmpty(q);
      });
    };
    const cancel = () => setDrag(null);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', cancel);
    return () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', cancel);
    };
  }, [drag?.k, drag?.done, drag?.from, sel, d]);

  const resetNode = (k: number) => (e: MouseEvent) => {
    e.stopPropagation();
    if (!sel) return;
    update((q) => {
      const ed = editFor(q, sel, false);
      if (ed) delete ed.moves[k];
      dropEmpty(q);
    });
  };

  let k = 0;
  return (
    <g>
      {/* click targets: every letter, the front one on top (sil.glyphs is front first) */}
      {glyphs.map((x, i) => ({ x, i })).reverse().map(({ x, i }) => (
        <P
          shapes={x.shapes}
          fill={i === gi ? 'none' : '#000'}
          fill-opacity={i === hover && i !== gi ? 0.12 : 0}
          stroke={i === hover && i !== gi ? ACCENT : 'none'}
          stroke-width="0.5"
          style={{ cursor: 'pointer' }}
          onMouseEnter={() => setHover(i)}
          onMouseLeave={() => setHover(-1)}
          onClick={(e) => {
            e.stopPropagation();
            props.onSelect(i === gi ? null : { name: x.name, index: x.index });
          }}
        />
      ))}
      {outline && (
        <g>
          <path d={outlineD(outline)} fill={ACCENT} fill-opacity="0.12" fill-rule="nonzero" stroke="#fff" stroke-width="1.1" pointer-events="none" />
          <path d={outlineD(outline)} fill="none" stroke={ACCENT} stroke-width="0.5" pointer-events="none" />
          {/* handles */}
          <g pointer-events="none" stroke={ACCENT} stroke-opacity="0.55" stroke-width="0.25">
            {outline.flat().map((n) => (
              <>
                {n.inH && <line x1={n.x} y1={n.y} x2={n.inH.x} y2={n.inH.y} />}
                {n.outH && <line x1={n.x} y1={n.y} x2={n.outH.x} y2={n.outH.y} />}
                {n.inH && <circle cx={n.inH.x} cy={n.inH.y} r={r * 0.35} fill="#fff" />}
                {n.outH && <circle cx={n.outH.x} cy={n.outH.y} r={r * 0.35} fill="#fff" />}
              </>
            ))}
          </g>
          {/* nodes: squares at corners, circles on smooth curves */}
          {outline.flat().map((n) => {
            const i = k++;
            const active = drag?.k === i;
            const common = {
              fill: active ? ACCENT : '#fff',
              stroke: ACCENT,
              'stroke-width': 0.4,
              style: { cursor: 'move' },
              onPointerDown: down(i),
              onDblClick: resetNode(i),
              onClick: (e: MouseEvent) => e.stopPropagation(),
            };
            return smooth(n) ? <circle cx={n.x} cy={n.y} r={r} {...common} /> : <rect x={n.x - r} y={n.y - r} width={2 * r} height={2 * r} {...common} />;
          })}
        </g>
      )}
    </g>
  );
}

/** How many letter edits there are, and how many no longer apply (their name or the font changed). */
export function editCounts(p: Project = project.value): { live: number; stale: number } {
  const live = p.letterEdits.filter((e) => editApplies(p, e)).length;
  return { live, stale: p.letterEdits.length - live };
}
