/**
 * تقرير المالك الشهري + المقارنة بالسنة الماضية.
 * يعتمد على كشف الحساب (buildOwnerStatement) عشان نفس منطق الوحدات/المستفيدين/العملات.
 */
import { buildOwnerStatement } from './OwnerStatementService';
import { buildUnitHistory } from './UnitHistoryService';

type Src = Parameters<typeof buildOwnerStatement>[0];
type Scope = { propertyIds?: string[]; unitIds?: string[] };

const iso = (d: Date) => d.toISOString().slice(0, 10);
const shiftYear = (d: string, n: number) => `${Number(d.slice(0, 4)) + n}${d.slice(4)}`.replace(/-02-29$/, '-02-28');

export interface YoyRow { propertyId: string; name: string; currency: string; thisYear: number; lastYear: number; changePct: number | null }
export interface YoyMonth { month: number; thisYear: number; lastYear: number }
export interface Yoy {
  year: number;
  /** المقارنة لنفس الفترة: من 1 يناير لليوم، ونفسها السنة اللي قبل */
  rows: YoyRow[];
  totals: { currency: string; thisYear: number; lastYear: number; changePct: number | null }[];
  /** الدخل الشهري لكل عملة: هالسنة مقابل اللي قبلها (12 شهر) */
  months: Record<string, YoyMonth[]>;
}

const pct = (a: number, b: number) => (b > 0 ? Math.round(((a - b) / b) * 1000) / 10 : null);

export function buildYoy(src: Src, scope: Scope, today: string): Yoy {
  const year = Number(today.slice(0, 4));
  const thisFrom = `${year}-01-01`, lastFrom = `${year - 1}-01-01`;
  const lastTo = shiftYear(today, -1);
  const cur = buildOwnerStatement(src, { ...scope, from: thisFrom, to: today, today });
  const prev = buildOwnerStatement(src, { ...scope, from: lastFrom, to: lastTo, today });
  const full = buildOwnerStatement(src, { ...scope, from: lastFrom, to: today, today });

  const map = new Map<string, YoyRow>();
  const get = (id: string, name: string, currency: string) => {
    let r = map.get(id);
    if (!r) { r = { propertyId: id, name, currency, thisYear: 0, lastYear: 0, changePct: null }; map.set(id, r); }
    return r;
  };
  cur.properties.forEach(p => { get(p.propertyId, p.name, p.currency).thisYear += p.income; });
  prev.properties.forEach(p => { get(p.propertyId, p.name, p.currency).lastYear += p.income; });
  const rows = [...map.values()].filter(r => r.thisYear || r.lastYear)
    .map(r => ({ ...r, changePct: pct(r.thisYear, r.lastYear) }))
    .sort((a, b) => b.thisYear - a.thisYear);

  const t = new Map<string, { currency: string; thisYear: number; lastYear: number; changePct: number | null }>();
  rows.forEach(r => {
    const x = t.get(r.currency) ?? { currency: r.currency, thisYear: 0, lastYear: 0, changePct: null };
    x.thisYear += r.thisYear; x.lastYear += r.lastYear; t.set(r.currency, x);
  });
  const totals = [...t.values()].map(x => ({ ...x, changePct: pct(x.thisYear, x.lastYear) }));

  const months: Record<string, YoyMonth[]> = {};
  for (const l of full.income) {
    const y = Number(l.date.slice(0, 4)), m = Number(l.date.slice(5, 7));
    if (!m) continue;
    const arr = months[l.currency] ?? (months[l.currency] = Array.from({ length: 12 }, (_, i) => ({ month: i + 1, thisYear: 0, lastYear: 0 })));
    if (y === year) arr[m - 1].thisYear += l.amount;
    else if (y === year - 1) arr[m - 1].lastYear += l.amount;
  }
  return { year, rows, totals, months };
}

export interface UnitStatusRow {
  unitId: string; place: string; occupied: boolean;
  tenantName?: string; annualValue?: number; currency?: string;
  contractEnd?: string; vacantDays?: number | null; nextDue?: { date: string; amount: number };
}

/** حالة كل وحدة للمالك: مؤجرة لمين، أو فاضية من كم يوم، والدفعة الجاية */
export function unitsStatus(
  src: Src & { contracts: any[] },
  scope: Scope,
  today: string,
): UnitStatusRow[] {
  const allowedU = scope.unitIds ? new Set(scope.unitIds) : null;
  const allowedP = scope.propertyIds ? new Set(scope.propertyIds) : null;
  const units = (src.units as any[]).filter(u => allowedU ? allowedU.has(u.id) : allowedP ? allowedP.has(u.propertyId) : true);
  const out: UnitStatusRow[] = [];
  for (const u of units) {
    const prop = (src.properties as any[]).find(p => p.id === u.propertyId);
    const place = [prop?.name, u.number && u.number !== 'رئيسية' ? `وحدة ${u.number}` : ''].filter(Boolean).join(' — ');
    const active = (src.contracts as any[]).find(c => c.unitId === u.id && c.status === 'active' && !c.closedAt && (c.startDate ?? '') <= today);
    if (active) {
      const next = (src.payments as any[])
        .filter(p => p.contractId === active.id && p.status !== 'paid' && p.status !== 'cancelled' && p.dueDate)
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0];
      out.push({
        unitId: u.id, place, occupied: true,
        tenantName: (src.tenants as any[]).find(t => t.id === active.tenantId)?.name,
        annualValue: active.annualValue, currency: active.currency ?? u.currency ?? prop?.currency,
        contractEnd: active.endDate,
        nextDue: next ? { date: next.dueDate, amount: next.amount } : undefined,
      });
    } else {
      const h = buildUnitHistory(src.contracts as any[], src.tenants as any[], u.id, today);
      out.push({ unitId: u.id, place, occupied: false, vacantDays: h.currentVacantDays, currency: u.currency ?? prop?.currency });
    }
  }
  return out.sort((a, b) => Number(a.occupied) - Number(b.occupied) || a.place.localeCompare(b.place));
}

/** الشهر اللي فات بالضبط (للتقرير الشهري) */
export function lastMonthRange(today: string) {
  const d = new Date(today + 'T00:00:00Z');
  const first = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1));
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 0));
  return { from: iso(first), to: iso(last) };
}
