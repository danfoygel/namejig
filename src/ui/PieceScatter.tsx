import { design, hoverPiece, project, showSmallPieces, smallPieceMin, smallPieces } from '../state';
import { bboxOf } from './svg';
import { fmtLen, ThresholdToggle } from './controls';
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

/**
 * Width × height of every name piece's bounding box, with the average marked. With `border`, the L4
 * border's pieces instead, as length along the side × depth across it (a corner piece's longer arm
 * as its length), so the side pieces line up at the border width.
 */
export function PieceScatter({ border = false }: { border?: boolean }) {
  const d = design.value;
  const p = project.value;
  // step 2 plots the pieces as cut; later steps the final pieces
  const all = (p.ui.step === 2 ? d?.seg?.pieces : d?.pieces) ?? [];
  // indices into the design's pieces (hover and the views use those)
  const idx = all.flatMap((pc, i) => (!!pc.border === border ? [i] : []));
  if (!d || !idx.length) return null;
  const pieces = idx.map((i) => all[i]);
  const hover = idx.indexOf(hoverPiece.value);
  const inner = d.border?.inner;
  const dims = pieces.map((pc) => {
    const b = bboxOf([pc.shape]);
    if (!border || !inner) return b;
    // a piece wholly above or below the window runs along x; wholly beside it, along y
    const tb = b.y1 <= inner.y + 0.5 || b.y0 >= inner.y + inner.h - 0.5;
    const lr = b.x1 <= inner.x + 0.5 || b.x0 >= inner.x + inner.w - 0.5;
    const along = tb && !lr ? b.w : lr && !tb ? b.h : Math.max(b.w, b.h);
    return { ...b, w: along, h: tb && !lr ? b.h : lr && !tb ? b.w : Math.min(b.w, b.h) };
  });
  const n = dims.length;
  const avgW = dims.reduce((a, b) => a + b.w, 0) / n;
  const avgH = dims.reduce((a, b) => a + b.h, 0) / n;
  const inches = p.ui.units === 'in';
  const target = border ? p.border.pieceSize : p.piecing.pieceSize;
  const top = Math.max(...dims.map((b) => Math.max(b.w, b.h)), target) * 1.08;
  const step = tickStep(top, inches);
  const max = Math.ceil(top / step) * step;
  const sx = (mm: number) => PL + (mm / max) * SZ;
  const sy = (mm: number) => PT + SZ - (mm / max) * SZ;
  const ticks: number[] = [];
  for (let t = 0; t <= max + 1e-6; t += step) ticks.push(t);
  const tickLabel = (mm: number) => (inches ? `${+(mm / IN).toFixed(2)}` : `${Math.round(mm)}`);
  const unit = inches ? 'in' : 'mm';
  const hb = hover >= 0 ? dims[hover] : null;
  const label = (i: number) => (border ? `Border piece ${i + 1}` : `Piece ${idx[i] + 1}`);
  const small = smallPieces(dims);
  // the pieces under the small-piece threshold lie in an L along the two axes
  const lim = Math.min(smallPieceMin.value, max);
  const smallZone = `M${sx(0)} ${sy(0)}H${sx(max)}V${sy(lim)}H${sx(lim)}V${sy(max)}H${sx(0)}Z`;
  return (
    <div class="scatter">
      <svg
        viewBox={`0 0 ${VW} ${VH}`}
        width="100%"
        role="img"
        aria-label={`${border ? 'Length and depth of the border’s' : 'Width and height of'} ${n} pieces; average ${fmtLen(avgW)} × ${fmtLen(avgH)}`}
      >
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
          <title>{border ? 'Pieces as long as they are deep lie on this line' : 'Square pieces lie on this line'}</title>
        </line>
        {showSmallPieces.value && (
          <path class="smallzone" d={smallZone} fill={SMALL_PIECE} stroke={SMALL_PIECE}>
            <title>Pieces in here are under {fmtLen(smallPieceMin.value)} wide or high</title>
          </path>
        )}
        <rect class="frame" x={PL} y={PT} width={SZ} height={SZ} />
        <text class="axis" x={PL + SZ / 2} y={VH - 4} text-anchor="middle">
          {border ? 'length along the side' : 'width'} ({unit})
        </text>
        <text class="axis" transform={`translate(10 ${PT + SZ / 2}) rotate(-90)`} text-anchor="middle">
          {border ? 'depth across' : 'height'} ({unit})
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
            onMouseEnter={() => (hoverPiece.value = idx[i])}
            onMouseLeave={() => (hoverPiece.value = -1)}
          >
            <title>
              {label(i)}: {fmtLen(b.w)} × {fmtLen(b.h)}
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
            {label(hover)}: {fmtLen(hb.w)} × {fmtLen(hb.h)}
          </b>
        ) : (
          <>
            {n} {border ? 'border ' : ''}pieces · <span class="avgkey">◆</span> average {fmtLen(avgW)} × {fmtLen(avgH)}
          </>
        )}
      </div>
      {!border && <SmallPiecesToggle count={showSmallPieces.value ? small.size : null} />}
    </div>
  );
}

/** Checkbox and threshold: highlight the pieces narrower or shorter than it, here and in the view. */
function SmallPiecesToggle({ count }: { count: number | null }) {
  return (
    <ThresholdToggle
      on={showSmallPieces}
      min={smallPieceMin}
      color={SMALL_PIECE}
      count={count}
      lead="Highlight pieces where either dimension is"
      cmp="less than"
      what="Small-piece threshold"
      title="Highlight, here and in the view, every piece whose bounding box is narrower or shorter than this"
    />
  );
}
