import { design, designBasis, goStep, knoblessPieces, project, showKnoblessPieces, showShortJoints, showThinNecks, shownBasis, status, thinNeckMin, thinNecks, trial, tryAgain, update } from '../state';
import { layoutScore, pieceBasis } from '../layouts';
import { coloured, connected, type Coloured, type Connected } from '../pipeline';
import { minKnobJoint } from '../geom/piecing/knobs';
import { coverOverrun } from '../geom/frame';
import { Len, Num, Section, Select, Slider, ThresholdToggle, fmtLen } from './controls';
import { FontPicker } from './FontPicker';
import { Thumb } from './svg';
import { KNOBLESS_PIECE, SHORT_JOINT, THIN_NECK } from './Views';
import { PieceScatter } from './PieceScatter';
import { editCounts } from './LetterEditor';
import { BORDER_TAPE, borderStock, laidOutNames, nameChoices, nameColors, namePick, slotFit, stockLabel, TAPES, tapeText, type Algorithm, type Arrangement, type Project, type SizingMode, type Step, type Stock, type TapeProduct } from '../model';

const IN = 25.4;
const ALG_LABEL: Record<string, string> = { stroke: 'Stroke-following', letter: 'Per letter', voronoi: 'Voronoi', grid: 'Grid' };

export const STEPS: { k: Step; title: string; blurb: string }[] = [
  { k: 1, title: 'Names & font', blurb: 'Type the names, pick a font and arrangement, and set the size. Each word is shown in its own colour.' },
  { k: 2, title: 'Pieces', blurb: 'Cut the names into pieces: choose how they are cut and how big they are. No connectors yet.' },
  { k: 3, title: 'Connectors', blurb: 'Put a locking knob on every joint and prove no two cuts are alike. Joints that get no knob may merge pieces.' },
  { k: 4, title: 'Colours', blurb: 'Choose the acrylic colours on offer and colour the pieces so touching pieces differ. Click a piece to change it.' },
  { k: 5, title: 'Frame & export', blurb: 'Set the frame, fit, sheets and engraving, then export the cut files.' },
];

export function Sidebar() {
  const step = project.value.ui.step;
  return (
    <aside class="sidebar">
      <div class="stephead">
        <div class="stepnum">Step {step} of {STEPS.length}</div>
        <h2>{STEPS[step - 1].title}</h2>
        <p class="muted small">{STEPS[step - 1].blurb}</p>
      </div>
      {step === 1 ? <NamesStep /> : step === 2 ? <PiecesStep /> : step === 3 ? <ConnectorsStep /> : step === 4 ? <ColoursStep /> : <FrameStep />}
      <StepNav />
    </aside>
  );
}

/** Back / Next at the foot of each step. */
function StepNav() {
  const p = project.value;
  const step = p.ui.step;
  const d = design.value;
  const next = STEPS[step];
  // the current step must be built (exactly, for the current settings) before the user moves on;
  // a later step still computing in the background does not hold this one up
  const ready = !!d && !d.approx && d.stage >= step && shownBasis.value === designBasis(p);
  return (
    <div class="stepnav">
      {step > 1 && <button onClick={() => goStep((step - 1) as Step)}>← Back</button>}
      <div class="spacer" />
      {next && (
        <button class="primary" disabled={!ready} title={ready ? undefined : 'Wait for this step to finish building'} onClick={() => goStep(next.k)}>
          Next: {next.title} →
        </button>
      )}
    </div>
  );
}

/** Letters edited by hand (reshaped or sent to front/back, in the view's "edit letters"): how many, and a way to undo them all. */
function LetterEditsNote() {
  const { live, stale } = editCounts(project.value);
  if (!live && !stale) return <p class="muted small">To reshape a letter or send it to the front or back, tick “edit letters” above the design and click it.</p>;
  return (
    <p class="muted small">
      {live > 0 && `${live} letter${live === 1 ? '' : 's'} edited by hand (reshaped, striped in the view, or sent to front/back). `}
      {stale > 0 && `${stale} letter edit${stale === 1 ? ' no longer applies' : 's no longer apply'}: the name or the font changed. `}
      <button class="linkish" onClick={() => update((q) => void (q.letterEdits = []))}>
        Reset all letters
      </button>
    </p>
  );
}

function NamesStep() {
  const p = project.value;
  const d = design.value;
  return (
    <>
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
                    q.colors.off.splice(i, 1);
                    q.colors.pick.splice(i, 1);
                    // letter edits name their name by index: follow the names that move up
                    q.letterEdits = q.letterEdits.filter((e) => e.name !== i).map((e) => (e.name > i ? { ...e, name: e.name - 1 } : e));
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
        <label
          class="field check"
          title="Every piece of a name is cut from the same colour. Pieces never cross from one name into another, cuts between names carry knobs, and each cut only has to differ from the other cuts of its own name(s), so more joints get a knob."
        >
          <input type="checkbox" checked={p.singleColor} onChange={() => update((q) => void (q.singleColor = !q.singleColor))} />
          Single colour per name
        </label>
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

      <Section title="Font" badge={<span class="muted">{p.font.family}</span>} open>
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
        <Num
          label="Min neck"
          unit="mm"
          value={p.piecing.minNeck}
          step={0.1}
          min={1.5}
          onChange={(v) => update((q) => void (q.piecing.minNeck = v))}
          title="Narrowest allowed acrylic: how wide the welds between letters must be (the knobs have their own min neck)"
        />
        <LetterEditsNote />
      </Section>

      <Section title="Size" badge={d && <span class="muted">{`${fmtLen(d.W)} × ${fmtLen(d.H)}`}</span>} open>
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
    </>
  );
}

function PiecesStep() {
  const p = project.value;
  const d = design.value;
  const u = p.ui.units;
  const sizeDisp = (mm: number) => (u === 'in' ? `${(mm / IN).toFixed(2)}″` : `${mm.toFixed(0)} mm`);
  return (
    <>
      <Section title="How to cut" open>
        {d && d.algorithmThumbs.length > 0 && (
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
        <label class="field check" title="Piece each word on its own, so no piece crosses from one word into another (names on separate lines are separate words). Cuts between words carry no knob (except in single colour mode). Touching pieces in different words still get different colours.">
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
      </Section>
      <Section title="Piece size" open>
        <Slider
          label="Piece size"
          title="Target piece size for the names (about the square root of a piece's area). The L4 border has its own piece length below."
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
        <PieceScatter />
        <div class="row">
          <Num label="Seed" value={p.piecing.seed} step={1} min={1} onChange={(v) => update((q) => void (q.piecing.seed = Math.round(v)))} />
          <button onClick={() => update((q) => void (q.piecing.seed = 1 + Math.floor(Math.random() * 99999)))}>🎲 Re-roll</button>
        </div>
        <div class="muted small">Re-roll for another cut with the same settings. These are the pieces step 3 puts connectors on.</div>
      </Section>
      <BorderControls />
      <Section title="Joints & knobs" open>
        <div class="muted small">Knobs go on in step 3. These set how big a knob must be, and so how long a joint must be to take one.</div>
        <KnobLimits />
        <ShortJoints step={2} />
      </Section>
      <Section title="Merge by hand" open>
        <MergeControls />
      </Section>
    </>
  );
}

function MergeControls() {
  const p = project.value;
  const seg = design.value?.seg;
  // merges made on another cut (before a re-roll or size change) no longer apply
  const live = !!seg && p.piecing.mergeKey === seg.key ? p.piecing.merges.length : 0;
  return (
    <>
      <div class="muted small">
        Click a piece in the view, then a piece it touches, to make them one. {seg?.merged ? `${seg.merged} merge${seg.merged === 1 ? '' : 's'} in effect.` : 'No merges yet.'} A
        new cut (re-roll, piece size, algorithm) starts again without them.
      </div>
      <div class="row">
        <button disabled={!live} onClick={() => update((q) => void q.piecing.merges.pop())}>
          ↶ Undo last merge
        </button>
        <button disabled={!live} onClick={() => update((q) => void (q.piecing.merges = []))}>
          Clear merges
        </button>
      </div>
    </>
  );
}

/**
 * Offer colour `id` to name `n` (an index into `names`) or take it away. A sheet is for pieces while
 * any name uses it: ticking a sheet that is for no name offers it to this name alone, and unticking
 * it from the last name that had it takes it off the piece sheets.
 */
function offerColour(q: Project, id: string, n: number, on: boolean) {
  const s = q.materials.stock.find((x) => x.id === id)!;
  const names = laidOutNames(q);
  const off = (q.colors.off = q.names.map((_, i) => q.colors.off[i] ?? []));
  const drop = (i: number) => (off[i] = (off[i] ?? []).filter((x) => x !== id));
  if (on) {
    if (!s.forPieces) for (const i of names) off[i] = [...drop(i), id];
    s.forPieces = true;
    drop(n);
  } else {
    off[n] = [...drop(n), id];
    if (names.every((i) => off[i].includes(id))) {
      s.forPieces = false;
      off.forEach((_, i) => drop(i));
    }
  }
}

/** Step 2: the L4 border (on or off, and how wide). */
function BorderControls() {
  const p = project.value;
  return (
    <Section title="L4 border" open>
      <label class="field check" title="A frame of jigsaw pieces glued round the front of the cover (a fourth layer), its outer edge flush with the cover's. It is cut at its own piece length, all in one colour (step 4), with the hanging holes through its corner pieces.">
        <input type="checkbox" checked={p.border.on} onChange={() => update((q) => void (q.border.on = !q.border.on))} />
        Jigsaw border on the cover
      </label>
      {p.border.on && (
        <>
          <Len label="Width" value={p.border.width} min={8} onChange={(v) => update((q) => void (q.border.width = v))} title="How wide the border is, in from the cover's outer edge. It covers the margins of the clear frame behind it." />
          <Slider
            label="Piece length"
            title="Target length of the border's side pieces along the side (their depth is the width above). Apart from the names' piece size."
            value={p.border.pieceSize}
            min={10}
            max={60}
            step={0.5}
            format={(mm) => (p.ui.units === 'in' ? `${(mm / IN).toFixed(2)}″` : `${mm.toFixed(0)} mm`)}
            onChange={(v) => update((q) => void (q.border.pieceSize = v))}
          />
          <PieceScatter border />
          <div class="muted small">
            A corner piece at each corner, the sides cut across into pieces about {fmtLen(p.border.pieceSize)} long. It covers the cover’s outer {fmtLen(p.border.width)}
            {p.frame.tongue.on ? '; the tongues are bent before it is glued on.' : '.'}
          </div>
        </>
      )}
    </Section>
  );
}

/** Step 4: the sheet the L4 border is cut from. */
function BorderColour() {
  const p = project.value;
  const d = design.value;
  const cur = borderStock(p);
  // colours the names' pieces wear: the border's own colour is what tells its pieces apart
  const named = new Set(coloured(d) ? d.pieces.filter((pc) => !pc.border).map((pc) => pc.color) : []);
  return (
    <Section title="L4 border colour" open>
      <Select
        label="Sheet"
        value={cur}
        options={p.materials.stock.filter((s) => !s.tape).map((s) => ({ value: s.id, label: `${s.name}${named.has(s.id) ? ' (also on the names)' : ''}` }))}
        onChange={(v) => update((q) => void (q.border.color = v))}
      />
      <div class="muted small">
        Every border piece is cut from this colour, on a sheet of it with transfer tape on one side (“{p.materials.stock.find((s) => s.id === cur)?.name ?? ''} · {tapeText(BORDER_TAPE)}”, added in step 5’s
        materials), since the border is stuck to the cover. The names don’t use the colour (its cuts are proved unique among themselves only, so its colour is what tells its pieces apart). Click a
        border piece in the view to step through the colours.
      </div>
    </Section>
  );
}

function ColoursStep() {
  const p = project.value;
  const d = design.value;
  const ok = coloured(d);
  const names = laidOutNames(p);
  // how many pieces each colour went to, in all and per name (layout order)
  const used = new Map<string, number>();
  const usedBy = new Map<string, number>();
  if (ok)
    for (const pc of d.pieces) {
      used.set(pc.color, (used.get(pc.color) ?? 0) + 1);
      usedBy.set(`${pc.name}|${pc.color}`, (usedBy.get(`${pc.name}|${pc.color}`) ?? 0) + 1);
    }
  const tinted = p.materials.stock.map((s, i) => ({ s, i })).filter(({ s }) => !s.clear && !s.tape);
  const multi = names.length > 1;
  // single colour mode: the colour each name wears (its pick, else the one it was dealt), by layout index
  const single = p.singleColor;
  const wears = names.map((n, k) => namePick(p, n) || (ok ? (d.pieces.find((pc) => pc.name === k && !pc.border)?.color ?? '') : ''));
  const picked = single && names.some((n) => namePick(p, n));
  return (
    <>
      <Section title="Colours on offer" open>
        <div class="muted small">
          Each colour is a sheet of tinted acrylic; sheet sizes and thickness are set in step 5.
          {single
            ? ` Single colour mode: each name is all one colour. Pick ${multi ? 'one for each name' : 'its colour'}, or leave it to Re-colour${multi ? ', which keeps the names apart where it can' : ''}.`
            : ` Untick a colour to leave it out${multi ? ' of that name' : ''}.`}
        </div>
        <table class="palette">
          {multi && (
            <thead>
              <tr>
                {names.map((i) => (
                  <th class="namecol" title={p.names[i].text.trim()}>
                    <span>{p.names[i].text.trim()}</span>
                  </th>
                ))}
                <th colSpan={4} />
              </tr>
            </thead>
          )}
          <tbody>
            {tinted.map(({ s, i }) => (
              <tr class={(single && wears.some(Boolean) ? wears.includes(s.id) : s.forPieces) ? '' : 'off'}>
                {names.map((n, k) => {
                  // the border's colour is its own: the names don't wear it (unless they have no other)
                  const forBorder = s.forPieces && !nameChoices(p, n).includes(s.id) && p.border.on && s.id === borderStock(p);
                  const label = p.names[n].text.trim();
                  if (single) {
                    const on = wears[k] === s.id;
                    return (
                      <td class="check">
                        <input
                          type="radio"
                          name={`wear-${n}`}
                          title={forBorder ? `${s.name} is the L4 border's colour, so the names don't use it` : `Make ${label || 'this name'} ${s.name}`}
                          checked={on}
                          disabled={forBorder}
                          onChange={() =>
                            update((q) => {
                              q.colors.pick = q.names.map((_, j) => q.colors.pick[j] ?? '');
                              q.colors.pick[n] = s.id;
                              q.materials.stock[i].forPieces = true;
                            })
                          }
                        />
                      </td>
                    );
                  }
                  const on = s.forPieces && !forBorder && !p.colors.off[n]?.includes(s.id);
                  return (
                    <td class="check">
                      <input
                        type="checkbox"
                        title={
                          forBorder
                            ? `${s.name} is the L4 border's colour, so the names don't use it`
                            : multi
                              ? `Use ${s.name} for ${label}${on && ok ? ` (${usedBy.get(`${k}|${s.id}`) ?? 0} pc)` : ''}`
                              : 'Use for pieces'
                        }
                        checked={on}
                        disabled={forBorder}
                        onChange={() => update((q) => offerColour(q, s.id, n, !on))}
                      />
                    </td>
                  );
                })}
                <td>
                  <input type="color" value={s.color} onChange={(e) => update((q) => void (q.materials.stock[i].color = (e.target as HTMLInputElement).value))} />
                </td>
                <td class="grow">
                  <input value={s.name} onChange={(e) => update((q) => void (q.materials.stock[i].name = (e.target as HTMLInputElement).value))} />
                </td>
                <td class="muted small num">{s.forPieces && ok ? `${used.get(s.id) ?? 0} pc` : ''}</td>
                <td>
                  <button class="small" title="Remove this colour" onClick={() => update((q) => void q.materials.stock.splice(i, 1))}>
                    ✕
                  </button>
                </td>
              </tr>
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
          + Colour
        </button>
      </Section>
      {p.border.on && <BorderColour />}
      <Section title="Colouring" open>
        {ok && <MinColorsNote />}
        <div class="row">
          <button
            onClick={() =>
              update((q) => {
                q.colors.seed = 1 + Math.floor(Math.random() * 99999);
                q.colors.overrides = {};
                if (q.singleColor) q.colors.pick = [];
              })
            }
          >
            🎲 Re-colour
          </button>
          <button
            disabled={!Object.keys(p.colors.overrides).length && !picked}
            onClick={() =>
              update((q) => {
                q.colors.overrides = {};
                if (q.singleColor) q.colors.pick = [];
              })
            }
          >
            Clear my changes
          </button>
        </div>
        <div class="muted small">
          {p.singleColor
            ? 'Re-colour deals the colours out to the names again (dropping your picks). Pick a name’s colour above, or click a piece in the view to cycle its whole name through the colours no other name is using; nothing else changes.'
            : 'Re-colour deals all the colours out again (dropping your changes) so no two touching pieces match. Click a piece in the view to cycle it through the colours its neighbours aren’t using; nothing else changes.'}
        </div>
      </Section>
    </>
  );
}

function ConnectorsStep() {
  const p = project.value;
  const d = design.value;
  const t = trial.value;
  const ok = connected(d) && d.stage >= 3;
  const score = ok ? layoutScore(d.pieceResult) : null;
  const locked = !!score && !score[0] && !score[1];
  return (
    <>
      <Section title="Knobs" open>
        {ok && <ConnectorSummary />}
        <div class="row">
          <button
            disabled={!ok || locked || status.value.busy || t.busy}
            onClick={tryAgain}
            title={
              locked
                ? 'Every joint already has a unique locking knob'
                : 'Draw the connectors again on the same pieces, and switch only if fewer joints are left without a knob'
            }
          >
            {t.busy ? `Trying attempt ${t.tried + 1}…` : '↻ Try again'}
          </button>
          <span class="muted small">Attempt {p.piecing.layout + 1}</span>
        </div>
        {t.message && t.basis === pieceBasis(p) && <div class="muted small">{t.message}</div>}
        {p.singleColor && laidOutNames(p).length > 1 && (
          <label
            class="field check"
            title="Single colour mode: let cuts between two names carry a knob. Off, they get only the gently bowed edge, so no tab of one name's colour pokes into another; the pieces must still lock without them."
          >
            <input type="checkbox" checked={p.piecing.crossNames} onChange={() => update((q) => void (q.piecing.crossNames = !q.piecing.crossNames))} />
            Connectors across names
          </label>
        )}
        <KnobLimits />
        <ShortJoints step={3} />
        <ThinNecks />
        <Num label="False-fit τ" unit="mm" value={p.proof.tau} step={0.05} min={0.2} onChange={(v) => update((q) => void (q.proof.tau = v))} title="Every cut between two pieces must differ from every other cut, and from its own mirror image, by more than this (Hausdorff, any rotation/flip)" />
        <div class="muted small">
          Too many joints without a knob? A smaller min neck, min wall or lock margin, larger pieces (step 2), a lower τ or a bolder font leave more room.
        </div>
      </Section>
    </>
  );
}

/** Joints shorter than this cannot take a knob (it follows the knobs' min neck, min wall and lock margin). */
function knobJointLen(p: { piecing: { knobNeck: number; minWall: number; lockMargin: number } }): number {
  const { knobNeck, minWall, lockMargin } = p.piecing;
  return minKnobJoint({ minNeck: knobNeck, minWall, lockMargin });
}

/** The knobs' min neck, min wall and lock margin: together they set how big a knob must be. */
function KnobLimits() {
  const p = project.value;
  return (
    <>
      <Num label="Min neck" unit="mm" value={p.piecing.knobNeck} step={0.1} min={1.5} onChange={(v) => update((q) => void (q.piecing.knobNeck = v))} title="Narrowest a knob's neck may be (step 1's min neck sets the welds between letters)" />
      <Num label="Min wall" unit="mm" value={p.piecing.minWall} step={0.1} min={1} onChange={(v) => update((q) => void (q.piecing.minWall = v))} title="Minimum acrylic between a knob and any other edge" />
      <Num label="Lock margin" unit="mm" value={p.piecing.lockMargin} step={0.1} min={0.4} onChange={(v) => update((q) => void (q.piecing.lockMargin = v))} title="How much wider a knob's head must be than its neck, so it can't pull out of its socket" />
    </>
  );
}

/**
 * The shortest joint that can take a knob, and toggles that highlight the joints shorter than it and
 * the pieces with no joint as long: in step 2 on the pieces as cut, in step 3 on the pieces with their connectors.
 */
function ShortJoints({ step }: { step: 2 | 3 }) {
  const p = project.value;
  const d = design.value;
  const min = knobJointLen(p);
  const short =
    step === 2 ? (d?.seg ? d.seg.joints.filter((j) => j.length < min).length : null) : connected(d) && d.stage >= 3 ? d.pieceResult.shortCuts.length : null;
  const knobless =
    step === 2
      ? d?.seg
        ? knoblessPieces(d.seg.joints, min).size
        : null
      : connected(d) && d.stage >= 3
        ? knoblessPieces(d.pieceResult.jointLens, d.pieceResult.minJoint).size
        : null;
  return (
    <>
      <div class="muted small" title="The widest regular tab at the smallest size the knobs' min neck and lock margin allow, plus min wall of acrylic either side. Shorter joints get a plain edge with no knob.">
        Shortest joint that can take a knob: <b>{min.toFixed(1)} mm</b>
      </div>
      <label class="field check" title={`Highlight in the view every joint between two pieces shorter than ${min.toFixed(1)} mm (hover one for its length)`}>
        <input type="checkbox" checked={showShortJoints.value} onChange={() => (showShortJoints.value = !showShortJoints.value)} />
        <i class="swatch" style={{ background: SHORT_JOINT }} /> Highlight shorter joints{short !== null ? ` (${short})` : ''}
      </label>
      <label class="field check" title={`Highlight in the view every piece that touches another but has no joint at least ${min.toFixed(1)} mm long, so none of its joints can take a knob`}>
        <input type="checkbox" checked={showKnoblessPieces.value} onChange={() => (showKnoblessPieces.value = !showKnoblessPieces.value)} />
        <i class="swatch" style={{ background: KNOBLESS_PIECE }} /> Highlight pieces with zero suitable joints{knobless !== null ? ` (${knobless})` : ''}
      </label>
    </>
  );
}

/** Highlight the pieces whose narrowest neck (a knob's stem, a wall beside a socket) is under a threshold. */
function ThinNecks() {
  const d = design.value;
  const count = showThinNecks.value && connected(d) && d.stage >= 3 ? thinNecks(d.pieceResult.necks).size : null;
  return (
    <ThresholdToggle
      on={showThinNecks}
      min={thinNeckMin}
      color={THIN_NECK}
      count={count}
      lead="Highlight pieces with necks"
      cmp="narrower than"
      what="Thin-neck threshold"
      stepIn={0.01}
      title="Highlight in the view every piece whose narrowest neck (the thinnest material joining two parts of it, such as a knob's stem or the wall beside a socket) is narrower than this. Hover a piece for its neck."
    />
  );
}

/** How the connectors came out: knobs, merges, and what is left to fix. */
function ConnectorSummary() {
  const d = design.value as Connected;
  const r = d.pieceResult;
  const before = d.seg?.pieces.length ?? r.premerge.length;
  const merged = before - d.pieces.length;
  const certified = r.proof.ok && r.lock.ok;
  return (
    <div class={`connsum ${certified ? 'ok' : 'warn'}`}>
      <b>{certified ? '✔ Every joint locks, and no two cuts are alike' : '⚠ Not certified yet'}</b>
      <div class="muted small">
        {r.proof.knobs} knobs on {r.jointCount} joints · {d.pieces.length} pieces
        {merged > 0 ? ` (${merged} merged away from step 2's ${before})` : ''}
        {r.failedCuts.length ? ` · ${r.failedCuts.length} joint(s) with no unique knob` : ''}
        {r.lock.movable.length ? ` · ${r.lock.movable.length} piece(s) can move` : ''}
      </div>
    </div>
  );
}

function FrameStep() {
  const p = project.value;
  return (
    <>
      <Section title="Frame & cover" open>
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
        <Num
          label="Corner radius"
          unit="mm"
          value={p.frame.cornerRadius}
          step={0.25}
          min={0}
          onChange={(v) => update((q) => void (q.frame.cornerRadius = v))}
          title="The outside corners of the gap parts, and of L2 where it meets the pocket, are rounded to this radius, so they have no sharp tips to snap off (0 keeps them sharp)"
        />
        <div class="label">Spring tongues</div>
        <label class="field check" title="U-cut tongues in the cover's bottom strip, heat-bent to catch behind L2's bottom edge so the body can't slide out. Off, the cover has no slots and the body is held only by the slot's friction (and the cord through the hanging holes).">
          <input type="checkbox" checked={p.frame.tongue.on} onChange={() => update((q) => void (q.frame.tongue.on = !q.frame.tongue.on))} />
          Cut spring tongues in L3
        </label>
        {!p.frame.tongue.on && (
          <div class="muted small">The cover keeps its {fmtLen(coverOverrun(p))} strip below the body, for the bottom engraving and the border.</div>
        )}
        {p.frame.tongue.on && (
          <>
            <Num label="Count" value={p.frame.tongue.count} step={1} min={0} max={6} onChange={(v) => update((q) => void (q.frame.tongue.count = Math.round(v)))} />
            <Len label="Width" value={p.frame.tongue.width} min={3} onChange={(v) => update((q) => void (q.frame.tongue.width = v))} />
            <Len label="Length" value={p.frame.tongue.length} min={3} onChange={(v) => update((q) => void (q.frame.tongue.length = v))} />
            <Num label="Slot" unit="mm" value={p.frame.tongue.slot} step={0.1} min={0.2} onChange={(v) => update((q) => void (q.frame.tongue.slot = v))} />
            <Num
              label="Relief hole"
              unit="mm"
              value={p.frame.tongue.relief}
              step={0.1}
              min={0}
              onChange={(v) => update((q) => void (q.frame.tongue.relief = v))}
              title="Diameter of the round hole that ends each slot at the tongue's root, so the flex can't start a crack at a square slot end (0 = none)"
            />
            <Len label="Root margin" value={p.frame.tongue.rootMargin} min={1} onChange={(v) => update((q) => void (q.frame.tongue.rootMargin = v))} />
            <Num label="Tip gap" unit="mm" value={p.frame.tongue.tipGap} step={0.1} min={0} onChange={(v) => update((q) => void (q.frame.tongue.tipGap = v))} title="How far below L2's bottom edge the tongue tip sits when seated" />
            <Len label="Inset" value={p.frame.tongue.inset} min={0} onChange={(v) => update((q) => void (q.frame.tongue.inset = v))} title="From the body's side edge to the outer edge of the outermost tongue; the middle of the strip between them holds the bottom engraving" />
          </>
        )}
        <div class="label">Hanging holes (top corners)</div>
        <Len label="Diameter" value={p.frame.holes.dia} min={1} onChange={(v) => update((q) => void (q.frame.holes.dia = v))} />
        <Len label="Inset X" value={p.frame.holes.insetX} min={1} onChange={(v) => update((q) => void (q.frame.holes.insetX = v))} />
        <Len label="Inset Y" value={p.frame.holes.insetY} min={1} onChange={(v) => update((q) => void (q.frame.holes.insetY = v))} />
      </Section>

      <Section title="Kerf & fit" open>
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
          <colgroup>
            <col />
            <col class="c-colour" />
            <col class="c-t" />
            <col class="c-wh" />
            <col class="c-wh" />
            <col class="c-qty" />
            <col class="c-pc" />
            <col class="c-tape" />
            <col class="c-x" />
          </colgroup>
          <thead>
            <tr>
              <th>Sheet</th>
              <th>Colour</th>
              <th title="Measured thickness">t mm</th>
              <th>W</th>
              <th>H</th>
              <th>Qty</th>
              <th title="Use for pieces">Pc</th>
              <th title="3M transfer tape laminated to the sheet before it is cut, on one face or both">Tape</th>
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
        {(['L1', 'L2', 'L3', 's3b', 's3c', 'gap'] as const).map((r) => (
          <Select
            label={{ L1: 'L1 backing', L2: 'L2 frame', L3: 'L3 cover', s3b: '3b strips', s3c: '3c strips', gap: 'Gap parts' }[r]}
            value={p.materials.assign[r]}
            options={p.materials.stock.map((s) => ({ value: s.id, label: `${stockLabel(s)} (${s.thickness} mm)` }))}
            onChange={(v) => update((q) => void (q.materials.assign[r] = v))}
          />
        ))}
        <SlotFitNote />
      </Section>

      <Section title="Engraving (front of L3, reads from the back)">
        {p.engrave.map((e, i) => (
          <div class="namerow">
            <input class="grow" placeholder="Date, message…" value={e.text} onChange={(ev) => update((q) => void (q.engrave[i].text = (ev.target as HTMLInputElement).value))} />
            <Select
              label=""
              value={e.where}
              options={[
                { value: 'bottom', label: 'bottom strip' },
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
    </>
  );
}

/** The fewest colours this layout needs so touching pieces always differ, against what's in use. */
function MinColorsNote() {
  const d = design.value as Coloured;
  const { k, exact } = d.minColors;
  const p = project.value;
  const have = p.materials.stock.filter((s) => s.forPieces).length;
  const used = new Set(d.pieces.map((q) => q.color).filter(Boolean)).size;
  // names with fewer colours ticked than that: some of their neighbouring pieces may have to match
  const few = laidOutNames(p)
    .map((i) => ({ name: p.names[i].text.trim(), n: nameColors(p, i).length }))
    // single colour mode: a name wears one colour, so any one ticked is enough
    .filter((x) => !p.singleColor && x.n < k);
  return (
    <div class={`mincolors ${have < k || few.length ? 'short' : ''}`}>
      <div>
        This layout needs{' '}
        <b>
          {exact ? '' : 'at most '}
          {k}
        </b>{' '}
        colour{k === 1 ? '' : 's'} so touching {p.singleColor ? 'names' : 'pieces'} always differ.
      </div>
      <div class="muted small">
        {have < k
          ? `Only ${have} sheet${have === 1 ? ' is' : 's are'} marked for pieces: mark ${k - have} more, or some neighbours will match.`
          : few.length
            ? `${few.map((x) => `${x.name} has only ${x.n}`).join(', ')} ticked: tick more, or some neighbours may match.`
            : `Using ${used} of ${have} piece colour${have === 1 ? '' : 's'}.`}
        {exact ? '' : ' (Search stopped early; fewer may be possible.)'}
      </div>
    </div>
  );
}

/** How the backing fits the cover's slot front to back, tape counted, under the parts' sheet choices. */
function SlotFitNote() {
  const p = project.value;
  const f = slotFit(p, p.materials.stock.filter((s) => s.forPieces).map((s) => s.id));
  const mm = (x: number) => (Number.isFinite(x) ? `${+x.toFixed(2)} mm` : '?');
  return (
    <div class={`muted small ${f.l2Play < 0 || f.piecePlay < 0 ? 'warn' : ''}`} title="3b's thickness plus the transfer tape between L3 and 3c's lip, against L2 (and the pieces, which sit behind L2's tape)">
      Cover slot: {mm(f.slot)} (3b + {mm(f.tape)} of tape). Play: {mm(f.l2Play)} for L2, {mm(f.piecePlay)} for the pieces.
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
        {s.tape ? (
          <span class="muted small" title="Taped: for the parts that are glued on, not for pieces">–</span>
        ) : (
          <input type="checkbox" checked={s.forPieces} onChange={() => set((x) => void (x.forPieces = !x.forPieces))} />
        )}
      </td>
      <td>
        <select
          class={`tapesel ${s.tape ? `tape${s.tape.sides}` : ''}`}
          value={s.tape ? `${s.tape.product}/${s.tape.sides}` : ''}
          title={s.tape ? `${s.tape.product} transfer tape on ${s.tape.sides === 2 ? 'both faces' : 'one face'}, laminated before cutting` : 'No transfer tape'}
          onChange={(e) =>
            set((x) => {
              const v = (e.target as HTMLSelectElement).value;
              if (!v) return void delete x.tape;
              const [product, sides] = v.split('/');
              x.tape = { product: product as TapeProduct, sides: sides === '2' ? 2 : 1 };
              // a taped sheet is for glued-on parts, never for the pieces
              x.forPieces = false;
            })
          }
        >
          <option value="">none</option>
          {(Object.keys(TAPES) as TapeProduct[]).flatMap((t) => [
            <option value={`${t}/1`}>{t.replace(/MP$/, '')} · 1 side</option>,
            <option value={`${t}/2`}>{t.replace(/MP$/, '')} · 2 sides</option>,
          ])}
        </select>
      </td>
      <td>
        <button class="small" onClick={() => update((q) => void q.materials.stock.splice(i, 1))}>
          ✕
        </button>
      </td>
    </tr>
  );
}
