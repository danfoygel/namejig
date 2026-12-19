import { describe, expect, it } from 'vitest';
import { adhesiveFor, defaultProject, migrate, nameColors, slotFit, stockLabel, syncAdhesiveSheets, thicknessRules } from '../src/model';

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
    old.materials.stock = old.materials.stock.filter((s: any) => !s.tape);
    old.materials.stock[0].thickness = 2.8;
    old.materials.assign = { L1: 'clear', L2: 'clear', L3: 'clear', s3b: 'clear', s3c: 'clear' };
    return old;
  };

  /** a project as saved in version 2: one "adhesive" sheet carrying every glued-on clear part */
  const version2 = () => {
    const old: any = JSON.parse(JSON.stringify(defaultProject()));
    old.version = 2;
    old.materials.stock = old.materials.stock.filter((s: any) => !s.tape);
    old.materials.stock.push({ id: 'clear-adhesive', name: 'Clear with adhesive', color: 'clear', clear: true, thickness: 2.9, w: 300, h: 300, qty: 2, forPieces: false, adhesive: true });
    old.materials.assign = { L1: 'clear', L2: 'clear-adhesive', L3: 'clear', s3b: 'clear-adhesive', s3c: 'clear-adhesive', gap: 'clear-adhesive' };
    return old;
  };

  it('gives a project saved before the adhesive sheet taped sheets, as thick as its L2, for every glued-on clear part', () => {
    const old = beforeAdhesive();
    const p = migrate(old);
    expect(p.version).toBe(4);
    // L2 and the gap parts on 467MP one side; 3b on 468MP both sides; 3c plain, with L1
    expect(p.materials.assign).toEqual({ L1: 'clear', L2: 'clear-adhesive', L3: 'clear', s3b: 'clear-468', s3c: 'clear', gap: 'clear-adhesive' });
    const at = (id: string) => p.materials.stock.filter((s) => s.id === id);
    expect(at('clear-adhesive')).toHaveLength(1);
    expect(at('clear-adhesive')[0]).toMatchObject({ name: 'Clear', clear: true, forPieces: false, tape: { product: '467MP', sides: 1 }, thickness: 2.8, qty: 2 });
    expect(at('clear-adhesive')[0]).not.toHaveProperty('adhesive');
    expect(at('clear-468')[0]).toMatchObject({ tape: { product: '468MP', sides: 2 }, thickness: 2.8 });
    // the rest of the saved list is kept
    expect(p.materials.stock.length).toBe(old.materials.stock.length + 2);
  });

  it('moves L2 and the strips onto an adhesive sheet saved for the gap parts alone', () => {
    const old = beforeAdhesive();
    old.materials.stock.push({ id: 'clear-adhesive', name: 'Clear with adhesive', color: 'clear', clear: true, thickness: 3, w: 300, h: 300, qty: 1, forPieces: false });
    old.materials.assign.gap = 'clear-adhesive';
    const p = migrate(old);
    expect(p.materials.assign).toMatchObject({ L2: 'clear-adhesive', s3b: 'clear-468', s3c: 'clear', gap: 'clear-adhesive' });
    expect(p.materials.stock.filter((s) => s.id === 'clear-adhesive')).toMatchObject([{ tape: { product: '467MP', sides: 1 }, qty: 2 }]);
  });

  it('splits a version 2 adhesive sheet: 467MP on one side for L2, 468MP on both for 3b, 3c plain', () => {
    const p = migrate(version2());
    expect(p.version).toBe(4);
    expect(p.materials.assign).toEqual({ L1: 'clear', L2: 'clear-adhesive', L3: 'clear', s3b: 'clear-468', s3c: 'clear', gap: 'clear-adhesive' });
    expect(p.materials.stock.find((s) => s.id === 'clear-adhesive')).toMatchObject({ name: 'Clear', tape: { product: '467MP', sides: 1 }, thickness: 2.9 });
    expect(p.materials.stock.find((s) => s.id === 'clear-468')).toMatchObject({ name: 'Clear', tape: { product: '468MP', sides: 2 }, thickness: 2.9, w: 300, h: 300 });
    // a border sheet saved as "Blue with adhesive" becomes Blue with 468MP on one side
    const old = version2();
    old.materials.stock.push({ id: 'blue-adhesive', name: 'Blue with adhesive', color: '#277da1', clear: false, thickness: 3, w: 300, h: 300, qty: 1, forPieces: false, adhesive: true, of: 'blue' });
    old.border.on = true;
    old.border.color = 'blue';
    expect(adhesiveFor(migrate(old), 'blue')).toMatchObject({ id: 'blue-adhesive', name: 'Blue', tape: { product: '468MP', sides: 1 } });
  });

  it('leaves the sheets chosen in a current project alone', () => {
    const chose: any = JSON.parse(JSON.stringify(defaultProject()));
    chose.materials.assign.gap = 'clear';
    chose.materials.assign.L2 = 'clear';
    expect(migrate(chose).materials.assign).toMatchObject({ gap: 'clear', L2: 'clear', s3b: 'clear-468', s3c: 'clear' });
  });

  it("moves a version 3 border sheet from 467MP to 468MP, and leaves L2's 467MP and a later choice alone", () => {
    const old: any = JSON.parse(JSON.stringify(defaultProject()));
    old.version = 3;
    old.border.on = true;
    old.border.color = 'blue';
    syncAdhesiveSheets(old);
    old.materials.stock.find((s: any) => s.of === 'blue').tape = { product: '467MP', sides: 1 };
    const p = migrate(old);
    expect(p.version).toBe(4);
    expect(adhesiveFor(p, 'blue')?.tape).toEqual({ product: '468MP', sides: 1 });
    expect(p.materials.stock.find((s) => s.id === 'clear-467')?.tape).toEqual({ product: '467MP', sides: 1 });
    // picked by hand in a version 4 project: kept
    const chose: any = JSON.parse(JSON.stringify(p));
    chose.materials.stock.find((s: any) => s.of === 'blue').tape = { product: '467MP', sides: 1 };
    expect(adhesiveFor(migrate(chose), 'blue')?.tape).toEqual({ product: '467MP', sides: 1 });
  });

  it('keeps a taped version of the border colour while the border is on', () => {
    const p = defaultProject();
    syncAdhesiveSheets(p);
    expect(p.materials.stock.filter((s) => s.of)).toEqual([]);
    p.border.on = true;
    p.border.color = 'blue';
    syncAdhesiveSheets(p);
    expect(adhesiveFor(p, 'blue')).toMatchObject({ id: 'blue-adhesive', name: 'Blue', color: '#277da1', tape: { product: '468MP', sides: 1 }, forPieces: false, of: 'blue' });
    expect(stockLabel(adhesiveFor(p, 'blue')!)).toBe('Blue · 468MP on one side');
    // a second pass changes nothing; a new colour swaps it; off drops it
    const n = p.materials.stock.length;
    syncAdhesiveSheets(p);
    expect(p.materials.stock.length).toBe(n);
    p.border.color = 'red';
    syncAdhesiveSheets(p);
    expect(adhesiveFor(p, 'blue')).toBeUndefined();
    expect(adhesiveFor(p, 'red')?.name).toBe('Red');
    expect(p.materials.stock.length).toBe(n);
    p.border.on = false;
    syncAdhesiveSheets(p);
    expect(p.materials.stock.filter((s) => s.of)).toEqual([]);
  });

  it('counts the tape in the cover slot: 3b plus two layers of 468MP', () => {
    const p = defaultProject();
    const f = slotFit(p, ['red']);
    expect(f.tape).toBeCloseTo(0.26, 9);
    expect(f.slot).toBeCloseTo(3.26, 9);
    expect(f.l2Play).toBeCloseTo(0.26, 9);
    // the pieces sit on L1, behind L2's 467MP
    expect(f.piecePlay).toBeCloseTo(0.31, 9);
    // a thicker piece sheet eats into that play
    p.materials.stock.find((s) => s.id === 'red')!.thickness = 3.4;
    expect(slotFit(p, ['red', 'blue']).piecePlay).toBeCloseTo(-0.09, 9);
  });

  it('lists which sheets must be no thicker than which, checked against the measured thicknesses', () => {
    const p = defaultProject();
    const rules = thicknessRules(p, ['red', 'blue'], true);
    expect(rules.map((r) => r.rule)).toEqual([
      'L2 frame ≤ 3b strips + 0.26 mm',
      'Every piece sheet ≤ 3b strips + 0.31 mm',
      'Every piece sheet ≤ L2 frame + 0.10 mm',
      'Gap-part sheet = L2 frame, to within 0.05 mm (tape included)',
      'L1 backing ≤ 3c strips + 0.05 mm',
    ]);
    expect(rules.every((r) => r.ok)).toBe(true);
    // a thick red sheet breaks both piece rules, and the reason names it
    p.materials.stock.find((s) => s.id === 'red')!.thickness = 3.4;
    const bad = thicknessRules(p, ['red', 'blue'], false);
    expect(bad.filter((r) => !r.ok).map((r) => r.rule)).toEqual(['Every piece sheet ≤ 3b strips + 0.31 mm', 'Every piece sheet ≤ L2 frame + 0.10 mm']);
    expect(bad[1].why).toContain('Thickest piece sheet Red 3.40 mm');
    // no gap parts: no gap rule
    expect(bad.some((r) => /Gap/.test(r.rule))).toBe(false);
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
