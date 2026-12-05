import type { SVGAttributes } from 'preact';
import type { Pt, Shape } from '../geom/types';

const f = (n: number) => (Math.round(n * 100) / 100).toString();

export function ringD(r: Pt[]): string {
  if (!r.length) return '';
  let d = `M${f(r[0].x)} ${f(r[0].y)}`;
  for (let i = 1; i < r.length; i++) d += `L${f(r[i].x)} ${f(r[i].y)}`;
  return d + 'Z';
}
export function lineD(r: Pt[]): string {
  if (!r.length) return '';
  let d = `M${f(r[0].x)} ${f(r[0].y)}`;
  for (let i = 1; i < r.length; i++) d += `L${f(r[i].x)} ${f(r[i].y)}`;
  return d;
}
export function shapesD(ss: Shape[]): string {
  return ss.map((s) => ringD(s.outer) + s.holes.map(ringD).join('')).join('');
}

export function P(props: { shapes: Shape[] } & SVGAttributes<SVGPathElement>) {
  const { shapes, ...rest } = props;
  return <path d={shapesD(shapes)} fill-rule="evenodd" {...rest} />;
}

export function bboxOf(ss: Shape[]) {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (const s of ss)
    for (const p of s.outer) {
      x0 = Math.min(x0, p.x);
      y0 = Math.min(y0, p.y);
      x1 = Math.max(x1, p.x);
      y1 = Math.max(y1, p.y);
    }
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 };
}

/** Small preview of shapes, scaled to fit. */
export function Thumb(props: { layers: { shapes: Shape[]; fill?: string; stroke?: string }[]; w?: number; h?: number }) {
  const all = props.layers.flatMap((l) => l.shapes);
  if (!all.length) return <svg width={props.w ?? 120} height={props.h ?? 60} />;
  const b = bboxOf(all);
  const pad = Math.max(b.w, b.h) * 0.04;
  return (
    <svg width={props.w ?? 120} height={props.h ?? 60} viewBox={`${b.x0 - pad} ${b.y0 - pad} ${b.w + 2 * pad} ${b.h + 2 * pad}`} preserveAspectRatio="xMidYMid meet">
      {props.layers.map((l) => (
        <P shapes={l.shapes} fill={l.fill ?? 'none'} stroke={l.stroke ?? '#333'} stroke-width={Math.max(b.w, b.h) * 0.004} vector-effect="non-scaling-stroke" />
      ))}
    </svg>
  );
}
