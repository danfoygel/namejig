import { useEffect, useRef, useState } from 'preact/hooks';
import type { AcrylicScene } from './scene3d';
import { design, hoverPiece, project, update, view } from '../state';
import type { Design } from '../pipeline';
import type { Project } from '../model';
import type { Pt, Shape } from '../geom/types';
import { applyPlacement } from '../geom/nest';
import { P, lineD, bboxOf } from './svg';
import { fmtLen } from './controls';

export function stockColor(p: Project, id: string): string {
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

export function DesignView() {
  const d = design.value!;
  const p = project.value;
  const [nums, setNums] = useState(false);
  const [showFailed, setShowFailed] = useState(false);
  const [showLock, setShowLock] = useState(false);
  const [showPremerge, setShowPremerge] = useState(false);
  const hover = hoverPiece.value;
  const setHover = (i: number) => (hoverPiece.value = i);
  const r = d.pieceResult;
  const lockPieces = r.lock.movable;
  const noKnob = r.failedCuts.length + r.plainCuts.length;
  // fade the pieces while a problem overlay is on, so the highlights stand out
  const dim = (showFailed && noKnob > 0) || (showLock && lockPieces.length > 0);
  const palette = p.materials.stock.filter((s) => s.forPieces).map((s) => s.id);
  const cycle = (i: number) => {
    const cur = d.pieces[i].color;
    const next = palette[(palette.indexOf(cur) + 1) % palette.length];
    update((q) => {
      if (q.colors.overrideKey !== d.pieceKey) {
        q.colors.overrides = {};
        q.colors.overrideKey = d.pieceKey;
      }
      q.colors.overrides[String(i)] = next;
    });
  };
  const W = d.W;
  const L3 = d.partIndex['L3'];
  const frontEngrave = (L3?.engrave ?? []).map((s) => ({ outer: s.outer.map((q) => ({ x: W - q.x, y: q.y })), holes: s.holes.map((h) => h.map((q) => ({ x: W - q.x, y: q.y }))) }));
  const hb = hover >= 0 && d.pieces[hover] ? bboxOf([d.pieces[hover].shape]) : null;
  const strip = ['s3c-left', 's3c-right', 's3c-top', 's3b-left', 's3b-right', 's3b-top'];
  return (
    <div class="viewwrap">
      <div class="viewbar">
        <label>
          <input type="checkbox" checked={nums} onChange={() => setNums(!nums)} /> piece numbers
        </label>
        {/* uniqueness, the lock rule and merging are not checked in a fast preview */}
        {!d.fast && (
          <>
            <Toggle
              on={showFailed}
              set={setShowFailed}
              color={FAILED}
              count={noKnob}
              label={r.failedCuts.length ? `${noKnob} · ${r.failedCuts.length} failed` : undefined}
              title={`Every joint without a knob. Ringed: ${r.failedCuts.length} long enough to need a unique locking knob, but none fits. Thin: ${r.plainCuts.length} cuts that are allowed to stay plain (too short for a knob, between two words, or accepted because every piece is still locked).`}
            >
              no-knob joints
            </Toggle>
            <Toggle on={showLock} set={setShowLock} color={LOCK} count={lockPieces.length} title="Pieces that can slide or turn into a counter, and the knobless joints beside them">
              movable pieces
            </Toggle>
            <Toggle on={showPremerge} set={setShowPremerge} color={PREMERGE} count={r.premerge.length} title="Outlines of the pieces as first partitioned, before any were merged">
              before merging
            </Toggle>
          </>
        )}
        <span class="muted">
          {d.pieces.length} pieces · {d.pieceResult.jointCount} joints{d.fast ? ' (fast preview: knobs not checked for uniqueness)' : ''} ·{' '}
          <span title="Fewest colours that keep every pair of touching pieces different, for this layout">
            min {d.minColors.exact ? '' : '≤ '}
            {d.minColors.k} colours
          </span>{' '}
          · L1 {fmtLen(d.W)} × {fmtLen(d.H)} ·{' '}
          {hb ? (
            <b class="hoverdims">
              Piece {hover + 1}: {fmtLen(hb.w)} × {fmtLen(hb.h)}
            </b>
          ) : (
            'click a piece to change its colour'
          )}
        </span>
      </div>
      <svg class="canvas" viewBox={coverBox(d)} preserveAspectRatio="xMidYMid meet">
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
        {/* L2's inner rings are empty: the pocket (gaps, counters, enclosed spaces) and the hanging holes */}
        <P shapes={part(d, 'L2').flatMap((s) => s.holes.map((h) => ({ outer: h, holes: [] })))} fill="url(#emptyHatch)" />
        <P shapes={part(d, 'L2')} fill={L2_FILL} stroke="#678" stroke-width="0.35" />
        {d.pieces.map((pc, i) => (
          <P
            shapes={[pc.shape]}
            fill={stockColor(p, pc.color)}
            fill-opacity={hover === i ? 1 : dim ? 0.3 : 0.88}
            stroke={hover === i ? '#000' : '#333'}
            stroke-width={hover === i ? 0.6 : 0.3}
            style={{ cursor: 'pointer' }}
            onClick={() => cycle(i)}
            onMouseEnter={() => setHover(i)}
            onMouseLeave={() => setHover(-1)}
          />
        ))}
        {(L3?.scores ?? []).map((l) => (
          <path d={lineD(l)} stroke="#e00" stroke-width="0.4" fill="none" />
        ))}
        <P shapes={frontEngrave} fill="#3a6fd8" fill-opacity="0.7" />
        <g pointer-events="none">
          {showPremerge && (
            <>
              <P shapes={r.premerge} fill="none" stroke="#fff" stroke-width="1.1" stroke-opacity="0.85" />
              <P shapes={r.premerge} fill="none" stroke={PREMERGE} stroke-width="0.5" stroke-dasharray="1.6 1" />
            </>
          )}
          {showLock && (
            <>
              <P shapes={lockPieces.map((i) => d.pieces[i]?.shape).filter(Boolean)} fill={LOCK} fill-opacity="0.55" stroke={LOCK} stroke-width="1" />
              {r.lockCuts.map((c) => (
                <JointMark pts={c} color={LOCK} />
              ))}
            </>
          )}
          {showFailed &&
            r.plainCuts.map((c) => (
              <>
                <path d={lineD(c)} stroke="#fff" stroke-width="1.6" stroke-linecap="round" fill="none" />
                <path d={lineD(c)} stroke={FAILED} stroke-width="0.8" stroke-opacity="0.75" stroke-linecap="round" fill="none" />
              </>
            ))}
          {showFailed && r.failedCuts.map((c) => <JointMark pts={c} color={FAILED} />)}
        </g>
        {hb && <PieceDims b={hb} fs={d.frame.cover.w / 60} />}
        {nums &&
          d.pieces.map((pc, i) => {
            const b = bboxOf([pc.shape]);
            return (
              <text x={(b.x0 + b.x1) / 2} y={(b.y0 + b.y1) / 2} font-size="4" text-anchor="middle" dominant-baseline="middle" pointer-events="none">
                {i + 1}
              </text>
            );
          })}
      </svg>
    </div>
  );
}

const FAILED = '#d0108a';
const LOCK = '#f07800';
const PREMERGE = '#1f5fd6';
// design view: the L2 frame is solid; the empty spaces in it are hatched
const L2_FILL = '#dde7ee';
const EMPTY_BG = '#fbfcfd';
const EMPTY_LINE = '#b9c6d0';

function Toggle(props: { on: boolean; set: (v: boolean) => void; color: string; count: number; label?: string; title: string; children: preact.ComponentChildren }) {
  const disabled = props.count === 0 && !props.on;
  return (
    <label title={props.title} class={disabled ? 'muted' : undefined}>
      <input type="checkbox" checked={props.on} disabled={disabled} onChange={() => props.set(!props.on)} />{' '}
      <span class="swatch" style={{ background: props.color }} /> {props.children} ({props.label ?? props.count})
    </label>
  );
}

/** A joint's cut drawn thick, ringed at its midpoint so short ones stay easy to spot. */
function JointMark({ pts, color }: { pts: Pt[]; color: string }) {
  const m = pts[Math.floor(pts.length / 2)];
  return (
    <>
      <path d={lineD(pts)} stroke="#fff" stroke-width="2.6" stroke-linecap="round" fill="none" />
      <path d={lineD(pts)} stroke={color} stroke-width="1.6" stroke-linecap="round" fill="none" />
      {m && <circle cx={m.x} cy={m.y} r="3.5" fill="none" stroke="#fff" stroke-width="1.6" />}
      {m && <circle cx={m.x} cy={m.y} r="3.5" fill="none" stroke={color} stroke-width="0.8" />}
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
        <P shapes={part(d, 'L2')} fill="#fff" fill-opacity="0.12" stroke="#fff" stroke-opacity="0.7" stroke-width="0.35" />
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
          <P shapes={part(d, 'L2')} fill="#dfeaf0" fill-opacity="0.85" stroke="#567" stroke-width="0.4" />
          {d.pieces.map((pc) => (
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
          {(d.partIndex['L3']?.scores ?? []).map((l) => (
            <path d={lineD(l)} stroke="#e00" stroke-width="0.5" />
          ))}
        </>
      ),
    },
  ];
  return (
    <div class="viewwrap layers">
      <div class="stack3d">
        {planes.map((pl, i) => (
          <div class="plane" style={{ transform: `rotateX(58deg) rotateZ(-28deg) translateZ(${(i - 1) * 110}px)` }}>
            <svg viewBox={vb} preserveAspectRatio="xMidYMid meet">
              {pl.draw}
            </svg>
            <div class="planelabel">{pl.label}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function SheetsView() {
  const d = design.value!;
  const p = project.value;
  const stock = (id: string) => p.materials.stock.find((s) => s.id === id);
  if (d.fast) return <FastNote what="Cut sheets are" />;
  return (
    <div class="viewwrap sheets">
      {d.nests.map((n) =>
        n.result.sheets.map((sh, si) => {
          const st = stock(n.stockId);
          const pls = n.result.placements.filter((pl) => pl.sheet === si);
          return (
            <div class="sheet">
              <div class="sheettitle">
                <b>{st?.name}</b> {st?.thickness} mm · {fmtLen(sh.w)} × {fmtLen(sh.h)} · {Math.round(n.result.utilisation[si] * 100)}% used · {pls.length} parts
              </div>
              <svg viewBox={`-2 -2 ${sh.w + 4} ${sh.h + 4}`} style={{ width: '100%', maxWidth: '520px' }}>
                <rect x="0" y="0" width={sh.w} height={sh.h} fill={st?.clear ? '#eef4f7' : st?.color} fill-opacity={st?.clear ? 1 : 0.18} stroke="#888" stroke-width="0.6" />
                {pls.map((pl) => {
                  const pt = d.partIndex[pl.id];
                  const tf = (q: { x: number; y: number }) => applyPlacement(q, pl);
                  const shp = pt.region.map((s) => ({ outer: s.outer.map(tf), holes: s.holes.map((h) => h.map(tf)) }));
                  return <P shapes={shp} fill={st?.clear ? '#cfe0ea' : st?.color} fill-opacity="0.85" stroke="#222" stroke-width="0.35" />;
                })}
              </svg>
            </div>
          );
        }),
      )}
    </div>
  );
}

function FastNote({ what }: { what: string }) {
  return (
    <div class="viewwrap empty">
      <p>
        {what} not built in fast preview. Turn off <b>⚡ Fast preview</b> in the header to build the certified puzzle.
      </p>
    </div>
  );
}

export function ProofView() {
  const d = design.value!;
  if (d.fast) return <FastNote what="Uniqueness and lock proofs are" />;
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
          {pr.wordSeams ? `; ${pr.wordSeams} of them ${pr.wordSeams === 1 ? 'is a cut' : 'are cuts'} between words, knobless by design` : ''}).
        </li>
        <li>Every cut between two pieces is a classic jigsaw edge on a gently bowed line; cuts long enough to lock carry one tab. False-fit tolerance τ = {pr.tau} mm.</li>
        <li>
          Proved at run time: {pr.jointPairs} cut pairs ({pr.jointByInvariant} by invariants, {pr.jointByBnb} by branch-and-bound) and {pr.chiralChecked} self-flip checks.
        </li>
        <li>
          Branch-and-bound evaluations: {pr.evals.toLocaleString()} · candidate cuts tried: {pr.redraws} · layout {(pr.variant ?? 0) + 1} · merges {pr.merges}
        </li>
        {!pr.ok && <li class="err">Joints with no provably unique locking knob: {r.failedCuts.length}</li>}
      </ul>
      <h3>Lock rule</h3>
      <ul>
        <li>
          {r.lock.ok
            ? 'No piece can move: with the pocket wall still, no slide or turn of any piece or group of pieces is possible without pressing into a neighbour or the wall (checked to first order over every cut and wall edge).'
            : 'Some pieces can move into a counter:'}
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

export function Views() {
  const d = design.value;
  if (!d) return <div class="viewwrap empty">Computing…</div>;
  switch (view.value) {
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
    default:
      return <DesignView />;
  }
}
