import { describe, expect, it } from 'vitest';
import { defaultProject, migrate, nameColors } from '../src/model';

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

  it('moves tongues saved at the old 0.5" default inset in to the new default, and keeps any other inset', () => {
    const d = defaultProject();
    const old: any = JSON.parse(JSON.stringify(d));
    old.frame.tongue.inset = 0.5 * 25.4;
    expect(migrate(old).frame.tongue.inset).toBe(d.frame.tongue.inset);
    expect(d.frame.tongue.inset).toBeCloseTo(1.5 * 25.4, 9);
    old.frame.tongue.inset = 20;
    expect(migrate(old).frame.tongue.inset).toBe(20);
  });

  it('gives a project saved before the adhesive sheet one, as thick as its L2, for the gap parts', () => {
    const old: any = JSON.parse(JSON.stringify(defaultProject()));
    old.materials.stock = old.materials.stock.filter((s: any) => s.id !== 'clear-adhesive');
    old.materials.stock[0].thickness = 2.8;
    delete old.materials.assign.gap;
    const p = migrate(old);
    expect(p.materials.assign.gap).toBe('clear-adhesive');
    const st = p.materials.stock.filter((s) => s.id === 'clear-adhesive');
    expect(st).toHaveLength(1);
    expect(st[0]).toMatchObject({ name: 'Clear with adhesive', clear: true, forPieces: false, thickness: 2.8 });
    // the rest of the saved list is kept, and a saved choice is left alone
    expect(p.materials.stock.length).toBe(old.materials.stock.length + 1);
    const chose: any = JSON.parse(JSON.stringify(defaultProject()));
    chose.materials.assign.gap = 'clear';
    expect(migrate(chose).materials.assign.gap).toBe('clear');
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
