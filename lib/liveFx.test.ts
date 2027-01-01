import { describe, it, expect } from 'vitest';
import { parseFx } from './liveFx';

describe('parseFx', () => {
  it('يقلب السعر: كم ريال تساوي وحدة العملة', () => {
    const r = parseFx({ date: '2027-01-01', sar: { aed: 0.97934, egp: 14.2146 } })!;
    expect(r.AED).toBeCloseTo(1.0211, 3);
    expect(r.EGP).toBeCloseTo(0.07035, 4);
  });
  it('يتجاهل الأرقام الغلط', () => {
    expect(parseFx({ sar: { aed: 979, egp: 14.2, usd: 0 } })).toEqual({ EGP: 0.07042 });
    expect(parseFx({})).toBeNull();
  });
});
