import { signal, effect, batch } from '@preact/signals';
import { defaultProject, migrate, syncAdhesiveSheets, type Project, type Step } from './model';

export { migrate };
import { connected, type Design } from './pipeline';
import { betterScore, layoutScore, pieceBasis, stepBasis } from './layouts';
import type { WorkerIn, WorkerOut } from './worker/engine.worker';

const KEY = 'namejig.project.v1';

function load(): Project {
  try {
    const s = localStorage.getItem(KEY);
    if (s) return migrate(JSON.parse(s));
  } catch {
    /* ignore */
  }
  return defaultProject();
}

export const project = signal<Project>(load());

export const design = signal<Design | null>(null);
/** piece under the pointer, in the design view or the piece-size scatterplot (-1 = none) */
export const hoverPiece = signal(-1);
/** gap (between letters or inside one) under the pointer (index into design.gaps, -1 = none) */
export const hoverGap = signal(-1);
/** highlight the thin-necked parts cut out of the L2 frame (session only) */
export const showDropped = signal(false);
/** highlight joints too short to take a knob, in the step-3/4 design view (session only) */
export const showShortJoints = signal(false);
/** highlight pieces none of whose joints is long enough to take a knob, in the step-2/3 views (session only) */
export const showKnoblessPieces = signal(false);
/** Indices of the pieces that touch another but have no joint at least `min` long: no joint of theirs can take a knob. */
export function knoblessPieces(joints: { a: number; b: number; length: number }[], min: number): Set<number> {
  const longest = new Map<number, number>();
  for (const j of joints) for (const i of [j.a, j.b]) longest.set(i, Math.max(longest.get(i) ?? 0, j.length));
  return new Set([...longest].filter(([, l]) => l < min).map(([i]) => i));
}
/** highlight step-2 pieces whose width or height is under smallPieceMin (mm), in the view and the scatterplot (session only) */
export const showSmallPieces = signal(false);
export const smallPieceMin = signal(12.7);
/** Indices of the pieces (by bounding box) narrower or shorter than the small-piece threshold, when that highlight is on. */
export function smallPieces(dims: { w: number; h: number }[]): Set<number> {
  const s = new Set<number>();
  if (!showSmallPieces.value) return s;
  const min = smallPieceMin.value;
  dims.forEach((b, i) => (b.w < min || b.h < min) && s.add(i));
  return s;
}
/** highlight step-3 pieces whose narrowest neck is under thinNeckMin (mm), in the design view (session only) */
export const showThinNecks = signal(false);
export const thinNeckMin = signal(3);
/** Indices of the pieces whose narrowest neck is under the thin-neck threshold, when that highlight is on. */
export function thinNecks(necks: { neck: number | null }[]): Set<number> {
  const s = new Set<number>();
  if (!showThinNecks.value) return s;
  const min = thinNeckMin.value;
  necks.forEach((n, i) => n.neck !== null && n.neck < min && s.add(i));
  return s;
}
export const status = signal<{ busy: boolean; stage: string; frac: number; error: string; ms: number }>({
  busy: false,
  stage: '',
  frac: 0,
  error: '',
  ms: 0,
});

export function update(f: (p: Project) => void) {
  const prev = project.value;
  const next: Project = structuredClone(prev);
  f(next);
  syncAdhesiveSheets(next);
  // A change to anything the pieces depend on starts again from the first connector attempt.
  if (next.piecing.layout && next.piecing.layout === prev.piecing.layout && pieceBasis(next) !== pieceBasis(prev)) next.piecing.layout = 0;
  // A change to what step k decides takes the user back to step k: the later steps must be walked again.
  for (const k of [1, 2, 3, 4] as const)
    if (next.ui.reached > k && stepBasis(next, k) !== stepBasis(prev, k)) {
      next.ui.reached = Math.max(k, next.ui.step) as Step;
      break;
    }
  project.value = next;
}

/** Go to step k: back to any step, forward one step at a time (or to any step already reached). */
export function goStep(k: Step) {
  const p = project.value;
  if (k > Math.max(p.ui.reached, p.ui.step + 1)) return;
  update((q) => {
    q.ui.step = k;
    q.ui.reached = Math.max(q.ui.reached, k) as Step;
  });
}

/**
 * "Try again": build another layout in the background and switch to it only if it is better.
 * `basis` is the project it was for, so a later change to the pieces clears the message and
 * restarts the count; `tried` is the highest layout tried for that basis.
 */
export const trial = signal<{ busy: boolean; stage: string; frac: number; basis: string; tried: number; message: string }>({
  busy: false,
  stage: '',
  frac: 0,
  basis: '',
  tried: 0,
  message: '',
});

// ---------- worker ----------
let nextId = 1;
let pendingCompute = 0;
/** A compute is running in the worker (its result has not arrived yet). */
let computing = false;
let pendingTrial = 0;
let trialCtx: { base: string; layout: number; from: [number, number]; fromLayout: number } | null = null;
/** Forget a trial whose worker is gone (restarted or crashed); it never reports back. */
function dropTrial(message = '') {
  if (!pendingTrial) return;
  pendingTrial = 0;
  trialCtx = null;
  trial.value = { ...trial.value, busy: false, message };
}
const zipWaiters = new Map<number, (d: Uint8Array | null, err?: string) => void>();

function onMessage(ev: MessageEvent<WorkerOut>) {
  const m = ev.data;
  if (m.type === 'progress' && m.id === pendingCompute) status.value = { ...status.value, busy: true, stage: m.stage, frac: m.frac };
  else if (m.type === 'progress' && m.id === pendingTrial) trial.value = { ...trial.value, stage: m.stage, frac: m.frac };
  else if (m.type === 'trial' && m.id === pendingTrial) finishTrial(m.score);
  else if (m.type === 'result' && m.id === pendingCompute) {
    computing = false;
    const basis = inflight?.basis ?? '';
    inflight = null;
    batch(() => {
      shownBasis.value = basis;
      design.value = m.design;
      status.value = { busy: false, stage: '', frac: 1, error: '', ms: m.ms };
    });
    // A quick layout estimate is on screen: work out the exact one now (unless a newer change is
    // about to start its own compute).
    if (m.design.approx && !scheduled) startCompute(project.value, false);
  } else if (m.type === 'zip') zipWaiters.get(m.id)?.(m.data);
  else if (m.type === 'error') {
    if (zipWaiters.has(m.id)) zipWaiters.get(m.id)!(null, m.message);
    else if (m.id === pendingCompute) {
      computing = false;
      inflight = null;
      status.value = { ...status.value, busy: false, error: m.message };
    } else if (m.id === pendingTrial) dropTrial(`Layout ${trialCtx!.layout + 1} failed: ${m.message}`);
  }
}

/** The entry script this page was loaded with (its name carries the build hash). */
const entryScript = () => (document.querySelector('script[type="module"][src]') as HTMLScriptElement | null)?.src ?? '';

/**
 * Has a newer build been deployed since this page loaded? Each deploy replaces the hashed bundle
 * files, so a page left open across one can no longer load its worker.
 */
async function siteUpdated(): Promise<boolean> {
  try {
    const html = await (await fetch(location.href, { cache: 'no-store' })).text();
    const src = new DOMParser().parseFromString(html, 'text/html').querySelector('script[type="module"][src]')?.getAttribute('src');
    return !!src && new URL(src, location.href).href !== entryScript();
  } catch {
    return false;
  }
}

/** Set once the worker script fails to load: no compute can run until the page is reloaded. */
let engineDown = '';
function setEngineDown(msg: string) {
  engineDown = msg;
  status.value = { ...status.value, busy: false, error: msg };
}

const RELOAD_KEY = 'namejig.reloadedForUpdate';
async function onWorkerLoadFailed() {
  if (await siteUpdated()) {
    // The project is saved on every change, so a reload loses nothing. Guard against a reload loop.
    let recent = false;
    try {
      recent = Date.now() - Number(sessionStorage.getItem(RELOAD_KEY) ?? 0) < 60_000;
      sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
    } catch {
      /* ignore */
    }
    if (!recent) {
      location.reload();
      return;
    }
    setEngineDown('NameJig has been updated. Reload the page to get the new version.');
  } else {
    setEngineDown("Couldn't load the design engine. Check your connection, then reload the page.");
  }
}

function spawn(): Worker {
  const w = new Worker(new URL('./worker/engine.worker.ts', import.meta.url), { type: 'module' });
  w.onmessage = onMessage;
  w.onerror = (e) => {
    e.preventDefault();
    if (w !== worker) return;
    computing = false;
    inflight = null;
    dropTrial();
    for (const f of [...zipWaiters.values()]) f(null, 'The design engine crashed.');
    if (!e.message) {
      // A bare error event (no message) means the worker script itself failed to load.
      setEngineDown('Loading the design engine…');
      void onWorkerLoadFailed();
      return;
    }
    // A crash outside the compute's own error handling: start a fresh worker so the next change retries.
    worker.terminate();
    worker = spawn();
    status.value = { ...status.value, busy: false, error: `The design engine crashed: ${e.message}. Change something to try again.` };
  };
  return w;
}
let worker = spawn();

function send(m: WorkerIn) {
  worker.postMessage(m);
}

/**
 * A compute runs synchronously in the worker and cannot see newer messages, so a stale one would
 * hold up the next (with the UI stuck at "Starting") until it finished. Restart the worker instead.
 * An export in flight is left to finish; the new compute then queues behind it.
 */
function cancelCompute() {
  if (!(computing || pendingTrial) || zipWaiters.size) return;
  worker.terminate();
  worker = spawn();
  computing = false;
  inflight = null;
  // a trial still running was for the project as it was before this change
  dropTrial();
}

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
function describe([joints, locks]: [number, number]): string {
  if (!joints && !locks) return 'fully locked';
  const parts = [plural(joints, 'joint') + ' without a knob'];
  if (locks) parts.push(plural(locks, 'piece') + ' that can move');
  return parts.join(', ');
}

export function tryAgain() {
  const p = project.value;
  const d = design.value;
  if (!connected(d) || engineDown || status.value.busy || pendingTrial) return;
  const basis = pieceBasis(p);
  const tried = trial.value.basis === basis ? trial.value.tried : 0;
  const layout = Math.max(tried, p.piecing.layout) + 1;
  const cand = structuredClone(p);
  cand.piecing.layout = layout;
  pendingTrial = nextId++;
  trialCtx = { base: designBasis(p), layout, from: layoutScore(d.pieceResult), fromLayout: p.piecing.layout };
  trial.value = { busy: true, stage: `Trying connectors ${layout + 1}`, frac: 0, basis, tried: layout, message: '' };
  send({ type: 'trial', id: pendingTrial, project: cand });
}

function finishTrial(score: [number, number]) {
  const ctx = trialCtx!;
  pendingTrial = 0;
  trialCtx = null;
  // The project changed while this was running: the result no longer applies.
  if (designBasis(project.value) !== ctx.base) {
    trial.value = { ...trial.value, busy: false, message: '' };
    return;
  }
  const better = betterScore(score, ctx.from);
  const message = better
    ? `Attempt ${ctx.layout + 1} is better (${describe(score)}; attempt ${ctx.fromLayout + 1} had ${describe(ctx.from)}).`
    : `Attempt ${ctx.layout + 1} isn't better (${describe(score)}), so attempt ${ctx.fromLayout + 1} stays (${describe(ctx.from)}).`;
  batch(() => {
    trial.value = { ...trial.value, busy: false, message };
    if (better) update((q) => void (q.piecing.layout = ctx.layout));
  });
}

/** Everything in the project but where the user is: a change to it makes a design or a running trial stale. */
export function designBasis(p: Project): string {
  const { ui, ...rest } = p;
  return JSON.stringify([rest, ui.units]);
}

/** The compute running in the worker: what it is for and how far it builds. */
let inflight: { basis: string; stage: Step } | null = null;
/** designBasis of the project the design on screen was built for */
export const shownBasis = signal('');
/** a compute is waiting for its debounce */
let scheduled = false;

function startCompute(p: Project, fast: boolean) {
  if (engineDown) return setEngineDown(engineDown);
  cancelCompute();
  pendingCompute = nextId++;
  computing = true;
  const stage = p.ui.step;
  inflight = { basis: designBasis(p), stage };
  status.value = { ...status.value, busy: true, stage: fast ? 'Laying out names' : stage === 1 ? 'Refining the layout' : 'Starting', frac: 0, error: '' };
  send({ type: 'compute', id: pendingCompute, project: p, stage, fast });
}

let timer: ReturnType<typeof setTimeout> | undefined;
effect(() => {
  const p = project.value;
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* ignore */
  }
  clearTimeout(timer);
  scheduled = false;
  const basis = designBasis(p);
  const step = p.ui.step;
  // Moving between steps needs no new compute when what is running, or on screen, already covers
  // this step: a later step's design includes everything an earlier one shows. So stepping back
  // while the connectors are being placed lets them finish.
  if (inflight && inflight.basis === basis && inflight.stage >= step) return;
  const d = design.peek();
  if (!inflight && d && !d.approx && d.stage >= step && shownBasis.peek() === basis) return;
  // Step 1 shows a quick estimate of the layout first (exact welds take seconds), then refines it.
  const fast = step === 1;
  scheduled = true;
  timer = setTimeout(() => {
    scheduled = false;
    startCompute(p, fast);
  }, fast ? 60 : 250);
});

export function requestZip(): Promise<Uint8Array> {
  if (engineDown) return Promise.reject(new Error(engineDown));
  const id = nextId++;
  return new Promise((res, rej) => {
    zipWaiters.set(id, (d, err) => {
      zipWaiters.delete(id);
      if (d) res(d);
      else rej(new Error(err));
    });
    send({ type: 'export', id, project: project.value });
  });
}

export function download(data: BlobPart, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export type View = 'design' | 'suncatcher' | '3d' | 'layers' | 'sheets' | 'proof' | 'assembly';
/** The view on screen within steps 3 and 4. */
export const view = signal<View>('design');
