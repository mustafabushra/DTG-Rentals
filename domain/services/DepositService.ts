/**
 * التأمين (مبلغ الضمان) على العقد.
 *
 * التأمين مو دخل: فلوس المستأجر محفوظة عندنا، وترجع له عند الخروج ناقص أي خصم
 * (أضرار، فواتير، إيجار متأخر). عشان كذا ما يدخل في التحصيل ولا كشف حساب المالك،
 * وله حالة مستقلة على العقد:
 *   لم يُستلم ← محفوظ عندنا ← مُسترد (كامل أو بعد خصم)
 */
export type DepositStatus = 'pending' | 'held' | 'returned' | 'transferred';
export type DepositMethod = 'cash' | 'cheque' | 'transfer';

export interface Deposit {
  amount: number;
  status: DepositStatus;
  method?: DepositMethod;
  chequeNumber?: string;
  receivedDate?: string;
  returnedAmount?: number;
  deductedAmount?: number;
  deductionReason?: string;
  returnedDate?: string;
  /** المستأجر الجديد دفع التأمين للقديم مباشرة ⇒ المبلغ يبقى عندنا وينتقل للعقد الجديد */
  transferredToContractId?: string;
  transferredFromContractId?: string;
  transferredDate?: string;
}

export const DEPOSIT_STATUS: Record<DepositStatus, { label: string; hint: string; tone: 'warning' | 'info' | 'success' }> = {
  pending:  { label: 'لم يُستلم',      hint: 'المبلغ مكتوب في العقد وما استلمناه للحين', tone: 'warning' },
  held:     { label: 'محفوظ عندنا',    hint: 'يرجع للمستأجر عند الخروج ناقص أي خصم',    tone: 'info' },
  returned: { label: 'تمت التسوية',    hint: 'رجع للمستأجر وانقفل',                     tone: 'success' },
  transferred: { label: 'انتقل للمستأجر الجديد', hint: 'المستأجر الجديد دفعه للقديم، والمبلغ باقي عندنا باسم الجديد', tone: 'success' },
};

export const DEPOSIT_METHOD_LABEL: Record<DepositMethod, string> = { cash: 'نقداً', cheque: 'شيك', transfer: 'تحويل' };

type Result<T> = { ok: true; value: T } | { ok: false; error: string };

export const DepositService = {
  /** من نموذج العقد: مبلغ + هل استلمناه. صفر أو فاضي = بدون تأمين */
  fromForm(amountText: string, received: boolean, existing?: Deposit, today = new Date().toISOString().slice(0, 10)): Result<Deposit | null> {
    const t = amountText.trim();
    const closed = existing?.status === 'returned' || existing?.status === 'transferred';
    if (!t) {
      if (closed) return { ok: false, error: 'التأمين انسوّى، ما يصير تشيله.' };
      return { ok: true, value: null };
    }
    const amount = Number(t);
    if (!Number.isFinite(amount) || amount < 0) return { ok: false, error: 'مبلغ التأمين لازم يكون رقم.' };
    if (amount === 0) return { ok: true, value: null };
    if (closed) {
      if (amount !== existing!.amount) return { ok: false, error: 'التأمين انسوّى، ما يتعدّل مبلغه.' };
      return { ok: true, value: existing! };
    }
    const status: DepositStatus = received ? 'held' : 'pending';
    return {
      ok: true,
      value: {
        ...(existing ?? {}),
        amount,
        status,
        receivedDate: received ? (existing?.receivedDate ?? today) : undefined,
      },
    };
  },

  receive(d: Deposit, input: { date: string; method: DepositMethod; chequeNumber?: string }): Result<Deposit> {
    if (d.status !== 'pending') return { ok: false, error: 'التأمين مستلم من قبل.' };
    if (!input.date) return { ok: false, error: 'حدد تاريخ الاستلام.' };
    if (input.method === 'cheque' && !input.chequeNumber?.trim()) return { ok: false, error: 'اكتب رقم الشيك.' };
    return { ok: true, value: { ...d, status: 'held', receivedDate: input.date, method: input.method, chequeNumber: input.chequeNumber?.trim() || undefined } };
  },

  /** رد التأمين: المبلغ المسترد + الخصم = مبلغ التأمين. أي خصم لازم له سبب */
  settle(d: Deposit, input: { returnedAmount: number; reason?: string; date: string }): Result<Deposit> {
    if (d.status !== 'held') return { ok: false, error: d.status === 'pending' ? 'سجّل استلام التأمين أول.' : 'التأمين انسوّى من قبل.' };
    const r = input.returnedAmount;
    if (!Number.isFinite(r) || r < 0) return { ok: false, error: 'المبلغ المسترد لازم يكون رقم.' };
    if (r > d.amount) return { ok: false, error: 'المسترد أكثر من مبلغ التأمين.' };
    const deducted = Math.round((d.amount - r) * 100) / 100;
    if (deducted > 0 && !input.reason?.trim()) return { ok: false, error: 'اكتب سبب الخصم (أضرار، فواتير، إيجار متأخر...).' };
    if (!input.date) return { ok: false, error: 'حدد تاريخ الرد.' };
    return {
      ok: true,
      value: { ...d, status: 'returned', returnedAmount: r, deductedAmount: deducted, deductionReason: deducted > 0 ? input.reason!.trim() : undefined, returnedDate: input.date },
    };
  },

  /** آخر عقد على الوحدة تأمينه لسا عندنا — مرشّح ينتقل للمستأجر الجديد */
  transferableFrom<T extends { id: string; unitId: string; startDate: string; deposit?: Deposit | null }>(contracts: T[], unitId: string): T | undefined {
    return contracts
      .filter(c => c.unitId === unitId && c.deposit?.status === 'held')
      .sort((a, b) => (b.startDate ?? '').localeCompare(a.startDate ?? ''))[0];
  },

  /** نقل التأمين: القديم ينقفل كمنقول، والجديد يبدأ محفوظ بنفس المبلغ */
  transfer(old: { id: string; deposit?: Deposit | null }, newContractId: string, date: string): Result<{ oldDeposit: Deposit; newDeposit: Deposit }> {
    const d = old.deposit;
    if (!d || d.status !== 'held') return { ok: false, error: 'تأمين المستأجر السابق مو محفوظ عندنا.' };
    return {
      ok: true,
      value: {
        oldDeposit: { ...d, status: 'transferred', transferredToContractId: newContractId, transferredDate: date },
        newDeposit: { amount: d.amount, status: 'held', receivedDate: date, transferredFromContractId: old.id },
      },
    };
  },

  /** تنبيه: المستأجر طلع والتأمين لسا عندنا */
  needsSettlement(c: { status: string; endDate: string; closedAt?: string; deposit?: Deposit }, today = new Date().toISOString().slice(0, 10)) {
    if (c.deposit?.status !== 'held') return false;
    return !!c.closedAt || c.status === 'terminated' || c.status === 'cancelled' || (c.endDate ?? '') < today;
  },

  /** إجمالي التأمينات المحفوظة عندنا لكل عملة (التزام علينا للمستأجرين) */
  heldTotals(contracts: { currency?: string; deposit?: Deposit }[], fallbackCurrency = 'SAR') {
    const out: Record<string, number> = {};
    for (const c of contracts) {
      if (c.deposit?.status !== 'held') continue;
      const k = c.currency || fallbackCurrency;
      out[k] = (out[k] ?? 0) + c.deposit.amount;
    }
    return out;
  },
};

/** قاعدة البيانات ما تقبل حقول undefined داخل الكائنات المتداخلة */
export function cleanDeposit(d: Deposit | null): Deposit | null {
  if (!d) return null;
  return Object.fromEntries(Object.entries(d).filter(([, v]) => v !== undefined)) as Deposit;
}
