import { design, download, fastPreview, project, requestZip, status, trial, update, view } from './state';
import { Sidebar } from './ui/Sidebar';
import { Views } from './ui/Views';
import { defaultProject } from './model';
import { migrate } from './state';

const TABS = [
  ['design', 'Design'],
  ['suncatcher', 'Suncatcher'],
  ['3d', '3D'],
  ['layers', 'Layers'],
  ['sheets', 'Cut sheets'],
  ['proof', 'Proof'],
] as const;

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
  const certified = d && d.pieceResult.proof.ok && d.pieceResult.lock.ok && !d.errors.length;
  return (
    <div class="app">
      <header>
        <h1>
          NameJig <span class="muted">name-puzzle suncatchers</span>
        </h1>
        <nav class="tabs">
          {TABS.map(([k, label]) => (
            <button class={view.value === k ? 'active' : ''} onClick={() => (view.value = k)}>
              {label}
            </button>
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
          ) : d?.fast ? (
            <span class="muted">fast preview · {Math.round(s.ms)} ms</span>
          ) : d ? (
            <span class={certified ? 'ok' : 'warn'} onClick={() => (view.value = 'proof')} style={{ cursor: 'pointer' }}>
              {certified ? '✔ certified' : '⚠ check Proof'} · {Math.round(s.ms)} ms
            </span>
          ) : null}
        </div>
        <label class={`fasttoggle ${fastPreview.value ? 'on' : ''}`} title="Jigsaw pieces in about a second, for trying fonts and layouts. Knobs are not checked for uniqueness and the lock rule is skipped; turn off to build the certified puzzle.">
          <input type="checkbox" checked={fastPreview.value} onChange={() => (fastPreview.value = !fastPreview.value)} /> ⚡ Fast preview
        </label>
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
          disabled={!d || s.busy || d.fast}
          title={d?.fast ? 'Turn off fast preview to build the certified puzzle first' : undefined}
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
                <div class="warn">⚠ {w}</div>
              ))}
            </div>
          )}
          <Views />
        </div>
      </main>
    </div>
  );
}
