import { describe, it, expect } from 'vitest';
import { DepositService, type Deposit } from './DepositService';

const held: Deposit = { amount: 5000, status: 'held', receivedDate: '2026-01-01', method: 'cheque', chequeNumber: '12' };

describe('DepositService', () => {
  it('النموذج: فاضي أو صفر = بدون تأمين، ومبلغ مستلم = محفوظ', () => {
    expect(DepositService.fromForm('', false)).toEqual({ ok: true, value: null });
    expect(DepositService.fromForm('0', true)).toEqual({ ok: true, value: null });
    const r = DepositService.fromForm('5000', true, undefined, '2026-02-01');
    expect(r.ok && r.value).toMatchObject({ amount: 5000, status: 'held', receivedDate: '2026-02-01' });
    const p = DepositService.fromForm('5000', false);
    expect(p.ok && p.value).toMatchObject({ status: 'pending', receivedDate: undefined });
    expect(DepositService.fromForm('abc', false).ok).toBe(false);
  });
  it('التأمين المسوّى ما يتعدّل', () => {
    const done: Deposit = { ...held, status: 'returned', returnedAmount: 5000, deductedAmount: 0 };
    expect(DepositService.fromForm('4000', true, done).ok).toBe(false);
    expect(DepositService.fromForm('', true, done).ok).toBe(false);
    expect(DepositService.fromForm('5000', true, done)).toEqual({ ok: true, value: done });
  });
  it('الاستلام: الشيك يحتاج رقم', () => {
    const p: Deposit = { amount: 5000, status: 'pending' };
    expect(DepositService.receive(p, { date: '2026-01-01', method: 'cheque' }).ok).toBe(false);
    const r = DepositService.receive(p, { date: '2026-01-01', method: 'cash' });
    expect(r.ok && r.value.status).toBe('held');
    expect(DepositService.receive(held, { date: '2026-01-01', method: 'cash' }).ok).toBe(false);
  });
  it('الرد: الخصم يحتاج سبب، والمسترد ما يزيد عن التأمين', () => {
    expect(DepositService.settle(held, { returnedAmount: 6000, date: '2026-12-01' }).ok).toBe(false);
    expect(DepositService.settle(held, { returnedAmount: 4200, date: '2026-12-01' }).ok).toBe(false);
    const r = DepositService.settle(held, { returnedAmount: 4200, reason: 'صبغ', date: '2026-12-01' });
    expect(r.ok && r.value).toMatchObject({ status: 'returned', returnedAmount: 4200, deductedAmount: 800, deductionReason: 'صبغ' });
    const full = DepositService.settle(held, { returnedAmount: 5000, date: '2026-12-01' });
    expect(full.ok && full.value).toMatchObject({ deductedAmount: 0, deductionReason: undefined });
    expect(DepositService.settle({ amount: 1, status: 'pending' }, { returnedAmount: 1, date: 'x' }).ok).toBe(false);
  });
  it('تنبيه التسوية والإجمالي المحفوظ', () => {
    expect(DepositService.needsSettlement({ status: 'active', endDate: '2027-01-01', deposit: held }, '2026-12-01')).toBe(false);
    expect(DepositService.needsSettlement({ status: 'expired', endDate: '2026-11-01', deposit: held }, '2026-12-01')).toBe(true);
    expect(DepositService.needsSettlement({ status: 'active', endDate: '2027-01-01', closedAt: '2026-11-30', deposit: held }, '2026-12-01')).toBe(true);
    expect(DepositService.heldTotals([{ currency: 'AED', deposit: held }, { currency: 'AED', deposit: { amount: 1, status: 'pending' } }, { deposit: held }]))
      .toEqual({ AED: 5000, SAR: 5000 });
  });
});

describe('نقل التأمين للمستأجر الجديد', () => {
  const old = { id: 'c1', unitId: 'u1', startDate: '2025-01-01', deposit: { ...held } };
  it('يلقى آخر عقد على الوحدة تأمينه محفوظ', () => {
    const list = [old, { id: 'c0', unitId: 'u1', startDate: '2024-01-01', deposit: { ...held } }, { id: 'c2', unitId: 'u2', startDate: '2026-01-01', deposit: { ...held } }];
    expect(DepositService.transferableFrom(list, 'u1')?.id).toBe('c1');
    expect(DepositService.transferableFrom(list, 'u9')).toBeUndefined();
  });
  it('القديم ينقفل كمنقول والجديد يبدأ محفوظ بنفس المبلغ', () => {
    const r = DepositService.transfer(old, 'c9', '2026-12-01');
    expect(r.ok && r.value.oldDeposit).toMatchObject({ status: 'transferred', transferredToContractId: 'c9' });
    expect(r.ok && r.value.newDeposit).toMatchObject({ amount: 5000, status: 'held', transferredFromContractId: 'c1' });
    expect(DepositService.needsSettlement({ status: 'expired', endDate: '2020-01-01', deposit: r.ok ? r.value.oldDeposit : undefined })).toBe(false);
    expect(DepositService.transfer({ id: 'x', deposit: { amount: 1, status: 'pending' } }, 'c9', 'd').ok).toBe(false);
  });
});
