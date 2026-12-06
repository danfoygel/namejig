/// <reference lib="webworker" />
import { zipSync, strToU8 } from 'fflate';
import { computeDesign, couponFile, exportFiles, type Design } from '../pipeline';
import { layoutScore } from '../layouts';
import type { Project } from '../model';

export type WorkerIn =
  | { type: 'compute'; id: number; project: Project; fast?: boolean }
  /** Build a full design without showing it, and report how good its layout is. */
  | { type: 'trial'; id: number; project: Project }
  | { type: 'export'; id: number; project: Project; coupon?: boolean };

export type WorkerOut =
  | { type: 'progress'; id: number; stage: string; frac: number }
  | { type: 'result'; id: number; design: Design; ms: number }
  | { type: 'trial'; id: number; score: [number, number]; ms: number }
  | { type: 'zip'; id: number; data: Uint8Array; files: string[] }
  | { type: 'error'; id: number; message: string };

let latest = 0;
let lastDesign: { key: string; design: Design } | null = null;

const post = (m: WorkerOut, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfer);

self.onmessage = (ev: MessageEvent<WorkerIn>) => {
  const msg = ev.data;
  if (msg.type === 'compute') latest = msg.id;
  // Let any newer queued message arrive first; skip stale computes.
  setTimeout(() => run(msg), 0);
};

async function run(msg: WorkerIn) {
  if (msg.type === 'compute' && msg.id !== latest) return;
  try {
    // Exports always use the full, certified design.
    const fast = msg.type === 'compute' && !!msg.fast;
    const key = `${fast}|${JSON.stringify(msg.project)}`;
    const t0 = performance.now();
    let design: Design;
    if (lastDesign && lastDesign.key === key) design = lastDesign.design;
    else {
      let lastPost = 0,
        lastStage = '';
      design = await computeDesign(msg.project, (stage, frac) => {
        const now = performance.now();
        // throttle counters, but never drop the first report of a new stage
        const kind = stage.replace(/\(.*?\)/g, '');
        if (now - lastPost > 100 || frac >= 1 || kind !== lastStage) {
          lastPost = now;
          lastStage = kind;
          post({ type: 'progress', id: msg.id, stage, frac });
        }
      }, { fast });
      lastDesign = { key, design };
    }
    if (msg.type === 'compute') {
      post({ type: 'result', id: msg.id, design, ms: performance.now() - t0 });
    } else if (msg.type === 'trial') {
      post({ type: 'trial', id: msg.id, score: layoutScore(design.pieceResult), ms: performance.now() - t0 });
    } else {
      const files = msg.coupon ? [couponFile(msg.project)] : exportFiles(design, msg.project);
      const zipped = zipSync(Object.fromEntries(files.map((f) => [f.name, strToU8(f.data)])));
      post({ type: 'zip', id: msg.id, data: zipped, files: files.map((f) => f.name) }, [zipped.buffer]);
    }
  } catch (e) {
    post({ type: 'error', id: msg.id, message: e instanceof Error ? e.message : String(e) });
  }
}
