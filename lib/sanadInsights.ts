/**
 * ذكاء سند من الاستخدام: كل سؤال ينسأل لسند ينحفظ (السؤال + أول الجواب + مصدره)،
 * و"الجواب غلط" ينحفظ بعد. المدير يشوفها مجمّعة في صفحة "أسئلة سند":
 * الأكثر سؤالاً، اللي ما عرف لها، واللي الناس قالوا جوابها غلط.
 *
 * ينحفظ في errorLogs (نفس صلاحيات الكتابة الموجودة) بـ where = sanad-q / sanad-bad،
 * وما يطلع في سجل الأخطاء ولا عدّاد الأخطاء.
 * ما نحفظ صوت أبداً — نص السؤال بس.
 */
import { Platform } from 'react-native';
import { setOne, getAll, getActiveOrgId } from './firestoreService';
import { normQ } from './aiMemory';

export type SanadSrc = 'instant' | 'cache' | 'ai' | 'live';
let ctx: { uid?: string; name?: string; role?: string } = {};
let sent = 0;
const MAX_PER_SESSION = 120;
const lastQ = new Map<string, number>();

export function setSanadContext(c: typeof ctx) { ctx = c; }

function fp(s: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36);
}

function write(where: 'sanad-q' | 'sanad-bad', q: string, answer: string, src: string) {
  try {
    if (!ctx.uid || sent >= MAX_PER_SESSION) return;
    const org = getActiveOrgId(); if (!org) return;
    const question = q.trim().slice(0, 300); if (!question) return;
    const key = where + '|' + normQ(question);
    const now = Date.now();
    if (where === 'sanad-q' && now - (lastQ.get(key) ?? 0) < 20_000) return; // نفس السؤال ورا بعض = مرة
    lastQ.set(key, now); sent++;
    const id = `sq_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    setOne(org, 'errorLogs', id, {
      fingerprint: fp(normQ(question)), where, message: question, answer: answer.replace(/\*\*/g, '').slice(0, 500), src,
      page: (typeof window !== 'undefined' ? window.location?.pathname ?? '' : '').slice(0, 120),
      device: Platform.OS, userId: ctx.uid, userName: (ctx.name ?? '').slice(0, 80), role: ctx.role ?? '', at: new Date(now).toISOString(),
    }).catch(() => {});
  } catch { /* ما يوقف سند أبداً */ }
}

/** كل سؤال وجوابه */
export function logQuestion(q: string, answer: string, src: SanadSrc) { write('sanad-q', q, answer, src); }
/** المستخدم ضغط "الجواب غلط" */
export function logBadAnswer(q: string, answer: string, src: string) { write('sanad-bad', q, answer, src); }

export interface QGroup { q: string; count: number; users: string[]; lastAt: string; answer?: string; src?: string }
export interface SanadInsights {
  total: number; week: number; users: number; instantPct: number;
  top: QGroup[]; missed: QGroup[]; bad: QGroup[];
}

const group = (rows: any[]): QGroup[] => {
  const m = new Map<string, QGroup>();
  for (const r of rows) {
    const k = normQ(String(r.message ?? '').replace(/^SANAD_MISS\s*/, ''));
    if (!k) continue;
    const g = m.get(k) ?? { q: String(r.message ?? '').replace(/^SANAD_MISS\s*/, ''), count: 0, users: [], lastAt: '' };
    g.count++;
    if (r.userName && !g.users.includes(r.userName)) g.users.push(r.userName);
    if ((r.at ?? '') > g.lastAt) { g.lastAt = r.at ?? ''; g.answer = r.answer; g.src = r.src; }
    m.set(k, g);
  }
  return [...m.values()].sort((a, b) => b.count - a.count || b.lastAt.localeCompare(a.lastAt));
};

/** للمدير: يقرأ السجلات ويجمّعها */
export async function loadSanadInsights(): Promise<SanadInsights> {
  const rows = (await getAll(getActiveOrgId(), 'errorLogs')) as any[];
  const qs = rows.filter(r => r.where === 'sanad-q');
  const weekAgo = new Date(Date.now() - 7 * 864e5).toISOString();
  const answered = qs.filter(r => r.src === 'instant' || r.src === 'cache').length;
  return {
    total: qs.length,
    week: qs.filter(r => (r.at ?? '') >= weekAgo).length,
    users: new Set(qs.map(r => r.userId)).size,
    instantPct: qs.length ? Math.round((answered / qs.length) * 100) : 0,
    top: group(qs).slice(0, 15),
    missed: group(rows.filter(r => r.where === 'sanad-miss')).slice(0, 15),
    bad: group(rows.filter(r => r.where === 'sanad-bad')).slice(0, 15),
  };
}

export const SANAD_LOG_KINDS = ['ai-perf', 'sanad-miss', 'sanad-voice', 'sanad-q', 'sanad-bad'];
