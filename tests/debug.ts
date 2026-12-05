import type { Shape, Pt } from '../src/geom/types';
export function debugSvg(w: number, h: number, layers: { shapes?: Shape[]; lines?: Pt[][]; stroke?: string; fill?: string; width?: number }[], view?: [number, number, number, number]): string {
  const [vx, vy, vw, vh] = view ?? [0, 0, w, h];
  const px = 1400;
  const ring = (r: Pt[]) => 'M' + r.map((q) => `${q.x.toFixed(2)} ${q.y.toFixed(2)}`).join('L') + 'Z';
  const line = (r: Pt[]) => 'M' + r.map((q) => `${q.x.toFixed(2)} ${q.y.toFixed(2)}`).join('L');
  const out = [`<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${Math.round((px * vh) / vw)}" viewBox="${vx} ${vy} ${vw} ${vh}"><rect x="${vx}" y="${vy}" width="${vw}" height="${vh}" fill="white"/>`];
  for (const L of layers) {
    const d = (L.shapes ?? []).map((s) => ring(s.outer) + s.holes.map(ring).join('')).join('') + (L.lines ?? []).map(line).join('');
    out.push(`<path d="${d}" fill="${L.fill ?? 'none'}" fill-rule="evenodd" stroke="${L.stroke ?? '#000'}" stroke-width="${L.width ?? 0.3}"/>`);
  }
  out.push('</svg>');
  return out.join('');
}
