import { describe, it, expect, beforeEach } from 'vitest';
import { cachedAnswer, storeAnswer, recordQuestion, topQuestions, normQ } from './aiMemory';

const mem: Record<string, string> = {};
(globalThis as any).localStorage = {
  getItem: (k: string) => (k in mem ? mem[k] : null),
  setItem: (k: string, v: string) => { mem[k] = v; },
  removeItem: (k: string) => { delete mem[k]; },
};

describe('ذاكرة سند', () => {
  beforeEach(() => { for (const k of Object.keys(mem)) delete mem[k]; });
  it('نفس السؤال ونفس البيانات ⇒ جواب جاهز، وبيانات مختلفة ⇒ لا', () => {
    storeAnswer('u1', 'مين متأخر في الدفع؟', 'h1', 'فلان', 1000);
    expect(cachedAnswer('u1', 'مين متأخر في الدفع', 'h1', 2000)).toBe('فلان');
    expect(cachedAnswer('u1', 'مين متأخر في الدفع؟', 'h2', 2000)).toBeNull();
    expect(cachedAnswer('u2', 'مين متأخر في الدفع؟', 'h1', 2000)).toBeNull();
  });
  it('ينتهي بعد 12 ساعة', () => {
    storeAnswer('u1', 'س', 'h', 'ج', 0);
    expect(cachedAnswer('u1', 'س', 'h', 13 * 3600_000)).toBeNull();
  });
  it('الأكثر طلباً قبل الافتراضية', () => {
    recordQuestion('u1', 'كم دخل برج A؟'); recordQuestion('u1', 'كم دخل برج A');
    recordQuestion('u1', 'سؤال مرة وحدة');
    expect(topQuestions('u1', ['أ ب ج د', 'هـ و ز ح'], 3)).toEqual(['كم دخل برج A؟', 'أ ب ج د', 'هـ و ز ح']);
  });
  it('التطبيع', () => { expect(normQ('إيجار  الشهر؟')).toBe('ايجار الشهر'); });
});
