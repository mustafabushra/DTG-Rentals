/**
 * ذاكرة سند السريعة (على جهاز المستخدم):
 * 1. **إجابات جاهزة:** السؤال الأول في المحادثة + نفس البيانات ⇒ نفس الجواب فوراً (بدون انتظار).
 *    المفتاح فيه بصمة البيانات، فلو تغيّر أي شي (دفعة، عقد) الجواب القديم ما ينستخدم.
 * 2. **الأكثر طلباً:** نعدّ أسئلة كل مستخدم، ونطلع أكثرها كاقتراحات، ونجهّز أجوبتها مسبقاً بالخلفية.
 */
const MAX_ANSWERS = 40;
const TTL_MS = 12 * 3600_000;

export function normQ(q: string): string {
  return q
    .replace(/[؟?!.،,]/g, ' ')
    .replace(/[إأآ]/g, 'ا').replace(/ة\b/g, 'ه').replace(/ى\b/g, 'ي')
    .replace(/\s+/g, ' ').trim().toLowerCase();
}

export function hashStr(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36) + ':' + s.length.toString(36);
}

type Store = Record<string, { a: string; at: number }>;
const ansKey = (uid: string) => `dtg-ai-answers-${uid}`;
const freqKey = (uid: string) => `dtg-ai-freq-${uid}`;

function read<T>(k: string, def: T): T {
  try { const v = JSON.parse(localStorage.getItem(k) || 'null'); return v ?? def; } catch { return def; }
}
function write(k: string, v: unknown) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ممتلئ */ } }

export function cachedAnswer(uid: string, question: string, ctxHash: string, now = Date.now()): string | null {
  if (!uid) return null;
  const e = read<Store>(ansKey(uid), {})[`${ctxHash}|${normQ(question)}`];
  return e && now - e.at < TTL_MS ? e.a : null;
}

export function storeAnswer(uid: string, question: string, ctxHash: string, answer: string, now = Date.now()) {
  if (!uid || !answer) return;
  const st = read<Store>(ansKey(uid), {});
  st[`${ctxHash}|${normQ(question)}`] = { a: answer.slice(0, 6000), at: now };
  // نخلي الأحدث بس، ونشيل المنتهي
  const keep = Object.entries(st).filter(([, v]) => now - v.at < TTL_MS).sort((a, b) => b[1].at - a[1].at).slice(0, MAX_ANSWERS);
  write(ansKey(uid), Object.fromEntries(keep));
}

/** يسجّل السؤال (بنصّه الأصلي) ويزيد عدّاده */
export function recordQuestion(uid: string, question: string) {
  if (!uid) return;
  const n = normQ(question);
  if (n.length < 4) return;
  const f = read<Record<string, { q: string; c: number }>>(freqKey(uid), {});
  f[n] = { q: f[n]?.q ?? question.trim().slice(0, 120), c: (f[n]?.c ?? 0) + 1 };
  const keep = Object.entries(f).sort((a, b) => b[1].c - a[1].c).slice(0, 50);
  write(freqKey(uid), Object.fromEntries(keep));
}

/** اقتراحات: أكثر أسئلة المستخدم (اللي سأله مرتين أو أكثر)، ثم الافتراضية — 4 بدون تكرار */
export function topQuestions(uid: string, defaults: string[], max = 4): string[] {
  const f = uid ? read<Record<string, { q: string; c: number }>>(freqKey(uid), {}) : {};
  const mine = Object.values(f).filter(x => x.c >= 2).sort((a, b) => b.c - a.c).map(x => x.q);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const q of [...mine, ...defaults]) {
    const n = normQ(q);
    if (seen.has(n)) continue;
    seen.add(n); out.push(q);
    if (out.length >= max) break;
  }
  return out;
}
