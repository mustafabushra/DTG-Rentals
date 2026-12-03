import { describe, it, expect } from 'vitest';
import { buildYoy, unitsStatus, lastMonthRange } from './OwnerReportService';

const src: any = {
  properties: [{ id: 'p1', name: 'W3', currency: 'AED', ownerId: 'o' }, { id: 'p2', name: 'نائب الحرم', currency: 'SAR', ownerId: 'o' }],
  units: [{ id: 'u1', propertyId: 'p1', number: '601' }, { id: 'u2', propertyId: 'p2', number: '3' }, { id: 'u3', propertyId: 'p2', number: '4' }],
  tenants: [{ id: 't1', name: 'FAMCO' }, { id: 't2', name: 'بندر' }],
  contracts: [
    { id: 'c1', unitId: 'u1', tenantId: 't1', startDate: '2025-01-01', endDate: '2026-12-31', annualValue: 100000, status: 'active', currency: 'AED' },
    { id: 'c2', unitId: 'u2', tenantId: 't2', startDate: '2025-01-01', endDate: '2026-12-31', annualValue: 12000, status: 'active', currency: 'SAR' },
    { id: 'c3', unitId: 'u3', tenantId: 't2', startDate: '2024-01-01', endDate: '2024-12-31', annualValue: 10000, status: 'expired', closedAt: '2024-12-31', currency: 'SAR' },
  ],
  payments: [
    { id: 'a', contractId: 'c1', amount: 50000, status: 'paid', dueDate: '2025-02-01', paidDate: '2025-02-01' },
    { id: 'b', contractId: 'c1', amount: 60000, status: 'paid', dueDate: '2026-02-01', paidDate: '2026-02-03' },
    { id: 'b2', contractId: 'c1', amount: 9999, status: 'paid', dueDate: '2025-11-01', paidDate: '2025-11-01' },
    { id: 'c', contractId: 'c2', amount: 1000, status: 'paid', dueDate: '2026-03-01', paidDate: '2026-03-01' },
    { id: 'd', contractId: 'c2', amount: 1000, status: 'pending', dueDate: '2026-04-01' },
  ],
  expenses: [],
};

describe('تقرير المالك', () => {
  it('المقارنة بنفس الفترة من السنة الماضية، ولكل عملة لحالها', () => {
    const y = buildYoy(src, { propertyIds: ['p1', 'p2'] }, '2026-03-15');
    const w3 = y.rows.find(r => r.propertyId === 'p1')!;
    expect(w3).toMatchObject({ thisYear: 60000, lastYear: 50000, changePct: 20 });
    expect(y.rows.find(r => r.propertyId === 'p2')).toMatchObject({ thisYear: 1000, lastYear: 0, changePct: null });
    expect(y.totals.map(t => t.currency).sort()).toEqual(['AED', 'SAR']);
    expect(y.months.AED[1]).toMatchObject({ thisYear: 60000, lastYear: 50000 });
    expect(y.months.AED[10]).toMatchObject({ lastYear: 9999 });
  });
  it('حالة الوحدات: الفاضية أولاً مع أيام الفراغ، والمؤجرة مع الدفعة الجاية', () => {
    const rows = unitsStatus(src, { propertyIds: ['p1', 'p2'] }, '2026-03-15');
    expect(rows[0]).toMatchObject({ unitId: 'u3', occupied: false });
    expect(rows[0].vacantDays).toBeGreaterThan(400);
    expect(rows.find(r => r.unitId === 'u2')).toMatchObject({ tenantName: 'بندر', nextDue: { date: '2026-04-01', amount: 1000 } });
  });
  it('الشهر اللي فات', () => {
    expect(lastMonthRange('2026-03-15')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(lastMonthRange('2026-01-05')).toEqual({ from: '2025-12-01', to: '2025-12-31' });
  });
});
