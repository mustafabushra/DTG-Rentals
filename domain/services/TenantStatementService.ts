/**
 * كشف حساب المستأجر: كل أقساطه في كل عقوده — وش استحق، وش دفع، ووش باقي عليه — والتأمين.
 * يُرسل للمستأجر لو اعترض على مبلغ.
 */
import type { Deposit } from './DepositService';

type Pay = { id: string; contractId: string; amount: number; status: string; dueDate: string; paidDate?: string; installmentNumber?: number; method?: string; currency?: string };
type Con = { id: string; contractNumber?: string; unitId: string; tenantId: string; startDate: string; endDate: string; annualValue: number; currency?: string; status: string; deposit?: Deposit | null };
type Unit = { id: string; propertyId: string; number?: string; currency?: string };
type Prop = { id: string; name: string; currency?: string };

export type LineState = 'paid' | 'overdue' | 'due' | 'upcoming';
export interface TenantLine { paymentId: string; n: number; dueDate: string; paidDate?: string; amount: number; state: LineState; method?: string }
export interface TenantContractBlock {
  contractId: string; contractNumber: string; place: string; startDate: string; endDate: string;
  annualValue: number; currency: string; status: string;
  lines: TenantLine[]; dueToDate: number; paid: number; owedNow: number; remainingTerm: number;
  deposit?: Deposit | null;
}
export interface TenantStatement {
  contracts: TenantContractBlock[];
  totals: { currency: string; dueToDate: number; paid: number; owedNow: number; remainingTerm: number; depositHeld: number }[];
}

export function buildTenantStatement(
  src: { payments: Pay[]; contracts: Con[]; units: Unit[]; properties: Prop[] },
  tenantId: string,
  today: string,
): TenantStatement {
  const blocks: TenantContractBlock[] = [];
  const cons = src.contracts.filter(c => c.tenantId === tenantId)
    .sort((a, b) => (b.startDate ?? '').localeCompare(a.startDate ?? ''));
  for (const c of cons) {
    const unit = src.units.find(u => u.id === c.unitId);
    const prop = unit ? src.properties.find(p => p.id === unit.propertyId) : undefined;
    const currency = c.currency ?? unit?.currency ?? prop?.currency ?? 'SAR';
    const pays = src.payments.filter(p => p.contractId === c.id && p.status !== 'cancelled')
      .sort((a, b) => (a.dueDate ?? '').localeCompare(b.dueDate ?? ''));
    const lines: TenantLine[] = pays.map((p, i) => {
      const due = p.dueDate ?? '';
      const state: LineState = p.status === 'paid' ? 'paid' : due && due < today ? 'overdue' : due === today ? 'due' : 'upcoming';
      return { paymentId: p.id, n: p.installmentNumber ?? i + 1, dueDate: due, paidDate: p.paidDate, amount: p.amount || 0, state, method: p.method };
    });
    const sum = (f: (l: TenantLine) => boolean) => lines.filter(f).reduce((s, l) => s + l.amount, 0);
    blocks.push({
      contractId: c.id, contractNumber: c.contractNumber ?? '', currency, status: c.status,
      place: [prop?.name, unit?.number ? `وحدة ${unit.number}` : ''].filter(Boolean).join(' — '),
      startDate: c.startDate, endDate: c.endDate, annualValue: c.annualValue,
      lines,
      dueToDate: sum(l => !!l.dueDate && l.dueDate <= today),
      paid: sum(l => l.state === 'paid'),
      owedNow: sum(l => l.state === 'overdue' || l.state === 'due'),
      remainingTerm: sum(l => l.state !== 'paid'),
      deposit: c.deposit ?? null,
    });
  }
  const tot = new Map<string, TenantStatement['totals'][0]>();
  for (const b of blocks) {
    const t = tot.get(b.currency) ?? { currency: b.currency, dueToDate: 0, paid: 0, owedNow: 0, remainingTerm: 0, depositHeld: 0 };
    t.dueToDate += b.dueToDate; t.paid += b.paid; t.owedNow += b.owedNow; t.remainingTerm += b.remainingTerm;
    if (b.deposit?.status === 'held') t.depositHeld += b.deposit.amount;
    tot.set(b.currency, t);
  }
  return { contracts: blocks, totals: [...tot.values()] };
}
