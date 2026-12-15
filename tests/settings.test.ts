import { describe, expect, it } from 'vitest';
import { applySettings, defaultProject, exportSettings, isSettingsFile, syncAdhesiveSheets, type Project } from '../src/model';

/** A project with every step's settings changed, and a design of its own (names and hand edits). */
function tuned(): Project {
  const p = defaultProject();
  p.names = [{ text: 'Ana' }, { text: 'Bo' }];
  p.letterEdits = [{ name: 0, text: 'Ana', index: 1, font: 'lilita-one@400', moves: { '3': [0.1, 0] } }];
  p.font = { id: 'roboto', family: 'Roboto', weight: 700, ext: true };
  p.tracking = 0.05;
  p.arrangement = 'stagger';
  p.sizing.width = 300;
  p.piecing.algorithm = 'voronoi';
  p.piecing.pieceSize = 20;
  p.piecing.knobNeck = 3.4;
  p.piecing.merges = [[1, 2]];
  p.piecing.mergeKey = 'cut-A';
  p.proof.tau = 0.7;
  p.colors.seed = 9;
  p.colors.overrides = { '4': 'red' };
  p.colors.overrideKey = 'pieces-A';
  p.colors.off = [['red']];
  p.materials.stock.find((s) => s.id === 'blue')!.color = '#0000ff';
  p.frame.tongue.count = 3;
  p.fit.kerf = 0.15;
  p.border.on = true;
  p.engrave = [{ text: 'est. 2026', size: 5, where: 'top' }];
  p.ui = { units: 'mm', step: 5, reached: 5 };
  syncAdhesiveSheets(p);
  return p;
}

describe('settings files', () => {
  it('leave out the names, the hand edits and the place in the steps', () => {
    const f = JSON.parse(JSON.stringify(exportSettings(tuned())));
    expect(isSettingsFile(f)).toBe(true);
    expect(f.settings.names).toBeUndefined();
    expect(f.settings.letterEdits).toBeUndefined();
    expect(f.settings.piecing.merges).toBeUndefined();
    expect(f.settings.colors.overrides).toBeUndefined();
    expect(f.settings.ui).toEqual({ units: 'mm' });
    expect(f.settings.piecing.algorithm).toBe('voronoi');
    expect(f.settings.colors.off).toEqual([['red']]);
  });

  it('carry every setting into another design, which keeps its own names and hand edits', () => {
    const src = tuned();
    const cur = defaultProject();
    cur.names = [{ text: 'Liam' }];
    cur.letterEdits = [{ name: 0, text: 'Liam', index: 0, font: 'lilita-one@400', moves: { '1': [0, 0.2] } }];
    cur.piecing.merges = [[0, 3]];
    cur.piecing.mergeKey = 'cut-B';
    cur.colors.overrides = { '1': 'green' };
    cur.colors.overrideKey = 'pieces-B';
    cur.ui = { units: 'in', step: 2, reached: 3 };
    const out = applySettings(cur, JSON.parse(JSON.stringify(exportSettings(src))));
    // the design's own
    expect(out.names).toEqual(cur.names);
    expect(out.letterEdits).toEqual(cur.letterEdits);
    expect([out.piecing.merges, out.piecing.mergeKey]).toEqual([cur.piecing.merges, 'cut-B']);
    expect([out.colors.overrides, out.colors.overrideKey]).toEqual([cur.colors.overrides, 'pieces-B']);
    expect([out.ui.step, out.ui.reached]).toEqual([2, 3]);
    // everything else from the file
    const { names: _a, letterEdits: _b, piecing: pa, colors: ca, ui: ua, ...rest } = out;
    const { names: _c, letterEdits: _d, piecing: pb, colors: cb, ui: ub, ...want } = src;
    expect(rest).toEqual(want);
    expect({ ...pa, merges: 0, mergeKey: 0 }).toEqual({ ...pb, merges: 0, mergeKey: 0 });
    expect({ ...ca, overrides: 0, overrideKey: 0 }).toEqual({ ...cb, overrides: 0, overrideKey: 0 });
    expect(ua.units).toBe(ub.units);
    // the border's taped sheet came along with the border
    expect(out.materials.stock.some((s) => s.of)).toBe(true);
  });

  it('round-trip: importing a project\'s own settings changes nothing', () => {
    const p = tuned();
    expect(applySettings(p, exportSettings(p))).toEqual(p);
  });

  it('take the settings from a whole project file, and bring an old one up to date', () => {
    const old: any = JSON.parse(JSON.stringify(tuned()));
    delete old.piecing.knobNeck;
    old.piecing.minNeck = 2.6;
    const out = applySettings(defaultProject(), old);
    expect(out.names).toEqual(defaultProject().names);
    expect(out.letterEdits).toEqual([]);
    expect(out.piecing.merges).toEqual([]);
    expect(out.piecing.knobNeck).toBe(2.6);
    expect(out.font.family).toBe('Roboto');
  });

  it('refuse a file that is neither', () => {
    expect(() => applySettings(defaultProject(), { hello: 1 })).toThrow(/not a NameJig/);
    expect(() => applySettings(defaultProject(), [1, 2])).toThrow(/not a NameJig/);
    expect(() => applySettings(defaultProject(), null)).toThrow(/not a NameJig/);
  });
});
