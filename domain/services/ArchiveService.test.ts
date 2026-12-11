import { describe, it, expect } from 'vitest';
import { splitArchive } from './ArchiveService';

const today = '2026-12-11';
describe('splitArchive', () => {
  const contracts = [
    { id: 'a', tenantId: 't1', status: 'active', endDate: '2027-05-01' },
    { id: 'b', tenantId: 't2', status: 'expired', endDate: '2026-01-01' },
    { id: 'c', tenantId: 't3', status: 'active', endDate: '2026-10-01' },   // انتهى وما عليه شي
    { id: 'd', tenantId: 't4', status: 'active', endDate: '2026-10-01' },   // انتهى وعليه متأخر
    { id: 'e', tenantId: 't1', status: 'terminated', endDate: '2025-01-01' },
  ];
  const payments = [{ contractId: 'd', status: 'overdue' }, { contractId: 'c', status: 'paid' }];
  const r = splitArchive(contracts, payments, today);
  it('keeps running and unpaid-ended contracts in the main list', () =>
    expect(r.current.map(c => c.id).sort()).toEqual(['a', 'd']));
  it('archives closed and settled-ended contracts', () =>
    expect(r.archived.map(c => c.id).sort()).toEqual(['b', 'c', 'e']));
  it('former tenants have no current contract', () =>
    expect([...r.formerTenantIds].sort()).toEqual(['t2', 't3']));
});
