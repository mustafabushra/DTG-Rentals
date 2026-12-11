/**
 * الأرشيف: العقود اللي خلصت والمستأجرين السابقين — ما تنمسح (فيها سجل الدفعات وكشوف الحساب)،
 * بس تطلع من القوائم الأساسية عشان ما تلخبط الملاك.
 *
 * العقد يروح للأرشيف لو:
 *  - حالته منتهي / أُنهي / ملغي، أو
 *  - تاريخ نهايته فات وما عليه أي قسط غير مدفوع (لو عليه متأخرات يظل قدامك لين تنسدّ).
 */
type C = { id: string; tenantId: string; status: string; endDate?: string };
type P = { contractId: string; status: string };

const CLOSED = new Set(['expired', 'terminated', 'cancelled']);

export function isArchivedContract(c: C, unpaidByContract: Set<string>, todayIso: string): boolean {
  if (CLOSED.has(c.status)) return true;
  const end = c.endDate ?? '';
  return !!end && end < todayIso && !unpaidByContract.has(c.id);
}

export function splitArchive<TC extends C>(contracts: TC[], payments: P[], todayIso: string) {
  const unpaid = new Set(payments.filter(p => p.status !== 'paid').map(p => p.contractId));
  const current: TC[] = [], archived: TC[] = [];
  for (const c of contracts) (isArchivedContract(c, unpaid, todayIso) ? archived : current).push(c);
  // مستأجر سابق: له عقود، وكلها في الأرشيف
  const withCurrent = new Set(current.map(c => c.tenantId));
  const withAny = new Set(contracts.map(c => c.tenantId));
  const formerTenantIds = new Set([...withAny].filter(id => !withCurrent.has(id)));
  return { current, archived, formerTenantIds };
}
