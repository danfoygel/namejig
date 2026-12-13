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
