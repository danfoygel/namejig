import { useMemo, useState, useEffect, useRef } from 'preact/hooks';
import fonts from '../data/fonts.json';
import coverage from '../data/coverage.json';
import { project, update } from '../state';

interface FontMeta {
  id: string;
  family: string;
  category: string;
  weights: number[];
  ext: number;
}
/** Ink coverage (ink area / ink bbox) at the heaviest weight; see scripts/measure-coverage.mjs. */
const COV = coverage.coverage as Record<string, number>;
/** Fonts that don't draw usable letters (barcodes, icons, placeholder blocks…): hidden. */
const NON_TEXT = coverage.nonText as Record<string, string>;
const cov = (id: string) => COV[id] ?? -1;
const ALL = (fonts as FontMeta[]).filter((f) => !(f.id in NON_TEXT)).sort((a, b) => cov(b.id) - cov(a.id));
const FAV_KEY = 'namejig.favFonts';
const CATS = ['all', 'display', 'sans-serif', 'serif', 'handwriting', 'monospace'];

const loaded = new Set<string>();
function ensureFace(id: string, weight: number): string {
  const fam = `nj-${id}-${weight}`;
  if (!loaded.has(fam)) {
    loaded.add(fam);
    // unpkg is a fallback for when jsDelivr can't be reached.
    const ff = new FontFace(
      fam,
      `url(https://cdn.jsdelivr.net/fontsource/fonts/${id}@latest/latin-${weight}-normal.woff2) format('woff2'), ` +
        `url(https://unpkg.com/@fontsource/${id}/files/${id}-latin-${weight}-normal.woff2) format('woff2')`,
    );
    ff.load()
      .then((f) => document.fonts.add(f))
      .catch(() => {});
  }
  return fam;
}

function favs(): string[] {
  try {
    return JSON.parse(localStorage.getItem(FAV_KEY) ?? '[]');
  } catch {
    return [];
  }
}

export function FontPicker() {
  const p = project.value;
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('all');
  const [heavy, setHeavy] = useState(true);
  const [onlyFav, setOnlyFav] = useState(false);
  const [fav, setFav] = useState<string[]>(favs);
  const [limit, setLimit] = useState(40);
  const sample = p.names.map((n) => n.text).filter(Boolean).join(' ') || 'Name';
  const list = useMemo(() => {
    const ql = q.toLowerCase();
    return ALL.filter(
      (f) =>
        (!ql || f.family.toLowerCase().includes(ql)) &&
        (cat === 'all' || f.category === cat) &&
        (!heavy || Math.max(...f.weights) >= 700 || f.category === 'display') &&
        (!onlyFav || fav.includes(f.id)),
    ).sort((a, b) => Number(fav.includes(b.id)) - Number(fav.includes(a.id)));
  }, [q, cat, heavy, onlyFav, fav]);
  useEffect(() => setLimit(40), [q, cat, heavy, onlyFav]);
  const sentinel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && setLimit((l) => l + 40));
    io.observe(el);
    return () => io.disconnect();
  }, [list]);
  const toggleFav = (id: string) => {
    const next = fav.includes(id) ? fav.filter((x) => x !== id) : [...fav, id];
    setFav(next);
    localStorage.setItem(FAV_KEY, JSON.stringify(next));
  };
  const cur = ALL.find((f) => f.id === p.font.id);
  return (
    <div class="fontpicker">
      <div class="row">
        <input class="grow" placeholder={`Search ${ALL.length} Google fonts…`} value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} />
      </div>
      <div class="row small">
        <select value={cat} onChange={(e) => setCat((e.target as HTMLSelectElement).value)}>
          {CATS.map((c) => (
            <option value={c}>{c}</option>
          ))}
        </select>
        <label>
          <input type="checkbox" checked={heavy} onChange={() => setHeavy(!heavy)} /> heavy
        </label>
        <label>
          <input type="checkbox" checked={onlyFav} onChange={() => setOnlyFav(!onlyFav)} /> ★ only
        </label>
        <span class="muted">{list.length}</span>
      </div>
      <div class="fontlist">
        {list.slice(0, limit).map((f) => {
          const w = Math.max(...f.weights);
          const fam = ensureFace(f.id, w);
          const active = f.id === p.font.id;
          return (
            <div
              class={`fontitem ${active ? 'active' : ''}`}
              onClick={() =>
                update((d) => {
                  d.font = { id: f.id, family: f.family, weight: w, ext: !!f.ext };
                })
              }
            >
              <div class="fontname">
                <button
                  class={`star ${fav.includes(f.id) ? 'on' : ''}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleFav(f.id);
                  }}
                >
                  ★
                </button>
                {f.family} <span class="muted">{f.category}</span>
                {f.id in COV && <span class="muted" title="Ink coverage: share of the text's bounding box filled with ink"> · {Math.round(COV[f.id] * 100)}%</span>}
              </div>
              <div class="fontsample" style={{ fontFamily: `'${fam}', sans-serif` }}>
                {sample}
              </div>
            </div>
          );
        })}
        <div ref={sentinel} style={{ height: '4px' }} />
      </div>
      {cur && (
        <div class="row small">
          <span>
            Weight
          </span>
          <select
            value={p.font.weight}
            onChange={(e) =>
              update((d) => {
                d.font.weight = Number((e.target as HTMLSelectElement).value);
              })
            }
          >
            {cur.weights.map((w) => (
              <option value={w}>{w}</option>
            ))}
          </select>
          <span class="muted">{cur.family}</span>
        </div>
      )}
    </div>
  );
}
