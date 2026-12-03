/**
 * كشف حساب المستأجر — A4 للطباعة أو الحفظ PDF أو المشاركة.
 */
import type { TenantStatement, LineState } from '../../domain/services/TenantStatementService';
import { DEPOSIT_STATUS } from '../../domain/services/DepositService';
import { formatDate } from '../../data/mockData';
import { STATEMENT_CSS, esc, money, logo } from './statementPrint';

const STATE: Record<LineState, [string, string]> = {
  paid: ['مدفوع', '#067647'], overdue: ['متأخر', '#B42318'], due: ['مستحق اليوم', '#B54708'], upcoming: ['قادم', '#6C737F'],
};
const METHOD: Record<string, string> = { cash: 'نقداً', transfer: 'تحويل', cheque: 'شيك', card: 'بطاقة', online: 'إلكتروني' };

export function buildTenantStatementHTML(s: TenantStatement, meta: { tenantName: string; phone?: string; nationalId?: string }) {
  const lg = logo();
  const today = new Date().toISOString().split('T')[0];
  return `<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="UTF-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>كشف حساب ${esc(meta.tenantName)}</title>
<link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Arabic:wght@400;500;600;700&display=swap" rel="stylesheet"/>
<style>${STATEMENT_CSS}
.sum{grid-template-columns:repeat(3,1fr)}.box.owe{background:#FEF3F2;border-color:#FECDCA}.box.owe .l{color:#B42318}.box.owe .v{color:#B42318}
.box.ok{background:#ECFDF3;border-color:#ABEFC6}.box.ok .l,.box.ok .v{color:#067647}
.cmeta{font-size:12px;color:#6C737F;margin:-2px 0 8px}.pill{display:inline-block;padding:2px 8px;border-radius:99px;font-size:11px;font-weight:600}
.dep{border:1px dashed #D2D6DB;border-radius:10px;padding:10px 14px;font-size:12.5px;margin-top:10px;display:flex;justify-content:space-between;gap:10px}
</style></head><body>
<div class="actions"><button onclick="window.print()">طباعة / حفظ PDF</button><button class="s" onclick="window.close()">إغلاق</button></div>
<div class="page"><div class="bar"></div>
<div class="head"><div><h1>كشف حساب المستأجر</h1><div class="sub">حتى ${esc(formatDate(today))}</div></div>
<div class="who"><b>${esc(meta.tenantName)}</b>${meta.phone ? `<br/><span dir="ltr">${esc(meta.phone)}</span>` : ''}${meta.nationalId ? `<br/>هوية ${esc(meta.nationalId)}` : ''}</div>${lg ? `<img src="${esc(lg)}"/>` : ''}</div>
<div class="body">
${s.totals.length ? s.totals.map(t => `<div class="sum">
  <div class="box"><div class="l">المستحق حتى اليوم</div><div class="v">${money(t.dueToDate, t.currency)}</div></div>
  <div class="box ok"><div class="l">المدفوع</div><div class="v">${money(t.paid, t.currency)}</div></div>
  <div class="box ${t.owedNow > 0 ? 'owe' : 'ok'}"><div class="l">${t.owedNow > 0 ? 'المطلوب الآن' : 'لا يوجد مبلغ مطلوب'}</div><div class="v">${money(t.owedNow, t.currency)}</div></div>
</div>`).join('') : '<p class="empty">لا توجد عقود مسجّلة.</p>'}
${s.contracts.map(c => `
<h3>${esc(c.place || 'العقد')}${c.contractNumber ? ` · عقد ${esc(c.contractNumber)}` : ''}</h3>
<div class="cmeta">من ${esc(formatDate(c.startDate))} إلى ${esc(formatDate(c.endDate))} · القيمة السنوية ${money(c.annualValue, c.currency)}</div>
<table><thead><tr><th>القسط</th><th>تاريخ الاستحقاق</th><th>الحالة</th><th>تاريخ الدفع</th><th class="n">المبلغ</th></tr></thead><tbody>
${c.lines.map(l => `<tr><td>${l.n}</td><td>${esc(formatDate(l.dueDate))}</td>
<td><span class="pill" style="color:${STATE[l.state][1]};background:${STATE[l.state][1]}14">${STATE[l.state][0]}</span></td>
<td>${l.paidDate ? `${esc(formatDate(l.paidDate))}${l.method ? ` · ${esc(METHOD[l.method] ?? l.method)}` : ''}` : '—'}</td>
<td class="n">${money(l.amount, c.currency)}</td></tr>`).join('')}
</tbody></table>
${c.deposit ? `<div class="dep"><span>التأمين: ${esc(DEPOSIT_STATUS[c.deposit.status]?.label ?? '')}${c.deposit.status === 'returned' && c.deposit.deductedAmount ? ` — خُصم ${money(c.deposit.deductedAmount, c.currency)} (${esc(c.deposit.deductionReason ?? '')})` : ''}</span><b class="n">${money(c.deposit.amount, c.currency)}</b></div>` : ''}
`).join('')}
</div>
<div class="foot"><span>مجموعة ظهران التجارية — DTG Rentals</span><span>للاستفسار عن أي مبلغ تواصل معنا</span></div>
</div></body></html>`;
}
