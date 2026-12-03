/**
 * تاريخ الوحدة: كل المستأجرين اللي سكنوا فيها، إيجار كل واحد، وفترات الفراغ بينهم.
 * يساعد في تحديد سعر التأجير الجاي ومعرفة كم تكلّف الوحدة وهي فاضية.
 */
type Con = {
  id: string; unitId: string; tenantId: string; startDate: string; endDate: string; annualValue: number;
  status: string; currency?: string; closedAt?: string; cancelledAt?: string; terminatedAt?: string;
};
type Ten = { id: string; name: string };

export interface Tenancy {
  kind: 'tenancy';
  contractId: string; tenantId: string; tenantName: string;
  start: string; end: string; current: boolean; endedEarly: boolean;
  annualValue: number; currency?: string;
  /** تغيّر الإيجار عن المستأجر اللي قبله (٪) */
  changePct?: number;
  months: number;
}
export interface Gap { kind: 'gap'; start: string; end: string; days: number; current: boolean; lostRent: number; currency?: string }
export type HistoryItem = Tenancy | Gap;

export interface UnitHistory {
  items: HistoryItem[];             // الأحدث أولاً
  occupancyPct: number | null;      // نسبة الإشغال من أول عقد لليوم
  vacantDays: number;               // مجموع أيام الفراغ
  lostRent: number;                 // تقدير الإيجار الضايع وقت الفراغ
  currentVacantDays: number | null; // لو فاضية الحين: من كم يوم
  lastRent?: number; currency?: string;
}

const DAY = 86400000;
const t = (d: string) => Date.parse((d ?? '').slice(0, 10) + 'T00:00:00Z');
const days = (a: string, b: string) => Math.max(0, Math.round((t(b) - t(a)) / DAY));
const addDays = (d: string, n: number) => new Date(t(d) + n * DAY).toISOString().slice(0, 10);

/** نهاية السكن الفعلية: أول تاريخ خروج مسجّل، وإلا نهاية العقد */
function effectiveEnd(c: Con, today: string): { end: string; early: boolean } {
  const exits = [c.closedAt, c.terminatedAt, c.status === 'cancelled' ? c.cancelledAt : undefined]
    .filter(Boolean).map(x => String(x).slice(0, 10)).sort();
  const exit = exits[0];
  if (exit && exit < (c.endDate ?? '')) return { end: exit, early: true };
  if (c.status === 'active' && !c.closedAt && (c.endDate ?? '') >= today) return { end: today, early: false };
  return { end: (c.endDate ?? '').slice(0, 10), early: false };
}

export function buildUnitHistory(contracts: Con[], tenants: Ten[], unitId: string, today: string): UnitHistory {
  const list = contracts
    .filter(c => c.unitId === unitId && c.startDate && !(c.status === 'cancelled' && !c.cancelledAt))
    .sort((a, b) => a.startDate.localeCompare(b.startDate));
  const asc: HistoryItem[] = [];
  let prevEnd = null as string | null;
  let prevRent: number | undefined;
  let vacant = 0, lost = 0, occupied = 0;

  for (const c of list) {
    const { end, early } = effectiveEnd(c, today);
    const start = c.startDate.slice(0, 10);
    if (prevEnd) {
      const gapStart = addDays(prevEnd, 1);
      const g = days(gapStart, start);
      if (g >= 7) {
        const lr = Math.round((prevRent ?? c.annualValue) / 365 * g);
        asc.push({ kind: 'gap', start: gapStart, end: addDays(start, -1), days: g, current: false, lostRent: lr, currency: c.currency });
        vacant += g; lost += lr;
      }
    }
    const current = c.status === 'active' && !c.closedAt && start <= today && (c.endDate ?? '') >= today;
    asc.push({
      kind: 'tenancy', contractId: c.id, tenantId: c.tenantId,
      tenantName: tenants.find(x => x.id === c.tenantId)?.name ?? 'مستأجر',
      start, end, current, endedEarly: early,
      annualValue: c.annualValue, currency: c.currency,
      changePct: prevRent ? Math.round(((c.annualValue - prevRent) / prevRent) * 1000) / 10 : undefined,
      months: Math.max(1, Math.round(days(start, end) / 30.4)),
    });
    occupied += days(start, end < today ? end : today);
    prevEnd = !prevEnd || end > prevEnd ? end : prevEnd;
    prevRent = c.annualValue;
  }

  let currentVacantDays: number | null = null;
  if (prevEnd && prevEnd < today && !asc.some(i => i.kind === 'tenancy' && i.current)) {
    const gs = addDays(prevEnd, 1);
    const g = days(gs, today) + 1;
    const lr = Math.round((prevRent ?? 0) / 365 * g);
    asc.push({ kind: 'gap', start: gs, end: today, days: g, current: true, lostRent: lr, currency: list[list.length - 1]?.currency });
    vacant += g; lost += lr; currentVacantDays = g;
  }

  const first = list[0]?.startDate;
  const span = first ? days(first.slice(0, 10), today) : 0;
  return {
    items: asc.reverse(),
    occupancyPct: span > 0 ? Math.min(100, Math.round((1 - vacant / span) * 100)) : null,
    vacantDays: vacant,
    lostRent: lost,
    currentVacantDays,
    lastRent: prevRent,
    currency: list[list.length - 1]?.currency,
  };
}
