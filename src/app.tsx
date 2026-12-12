import { design, download, goStep, project, requestZip, showDropped, status, trial, update, view } from './state';
import { STEPS, Sidebar } from './ui/Sidebar';
import { DROPPED, Views } from './ui/Views';
import { defaultProject } from './model';
import { migrate } from './state';
import { connected, DROPPED_NOTE } from './pipeline';

export function App() {
  const s = status.value;
  const d = design.value;
  const p = project.value;
  const exportZip = async (coupon: boolean) => {
    try {
      const z = await requestZip(coupon);
      const base = (p.names.map((n) => n.text).join('-') || 'namejig').replace(/[^A-Za-z0-9-]+/g, '');
      download(z as Uint8Array<ArrayBuffer>, coupon ? 'namejig-test-coupon.zip' : `namejig-${base}.zip`, 'application/zip');
    } catch (e) {
      alert(`Export failed: ${(e as Error).message}`);
    }
  };
  const importJson = () => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = '.json,application/json';
    inp.onchange = async () => {
      const f = inp.files?.[0];
      if (!f) return;
      try {
        project.value = migrate(JSON.parse(await f.text()));
      } catch (e) {
        alert(`Could not read project: ${(e as Error).message}`);
      }
    };
    inp.click();
  };
  const step = p.ui.step;
  const conn = connected(d) && step >= 3 ? d : null;
  const certified = !!conn && conn.pieceResult.proof.ok && conn.pieceResult.lock.ok && !conn.errors.length;
  const canGo = (k: number) => k <= Math.max(p.ui.reached, step);
  return (
    <div class="app">
      <header>
        <h1>
          NameJig <span class="muted">name-puzzle suncatchers</span>
        </h1>
        <nav class="stepper">
          {STEPS.map((st, i) => (
            <>
              {i > 0 && <span class="steparrow">›</span>}
              <button
                class={`${step === st.k ? 'active' : ''} ${st.k < step || (st.k > step && canGo(st.k)) ? 'done' : ''}`}
                disabled={!canGo(st.k)}
                title={canGo(st.k) ? undefined : 'Finish the steps before this one first (Next, at the foot of the sidebar)'}
                onClick={() => goStep(st.k)}
              >
                <span class="stepbadge">{st.k}</span> {st.title}
              </button>
            </>
          ))}
        </nav>
        <div class="spacer" />
        <div class="status">
          {s.busy ? (
            <span>
              <span class="spin" /> {s.stage} {Math.round(s.frac * 100)}%
            </span>
          ) : trial.value.busy ? (
            <span>
              <span class="spin" /> {trial.value.stage} {Math.round(trial.value.frac * 100)}%
            </span>
          ) : s.error ? (
            <span class="err">{s.error}</span>
          ) : conn ? (
            <span class={certified ? 'ok' : 'warn'} onClick={() => (view.value = 'proof')} style={{ cursor: 'pointer' }}>
              {certified ? '✔ certified' : '⚠ check Proof'} · {Math.round(s.ms)} ms
            </span>
          ) : d ? (
            <span class="muted">{Math.round(s.ms)} ms</span>
          ) : null}
        </div>
        <button
          title="Toggle units"
          onClick={() =>
            update((q) => {
              q.ui.units = q.ui.units === 'in' ? 'mm' : 'in';
            })
          }
        >
          {p.ui.units === 'in' ? 'in' : 'mm'}
        </button>
        <button onClick={importJson}>Open…</button>
        <button
          onClick={() => {
            if (confirm('Reset all settings to defaults?')) project.value = defaultProject();
          }}
        >
          Reset
        </button>
        <button onClick={() => exportZip(true)} title="Small test pieces to dial in kerf and clearances">
          Test coupon
        </button>
        <button
          class="primary"
          disabled={!d || s.busy || step < 4 || d.stage < 4}
          title={step < 4 ? 'Walk through the steps to step 4 (Frame & export) first' : undefined}
          onClick={() => exportZip(false)}
        >
          Export SVGs (.zip)
        </button>
      </header>
      <main>
        <Sidebar />
        <div class="content">
          {d && (d.errors.length > 0 || d.warnings.length > 0) && (
            <div class="messages">
              {d.errors.map((e) => (
                <div class="err">⛔ {e}</div>
              ))}
              {d.warnings.map((w) => (
                <div class="warn">
                  ⚠ {w}
                  {w.includes(DROPPED_NOTE) && d.dropped.length > 0 && (
                    <label class="msgtoggle" title="Outline the cut-away parts of the L2 frame on the design">
                      <input type="checkbox" checked={showDropped.value} onChange={() => (showDropped.value = !showDropped.value)} />{' '}
                      <span class="swatch" style={{ background: DROPPED }} /> highlight them
                    </label>
                  )}
                </div>
              ))}
            </div>
          )}
          <Views />
        </div>
      </main>
    </div>
  );
}
