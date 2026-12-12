import { useEffect, useState } from 'preact/hooks';
import { design, hoverPiece, project, showSmallPieces, smallPieceMin, smallPieces } from '../state';
import { bboxOf } from './svg';
import { fmtLen } from './controls';
import { SMALL_PIECE, stockColor } from './Views';

const IN = 25.4;
// plot geometry (SVG user units ≈ px): a square plot so equal widths and heights read the same
const VW = 330;
const PL = 40; // left margin, room for y tick labels
const PT = 8;
const SZ = 230; // plot side
const VH = PT + SZ + 34;

/** A tick step in mm that lands on round numbers in the current units. */
function tickStep(maxMm: number, inches: boolean): number {
  const unit = inches ? IN : 1;
  const span = maxMm / unit;
  const raw = span / 5;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const steps = inches ? [0.25, 0.5, 1, 2, 5] : [1, 2, 5, 10];
  const step = steps.map((s) => s * (inches ? 1 : mag)).find((s) => s >= raw) ?? raw;
  return step * unit;
}

/** Width × height of every piece's bounding box, with the average marked. */
export function PieceScatter() {
  const d = design.value;
  const p = project.value;
  // step 2 plots the pieces as cut; later steps the final pieces
  const pieces = (p.ui.step === 2 ? d?.seg?.pieces : d?.pieces) ?? [];
  if (!d || !pieces.length) return null;
  const hover = hoverPiece.value;
  const dims = pieces.map((pc) => bboxOf([pc.shape]));
  const n = dims.length;
  const avgW = dims.reduce((a, b) => a + b.w, 0) / n;
  const avgH = dims.reduce((a, b) => a + b.h, 0) / n;
  const inches = p.ui.units === 'in';
  const top = Math.max(...dims.map((b) => Math.max(b.w, b.h)), p.piecing.pieceSize) * 1.08;
  const step = tickStep(top, inches);
  const max = Math.ceil(top / step) * step;
  const sx = (mm: number) => PL + (mm / max) * SZ;
  const sy = (mm: number) => PT + SZ - (mm / max) * SZ;
  const ticks: number[] = [];
  for (let t = 0; t <= max + 1e-6; t += step) ticks.push(t);
  const tickLabel = (mm: number) => (inches ? `${+(mm / IN).toFixed(2)}` : `${Math.round(mm)}`);
  const unit = inches ? 'in' : 'mm';
  const hb = hover >= 0 ? dims[hover] : null;
  const small = smallPieces(dims);
  // the pieces under the small-piece threshold lie in an L along the two axes
  const lim = Math.min(smallPieceMin.value, max);
  const smallZone = `M${sx(0)} ${sy(0)}H${sx(max)}V${sy(lim)}H${sx(lim)}V${sy(max)}H${sx(0)}Z`;
  return (
    <div class="scatter">
      <svg viewBox={`0 0 ${VW} ${VH}`} width="100%" role="img" aria-label={`Width and height of ${n} pieces; average ${fmtLen(avgW)} × ${fmtLen(avgH)}`}>
        {/* grid and axes */}
        {ticks.map((t) => (
          <g class="grid">
            <line x1={sx(t)} y1={PT} x2={sx(t)} y2={PT + SZ} />
            <line x1={PL} y1={sy(t)} x2={PL + SZ} y2={sy(t)} />
            <text x={sx(t)} y={PT + SZ + 13} text-anchor="middle">
              {tickLabel(t)}
            </text>
            <text x={PL - 5} y={sy(t)} text-anchor="end" dominant-baseline="middle">
              {tickLabel(t)}
            </text>
          </g>
        ))}
        <line class="diag" x1={sx(0)} y1={sy(0)} x2={sx(max)} y2={sy(max)}>
          <title>Square pieces lie on this line</title>
        </line>
        {showSmallPieces.value && (
          <path class="smallzone" d={smallZone} fill={SMALL_PIECE} stroke={SMALL_PIECE}>
            <title>Pieces in here are under {fmtLen(smallPieceMin.value)} wide or high</title>
          </path>
        )}
        <rect class="frame" x={PL} y={PT} width={SZ} height={SZ} />
        <text class="axis" x={PL + SZ / 2} y={VH - 4} text-anchor="middle">
          width ({unit})
        </text>
        <text class="axis" transform={`translate(10 ${PT + SZ / 2}) rotate(-90)`} text-anchor="middle">
          height ({unit})
        </text>
        {/* average crosshair */}
        <g class="avg">
          <line x1={sx(avgW)} y1={PT} x2={sx(avgW)} y2={PT + SZ} />
          <line x1={PL} y1={sy(avgH)} x2={PL + SZ} y2={sy(avgH)} />
        </g>
        {/* pieces */}
        {dims.map((b, i) => (
          <circle
            class={`dot ${hover === i ? 'hot' : ''} ${small.has(i) ? 'small' : ''}`}
            cx={sx(b.w)}
            cy={sy(b.h)}
            r={hover === i ? 6 : 4}
            fill={stockColor(p, p.ui.step >= 4 ? pieces[i].color : '')}
            onMouseEnter={() => (hoverPiece.value = i)}
            onMouseLeave={() => (hoverPiece.value = -1)}
          >
            <title>
              Piece {i + 1}: {fmtLen(b.w)} × {fmtLen(b.h)}
            </title>
          </circle>
        ))}
        <g class="avgmark" transform={`translate(${sx(avgW)} ${sy(avgH)})`}>
          <rect x={-5} y={-5} width={10} height={10} transform="rotate(45)" />
          <title>
            Average: {fmtLen(avgW)} × {fmtLen(avgH)}
          </title>
        </g>
      </svg>
      <div class="muted small">
        {hb ? (
          <b>
            Piece {hover + 1}: {fmtLen(hb.w)} × {fmtLen(hb.h)}
          </b>
        ) : (
          <>
            {n} pieces · <span class="avgkey">◆</span> average {fmtLen(avgW)} × {fmtLen(avgH)}
          </>
        )}
      </div>
      <SmallPiecesToggle count={showSmallPieces.value ? small.size : null} />
    </div>
  );
}

/** Checkbox and threshold: highlight the pieces narrower or shorter than it, here and in the view. */
function SmallPiecesToggle({ count }: { count: number | null }) {
  const inches = project.value.ui.units === 'in';
  const f = inches ? IN : 1;
  const min = smallPieceMin.value;
  const fmt = (mm: number) => `${+(mm / f).toFixed(inches ? 2 : 1)}`;
  const [text, setText] = useState(fmt(min));
  useEffect(() => setText(fmt(min)), [min, inches]);
  const commit = (t: string) => {
    const v = parseFloat(t);
    if (!(v > 0)) return setText(fmt(min));
    smallPieceMin.value = v * f;
    // setting a threshold means the user wants to see it
    showSmallPieces.value = true;
  };
  return (
    <div class="smallpieces" title="Highlight, here and in the view, every piece whose bounding box is narrower or shorter than this">
      <label>
        <input type="checkbox" checked={showSmallPieces.value} onChange={() => (showSmallPieces.value = !showSmallPieces.value)} />
        <i class="swatch" style={{ background: SMALL_PIECE }} /> Highlight pieces where either dimension is
      </label>{' '}
      <span class="nowrap">
        less than{' '}
        <input
          type="number"
          value={text}
          step={inches ? 0.05 : 0.5}
          min={0}
          aria-label={`Small-piece threshold (${inches ? 'in' : 'mm'})`}
          onInput={(e) => setText((e.target as HTMLInputElement).value)}
          onChange={(e) => commit((e.target as HTMLInputElement).value)}
          onKeyDown={(e) => e.key === 'Enter' && commit((e.target as HTMLInputElement).value)}
        />{' '}
        {inches ? 'in' : 'mm'}
        {count !== null && <b> ({count})</b>}
      </span>
    </div>
  );
}
