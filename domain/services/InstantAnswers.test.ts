import { describe, it, expect } from 'vitest';
import { numTokens, fixTypos } from './InstantAnswers';
import { instantAnswer, norm } from './InstantAnswers';

const TODAY = '2026-12-16';
const data: any = {
  properties: [{ id: 'p1', name: 'برج النخيل' }, { id: 'p2', name: 'الزاهية B1' }],
  units: [
    { id: 'u1', propertyId: 'p1', number: '101', currentContractId: 'c1' },
    { id: 'u2', propertyId: 'p1', number: '102' },
    { id: 'u3', propertyId: 'p2', number: '220', currentContractId: 'c2' },
  ],
  tenants: [
    { id: 't1', name: 'أحمد العمري', phone: '', contractIds: ['c1'] },
    { id: 't2', name: 'هاكان غوندوز', phone: '', contractIds: ['c2'] },
  ],
  contracts: [
    { id: 'c1', contractNumber: 'CT-1', unitId: 'u1', tenantId: 't1', startDate: '2026-01-01', endDate: '2026-12-31', annualValue: 40000, installmentsCount: 4, status: 'active' },
    { id: 'c2', contractNumber: 'CT-2', unitId: 'u3', tenantId: 't2', startDate: '2026-07-25', endDate: '2027-07-24', annualValue: 60000, installmentsCount: 4, status: 'active', currency: 'AED' },
  ],
  payments: [
    { id: 'a', contractId: 'c1', amount: 10000, dueDate: '2026-10-01', status: 'overdue', installmentNumber: 4 },
    { id: 'b', contractId: 'c1', amount: 10000, dueDate: '2026-07-01', paidDate: '2026-12-03', status: 'paid', installmentNumber: 3 },
    { id: 'c', contractId: 'c2', amount: 15000, currency: 'AED', dueDate: '2026-12-25', status: 'pending', installmentNumber: 2 },
    { id: 'd', contractId: 'c2', amount: 15000, currency: 'AED', dueDate: '2026-11-02', paidDate: '2026-11-02', status: 'paid', installmentNumber: 1 },
  ],
};
const ask = (q: string) => instantAnswer(q, data, { today: TODAY, userName: 'مصطفى بشرى' });

describe('InstantAnswers', () => {
  it('التطبيع', () => { expect(norm('المتأخّرين؟')).toBe('المتاخرين'); });
  it('المتأخرين', () => {
    const a = ask('مين متأخر في الدفع؟')!;
    expect(a.intent).toBe('overdue');
    expect(a.text).toContain('أحمد العمري');
    expect(a.text).toContain('10,000 ريال');
    expect(a.text).not.toContain('هاكان');
  });
  it('تحصيل الشهر بكل عملة لحالها', () => {
    const a = ask('كم حصلنا هالشهر')!;
    expect(a.intent).toBe('collected');
    expect(a.text).toContain('10,000 ريال');
    expect(a.text).not.toContain('25,000');
  });
  it('الدفعات المستحقة تجاوب عن الدفعات مو العقود', () => {
    const a = ask('أعطني الدفعات النهائية هذا الشهر')!;
    expect(a.intent).toBe('due');
    expect(a.text).toContain('هاكان غوندوز');
    expect(a.text).toContain('15,000 درهم');
  });
  it('العدد والإشغال', () => {
    expect(ask('كم عدد العقارات اللي عندنا')!.text).toContain('**2** عقار');
    const o = ask('وش الوحدات الشاغرة')!;
    expect(o.intent).toBe('occupancy');
    expect(o.text).toContain('وحدة 102');
  });
  it('مستأجر بالاسم', () => {
    const a = ask('وش وضع هاكان')!;
    expect(a.intent).toBe('tenant');
    expect(a.text).toContain('الزاهية B1 وحدة 220');
    expect(a.text).toContain('ما عليه شي متأخر');
  });
  it('عقود تنتهي', () => {
    const a = ask('العقود اللي قربت تنتهي')!;
    expect(a.intent).toBe('renewals');
    expect(a.text).toContain('أحمد العمري');
  });
  it('سلام، ومع موضوع يروح للموضوع', () => {
    expect(ask('هلا يا سند تسمعني')!.intent).toBe('greet');
    expect(ask('هلا سند مين متأخر')!.intent).toBe('overdue');
  });
  it('سؤال غريب يروح للنموذج', () => {
    expect(ask('اكتب لي رسالة اعتذار للمستأجر عن انقطاع الماء')).toBeNull();
  });
});

describe('numTokens — نطق الأرقام', () => {
  const t = (n: number) => numTokens(n)!.map(x => x.replace('numbers/', '').replace('words/and', 'و')).join(' ');
  it('آحاد وعشرات ومئات', () => {
    expect(t(0)).toBe('0'); expect(t(7)).toBe('7'); expect(t(15)).toBe('15'); expect(t(40)).toBe('40');
    expect(t(25)).toBe('5 و 20'); expect(t(350)).toBe('300 و 50'); expect(t(999)).toBe('900 و 9 و 90');
  });
  it('ألوف وملايين', () => {
    expect(t(1000)).toBe('1000'); expect(t(2000)).toBe('2000'); expect(t(3000)).toBe('3 thousands');
    expect(t(45300)).toBe('5 و 40 1000 و 300'); expect(t(11000)).toBe('11 1000');
    expect(t(1250000)).toBe('1000000 و 200 و 50 1000'); expect(t(3000000)).toBe('3 millions');
    expect(numTokens(2e9)).toBeNull();
  });
});

describe('fixTypos — الأخطاء الإملائية', () => {
  const f = (q: string, p: string[] = []) => fixTypos(norm(q), new Set(p));
  it('يصحّح القريب من كلمات المواضيع', () => {
    expect(f('كم غيار الشهر')).toBe('كم ايجار الشهر');
    expect(f('مين المتاخرن')).toContain('متاخر');
    expect(f('الشيكت')).toBe('الشيكات');
    expect(f('الوحدات الشاغرو')).toContain('الشاغر');
    expect(f('تحصبل الشهر')).toBe('تحصيل الشهر');
  });
  it('ما يلمس الصحيح ولا الأسماء', () => {
    expect(f('كم عدد العقود')).toBe('كم عدد العقود');
    expect(f('وش وضع شاكر', ['شاكر'])).toBe('وش وضع شاكر');
    expect(f('السلام عليكم')).toBe('السلام عليكم');
    expect(f('ايش الاخبار اليوم')).toBe('ايش الاخبار اليوم');
  });
});
