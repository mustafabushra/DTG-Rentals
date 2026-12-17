/**
 * InstantAnswers — «عقل سند السريع»: يجاوب الأسئلة اليومية من بيانات التطبيق مباشرة،
 * بدون نموذج لغوي وبدون إنترنت، فيطلع الجواب في لحظته وما يفشل.
 *
 * كيف يشتغل: يفهم نيّة السؤال من كلماته (بعد توحيد الحروف واللهجة)، ويحسب الجواب
 * بنفس الخدمات المختبَرة اللي تحسب أرقام التطبيق، ويصيغه بكلام طبيعي.
 * اللي ما يفهمه يرجّع null ⇒ يروح للنموذج اللغوي (Gemini) مثل قبل.
 *
 * دوال نقية — بلا شبكة ولا React.
 */
import type { Payment, Contract, Tenant, Booking } from '../../data/mockData';
import type { PropertyLike, UnitLike } from './AssistantContext';
import { CollectionService } from './CollectionService';
import { RenewalService } from './RenewalService';
import { ChequeService } from './ChequeService';

export interface InstantData {
  properties: PropertyLike[];
  units: UnitLike[];
  contracts: Contract[];
  tenants: Tenant[];
  payments: Payment[];
  bookings?: Booking[];
}
export interface InstantOptions { today?: string; userName?: string; defaultCurrency?: string; assistantName?: string }
export interface InstantAnswer { intent: string; /** الجملة المسجّلة اللي تنقال مع الجواب في المحادثة الصوتية */ voice?: string; /** الجواب منطوق: قطع مسجّلة تتركّب ورا بعض (الأرقام تنقال فعلاً) */ say?: string[]; text: string }

const CUR: Record<string, string> = { SAR: 'ريال', AED: 'درهم', EGP: 'جنيه', USD: 'دولار' };
const curName = (c?: string) => CUR[c || ''] || c || 'ريال';
const money = (n: number) => Math.round(n).toLocaleString('en-US');
const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];

/** توحيد النص: همزات، تاء مربوطة، تشكيل، علامات — عشان "المتأخرين" و"متاخرين" يتطابقون */
export function norm(q: string): string {
  return (q || '')
    .toLowerCase()
    .replace(/[\u064B-\u0652\u0640]/g, '')
    .replace(/[إأآا]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
    .replace(/[؟?!.,،:;"'()]/g, ' ')
    .replace(/\s+/g, ' ').trim();
}
// ── تصحيح الأخطاء الإملائية: "غيار" ⇒ "ايجار"، "متاخرن" ⇒ "متاخرين" ──
const VOCAB = ['متاخر', 'متاخرين', 'متاخرات', 'شيكات', 'عقود', 'تحصيل', 'مستحق', 'مستحقات', 'دفعات', 'دفعه', 'اقساط', 'شاغر', 'شاغره', 'فاضي', 'فاضيه', 'اشغال', 'موجر', 'موجره',
  'عقار', 'عقارات', 'عماره', 'وحده', 'وحدات', 'شقه', 'مستاجر', 'مستاجرين', 'ايجار', 'ايجارات', 'ايراد', 'ملخص', 'تجديد', 'تنتهي', 'اسبوع', 'الشهر', 'السنه', 'الماضي'];
const KEEP = new Set(['ماضي', 'الماضي', 'فايت', 'الفايت', 'فات', 'السابق', 'عدد', 'هذا', 'هذي', 'اليوم', 'عندنا', 'عندي', 'باقي', 'واحد', 'كلهم', 'شكرا', 'مرحبا', 'سلام', 'السلام', 'عليكم', 'اخبار', 'الاخبار', 'الوضع', 'وضعنا', 'انتهاء', 'منتهي', 'ينتهي', 'تجدد', 'الدفعات', 'العقود', 'العقد', 'العقار', 'الشيك', 'شهر', 'سنه', 'شقق', 'عماير', 'مباني', 'مبني', 'حصلنا', 'محصل', 'انحصل', 'استلمنا', 'جانا', 'تاخير', 'المديون', 'خاليه', 'الجايه', 'القادمه', 'النهائيه', 'ماجور', 'تخلص', 'قربت', 'موجود', 'تسمعني']);
function lev(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}
/** يصحّح الكلمات القريبة من كلمات المواضيع. protect = كلمات ما نلمسها (أسماء المستأجرين) */
export function fixTypos(n: string, protect: Set<string> = new Set()): string {
  return n.split(' ').map(w0 => {
    if (w0.length < 4 || KEEP.has(w0) || protect.has(w0) || /[a-z0-9]/.test(w0)) return w0;
    // نشيل "ال" و"و" و"لل" و"بال" من البداية ونرجعها بعد التصحيح
    const m = /^(وال|بال|لل|ال|و)?(.+)$/.exec(w0)!;
    const pre = m[1] && m[2].length >= 4 ? m[1] : ''; const w = pre ? m[2] : w0;
    if (KEEP.has(w) || protect.has(w) || VOCAB.some(v => w.includes(v))) return w0;
    let best = '', bestD = 9;
    for (const v of VOCAB) {
      // حرف واحد غلط للكلمات القصيرة، وحرفين للي خمسة وأكثر بشرط نفس آخر حرف
      const max = v.length >= 5 && w.length >= 4 && w[w.length - 1] === v[v.length - 1] ? 2 : 1;
      const d = lev(w, v, max);
      if (d <= max && d < bestD) { best = v; bestD = d; }
    }
    return best ? pre + best : w0;
  }).join(' ');
}
const has = (n: string, ...words: string[]) => words.some(w => n.includes(w));

function sumByCur<T>(rows: T[], amount: (r: T) => number, cur: (r: T) => string | undefined, def: string): string {
  const m = new Map<string, number>();
  for (const r of rows) { const c = cur(r) || def; m.set(c, (m.get(c) || 0) + (amount(r) || 0)); }
  const parts = [...m.entries()].filter(([, v]) => v > 0).map(([c, v]) => `**${money(v)} ${curName(c)}**`);
  return parts.length ? parts.join(' و') : '**0**';
}
// ── النطق: نركّب الجملة من قطع مسجّلة (public/sanad) ──
const AND = 'words/and';
const joinAnd = (groups: string[][]) => groups.filter(g => g.length).flatMap((g, i) => (i ? [AND, ...g] : g));
function below1000(n: number): string[] {
  const parts: string[][] = [];
  const h = Math.floor(n / 100) * 100, r = n % 100;
  if (h) parts.push([`numbers/${h}`]);
  if (r) {
    if (r <= 20 || r % 10 === 0) parts.push([`numbers/${r}`]);
    else { parts.push([`numbers/${r % 10}`]); parts.push([`numbers/${r - (r % 10)}`]); }
  }
  return joinAnd(parts);
}
/** رقم صحيح ⇒ قطع النطق ("خمسة وأربعين ألف وثلاثمية"). null لو أكبر من اللي نقدر ننطقه */
export function numTokens(n0: number): string[] | null {
  const n = Math.round(Math.abs(n0));
  if (n >= 1e9) return null;
  if (n === 0) return ['numbers/0'];
  const scale = (k: number, one: string, two: string, few: string): string[] =>
    !k ? [] : k === 1 ? [one] : k === 2 ? [two] : k <= 10 ? [...below1000(k), few] : [...below1000(k), one];
  return joinAnd([
    scale(Math.floor(n / 1e6), 'numbers/1000000', 'numbers/2000000', 'numbers/millions'),
    scale(Math.floor(n / 1000) % 1000, 'numbers/1000', 'numbers/2000', 'numbers/thousands'),
    below1000(n % 1000),
  ]);
}
const CUR_CLIP: Record<string, string> = { SAR: 'words/riyal', AED: 'words/dirham', EGP: 'words/pound' };
/** مبالغ (كل عملة لحالها) ⇒ قطع النطق. null لو فيه عملة ما لها تسجيل */
function amountTokens<T>(rows: T[], amount: (r: T) => number, cur: (r: T) => string | undefined, def: string): string[] | null {
  const m = new Map<string, number>();
  for (const r of rows) { const c = cur(r) || def; m.set(c, (m.get(c) || 0) + (amount(r) || 0)); }
  const groups: string[][] = [];
  for (const [c, v] of m) {
    if (Math.round(v) <= 0) continue;
    const nt = numTokens(v); const cc = CUR_CLIP[c];
    if (!nt || !cc) return null;
    groups.push([...nt, cc]);
  }
  if (!groups.length) return [...numTokens(0)!, CUR_CLIP[def] || 'words/riyal'];
  return joinAnd(groups);
}
/** عدد + معدود: "متأخر واحد"، "ثلاثة متأخرين"، "أحدعش متأخر" */
function countTokens(n: number, one: string, many: string): string[] | null {
  const nt = numTokens(n); if (!nt) return null;
  return n === 1 ? [one, ...nt] : n >= 2 && n <= 10 ? [...nt, many] : [...nt, one];
}
/** عدد صغير بجملة مسجّلة كاملة (أطبع من التركيب): 1 ⇒ one، 2 ⇒ two، غير كذا ⇒ التركيب العادي */
const small = (n: number, one: string, two: string, other: string[] | null): string[] | null => (n === 1 ? [one] : n === 2 ? [two] : other);
const seq = (...parts: (string | string[] | null)[]): string[] | undefined =>
  parts.some(p => p === null) ? undefined : (parts as (string | string[])[]).flat();

const plural = (n: number, one: string, two: string, few: string, many: string) =>
  n === 1 ? one : n === 2 ? two : n >= 3 && n <= 10 ? `${n} ${few}` : `${n} ${many}`;
function dateAr(iso?: string): string {
  if (!iso) return '';
  const [y, m, d] = iso.split('T')[0].split('-').map(Number);
  return m && d ? `${d} ${MONTHS[m - 1]}${y ? ' ' + y : ''}` : iso;
}
const first = (name?: string) => (name || '').trim().split(/\s+/)[0] || '';

export function instantAnswer(question: string, data: InstantData, opts: InstantOptions = {}): InstantAnswer | null {
  const n0 = norm(question);
  if (!n0) return null;
  const n = fixTypos(n0, new Set((data.tenants ?? []).flatMap(t => norm((t as any).name || '').split(' '))));
  const today = opts.today ?? new Date().toISOString().split('T')[0];
  const def = opts.defaultCurrency || 'SAR';
  const me = first(opts.userName);
  const hi = me ? `يا ${me}` : '';
  const { properties, units, contracts, tenants, payments } = data;
  const words = n.split(' ').length;

  // ── سلام وكلام خفيف (بس لو السؤال قصير — عشان "هلا، مين متأخر؟" يروح للمتأخرين) ──
  const hasTopic = has(n, 'متاخر', 'شيك', 'عقد', 'عقود', 'دفع', 'حصل', 'تحصيل', 'شاغر', 'فاضي', 'عقار', 'وحد', 'مستاجر', 'ايجار', 'دخل') || /(^| )كم( |$)/.test(n); // "كم" ككلمة (مو داخل "عليكم")
  if (!hasTopic && words <= 6) {
    if (has(n, 'مين انت', 'من انت', 'ايش اسمك', 'وش اسمك', 'عرف نفسك', 'ايش تسوي', 'وش تسوي', 'ايش تقدر', 'وش تقدر', 'كيف تساعد'))
      return { intent: 'about', voice: 'greeting', text: `أنا ${opts.assistantName || 'سند'}، مساعدك في التطبيق. اسألني عن المتأخرين، والشيكات، وتحصيل الشهر، والوحدات الشاغرة، والعقود اللي قربت تنتهي، أو عن أي مستأجر باسمه.` };
    if (has(n, 'شكرا', 'مشكور', 'يعطيك العافيه', 'تسلم', 'الله يعافيك', 'ما قصرت'))
      return { intent: 'thanks', voice: 'welcome', text: `العفو ${hi}، حاضر في أي وقت.`.replace('  ', ' ') };
    if (has(n, 'كيف حالك', 'كيفك', 'شلونك', 'اخبارك', 'كيف الحال'))
      return { intent: 'howareyou', voice: 'fine', text: `بخير الحمد لله ${hi}. وش تبي تعرف اليوم؟`.replace('  ', ' ') };
    if (has(n, 'هلا', 'مرحبا', 'السلام عليكم', 'سلام', 'اهلا', 'صباح', 'مساء', 'تسمعني', 'موجود'))
      return { intent: 'greet', voice: has(n, 'السلام عليكم') ? 'salam_reply' : 'greeting', text: `${has(n, 'السلام عليكم') ? 'وعليكم السلام' : 'هلا'} ${hi}، معك. تبي المتأخرين، الشيكات، ولا تحصيل الشهر؟`.replace('  ', ' ') };
  }

  // ── مستأجر بالاسم ("وش وضع هاكان"، "كم باقي على فامكو") ──
  const tenantHit = tenants
    .map(t => ({ t, toks: norm(t.name).split(' ').filter(w => w.length >= 3 && !['بن', 'بنت', 'عبد', 'شركه', 'مؤسسه', 'موسسه', 'the', 'llc', 'homes', 'holiday'].includes(w)) }))
    .map(x => ({ t: x.t, score: x.toks.filter(w => n.includes(w)).length }))
    .filter(x => x.score > 0).sort((a, b) => b.score - a.score);
  if (tenantHit.length && (tenantHit.length === 1 || tenantHit[0].score > tenantHit[1].score)) {
    const t = tenantHit[0].t;
    const cs = contracts.filter(c => c.tenantId === t.id);
    const cur = cs.find(c => c.status === 'active') || cs.sort((a, b) => (b.endDate ?? '').localeCompare(a.endDate ?? ''))[0];
    const ps = payments.filter(p => cs.some(c => c.id === p.contractId));
    const paid = ps.filter(p => p.status === 'paid');
    const unpaid = ps.filter(p => p.status !== 'paid');
    const overdue = unpaid.filter(p => (p.dueDate ?? '') && (p.dueDate ?? '') < today);
    const next = unpaid.filter(p => (p.dueDate ?? '') >= today).sort((a, b) => (a.dueDate ?? '').localeCompare(b.dueDate ?? ''))[0];
    const u = cur ? units.find(x => x.id === cur.unitId) : undefined;
    const p = u ? properties.find(x => x.id === u.propertyId) : undefined;
    const lines: string[] = [];
    lines.push(`**${t.name}**${u ? ` — ${p?.name ?? ''} وحدة ${u.number}` : ''}.`);
    if (cur) lines.push(`عقده من ${dateAr(cur.startDate)} إلى ${dateAr(cur.endDate)}${cur.status === 'active' ? '' : ' (منتهي)'}.`);
    lines.push(`دفع لين الحين ${sumByCur(paid, x => x.amount, x => x.currency, def)}، والباقي عليه ${sumByCur(unpaid, x => x.amount, x => x.currency, def)}.`);
    if (overdue.length) {
      const oldest = overdue.sort((a, b) => (a.dueDate ?? '').localeCompare(b.dueDate ?? ''))[0];
      lines.push(`عليه ${plural(overdue.length, 'دفعة متأخرة', 'دفعتين متأخرات', 'دفعات متأخرة', 'دفعة متأخرة')} بمبلغ ${sumByCur(overdue, x => x.amount, x => x.currency, def)}، أقدمها من ${dateAr(oldest.dueDate)}.`);
    } else lines.push('ما عليه شي متأخر.');
    if (next) lines.push(`دفعته الجاية ${sumByCur([next], x => x.amount, x => x.currency, def)} في ${dateAr(next.dueDate)}.`);
    return { intent: 'tenant', voice: 'show_tenant', text: lines.join('\n') };
  }

  // ── الشيكات ──
  if (has(n, 'شيك')) {
    const rows = ChequeService.buildRows({ payments, contracts, tenants, units, properties } as any, today) as any[];
    const bounced = rows.filter(r => r.cheque?.status === 'bounced');
    const due = rows.filter(r => r.depositDue);
    const week = rows.filter(r => r.cheque?.status === 'held' && r.daysToDate > 2 && r.daysToDate <= 7);
    if (!rows.length) return { intent: 'cheques', text: 'ما فيه شيكات مسجّلة في التطبيق للحين. الشيك ينسجّل من صفحة الدفعة.' };
    const lines: string[] = [];
    if (due.length) {
      lines.push(`فيه ${plural(due.length, 'شيك واحد لازم يتودع', 'شيكين لازم يتودعون', 'شيكات لازم تتودع', 'شيك لازم يتودع')} الحين بمبلغ ${sumByCur(due, r => r.amount, r => r.currency, def)}:`);
      due.slice(0, 6).forEach(r => lines.push(`- ${r.tenantName}: ${money(r.amount)} ${curName(r.currency || def)}، ${r.daysToDate < 0 ? `فات موعده من ${-r.daysToDate} يوم` : r.daysToDate === 0 ? 'موعده اليوم' : `باقي ${r.daysToDate} يوم`}`));
    } else lines.push('ما فيه شيكات لازم تتودع اليوم.');
    if (week.length) lines.push(`وخلال الأسبوع ${plural(week.length, 'شيك واحد', 'شيكين', 'شيكات', 'شيك')} بمبلغ ${sumByCur(week, r => r.amount, r => r.currency, def)}.`);
    if (bounced.length) lines.push(`وانتبه: ${plural(bounced.length, 'شيك مرتد واحد', 'شيكين مرتدين', 'شيكات مرتدة', 'شيك مرتد')} (${bounced.slice(0, 3).map(r => r.tenantName).join('، ')}).`);
    return { intent: 'cheques', voice: 'show_cheques', say: due.length ? seq(small(due.length, 'x/t_cheque_1', 'x/t_cheque_2', seq('parts/you_have', countTokens(due.length, 'words/cheque', 'words/cheques')) ?? null), 'parts/total_of', amountTokens(due, r => r.amount, r => r.currency, def), 'details_below') : undefined, text: lines.join('\n') };
  }

  // ── المتأخرات ──
  if (has(n, 'متاخر', 'ما دفع', 'مادفع', 'ما سدد', 'ماسدد', 'تاخير', 'المديون', 'مديون', 'مطلوب منهم', 'لم يدفع', 'ما حول', 'ما حولو', 'عليهم فلوس', 'عليه فلوس', 'عليه مبلغ', 'عليه مبالغ', 'عليهم مبالغ', 'باقي عليهم', 'المتعثر', 'متعثر')) {
    const rows = CollectionService.buildRows({ payments, contracts, tenants, units, properties }, { today, upcomingDays: 0 })
      .filter(r => r.maxDaysOverdue > 0).sort((a, b) => b.maxDaysOverdue - a.maxDaysOverdue);
    if (!rows.length) return { intent: 'overdue', voice: 'no_overdue', text: `ما فيه أي متأخرات ${hi}، الكل مسدد لين اليوم.`.replace('  ', ' ') };
    const lines = [`فيه ${plural(rows.length, 'مستأجر واحد متأخر', 'مستأجرين متأخرين', 'مستأجرين متأخرين', 'مستأجر متأخر')} بمبلغ ${sumByCur(rows, r => r.totalDue, r => r.currency, def)}:`];
    rows.slice(0, 6).forEach(r => lines.push(`- ${r.tenantName} (${r.propertyName} وحدة ${r.unitNumber}): ${money(r.totalDue)} ${curName(r.currency || def)}، متأخر ${r.maxDaysOverdue} يوم`));
    if (rows.length > 6) lines.push(`والباقي ${rows.length - 6} تلقاهم في صفحة التحصيل.`);
    return { intent: 'overdue', voice: 'show_overdue', say: seq(small(rows.length, 'x/t_overdue_1', 'x/t_overdue_2', seq('parts/you_have', countTokens(rows.length, 'words/overdue_one', 'words/overdue_many')) ?? null), 'parts/total_of', amountTokens(rows, r => r.totalDue, r => r.currency, def), 'details_below'), text: lines.join('\n') };
  }

  // ── العقود اللي تنتهي / التجديد ──
  if (has(n, 'تنتهي', 'ينتهي', 'تجديد', 'تجدد', 'قربت', 'منتهي', 'انتهاء', 'تخلص') && has(n, 'عقد', 'عقود', 'تجديد', 'تجدد')) {
    const rows = RenewalService.buildRows({ contracts, tenants, units, properties }, { today, windowDays: 60 });
    const soon = rows.filter(r => r.daysLeft >= 0).sort((a, b) => a.daysLeft - b.daysLeft);
    const expired = rows.filter(r => r.daysLeft < 0);
    if (!soon.length && !expired.length) return { intent: 'renewals', voice: 'no_contracts_ending', text: 'ما فيه عقود تنتهي خلال الشهرين الجايين.' };
    const lines: string[] = [];
    if (soon.length) {
      lines.push(`${plural(soon.length, 'عقد واحد ينتهي', 'عقدين ينتهون', 'عقود تنتهي', 'عقد ينتهي')} خلال 60 يوم:`);
      soon.slice(0, 6).forEach(r => lines.push(`- ${r.tenantName} (${r.propertyName} وحدة ${r.unitNumber}): ينتهي ${dateAr(r.endDate)}، باقي ${r.daysLeft} يوم`));
    }
    if (expired.length) lines.push(`وفيه ${plural(expired.length, 'عقد واحد خلص تاريخه', 'عقدين خلص تاريخهم', 'عقود خلص تاريخها', 'عقد خلص تاريخه')} ويحتاج قرار (تجديد أو إغلاق).`);
    return { intent: 'renewals', voice: 'show_contracts_ending', say: soon.length ? (soon.length <= 2 ? seq(small(soon.length, 'x/t_contract_1', 'x/t_contract_2', null), 'details_below') : seq('parts/you_have', countTokens(soon.length, 'words/contract', 'words/contracts'), 'parts/ending_in_two_months', 'details_below')) : undefined, text: lines.join('\n') };
  }

  // ── مين دفع / كم واحد دفع (هذا الشهر، الشهر اللي فات، السنة) ──
  if (has(n, 'دفعوا', 'دفعو', 'سددوا', 'سددو', 'مين سدد', 'من سدد', 'مين دفع', 'من دفع', 'اللي دفع', 'كم واحد دفع', 'كم شخص دفع', 'الناس اللي دفع', 'المستاجرين اللي دفع', 'حولوا', 'حولو')) {
    const lastMonth = has(n, 'الشهر الماضي', 'الشهر اللي فات', 'الشهر الفايت');
    const year = has(n, 'السنه', 'هالسنه', 'العام');
    const d = new Date(today + 'T00:00:00Z');
    if (lastMonth) d.setUTCMonth(d.getUTCMonth() - 1);
    const ym = d.toISOString().slice(0, 7);
    const inPeriod = (iso?: string) => !!iso && (year ? iso.slice(0, 4) === today.slice(0, 4) : iso.slice(0, 7) === ym);
    const label = year ? `سنة ${today.slice(0, 4)}` : lastMonth ? `شهر ${MONTHS[d.getUTCMonth()]}` : 'هذا الشهر';
    const paid = payments.filter(p => p.status === 'paid' && inPeriod(p.paidDate || p.dueDate));
    const tid = (cid?: string) => contracts.find(c => c.id === cid)?.tenantId || '';
    const byTenant = new Map<string, typeof paid>();
    for (const p of paid) { const k = tid(p.contractId); if (!byTenant.has(k)) byTenant.set(k, []); byTenant.get(k)!.push(p); }
    if (!paid.length) return { intent: 'paid', voice: 'show_collection_month', say: year || lastMonth ? undefined : ['x/cut_none_paid'], text: `ما سجّل أحد دفعة ${label} للحين.` };
    const lines = [`${plural(byTenant.size, 'مستأجر واحد دفع', 'مستأجرين دفعوا', 'مستأجرين دفعوا', 'مستأجر دفعوا')} ${label}، بإجمالي ${sumByCur(paid, p => p.amount, p => p.currency, def)}:`];
    [...byTenant.entries()].slice(0, 8).forEach(([k, ps]) => lines.push(`- ${tenants.find(t => t.id === k)?.name || 'مستأجر'}: ${sumByCur(ps, p => p.amount, p => p.currency, def)}`));
    if (byTenant.size > 8) lines.push(`و${byTenant.size - 8} غيرهم.`);
    return { intent: 'paid', voice: year ? 'show_collection_year' : lastMonth ? 'show_collection_last_month' : 'show_collection_month',
      say: seq(year || lastMonth ? seq('parts/you_have', countTokens(byTenant.size, 'words/tenant', 'words/tenants'), 'x/w_paid_many') ?? null : small(byTenant.size, 'x/t_paid_1', 'x/t_paid_2', seq(countTokens(byTenant.size, 'words/tenant', 'words/tenants'), 'x/w_paid_many', 'x/w_this_month') ?? null), 'parts/total_of', amountTokens(paid, p => p.amount, p => p.currency, def), 'details_below'), text: lines.join('\n') };
  }

  // ── تحصيل الشهر / الدخل ──
  if (has(n, 'حصلنا', 'تحصيل', 'محصل', 'انحصل', 'دخل', 'ايجار', 'الايراد', 'ايراد', 'استلمنا', 'جانا', 'كم دخل', 'المحصل', 'قبضنا', 'كم جمعنا', 'الفلوس اللي جت', 'الدخل')) {
    const lastMonth = has(n, 'الشهر الماضي', 'الشهر اللي فات', 'الشهر الفايت');
    const year = has(n, 'السنه', 'هالسنه', 'العام');
    const d = new Date(today + 'T00:00:00Z');
    if (lastMonth) d.setUTCMonth(d.getUTCMonth() - 1);
    const ym = d.toISOString().slice(0, 7);
    const inPeriod = (iso?: string) => !!iso && (year ? iso.slice(0, 4) === today.slice(0, 4) : iso.slice(0, 7) === ym);
    const label = year ? `سنة ${today.slice(0, 4)}` : `شهر ${MONTHS[d.getUTCMonth()]}`;
    const paid = payments.filter(p => p.status === 'paid' && inPeriod(p.paidDate || p.dueDate));
    const dueIn = payments.filter(p => inPeriod(p.dueDate));
    const dueUnpaid = dueIn.filter(p => p.status !== 'paid');
    const lines = [`تحصيل ${label}: ${sumByCur(paid, p => p.amount, p => p.currency, def)} من ${plural(paid.length, 'دفعة وحدة', 'دفعتين', 'دفعات', 'دفعة')}.`];
    if (dueUnpaid.length) lines.push(`وباقي من مستحقات ${label} ${sumByCur(dueUnpaid, p => p.amount, p => p.currency, def)} (${plural(dueUnpaid.length, 'دفعة', 'دفعتين', 'دفعات', 'دفعة')}).`);
    else if (dueIn.length) lines.push(`وكل مستحقات ${label} انحصّلت.`);
    return { intent: 'collected', voice: year ? 'show_collection_year' : lastMonth ? 'show_collection_last_month' : 'show_collection_month', say: seq(year ? 'parts/collection_this_year' : lastMonth ? 'parts/collection_last_month' : 'parts/collection_this_month', amountTokens(paid, p => p.amount, p => p.currency, def), 'details_below'), text: lines.join('\n') };
  }

  // ── الدفعات المستحقة / الجاية ──
  if (has(n, 'مستحق', 'الدفعات', 'دفعات', 'الدفعه الجايه', 'الاقساط', 'اقساط', 'القادمه', 'الجايه', 'النهائيه')) {
    const week = has(n, 'الاسبوع', 'اسبوع');
    const end = week ? new Date(Date.parse(today) + 7 * 864e5).toISOString().slice(0, 10) : `${today.slice(0, 7)}-31`;
    const rows = payments.filter(p => p.status !== 'paid' && (p.dueDate ?? '') >= today && (p.dueDate ?? '') <= end)
      .sort((a, b) => (a.dueDate ?? '').localeCompare(b.dueDate ?? ''));
    const label = week ? 'خلال الأسبوع' : 'باقي هالشهر';
    if (!rows.length) return { intent: 'due', text: `ما فيه دفعات مستحقة ${label}.` };
    const tn = (contractId?: string) => tenants.find(t => t.id === contracts.find(c => c.id === contractId)?.tenantId)?.name || 'مستأجر';
    const lines = [`${plural(rows.length, 'دفعة وحدة مستحقة', 'دفعتين مستحقات', 'دفعات مستحقة', 'دفعة مستحقة')} ${label} بمبلغ ${sumByCur(rows, p => p.amount, p => p.currency, def)}:`];
    rows.slice(0, 6).forEach(p => lines.push(`- ${tn(p.contractId)}: ${money(p.amount)} ${curName(p.currency || def)} في ${dateAr(p.dueDate)}`));
    if (rows.length > 6) lines.push(`و${rows.length - 6} غيرها في صفحة الدفعات.`);
    return { intent: 'due', voice: 'show_payments_due', say: seq(week ? 'parts/due_this_week' : 'parts/due_rest_of_month', amountTokens(rows, p => p.amount, p => p.currency, def), 'details_below'), text: lines.join('\n') };
  }

  // ── الإشغال والوحدات الشاغرة ──
  if (has(n, 'شاغر', 'فاضي', 'فاضيه', 'اشغال', 'مؤجر', 'موجر', 'ماجور', 'خاليه')) {
    const rented = units.filter(u => !!u.currentContractId);
    const vacant = units.filter(u => !u.currentContractId);
    const occ = units.length ? Math.round((rented.length / units.length) * 100) : 0;
    const lines = [`الإشغال **${occ}%**: ${rented.length} وحدة مؤجرة و${vacant.length} شاغرة من أصل ${units.length}.`];
    if (vacant.length && has(n, 'شاغر', 'فاضي', 'فاضيه', 'خاليه', 'وش هي', 'ايش هي', 'اي')) {
      lines.push('الشاغرة:');
      vacant.slice(0, 8).forEach(u => lines.push(`- ${properties.find(p => p.id === u.propertyId)?.name ?? '—'} وحدة ${u.number}`));
      if (vacant.length > 8) lines.push(`و${vacant.length - 8} غيرها.`);
    }
    return { intent: 'occupancy', voice: 'show_vacant', say: !units.length ? undefined : !vacant.length ? ['all_rented'] : vacant.length <= 2 ? seq(small(vacant.length, 'x/t_vacant_1', 'x/t_vacant_2', null), 'parts/occupancy_rate', numTokens(occ), 'parts/percent') : seq('parts/occupancy_rate', numTokens(occ), 'parts/percent', AND, countTokens(vacant.length, 'words/unit', 'words/units'), 'words/vacant'), text: lines.join('\n') };
  }

  // ── أعداد ──
  if (has(n, 'كم', 'عدد')) {
    if (has(n, 'عقار', 'عماره', 'عماير', 'مبني', 'مباني'))
      return { intent: 'count', voice: 'show_counts', say: seq('parts/you_have', countTokens(properties.length, 'words/property', 'words/properties')), text: `عندنا **${properties.length}** عقار فيها **${units.length}** وحدة: ${units.filter(u => !!u.currentContractId).length} مؤجرة و${units.filter(u => !u.currentContractId).length} شاغرة.` };
    if (has(n, 'وحد', 'شقه', 'شقق'))
      return { intent: 'count', voice: 'show_counts', say: seq('parts/you_have', countTokens(units.length, 'words/unit', 'words/units')), text: `عندنا **${units.length}** وحدة: ${units.filter(u => !!u.currentContractId).length} مؤجرة و${units.filter(u => !u.currentContractId).length} شاغرة.` };
    if (has(n, 'مستاجر'))
      return { intent: 'count', voice: 'show_counts', say: seq('parts/you_have', countTokens(new Set(contracts.filter(c => c.status === 'active').map(c => c.tenantId)).size, 'words/tenant', 'words/tenants')), text: `عندنا **${new Set(contracts.filter(c => c.status === 'active').map(c => c.tenantId)).size}** مستأجر حالي، و${tenants.length} مع السابقين.` };
    if (has(n, 'عقد', 'عقود')) {
      const act = contracts.filter(c => c.status === 'active');
      return { intent: 'count', voice: 'show_counts', say: seq('parts/you_have', countTokens(act.length, 'words/contract', 'words/contracts')), text: `عندنا **${act.length}** عقد ساري، ومجموع قيمها السنوية ${sumByCur(act, c => c.annualValue, c => (c as any).currency, def)}.` };
    }
  }

  // ── ملخص عام ──
  if (has(n, 'ملخص', 'الوضع', 'وضعنا', 'ايش الاخبار', 'وش الاخبار', 'نظره عامه', 'تقرير اليوم', 'مهام اليوم', 'ايش عندنا', 'وش عندنا')) {
    const col = CollectionService.buildRows({ payments, contracts, tenants, units, properties }, { today, upcomingDays: 0 }).filter(r => r.maxDaysOverdue > 0);
    const chq = (ChequeService.buildRows({ payments, contracts, tenants, units, properties } as any, today) as any[]).filter(r => r.depositDue);
    const ren = RenewalService.buildRows({ contracts, tenants, units, properties }, { today, windowDays: 30 }).filter(r => r.daysLeft >= 0);
    const vac = units.filter(u => !u.currentContractId).length;
    const lines = [`هذا وضع اليوم ${hi}:`.replace('  ', ' ')];
    lines.push(col.length ? `- المتأخرات: ${col.length} مستأجر بمبلغ ${sumByCur(col, r => r.totalDue, r => r.currency, def)}` : '- ما فيه متأخرات');
    lines.push(chq.length ? `- شيكات لازم تتودع: ${chq.length}` : '- ما فيه شيكات للإيداع اليوم');
    lines.push(ren.length ? `- عقود تنتهي خلال 30 يوم: ${ren.length}` : '- ما فيه عقود تنتهي هالشهر');
    lines.push(`- الوحدات الشاغرة: ${vac} من ${units.length}`);
    return { intent: 'summary', voice: 'show_today', text: lines.join('\n') };
  }

  return null;
}
