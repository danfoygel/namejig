import { signal, effect, batch } from '@preact/signals';
import { defaultProject, type Project } from './model';
import type { Design } from './pipeline';
import { betterScore, layoutScore, pieceBasis } from './layouts';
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

/** Fill in fields added after a project was saved. */
export function migrate(p: Partial<Project>): Project {
  const d = defaultProject();
  const merge = (a: any, b: any): any => {
    if (Array.isArray(a) || typeof a !== 'object' || a === null) return b === undefined ? a : b;
    const o: any = { ...a };
    for (const k of Object.keys(b ?? {})) o[k] = k in a ? merge(a[k], b[k]) : b[k];
    return o;
  };
  return merge(d, p);
}

export const project = signal<Project>(load());

const FAST_KEY = 'namejig.fastPreview';
function loadFast(): boolean {
  try {
    return localStorage.getItem(FAST_KEY) === '1';
  } catch {
    return false;
  }
}
/** Fast preview: knobbed pieces in about a second or less, for browsing fonts. Not proved unique, locked or exportable. */
export const fastPreview = signal<boolean>(loadFast());
effect(() => {
  try {
    localStorage.setItem(FAST_KEY, fastPreview.value ? '1' : '0');
  } catch {
    /* ignore */
  }
});
export const design = signal<Design | null>(null);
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
  // A change to anything the pieces depend on starts again from the first layout.
  if (next.piecing.layout && next.piecing.layout === prev.piecing.layout && pieceBasis(next) !== pieceBasis(prev)) next.piecing.layout = 0;
  project.value = next;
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
    batch(() => {
      design.value = m.design;
      status.value = { busy: false, stage: '', frac: 1, error: '', ms: m.ms };
    });
  } else if (m.type === 'zip') zipWaiters.get(m.id)?.(m.data);
  else if (m.type === 'error') {
    if (zipWaiters.has(m.id)) zipWaiters.get(m.id)!(null, m.message);
    else if (m.id === pendingCompute) {
      computing = false;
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
  // a trial still running was for the project as it was before this change
  dropTrial();
}

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
function describe([joints, locks]: [number, number]): string {
  if (!joints && !locks) return 'fully locked';
  const parts = [plural(joints, 'joint') + ' without a knob'];
  if (locks) parts.push(plural(locks, 'piece') + ' failing the lock rule');
  return parts.join(', ');
}

export function tryAgain() {
  const p = project.value;
  const d = design.value;
  if (!d || d.fast || engineDown || status.value.busy || pendingTrial) return;
  const basis = pieceBasis(p);
  const tried = trial.value.basis === basis ? trial.value.tried : 0;
  const layout = Math.max(tried, p.piecing.layout) + 1;
  const cand = structuredClone(p);
  cand.piecing.layout = layout;
  pendingTrial = nextId++;
  trialCtx = { base: JSON.stringify(p), layout, from: layoutScore(d.pieceResult), fromLayout: p.piecing.layout };
  trial.value = { busy: true, stage: `Trying layout ${layout + 1}`, frac: 0, basis, tried: layout, message: '' };
  send({ type: 'trial', id: pendingTrial, project: cand });
}

function finishTrial(score: [number, number]) {
  const ctx = trialCtx!;
  pendingTrial = 0;
  trialCtx = null;
  // The project changed while this was running: the result no longer applies.
  if (JSON.stringify(project.value) !== ctx.base) {
    trial.value = { ...trial.value, busy: false, message: '' };
    return;
  }
  const better = betterScore(score, ctx.from);
  const message = better
    ? `Layout ${ctx.layout + 1} is better (${describe(score)}; layout ${ctx.fromLayout + 1} had ${describe(ctx.from)}).`
    : `Layout ${ctx.layout + 1} isn't better (${describe(score)}), so layout ${ctx.fromLayout + 1} stays (${describe(ctx.from)}).`;
  batch(() => {
    trial.value = { ...trial.value, busy: false, message };
    if (better) update((q) => void (q.piecing.layout = ctx.layout));
  });
}

let timer: ReturnType<typeof setTimeout> | undefined;
effect(() => {
  const p = project.value;
  const fast = fastPreview.value;
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* ignore */
  }
  clearTimeout(timer);
  timer = setTimeout(() => {
    if (engineDown) return setEngineDown(engineDown);
    cancelCompute();
    pendingCompute = nextId++;
    computing = true;
    status.value = { ...status.value, busy: true, stage: 'Starting', frac: 0, error: '' };
    send({ type: 'compute', id: pendingCompute, project: p, fast });
  }, fast ? 60 : 250);
});

export function requestZip(coupon = false): Promise<Uint8Array> {
  if (engineDown) return Promise.reject(new Error(engineDown));
  const id = nextId++;
  return new Promise((res, rej) => {
    zipWaiters.set(id, (d, err) => {
      zipWaiters.delete(id);
      if (d) res(d);
      else rej(new Error(err));
    });
    send({ type: 'export', id, project: project.value, coupon });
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

export const view = signal<'design' | 'suncatcher' | 'layers' | 'sheets' | 'proof'>('design');
