import { describe, expect, it } from 'vitest';
import { adhesiveFor, defaultProject, migrate, nameColors, syncAdhesiveSheets } from '../src/model';

describe('migrate', () => {
  it('turns per-name piece sizes into one design-wide piece size', () => {
    const old: any = defaultProject();
    delete old.piecing.pieceSize;
    old.names = [
      { text: 'Ana', pieceSize: 30 },
      { text: 'Bo', pieceSize: 18 },
    ];
    const p = migrate(old);
    expect(p.piecing.pieceSize).toBe(30);
    expect(p.names).toEqual([{ text: 'Ana' }, { text: 'Bo' }]);
  });

  it("gives a project saved before the knobs had their own min neck its step-1 min neck for them", () => {
    const old: any = JSON.parse(JSON.stringify(defaultProject()));
    delete old.piecing.knobNeck;
    old.piecing.minNeck = 2.4;
    expect(migrate(old).piecing.knobNeck).toBe(2.4);
    old.piecing.knobNeck = 3.5;
    expect(migrate(old).piecing.knobNeck).toBe(3.5);
  });

  it('keeps sharp corners in a project saved before the corner radius, so its hand merges still apply', () => {
    const old: any = JSON.parse(JSON.stringify(defaultProject()));
    expect(old.frame.cornerRadius).toBe(1);
    expect(migrate(old).frame.cornerRadius).toBe(1);
    delete old.frame.cornerRadius;
    expect(migrate(old).frame.cornerRadius).toBe(0);
    // for a while it was the gap parts' radius alone
    old.frame.gapRadius = 0.75;
    const p = migrate(old);
    expect(p.frame.cornerRadius).toBe(0.75);
    expect('gapRadius' in p.frame).toBe(false);
  });

  it('moves tongues saved at the old 0.5" default inset in to the new default, and keeps any other inset', () => {
    const d = defaultProject();
    const old: any = JSON.parse(JSON.stringify(d));
    old.frame.tongue.inset = 0.5 * 25.4;
    expect(migrate(old).frame.tongue.inset).toBe(d.frame.tongue.inset);
    expect(d.frame.tongue.inset).toBeCloseTo(1.5 * 25.4, 9);
    old.frame.tongue.inset = 20;
    expect(migrate(old).frame.tongue.inset).toBe(20);
  });

  /** a project as saved before the adhesive sheet: every clear part on 'clear', no gap stock */
  const beforeAdhesive = () => {
    const old: any = JSON.parse(JSON.stringify(defaultProject()));
    old.version = 1;
    old.materials.stock = old.materials.stock.filter((s: any) => s.id !== 'clear-adhesive');
    old.materials.stock[0].thickness = 2.8;
    old.materials.assign = { L1: 'clear', L2: 'clear', L3: 'clear', s3b: 'clear', s3c: 'clear' };
    return old;
  };

  it('gives a project saved before the adhesive sheet one, as thick as its L2, for every glued-on clear part', () => {
    const old = beforeAdhesive();
    const p = migrate(old);
    expect(p.version).toBe(2);
    expect(p.materials.assign).toEqual({ L1: 'clear', L2: 'clear-adhesive', L3: 'clear', s3b: 'clear-adhesive', s3c: 'clear-adhesive', gap: 'clear-adhesive' });
    const st = p.materials.stock.filter((s) => s.id === 'clear-adhesive');
    expect(st).toHaveLength(1);
    expect(st[0]).toMatchObject({ name: 'Clear with adhesive', clear: true, forPieces: false, adhesive: true, thickness: 2.8, qty: 2 });
    // the rest of the saved list is kept
    expect(p.materials.stock.length).toBe(old.materials.stock.length + 1);
  });

  it('moves L2 and the strips onto an adhesive sheet saved for the gap parts alone', () => {
    const old = beforeAdhesive();
    old.materials.stock.push({ id: 'clear-adhesive', name: 'Clear with adhesive', color: 'clear', clear: true, thickness: 3, w: 300, h: 300, qty: 1, forPieces: false });
    old.materials.assign.gap = 'clear-adhesive';
    const p = migrate(old);
    expect(p.materials.assign).toMatchObject({ L2: 'clear-adhesive', s3b: 'clear-adhesive', s3c: 'clear-adhesive', gap: 'clear-adhesive' });
    expect(p.materials.stock.filter((s) => s.id === 'clear-adhesive')).toMatchObject([{ adhesive: true, qty: 2 }]);
  });

  it('leaves the sheets chosen in a current project alone', () => {
    const chose: any = JSON.parse(JSON.stringify(defaultProject()));
    chose.materials.assign.gap = 'clear';
    chose.materials.assign.L2 = 'clear';
    expect(migrate(chose).materials.assign).toMatchObject({ gap: 'clear', L2: 'clear', s3b: 'clear-adhesive' });
  });

  it('keeps an adhesive version of the border colour while the border is on', () => {
    const p = defaultProject();
    syncAdhesiveSheets(p);
    expect(p.materials.stock.filter((s) => s.of)).toEqual([]);
    p.border.on = true;
    p.border.color = 'blue';
    syncAdhesiveSheets(p);
    expect(adhesiveFor(p, 'blue')).toMatchObject({ id: 'blue-adhesive', name: 'Blue with adhesive', color: '#277da1', adhesive: true, forPieces: false, of: 'blue' });
    // a second pass changes nothing; a new colour swaps it; off drops it
    const n = p.materials.stock.length;
    syncAdhesiveSheets(p);
    expect(p.materials.stock.length).toBe(n);
    p.border.color = 'red';
    syncAdhesiveSheets(p);
    expect(adhesiveFor(p, 'blue')).toBeUndefined();
    expect(adhesiveFor(p, 'red')?.name).toBe('Red with adhesive');
    expect(p.materials.stock.length).toBe(n);
    p.border.on = false;
    syncAdhesiveSheets(p);
    expect(p.materials.stock.filter((s) => s.of)).toEqual([]);
  });

  it('keeps a saved design-wide piece size', () => {
    const p = defaultProject();
    p.piecing.pieceSize = 17;
    expect(migrate(JSON.parse(JSON.stringify(p))).piecing.pieceSize).toBe(17);
  });

  it('turns a single colour name ticked for one colour into its pick, and ignores ticks in that mode', () => {
    const old: any = defaultProject();
    old.singleColor = true;
    old.names = [{ text: 'Ana' }, { text: 'Bo' }];
    const tinted = old.materials.stock.filter((s: any) => s.forPieces).map((s: any) => s.id);
    old.colors.off = [tinted.filter((c: string) => c !== 'green'), []];
    delete old.colors.pick;
    const p = migrate(old);
    expect(p.colors.pick).toEqual(['green', '']);
    expect(nameColors(p, 0)).toEqual(['green']);
    expect(nameColors(p, 1)).toEqual(tinted);
    // out of single colour mode the pick is set aside and the ticks apply again
    p.singleColor = false;
    expect(nameColors(p, 0)).toEqual(['green']);
    p.colors.off = [];
    expect(nameColors(p, 0)).toEqual(tinted);
  });
});
