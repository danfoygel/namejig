// SVG writer for LightBurn. Units: mm. Operations separated by LightBurn palette colours.
import type { Pt, Ring, Shape } from './types';
import { ringArea } from './clip';

export interface LayerColors {
  /** outlines: what frees a part from the sheet */
  cut: string;
  /** cuts inside a part (holes, tongue slots, the pocket's scrap): their own layer, so they go first */
  inner: string;
  engrave: string;
  /** engraved glue lines (where the L4 border pieces go): not the text's colour, so they get their own settings */
  glue: string;
  reference: string;
}

export const DEFAULT_COLORS: LayerColors = {
  cut: '#000000', // LightBurn 00
  inner: '#FF0000', // LightBurn 02
  engrave: '#0000FF', // LightBurn 01
  glue: '#FF8000', // LightBurn 05
  reference: '#00E000', // LightBurn 03 (set to "don't output")
};

const f = (n: number) => (Math.round(n * 1000) / 1000).toString();

export function ringToD(r: Ring): string {
  if (!r.length) return '';
  let d = `M${f(r[0].x)} ${f(r[0].y)}`;
  for (let i = 1; i < r.length; i++) d += `L${f(r[i].x)} ${f(r[i].y)}`;
  return d + 'Z';
}
export function lineToD(l: Pt[]): string {
  if (!l.length) return '';
  let d = `M${f(l[0].x)} ${f(l[0].y)}`;
  for (let i = 1; i < l.length; i++) d += `L${f(l[i].x)} ${f(l[i].y)}`;
  return d;
}
export function shapesToD(ss: Shape[]): string {
  return ss.map((s) => ringToD(s.outer) + s.holes.map(ringToD).join('')).join('');
}

export interface SvgItem {
  /** closed cut rings; their holes go on the inner layer (red), to be cut before the outlines (black) */
  cut: Shape[];
  /** closed cuts inside the part's holes, through the scrap they leave: cut first, with the holes */
  innerRings?: Ring[];
  /** open cuts there (seams between pieces of scrap) */
  innerLines?: Pt[][];
  engrave: Shape[];
  glue?: Shape[];
  reference?: Ring[];
  label?: string;
}

export function svgDocument(w: number, h: number, items: SvgItem[], colors: LayerColors = DEFAULT_COLORS, title = ''): string {
  const inner: string[] = [];
  const outer: string[] = [];
  const engrave: string[] = [];
  const glue: string[] = [];
  const ref: string[] = [];
  for (const it of items) {
    for (const r of it.innerRings ?? []) inner.push(ringToD(r));
    for (const l of it.innerLines ?? []) inner.push(lineToD(l));
    for (const s of it.cut) {
      for (const hole of s.holes) inner.push(ringToD(hole));
      outer.push(ringToD(s.outer));
    }
    if (it.engrave.length) engrave.push(shapesToD(it.engrave));
    if (it.glue?.length) glue.push(shapesToD(it.glue));
    for (const r of it.reference ?? []) ref.push(ringToD(r));
  }
  const sw = 0.05;
  const out: string[] = [];
  out.push(`<?xml version="1.0" encoding="UTF-8"?>`);
  out.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${f(w)}mm" height="${f(h)}mm" viewBox="0 0 ${f(w)} ${f(h)}">`,
  );
  if (title) out.push(`<title>${escapeXml(title)}</title>`);
  if (engrave.length)
    out.push(`<g id="engrave"><path fill="${colors.engrave}" fill-rule="evenodd" stroke="none" d="${engrave.join('')}"/></g>`);
  if (glue.length) out.push(`<g id="engrave-glue"><path fill="${colors.glue}" fill-rule="evenodd" stroke="none" d="${glue.join('')}"/></g>`);
  if (inner.length) out.push(`<g id="cut-inner"><path fill="none" stroke="${colors.inner}" stroke-width="${sw}" d="${inner.join('')}"/></g>`);
  if (outer.length) out.push(`<g id="cut-outer"><path fill="none" stroke="${colors.cut}" stroke-width="${sw}" d="${outer.join('')}"/></g>`);
  if (ref.length) out.push(`<g id="reference"><path fill="none" stroke="${colors.reference}" stroke-width="${sw}" d="${ref.join('')}"/></g>`);
  out.push(`</svg>`);
  return out.join('\n');
}

export function escapeXml(s: string): string {
  return s.replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c]!);
}

/** Make sure holes are emitted as holes regardless of orientation. */
export function normaliseOrientation(ss: Shape[]): Shape[] {
  return ss.map((s) => ({
    outer: ringArea(s.outer) < 0 ? [...s.outer].reverse() : s.outer,
    holes: s.holes.map((h) => (ringArea(h) > 0 ? [...h].reverse() : h)),
  }));
}
