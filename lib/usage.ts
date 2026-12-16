/**
 * حدود الاستخدام الشهرية — عشان ما تطلع فاتورة:
 * - الذكاء (سند): عدد الأسئلة في الشهر لكل المؤسسة.
 * - صوت جوجل: عدد الحروف المنطوقة في الشهر — الحد الافتراضي تحت المجاني عند جوجل (مليون حرف).
 * لو وصلنا الحد: سند يوقف للشهر، والصوت يرجع لصوت الجوال المجاني.
 * العدّاد في orgs/{org}/usage/{YYYY-MM}، والحدود في settings/voice (المدير يغيّرها).
 */
import { doc, getDoc, setDoc, increment } from 'firebase/firestore';
import { db } from './firebase';
import { getActiveOrgId, getOne } from './firestoreService';

export const DEFAULT_LIMITS = { aiMonthly: 3000, ttsCharsMonthly: 900_000 };

export interface VoiceSettings { ttsKey?: string; voiceName?: string; aiMonthly?: number; ttsCharsMonthly?: number }

export function monthKey(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

let cache: { at: number; month: string; usage: { aiRequests: number; ttsChars: number }; settings: VoiceSettings } | null = null;

function org(): string { try { return getActiveOrgId(); } catch { return ''; } }

export async function loadUsage(force = false) {
  const o = org();
  const month = monthKey();
  if (!o) return null;
  if (!force && cache && cache.month === month && Date.now() - cache.at < 5 * 60_000) return cache;
  const [u, sv] = await Promise.all([
    getDoc(doc(db, 'orgs', o, 'usage', month)).then(s => (s.exists() ? (s.data() as any) : {})).catch(() => ({})),
    getOne(o, 'settings', 'voice').catch(() => null),
  ]);
  cache = {
    at: Date.now(), month,
    usage: { aiRequests: Number(u.aiRequests) || 0, ttsChars: Number(u.ttsChars) || 0 },
    settings: (sv ?? {}) as VoiceSettings,
  };
  return cache;
}

export function limits(s?: VoiceSettings) {
  return {
    aiMonthly: Number(s?.aiMonthly) > 0 ? Number(s!.aiMonthly) : DEFAULT_LIMITS.aiMonthly,
    ttsCharsMonthly: Number(s?.ttsCharsMonthly) > 0 ? Math.min(Number(s!.ttsCharsMonthly), 1_000_000) : DEFAULT_LIMITS.ttsCharsMonthly,
  };
}

/** هل باقي من حد سند هالشهر؟ (لو ما قدرنا نقرأ العدّاد نسمح — الحد احتياط مو قفل) */
export async function aiAllowed(): Promise<boolean> {
  const c = await loadUsage().catch(() => null);
  if (!c) return true;
  return c.usage.aiRequests < limits(c.settings).aiMonthly;
}

export async function ttsAllowed(chars: number): Promise<{ ok: boolean; key?: string; voice?: string }> {
  const c = await loadUsage().catch(() => null);
  if (!c?.settings?.ttsKey) return { ok: false };
  if (c.usage.ttsChars + chars > limits(c.settings).ttsCharsMonthly) return { ok: false };
  return { ok: true, key: c.settings.ttsKey, voice: c.settings.voiceName };
}

export function bump(field: 'aiRequests' | 'ttsChars', n: number) {
  const o = org();
  if (!o || !(n > 0)) return;
  if (cache && cache.month === monthKey()) cache.usage[field] += n;
  setDoc(doc(db, 'orgs', o, 'usage', monthKey()), { [field]: increment(n) }, { merge: true }).catch(() => {});
}

/** هل صوت جوجل مفعّل؟ من النسخة المحمّلة في الذاكرة بس (بدون انتظار) */
export function ttsKeyCached(): boolean { return !!cache?.settings?.ttsKey; }
