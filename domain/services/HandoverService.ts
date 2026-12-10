/**
 * استلام الوحدة: متى استلم المستأجر الوحدة، ونموذج الاستلام في منصة إيجار ومهلته.
 * إيجار تعطي المستأجر مهلة يعبّي فيها نموذج حالة الوحدة، وإذا ما تعبّى تعتمد
 * إن الوحدة استُلمت بحالة جيدة — فالتنبيه يطلع قبل انتهاء المهلة.
 */
export type HandoverCondition = 'good' | 'issues';

export interface Handover {
  receivedDate: string;          // YYYY-MM-DD
  ejarContractNo?: string;       // رقم العقد في منصة إيجار
  formDeadline?: string;         // آخر موعد لتعبئة نموذج الاستلام
  formSubmitted: boolean;
  formSubmittedDate?: string;
  condition?: HandoverCondition;
  notes?: string;
}

/** نبّه قبل نهاية المهلة بكم يوم */
export const HANDOVER_REMIND_DAYS = 3;

const DAY = 86_400_000;
const isDate = (s?: string) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);
export function daysBetween(fromIso: string, toIso: string): number {
  return Math.round((Date.parse(toIso + 'T00:00:00Z') - Date.parse(fromIso + 'T00:00:00Z')) / DAY);
}

export type HandoverState =
  | { kind: 'none' }
  | { kind: 'submitted' }
  | { kind: 'no_deadline' }
  | { kind: 'open'; daysLeft: number }      // باقي وقت
  | { kind: 'due'; daysLeft: number }       // خلال أيام التنبيه
  | { kind: 'expired'; daysAgo: number };   // انتهت المهلة وما تعبّى

export const HandoverService = {
  state(h: Handover | null | undefined, todayIso: string): HandoverState {
    if (!h) return { kind: 'none' };
    if (h.formSubmitted) return { kind: 'submitted' };
    if (!isDate(h.formDeadline)) return { kind: 'no_deadline' };
    const left = daysBetween(todayIso, h.formDeadline!);
    if (left < 0) return { kind: 'expired', daysAgo: -left };
    if (left <= HANDOVER_REMIND_DAYS) return { kind: 'due', daysLeft: left };
    return { kind: 'open', daysLeft: left };
  },

  /** يحتاج تنبيه في الرئيسية؟ (المهلة قربت، ولسا ما تعبّى) */
  needsAttention(h: Handover | null | undefined, todayIso: string): boolean {
    return this.state(h, todayIso).kind === 'due';
  },

  validate(h: Partial<Handover>): string | null {
    if (!isDate(h.receivedDate)) return 'اختر تاريخ الاستلام.';
    if (h.formDeadline && !isDate(h.formDeadline)) return 'تاريخ المهلة مو صحيح.';
    if (h.formDeadline && h.receivedDate && h.formDeadline < h.receivedDate) return 'مهلة النموذج لازم تكون بعد تاريخ الاستلام.';
    if (h.ejarContractNo && !/^[0-9A-Za-z-]{3,30}$/.test(h.ejarContractNo.trim())) return 'رقم عقد إيجار فيه رموز غريبة.';
    return null;
  },
};

/** يشيل الحقول الفاضية قبل الحفظ (Firestore ما يقبل undefined) */
export function cleanHandover(h: Handover | null): Handover | null {
  if (!h) return null;
  const out: any = {};
  for (const [k, v] of Object.entries(h)) {
    if (v === undefined || v === '') continue;
    out[k] = typeof v === 'string' ? v.trim() : v;
  }
  out.formSubmitted = !!h.formSubmitted;
  return out as Handover;
}
