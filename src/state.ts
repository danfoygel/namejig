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
const worker = new Worker(new URL('./worker/engine.worker.ts', import.meta.url), { type: 'module' });
let nextId = 1;
let pendingCompute = 0;
const zipWaiters = new Map<number, (d: Uint8Array | null, err?: string) => void>();

worker.onmessage = (ev: MessageEvent<WorkerOut>) => {
  const m = ev.data;
  if (m.type === 'progress' && m.id === pendingCompute) status.value = { ...status.value, busy: true, stage: m.stage, frac: m.frac };
  else if (m.type === 'result' && m.id === pendingCompute)
    batch(() => {
      design.value = m.design;
      status.value = { busy: false, stage: '', frac: 1, error: '', ms: m.ms };
    });
  else if (m.type === 'zip') zipWaiters.get(m.id)?.(m.data);
  else if (m.type === 'error') {
    if (zipWaiters.has(m.id)) zipWaiters.get(m.id)!(null, m.message);
    else if (m.id === pendingCompute) status.value = { ...status.value, busy: false, error: m.message };
  }
};

function send(m: WorkerIn) {
  worker.postMessage(m);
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
  timer = setTimeout(() => {
    pendingCompute = nextId++;
    status.value = { ...status.value, busy: true, stage: 'Starting', frac: 0, error: '' };
    send({ type: 'compute', id: pendingCompute, project: p });
  }, 250);
});

export function requestZip(coupon = false): Promise<Uint8Array> {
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
