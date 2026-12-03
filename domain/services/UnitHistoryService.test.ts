import { describe, it, expect } from 'vitest';
import { buildUnitHistory } from './UnitHistoryService';

const tenants = [{ id: 'a', name: 'أحمد' }, { id: 'b', name: 'FAMCO' }];

describe('تاريخ الوحدة', () => {
  it('المستأجرين بالترتيب، تغيّر الإيجار، والفراغ بينهم مع الإيجار الضايع', () => {
    const h = buildUnitHistory([
      { id: 'c1', unitId: 'u', tenantId: 'a', startDate: '2024-01-01', endDate: '2024-12-31', annualValue: 36500, status: 'expired', closedAt: '2024-12-31' },
      { id: 'c2', unitId: 'u', tenantId: 'b', startDate: '2025-03-01', endDate: '2026-02-28', annualValue: 40150, status: 'active' },
      { id: 'zz', unitId: 'other', tenantId: 'a', startDate: '2020-01-01', endDate: '2020-12-31', annualValue: 1, status: 'expired' },
    ], tenants, 'u', '2025-06-01');
    expect(h.items.map(i => i.kind)).toEqual(['tenancy', 'gap', 'tenancy']);
    const [cur, gap, old] = h.items as any[];
    expect(cur).toMatchObject({ tenantName: 'FAMCO', current: true, changePct: 10 });
    expect(gap).toMatchObject({ start: '2025-01-01', end: '2025-02-28', days: 59, lostRent: 5900, current: false });
    expect(old).toMatchObject({ tenantName: 'أحمد', current: false, months: 12 });
    expect(h.vacantDays).toBe(59);
    expect(h.currentVacantDays).toBeNull();
  });

  it('وحدة فاضية الحين: من كم يوم وكم ضاع', () => {
    const h = buildUnitHistory([
      { id: 'c1', unitId: 'u', tenantId: 'a', startDate: '2025-01-01', endDate: '2025-12-31', annualValue: 36500, status: 'expired', closedAt: '2025-10-31' },
    ], tenants, 'u', '2025-11-30');
    expect(h.items[0]).toMatchObject({ kind: 'gap', current: true, days: 30, lostRent: 3000 });
    expect((h.items[1] as any).endedEarly).toBe(true);
    expect(h.currentVacantDays).toBe(30);
  });

  it('وحدة بدون عقود', () => {
    expect(buildUnitHistory([], tenants, 'u', '2025-01-01')).toMatchObject({ items: [], occupancyPct: null });
  });
});
