import { describe, it, expect } from 'vitest';
import { sumByCurrency } from './currency';

describe('sumByCurrency', () => {
  const sum = (rows: [number, string?][]) => sumByCurrency(rows, r => r[0], r => r[1]);
  it('ما يجمع الدرهم على الريال', () => {
    expect(sum([[1000, 'AED'], [500, 'SAR'], [2000, 'AED'], [700, 'SAR']]))
      .toEqual([{ currency: 'AED', amount: 3000 }, { currency: 'SAR', amount: 1200 }]);
  });
  it('الأكبر قيمةً بعد التحويل أولاً (الجنيه أقل من الريال)', () => {
    expect(sum([[5000, 'EGP'], [1000, 'SAR']]).map(t => t.currency)).toEqual(['SAR', 'EGP']);
  });
  it('بدون عملة = ريال، والصفر ما يطلع', () => {
    expect(sum([[100], [0, 'AED']])).toEqual([{ currency: 'SAR', amount: 100 }]);
  });
});
