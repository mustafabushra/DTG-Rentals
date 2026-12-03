import { describe, it, expect } from 'vitest';
import { buildTenantStatement } from './TenantStatementService';

const src = {
  properties: [{ id: 'p', name: 'W3', currency: 'AED' }],
  units: [{ id: 'u', propertyId: 'p', number: '601' }],
  contracts: [{ id: 'c', tenantId: 't', unitId: 'u', startDate: '2026-03-26', endDate: '2027-03-25', annualValue: 180400, status: 'active', deposit: { amount: 9000, status: 'held' as const } }],
  payments: [
    { id: '1', contractId: 'c', amount: 45100, status: 'paid', dueDate: '2026-03-26', paidDate: '2026-03-27', installmentNumber: 1 },
    { id: '2', contractId: 'c', amount: 45100, status: 'overdue', dueDate: '2026-06-25', installmentNumber: 2 },
    { id: '3', contractId: 'c', amount: 45100, status: 'pending', dueDate: '2026-12-03', installmentNumber: 3 },
    { id: '4', contractId: 'c', amount: 45100, status: 'pending', dueDate: '2027-01-24', installmentNumber: 4 },
    { id: 'x', contractId: 'c', amount: 1, status: 'cancelled', dueDate: '2026-01-01' },
    { id: 'y', contractId: 'c', amount: 0, status: 'pending', dueDate: undefined as any },
  ],
};

describe('كشف حساب المستأجر', () => {
  it('يحسب المستحق والمدفوع واللي عليه الحين والتأمين', () => {
    const s = buildTenantStatement(src, 't', '2026-12-03');
    const b = s.contracts[0];
    expect(b.place).toBe('W3 — وحدة 601');
    expect(b.currency).toBe('AED');
    expect(b.lines.map(l => l.state)).toEqual(['upcoming', 'paid', 'overdue', 'due', 'upcoming']);
    expect(b.dueToDate).toBe(135300);
    expect(b.paid).toBe(45100);
    expect(b.owedNow).toBe(90200);
    expect(b.remainingTerm).toBe(135300);
    expect(s.totals[0]).toMatchObject({ currency: 'AED', depositHeld: 9000, owedNow: 90200 });
  });
  it('مستأجر بدون عقود = كشف فاضي', () => {
    expect(buildTenantStatement(src, 'nobody', '2026-12-03')).toEqual({ contracts: [], totals: [] });
  });
});
