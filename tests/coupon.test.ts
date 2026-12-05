import { describe, expect, it } from 'vitest';
import { writeFileSync, mkdirSync } from 'node:fs';
import { defaultProject } from '../src/model';
import { couponSvg } from '../src/geom/coupon';

describe('test coupon', () => {
  it('renders a mini assembly, a clearance ladder and a knob pair', () => {
    const svg = couponSvg(defaultProject());
    if (process.env.NAMEJIG_OUT) {
      mkdirSync(process.env.NAMEJIG_OUT, { recursive: true });
      writeFileSync(`${process.env.NAMEJIG_OUT}/test-coupon.svg`, svg);
    }
    expect(svg).toContain('<svg');
    expect((svg.match(/M/g) ?? []).length).toBeGreaterThan(15);
    expect(svg).not.toContain('NaN');
  });
});
