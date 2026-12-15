import { design, download, goStep, project, requestZip, showDropped, status, trial, update, view } from './state';
import { STEPS, Sidebar } from './ui/Sidebar';
import { DROPPED, Views } from './ui/Views';
import { applySettings, defaultProject, exportSettings, isSettingsFile } from './model';
import { migrate } from './state';
import { connected, DROPPED_NOTE } from './pipeline';

export function App() {
  const s = status.value;
  const d = design.value;
  const p = project.value;
  const exportZip = async () => {
    try {
      const z = await requestZip();
      const base = (p.names.map((n) => n.text).join('-') || 'namejig').replace(/[^A-Za-z0-9-]+/g, '');
      download(z as Uint8Array<ArrayBuffer>, `namejig-${base}.zip`, 'application/zip');
    } catch (e) {
      alert(`Export failed: ${(e as Error).message}`);
    }
  };
  /** Ask for a .json file and hand its parsed contents to `use`. */
  const pickJson = (what: string, use: (data: unknown) => void) => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = '.json,application/json';
    inp.onchange = async () => {
      const f = inp.files?.[0];
      if (!f) return;
      try {
        use(JSON.parse(await f.text()));
      } catch (e) {
        alert(`Could not read ${what}: ${(e as Error).message}`);
      }
    };
    inp.click();
  };
  const importSettings = (data: unknown) => update((q) => void Object.assign(q, applySettings(q, data)));
  // a settings file opened as a project would lose the names: apply it as settings instead
  const importJson = () => pickJson('project', (data) => (isSettingsFile(data) ? importSettings(data) : (project.value = migrate(data as object))));
  const exportSettingsJson = () => download(JSON.stringify(exportSettings(p), null, 2), 'namejig-settings.json', 'application/json');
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
          title="Save every setting, from all the steps (font, size, layout, pieces, knobs, colours, frame, fit, sheets, engraving), to a file. The names and the letters, pieces and colours changed by hand are left out."
          onClick={exportSettingsJson}
        >
          Export settings
        </button>
        <button
          title="Load the settings from a settings file (or a saved project.json) into this design. The names, and the letters, pieces and colours changed by hand, stay as they are."
          onClick={() => pickJson('settings', importSettings)}
        >
          Import settings…
        </button>
        <button
          onClick={() => {
            if (confirm('Reset all settings to defaults?')) project.value = defaultProject();
          }}
        >
          Reset
        </button>
        <button
          class="primary"
          disabled={!d || s.busy || step < 5 || d.stage < 5}
          title={step < 5 ? 'Walk through the steps to step 5 (Frame & export) first' : undefined}
          onClick={() => exportZip()}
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
