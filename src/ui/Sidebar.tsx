import { design, project, status, trial, tryAgain, update } from '../state';
import { layoutScore, pieceBasis } from '../layouts';
import { Len, Num, Section, Select, Slider, fmtLen } from './controls';
import { FontPicker } from './FontPicker';
import { Thumb } from './svg';
import { PieceScatter } from './PieceScatter';
import type { Algorithm, Arrangement, SizingMode, Stock } from '../model';

const IN = 25.4;
const ALG_LABEL: Record<string, string> = { stroke: 'Stroke-following', letter: 'Per letter', voronoi: 'Voronoi', grid: 'Grid' };

export function Sidebar() {
  const p = project.value;
  const d = design.value;
  const t = trial.value;
  const score = d ? layoutScore(d.pieceResult) : null;
  const locked = !!score && !score[0] && !score[1];
  const u = p.ui.units;
  const sizeDisp = (mm: number) => (u === 'in' ? `${(mm / IN).toFixed(2)}″` : `${mm.toFixed(0)} mm`);
  return (
    <aside class="sidebar">
      <Section title="Names" open>
        {p.names.map((n, i) => (
          <div class="namerow">
            <input
              class="grow name"
              value={n.text}
              placeholder="Name"
              onChange={(e) =>
                update((q) => {
                  q.names[i].text = (e.target as HTMLInputElement).value;
                })
              }
            />
            {p.names.length > 1 && (
              <button
                title="Remove"
                onClick={() =>
                  update((q) => {
                    q.names.splice(i, 1);
                  })
                }
              >
                ✕
              </button>
            )}
          </div>
        ))}
        <button
          onClick={() =>
            update((q) => {
              q.names.push({ text: '' });
            })
          }
        >
          + Add name
        </button>
        {d && d.arrangementThumbs.length > 0 && (
          <>
            <div class="label">Arrangement</div>
            <div class="thumbs">
              {d.arrangementThumbs.map((t) => (
                <button
                  class={`thumb ${p.arrangement === t.kind ? 'active' : ''}`}
                  onClick={() =>
                    update((q) => {
                      q.arrangement = t.kind as Arrangement;
                    })
                  }
                >
                  <Thumb layers={[{ shapes: t.shapes, fill: '#9ab' }]} w={110} h={64} />
                  <span>{t.kind}</span>
                </button>
              ))}
            </div>
            <Slider
              label="Line overlap"
              title="Extra overlap between names, beyond the minimum that joins them"
              value={p.lineOverlap}
              min={0}
              max={0.3}
              step={0.01}
              onChange={(v) =>
                update((q) => {
                  q.lineOverlap = v;
                })
              }
            />
            <label class="field check" title="Slide each name left or right to maximise its contact with the name above (freely when centred, a small nudge for stagger and cascade; left and right stay flush)">
              <input
                type="checkbox"
                checked={p.slideNames}
                onChange={() =>
                  update((q) => {
                    q.slideNames = !q.slideNames;
                  })
                }
              />
              Slide names for more contact
            </label>
          </>
        )}
      </Section>

      <Section title="Font" badge={<span class="muted">{p.font.family}</span>}>
        <FontPicker />
        <Slider
          label="Tracking"
          title="Letter spacing (em). Letters are always pulled together until they weld; negative values tighten further."
          value={p.tracking}
          min={-0.2}
          max={0.1}
          step={0.005}
          onChange={(v) =>
            update((q) => {
              q.tracking = v;
            })
          }
        />
      </Section>

      <Section title="Size" badge={d && <span class="muted">{`${fmtLen(d.W)} × ${fmtLen(d.H)}`}</span>}>
        <Select<SizingMode>
          label="Mode"
          value={p.sizing.mode}
          options={[
            { value: 'width', label: 'Set width → height follows' },
            { value: 'capHeight', label: 'Set letter height → panel grows' },
            { value: 'panel', label: 'Set panel → name fits' },
          ]}
          onChange={(v) =>
            update((q) => {
              q.sizing.mode = v;
            })
          }
        />
        {p.sizing.mode !== 'capHeight' && (
          <Len label="Width (L1)" value={p.sizing.width} min={50} onChange={(v) => update((q) => void (q.sizing.width = v))} />
        )}
        {p.sizing.mode === 'panel' && (
          <Len label="Height (L1)" value={p.sizing.height} min={30} onChange={(v) => update((q) => void (q.sizing.height = v))} />
        )}
        {p.sizing.mode === 'capHeight' && (
          <Len label="Cap height" value={p.sizing.capHeight} min={10} onChange={(v) => update((q) => void (q.sizing.capHeight = v))} />
        )}
        <Len label="Side margin" value={p.margins.side} min={0} onChange={(v) => update((q) => void (q.margins.side = v))} />
        <Len label="Top margin" value={p.margins.top} min={0} onChange={(v) => update((q) => void (q.margins.top = v))} />
        <Len label="Bottom margin" value={p.margins.bottom} min={0} onChange={(v) => update((q) => void (q.margins.bottom = v))} />
        {d && <div class="muted small">Cover (L3): {fmtLen(d.coverSize.w)} × {fmtLen(d.coverSize.h)}</div>}
      </Section>

      <Section title="Pieces" open>
        {d && (
          <div class="thumbs">
            {d.algorithmThumbs.map((t) => (
              <button
                class={`thumb ${p.piecing.algorithm === t.alg ? 'active' : ''}`}
                onClick={() =>
                  update((q) => {
                    q.piecing.algorithm = t.alg as Algorithm;
                  })
                }
              >
                <Thumb layers={[{ shapes: t.pieces, fill: '#cde', stroke: '#246' }]} w={150} h={70} />
                <span>{ALG_LABEL[t.alg]}</span>
              </button>
            ))}
          </div>
        )}
        <Slider
          label="Piece size"
          title="Target piece size for the whole design (about the square root of a piece's area)"
          value={p.piecing.pieceSize}
          min={10}
          max={60}
          step={0.5}
          format={sizeDisp}
          onChange={(v) =>
            update((q) => {
              q.piecing.pieceSize = v;
            })
          }
        />
        {d && d.pieces.length > 0 && <PieceScatter />}
        <div class="row">
          <Num label="Seed" value={p.piecing.seed} step={1} min={1} onChange={(v) => update((q) => void (q.piecing.seed = Math.round(v)))} />
          <button onClick={() => update((q) => void (q.piecing.seed = 1 + Math.floor(Math.random() * 99999)))}>🎲 Re-roll</button>
        </div>
        <div class="row">
          <button
            disabled={!d || d.fast || locked || status.value.busy || t.busy}
            onClick={tryAgain}
            title={
              d?.fast
                ? 'Turn off fast preview to try other layouts'
                : locked
                  ? 'This layout already gives every joint a unique locking knob'
                  : 'Build another layout of the pieces, and switch to it only if it has fewer joints without a knob'
            }
          >
            {t.busy ? `Trying layout ${t.tried + 1}…` : '↻ Try again'}
          </button>
          <span class="muted small">Layout {p.piecing.layout + 1}</span>
        </div>
        {t.message && t.basis === pieceBasis(p) && <div class="muted small">{t.message}</div>}
        <label class="field check" title="Piece each word on its own, so no piece crosses from one word into another (names on separate lines are separate words). Cuts between words carry no knob. Touching pieces in different words still get different colours.">
          <input
            type="checkbox"
            checked={p.piecing.splitWords}
            onChange={() =>
              update((q) => {
                q.piecing.splitWords = !q.piecing.splitWords;
              })
            }
          />
          Keep pieces within words
        </label>
        <Num label="Min neck" unit="mm" value={p.piecing.minNeck} step={0.1} min={1.5} onChange={(v) => update((q) => void (q.piecing.minNeck = v))} title="Narrowest allowed acrylic (knob necks, welds)" />
        <Num label="Min wall" unit="mm" value={p.piecing.minWall} step={0.1} min={1} onChange={(v) => update((q) => void (q.piecing.minWall = v))} title="Minimum acrylic between a knob and any other edge" />
        <Num label="Lock margin" unit="mm" value={p.piecing.lockMargin} step={0.1} min={0.4} onChange={(v) => update((q) => void (q.piecing.lockMargin = v))} title="How much wider a knob's head must be than its neck, so it can't pull out of its socket" />
        <Num label="False-fit τ" unit="mm" value={p.proof.tau} step={0.05} min={0.2} onChange={(v) => update((q) => void (q.proof.tau = v))} title="Every cut between two pieces must differ from every other cut, and from its own mirror image, by more than this (Hausdorff, any rotation/flip)" />
      </Section>

      <Section title="Colours">
        <div class="row">
          <button onClick={() => update((q) => void (q.colors.seed = 1 + Math.floor(Math.random() * 99999)))}>🎲 Re-colour</button>
          <button onClick={() => update((q) => void (q.colors.overrides = {}))}>Clear overrides</button>
        </div>
        {d && <MinColorsNote />}
        <div class="muted small">Click a piece in the Design view to cycle its colour. Piece colours = stock sheets marked “pieces”.</div>
      </Section>

      <Section title="Frame & cover">
        <Len label="L2 overhang (o)" value={p.frame.overhang} min={1} onChange={(v) => update((q) => void (q.frame.overhang = v))} />
        <Len label="Cover strip (s)" value={p.frame.strip} min={1} onChange={(v) => update((q) => void (q.frame.strip = v))} />
        <Len label="Top stop" value={p.frame.crossbar} min={3} onChange={(v) => update((q) => void (q.frame.crossbar = v))} />
        <Num
          label="Min frame neck"
          unit="mm"
          value={p.frame.minWeb}
          step={0.5}
          min={0}
          onChange={(v) => update((q) => void (q.frame.minWeb = v))}
          title="Parts of L2 that hang off the rest of the frame by a neck thinner than this would snap off, so they are cut away and left empty (0 keeps them)"
        />
        <div class="label">Spring tongues</div>
        <Num label="Count" value={p.frame.tongue.count} step={1} min={0} max={6} onChange={(v) => update((q) => void (q.frame.tongue.count = Math.round(v)))} />
        <Len label="Width" value={p.frame.tongue.width} min={3} onChange={(v) => update((q) => void (q.frame.tongue.width = v))} />
        <Len label="Length" value={p.frame.tongue.length} min={3} onChange={(v) => update((q) => void (q.frame.tongue.length = v))} />
        <Num label="Slot" unit="mm" value={p.frame.tongue.slot} step={0.1} min={0.2} onChange={(v) => update((q) => void (q.frame.tongue.slot = v))} />
        <Len label="Root margin" value={p.frame.tongue.rootMargin} min={1} onChange={(v) => update((q) => void (q.frame.tongue.rootMargin = v))} />
        <Num label="Tip gap" unit="mm" value={p.frame.tongue.tipGap} step={0.1} min={0} onChange={(v) => update((q) => void (q.frame.tongue.tipGap = v))} title="How far below L2's bottom edge the tongue tip sits when seated" />
        <div class="label">Hanging holes (top corners)</div>
        <Len label="Diameter" value={p.frame.holes.dia} min={1} onChange={(v) => update((q) => void (q.frame.holes.dia = v))} />
        <Len label="Inset X" value={p.frame.holes.insetX} min={1} onChange={(v) => update((q) => void (q.frame.holes.insetX = v))} />
        <Len label="Inset Y" value={p.frame.holes.insetY} min={1} onChange={(v) => update((q) => void (q.frame.holes.insetY = v))} />
      </Section>

      <Section title="Kerf & fit">
        <Num label="Kerf" unit="mm" value={p.fit.kerf} step={0.01} min={0} onChange={(v) => update((q) => void (q.fit.kerf = v))} title="Beam width; every path is offset by kerf/2" />
        <Num label="Piece gap" unit="mm" value={p.fit.pieceGap} step={0.01} min={0} onChange={(v) => update((q) => void (q.fit.pieceGap = v))} title="Total clearance between neighbouring pieces" />
        <Num label="Pocket gap" unit="mm" value={p.fit.pocketGap} step={0.01} min={0} onChange={(v) => update((q) => void (q.fit.pocketGap = v))} title="Extra clearance between pieces and the L2 pocket wall" />
        <Num label="Slide gap" unit="mm" value={p.fit.slideGap} step={0.05} min={0} onChange={(v) => update((q) => void (q.fit.slideGap = v))} title="Total side clearance of the cover's T-slot" />
      </Section>

      <Section title="Materials">
        <div class="row">
          <Len label="Bed W" value={p.materials.bed.w} min={50} onChange={(v) => update((q) => void (q.materials.bed.w = v))} />
          <Len label="Bed H" value={p.materials.bed.h} min={50} onChange={(v) => update((q) => void (q.materials.bed.h = v))} />
        </div>
        <Num label="Part spacing" unit="mm" value={p.materials.spacing} step={0.1} min={0.3} onChange={(v) => update((q) => void (q.materials.spacing = v))} />
        <table class="stock">
          <thead>
            <tr>
              <th>Sheet</th>
              <th>Colour</th>
              <th title="Measured thickness">t mm</th>
              <th>W</th>
              <th>H</th>
              <th>Qty</th>
              <th title="Use for pieces">Pc</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {p.materials.stock.map((s, i) => (
              <StockRow s={s} i={i} />
            ))}
          </tbody>
        </table>
        <button
          onClick={() =>
            update((q) => {
              q.materials.stock.push({ id: `s${Date.now().toString(36)}`, name: 'New', color: '#88aaff', clear: false, thickness: 3, w: 12 * IN, h: 12 * IN, qty: 1, forPieces: true });
            })
          }
        >
          + Sheet
        </button>
        <div class="label">Clear parts cut from</div>
        {(['L1', 'L2', 'L3', 's3b', 's3c'] as const).map((r) => (
          <Select
            label={{ L1: 'L1 backing', L2: 'L2 frame', L3: 'L3 cover', s3b: '3b strips', s3c: '3c strips' }[r]}
            value={p.materials.assign[r]}
            options={p.materials.stock.map((s) => ({ value: s.id, label: `${s.name} (${s.thickness} mm)` }))}
            onChange={(v) => update((q) => void (q.materials.assign[r] = v))}
          />
        ))}
      </Section>

      <Section title="Engraving (back of L3, mirrored)">
        {p.engrave.map((e, i) => (
          <div class="namerow">
            <input class="grow" placeholder="Date, message…" value={e.text} onChange={(ev) => update((q) => void (q.engrave[i].text = (ev.target as HTMLInputElement).value))} />
            <Select
              label=""
              value={e.where}
              options={[
                { value: 'bottom', label: 'bottom' },
                { value: 'top', label: 'top' },
              ]}
              onChange={(v) => update((q) => void (q.engrave[i].where = v as 'bottom' | 'top'))}
            />
            <Len label="Cap height" value={e.size} min={2} onChange={(v) => update((q) => void (q.engrave[i].size = v))} />
            <button onClick={() => update((q) => void q.engrave.splice(i, 1))}>✕</button>
          </div>
        ))}
        <button onClick={() => update((q) => void q.engrave.push({ text: '', size: 6, where: 'bottom' }))}>+ Line</button>
      </Section>
    </aside>
  );
}

/** The fewest colours this layout needs so touching pieces always differ, against what's in use. */
function MinColorsNote() {
  const d = design.value!;
  const { k, exact } = d.minColors;
  const have = project.value.materials.stock.filter((s) => s.forPieces).length;
  const used = new Set(d.pieces.map((q) => q.color).filter(Boolean)).size;
  return (
    <div class={`mincolors ${have < k ? 'short' : ''}`}>
      <div>
        This layout needs{' '}
        <b>
          {exact ? '' : 'at most '}
          {k}
        </b>{' '}
        colour{k === 1 ? '' : 's'} so touching pieces always differ.
      </div>
      <div class="muted small">
        {have < k
          ? `Only ${have} sheet${have === 1 ? ' is' : 's are'} marked for pieces: mark ${k - have} more, or some neighbours will match.`
          : `Using ${used} of ${have} piece colour${have === 1 ? '' : 's'}.`}
        {exact ? '' : ' (Search stopped early; fewer may be possible.)'}
      </div>
    </div>
  );
}

function StockRow({ s, i }: { s: Stock; i: number }) {
  const set = (f: (x: Stock) => void) => update((q) => f(q.materials.stock[i]));
  const u = project.value.ui.units;
  const k = u === 'in' ? IN : 1;
  return (
    <tr>
      <td>
        <input value={s.name} onChange={(e) => set((x) => void (x.name = (e.target as HTMLInputElement).value))} />
      </td>
      <td>
        {s.clear ? (
          <button class="small" title="Clear sheet (click to make tinted)" onClick={() => set((x) => void ((x.clear = false), (x.color = '#88aaff')))}>
            clear
          </button>
        ) : (
          <input type="color" value={s.color} onChange={(e) => set((x) => void (x.color = (e.target as HTMLInputElement).value))} />
        )}
      </td>
      <td>
        <input type="number" step="0.01" value={s.thickness} onChange={(e) => set((x) => void (x.thickness = parseFloat((e.target as HTMLInputElement).value) || x.thickness))} />
      </td>
      <td>
        <input type="number" step="0.5" value={+(s.w / k).toFixed(3)} onChange={(e) => set((x) => void (x.w = (parseFloat((e.target as HTMLInputElement).value) || x.w / k) * k))} />
      </td>
      <td>
        <input type="number" step="0.5" value={+(s.h / k).toFixed(3)} onChange={(e) => set((x) => void (x.h = (parseFloat((e.target as HTMLInputElement).value) || x.h / k) * k))} />
      </td>
      <td>
        <input type="number" step="1" value={s.qty} onChange={(e) => set((x) => void (x.qty = Math.max(0, parseInt((e.target as HTMLInputElement).value) || 0)))} />
      </td>
      <td>
        <input type="checkbox" checked={s.forPieces} onChange={() => set((x) => void (x.forPieces = !x.forPieces))} />
      </td>
      <td>
        <button class="small" onClick={() => update((q) => void q.materials.stock.splice(i, 1))}>
          ✕
        </button>
      </td>
    </tr>
  );
}
