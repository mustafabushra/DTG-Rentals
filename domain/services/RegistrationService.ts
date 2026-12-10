/**
 * التوثيق الرسمي للعقد حسب الدولة — كل دولة (وأحياناً كل إمارة) لها منصتها:
 * السعودية: إيجار · دبي: إيجاري · أبوظبي: توثيق · الشارقة: تصديق البلدية · مصر: الشهر العقاري.
 * التطبيق ما يحل محل هذي المنصات؛ يحفظ رقم التوثيق وبياناته عشان تمشي معها.
 */
export type RegistrationSystem = 'ejar' | 'ejari' | 'tawtheeq' | 'sharjah' | 'uae_other' | 'egypt' | 'other';
export type ContractUsage = 'residential' | 'commercial';

export interface ContractRegistration {
  system: RegistrationSystem;
  number?: string;
  date?: string; // YYYY-MM-DD
}

export const REGISTRATION: Record<RegistrationSystem, { name: string; numberLabel: string; country: string }> = {
  ejar:      { name: 'منصة إيجار',            numberLabel: 'رقم عقد إيجار',          country: 'السعودية' },
  ejari:     { name: 'إيجاري (دبي)',          numberLabel: 'رقم إيجاري',             country: 'الإمارات' },
  tawtheeq:  { name: 'توثيق (أبوظبي)',        numberLabel: 'رقم توثيق',              country: 'الإمارات' },
  sharjah:   { name: 'تصديق بلدية الشارقة',   numberLabel: 'رقم التصديق',            country: 'الإمارات' },
  uae_other: { name: 'تسجيل البلدية',         numberLabel: 'رقم التسجيل',            country: 'الإمارات' },
  egypt:     { name: 'الشهر العقاري',         numberLabel: 'رقم الشهر العقاري',      country: 'مصر' },
  other:     { name: 'جهة توثيق أخرى',        numberLabel: 'رقم التوثيق',            country: '' },
};

export const USAGE_LABEL: Record<ContractUsage, string> = { residential: 'سكني', commercial: 'تجاري' };

const has = (text: string, words: string[]) => words.some(w => text.toLowerCase().includes(w.toLowerCase()));

/** يقترح جهة التوثيق من دولة العقد (العملة) ومكان العقار */
export function suggestSystem(currency?: string, location?: string): RegistrationSystem {
  const loc = location ?? '';
  switch ((currency ?? '').toUpperCase()) {
    case 'SAR': return 'ejar';
    case 'EGP': return 'egypt';
    case 'AED':
      if (has(loc, ['دبي', 'Dubai'])) return 'ejari';
      if (has(loc, ['أبوظبي', 'ابوظبي', 'أبو ظبي', 'ابو ظبي', 'Abu Dhabi', 'العين', 'Al Ain'])) return 'tawtheeq';
      if (has(loc, ['الشارقة', 'Sharjah'])) return 'sharjah';
      return 'uae_other';
    default: return 'other';
  }
}

/** دورة السداد بنفس مسميات إيجار، من عدد الأقساط في السنة */
export function paymentCycleLabel(installmentsCount?: number, months = 12): string {
  const n = Number(installmentsCount) || 0;
  if (n <= 0) return '—';
  const every = months / n;
  if (every === 1) return 'شهري';
  if (every === 3) return 'ربع سنوي';
  if (every === 6) return 'نصف سنوي';
  if (every === 12) return 'سنوي';
  if (every === 2) return 'كل شهرين';
  if (every === 4) return 'كل 4 أشهر';
  return `${n} دفعات`;
}

/** ملاحظة ضريبية للعقد التجاري — للمعلومية فقط، ما يحسب شي */
export function vatNote(usage?: ContractUsage, currency?: string): string | null {
  if (usage !== 'commercial') return null;
  const c = (currency ?? '').toUpperCase();
  if (c === 'SAR') return 'العقود التجارية في السعودية عليها ضريبة القيمة المضافة.';
  if (c === 'AED') return 'الإيجار التجاري في الإمارات عليه ضريبة القيمة المضافة.';
  return null;
}

export function cleanRegistration(r?: Partial<ContractRegistration> | null): ContractRegistration | null {
  if (!r?.system) return null;
  const out: ContractRegistration = { system: r.system };
  if (r.number?.trim()) out.number = r.number.trim();
  if (r.date && /^\d{4}-\d{2}-\d{2}$/.test(r.date)) out.date = r.date;
  return out;
}
