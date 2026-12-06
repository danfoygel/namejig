import { signal, effect, batch } from '@preact/signals';
import { defaultProject, type Project } from './model';
import type { Design } from './pipeline';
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
  const next: Project = structuredClone(project.value);
  f(next);
  project.value = next;
}

// ---------- worker ----------
let nextId = 1;
let pendingCompute = 0;
/** A compute is running in the worker (its result has not arrived yet). */
let computing = false;
const zipWaiters = new Map<number, (d: Uint8Array | null, err?: string) => void>();

function onMessage(ev: MessageEvent<WorkerOut>) {
  const m = ev.data;
  if (m.type === 'progress' && m.id === pendingCompute) status.value = { ...status.value, busy: true, stage: m.stage, frac: m.frac };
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
    }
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
  if (!computing || zipWaiters.size) return;
  worker.terminate();
  worker = spawn();
  computing = false;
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
