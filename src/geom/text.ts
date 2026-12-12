// Font loading, glyph flattening and name layout.
import opentype from 'opentype.js';
import type { Pt, Ring, Shape } from './types';
import { union, unionRings } from './clip';
import { connector } from './connect';
import { profileGap } from './profile';

export interface FontRef {
  id: string;
  weight: number;
}

export interface LoadedFont {
  ref: FontRef;
  primary: opentype.Font;
  /** latin-ext fallback, loaded only when needed */
  ext?: opentype.Font;
}

export function fontUrl(id: string, weight: number, subset: 'latin' | 'latin-ext'): string {
  return `https://cdn.jsdelivr.net/fontsource/fonts/${id}@latest/${subset}-${weight}-normal.ttf`;
}

/**
 * Where to get a font, in order. jsDelivr's Fontsource API comes first; unpkg serves the same
 * Fontsource files (as WOFF, which opentype.js reads too) and is used when jsDelivr can't be reached.
 */
export function fontUrls(id: string, weight: number, subset: 'latin' | 'latin-ext'): string[] {
  return [fontUrl(id, weight, subset), `https://unpkg.com/@fontsource/${id}/files/${id}-${subset}-${weight}-normal.woff`];
}

const cache = new Map<string, Promise<opentype.Font>>();

export function loadFontFile(url: string): Promise<opentype.Font> {
  let p = cache.get(url);
  if (!p) {
    p = fetch(url).then(async (r) => {
      if (!r.ok) throw new Error(`Font fetch failed (${r.status}): ${url}`);
      return opentype.parse(await r.arrayBuffer());
    });
    p.catch(() => cache.delete(url));
    cache.set(url, p);
  }
  return p;
}

/** Load the first of `urls` that works; if none does, report the first failure. */
export async function loadFontFirst(urls: string[]): Promise<opentype.Font> {
  let first: unknown;
  for (const url of urls) {
    try {
      return await loadFontFile(url);
    } catch (e) {
      first ??= e;
    }
  }
  const msg = first instanceof Error ? first.message : String(first);
  throw new Error(`Couldn't download the font (${msg}). Check your connection, then try again.`);
}

/** Inject a font parsed elsewhere (tests). */
export function fontFromBuffer(buf: ArrayBuffer): opentype.Font {
  return opentype.parse(buf);
}

export async function loadFont(ref: FontRef, text: string, hasExt: boolean): Promise<LoadedFont> {
  const primary = await loadFontFirst(fontUrls(ref.id, ref.weight, 'latin'));
  const lf: LoadedFont = { ref, primary };
  const missing = [...text].some((ch) => ch.trim() && primary.charToGlyphIndex(ch) === 0);
  if (missing && hasExt) {
    try {
      lf.ext = await loadFontFirst(fontUrls(ref.id, ref.weight, 'latin-ext'));
    } catch {
      /* ignore: missing glyphs will be reported */
    }
  }
  return lf;
}

// ---------- flattening ----------

const FLAT_TOL = 0.01; // mm

function flattenQuad(out: Pt[], p0: Pt, p1: Pt, p2: Pt) {
  const d = Math.hypot(p0.x - 2 * p1.x + p2.x, p0.y - 2 * p1.y + p2.y);
  const n = Math.max(1, Math.ceil(Math.sqrt(d / (8 * FLAT_TOL)) * 1.5));
  for (let i = 1; i <= n; i++) {
    const t = i / n,
      u = 1 - t;
    out.push({ x: u * u * p0.x + 2 * u * t * p1.x + t * t * p2.x, y: u * u * p0.y + 2 * u * t * p1.y + t * t * p2.y });
  }
}
function flattenCubic(out: Pt[], p0: Pt, p1: Pt, p2: Pt, p3: Pt) {
  const d1 = Math.hypot(p0.x - 2 * p1.x + p2.x, p0.y - 2 * p1.y + p2.y);
  const d2 = Math.hypot(p1.x - 2 * p2.x + p3.x, p1.y - 2 * p2.y + p3.y);
  const d = Math.max(d1, d2);
  const n = Math.max(1, Math.ceil(Math.sqrt((3 * d) / (4 * FLAT_TOL)) * 1.2));
  for (let i = 1; i <= n; i++) {
    const t = i / n,
      u = 1 - t;
    out.push({
      x: u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x,
      y: u * u * u * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y,
    });
  }
}

/** Convert opentype path commands into closed rings. */
export function pathToRings(path: opentype.Path): Ring[] {
  const rings: Ring[] = [];
  let cur: Pt[] = [];
  let last: Pt = { x: 0, y: 0 };
  let start: Pt = { x: 0, y: 0 };
  const close = () => {
    if (cur.length > 2) {
      const a = cur[0],
        b = cur[cur.length - 1];
      if (Math.hypot(a.x - b.x, a.y - b.y) < 1e-9) cur.pop();
      if (cur.length > 2) rings.push(cur);
    }
    cur = [];
  };
  for (const c of path.commands as any[]) {
    switch (c.type) {
      case 'M':
        close();
        last = start = { x: c.x, y: c.y };
        cur.push(last);
        break;
      case 'L':
        last = { x: c.x, y: c.y };
        cur.push(last);
        break;
      case 'Q':
        flattenQuad(cur, last, { x: c.x1, y: c.y1 }, { x: c.x, y: c.y });
        last = { x: c.x, y: c.y };
        break;
      case 'C':
        flattenCubic(cur, last, { x: c.x1, y: c.y1 }, { x: c.x2, y: c.y2 }, { x: c.x, y: c.y });
        last = { x: c.x, y: c.y };
        break;
      case 'Z':
        close();
        last = start;
        break;
    }
  }
  close();
  return rings;
}

// ---------- layout ----------

export interface GlyphShape {
  char: string;
  shapes: Shape[];
  /** index of the whitespace-separated word this glyph belongs to */
  word: number;
}

export interface TextLayout {
  glyphs: GlyphShape[];
  /** welded union of all glyphs */
  shapes: Shape[];
  capHeight: number;
  missing: string[];
}

/**
 * Lay out `text` with the baseline at y=0, starting at x=0, with em size `size` mm.
 * `tracking` is extra spacing in em units (negative pulls letters together to weld them).
 * `fast` estimates the auto-weld from outline profiles instead of proving a `weldNeck`-wide joint.
 */
export function layoutText(font: LoadedFont, text: string, size: number, tracking: number, weldNeck = 0, fast = false): TextLayout {
  const glyphs: GlyphShape[] = [];
  const missing: string[] = [];
  let x = 0;
  let prev: { g: opentype.Glyph; f: opentype.Font } | null = null;
  let word = 0;
  let inWord = false;
  for (const ch of [...text]) {
    if (!ch.trim()) {
      if (inWord) word++;
      inWord = false;
    } else inWord = true;
    let f = font.primary;
    let g = f.charToGlyph(ch);
    if (g.index === 0 && font.ext) {
      const g2 = font.ext.charToGlyph(ch);
      if (g2.index !== 0) {
        f = font.ext;
        g = g2;
      }
    }
    if (g.index === 0 && ch.trim()) missing.push(ch);
    const scale = size / f.unitsPerEm;
    if (prev && prev.f === f) x += f.getKerningValue(prev.g, g) * scale;
    const path = g.getPath(x, 0, size);
    const rings = pathToRings(path);
    if (rings.length) {
      let shapes = unionRings(rings);
      if (weldNeck > 0 && glyphs.length && fast) {
        const gap = profileGap(glyphs.flatMap((q) => q.shapes), shapes, weldNeck, 'x');
        const adv = (g.advanceWidth ?? size * 0.5) * scale;
        // Letters that merely touch (gap ≈ 0) are not welded: pull them in like the full weld does.
        if (gap > -0.25 * weldNeck && gap < 0.8 * adv) {
          const dx = -gap - weldNeck * 0.5;
          shapes = shapes.map((s) => ({ outer: s.outer.map((q) => ({ x: q.x + dx, y: q.y })), holes: s.holes.map((h) => h.map((q) => ({ x: q.x + dx, y: q.y }))) }));
          x += dx;
        }
      } else if (weldNeck > 0 && glyphs.length) {
        // Auto-weld: pull this glyph left until its body joins the previous letters.
        const acc = union(glyphs.flatMap((q) => q.shapes));
        const joins = connector(acc, shapes, weldNeck);
        if (!joins(0, 0)) {
          const adv = (g.advanceWidth ?? size * 0.5) * scale;
          let lo = -0.8 * adv,
            hi = 0; // connected at lo, not at hi
          const at = (dx: number) => shapes.map((s) => ({ outer: s.outer.map((q) => ({ x: q.x + dx, y: q.y })), holes: s.holes.map((h) => h.map((q) => ({ x: q.x + dx, y: q.y }))) }));
          if (joins(lo, 0)) {
            for (let k = 0; k < 16; k++) {
              const mid = (lo + hi) / 2;
              if (joins(mid, 0)) lo = mid;
              else hi = mid;
            }
            const dx = lo - weldNeck * 0.5;
            shapes = at(dx);
            x += dx;
          }
        }
      }
      glyphs.push({ char: ch, shapes, word });
    }
    x += (g.advanceWidth ?? 0) * scale + tracking * size;
    prev = { g, f };
  }
  return {
    glyphs,
    shapes: union(glyphs.flatMap((g) => g.shapes)),
    capHeight: capHeight(font.primary) * (size / font.primary.unitsPerEm),
    missing,
  };
}

function capHeight(f: opentype.Font): number {
  const os2 = (f.tables as any).os2;
  if (os2 && os2.sCapHeight) return os2.sCapHeight;
  const H = f.charToGlyph('H');
  const bb = H.getBoundingBox();
  return bb.y2 - bb.y1 || f.unitsPerEm * 0.7;
}
