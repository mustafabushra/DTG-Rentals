/**
 * صوت سند المسجّل: جمل جاهزة (public/sanad/*.mp3) بصوت واحد احترافي — بدون نت ولا مفتاح ولا صوت الجوال.
 * سند يقول الخلاصة بالصوت، والأرقام والأسماء تطلع مكتوبة على الشاشة.
 * الآيفون ما يشغّل صوت إلا بعد ضغطة: unlockClips() أو playClip() لازم تنادى أول مرة من الضغطة نفسها،
 * وبعدها نفس المشغّل يقدر يشغّل أي جملة.
 */
export type SanadClip =
  | 'greeting' | 'salam_reply' | 'welcome' | 'fine' | 'goodbye'
  | 'let_me_see' | 'one_second' | 'not_understood' | 'name_not_found' | 'details_below' | 'show_answer'
  | 'no_overdue' | 'no_cheques_week' | 'no_contracts_ending' | 'all_rented'
  | 'show_overdue' | 'show_cheques' | 'show_collection_month' | 'show_collection_last_month' | 'show_collection_year'
  | 'show_payments_due' | 'show_contracts_ending' | 'show_vacant' | 'show_tenant' | 'show_today' | 'show_counts';

const url = (k: SanadClip) => `/sanad/${k}.mp3`;
let el: HTMLAudioElement | null = null;
let stopCurrent: (() => void) | null = null;

function player(): HTMLAudioElement | null {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
  if (!el) { el = new Audio(); el.preload = 'auto'; }
  return el;
}

/** تنادى من ضغطة (زر المايك): تفتح المشغّل بدون أي صوت عشان الرد ينسمع بعدين */
export function unlockClips() {
  const a = player(); if (!a) return;
  try {
    stopClip();
    a.muted = true; a.src = url('one_second');
    const p = a.play();
    const reset = () => { try { a.pause(); a.currentTime = 0; } catch {} a.muted = false; };
    if (p && typeof p.then === 'function') p.then(reset).catch(() => { a.muted = false; }); else reset();
  } catch { /* ما فيه صوت */ }
}

/** يشغّل جملة ويرجع لما تخلص. false = ما انشغّلت (الجوال رفض أو الملف ما انحمّل) */
// صيغ بديلة لنفس الجملة (التسجيل الثاني) — عشان سند ما يعيد نفس الكلمة كل مرة
const VARIANTS: Partial<Record<string, string[]>> = {
  greeting: ['greeting', 'greeting', 'x/greet_2', 'x/greet_3', 'x/greet_4'],
  salam_reply: ['salam_reply', 'x/salam_2'],
  welcome: ['welcome', 'x/welcome_2', 'x/welcome_3', 'x/welcome_4'],
  fine: ['fine', 'x/fine_2'],
  let_me_see: ['let_me_see', 'x/wait_2', 'x/wait_3'],
  one_second: ['one_second', 'x/wait_4'],
  not_understood: ['not_understood', 'x/notund_2', 'x/notund_3', 'x/notund_4'],
  show_answer: ['show_answer', 'x/screen_2', 'x/screen_3'],
  details_below: ['details_below', 'x/below_2', 'x/below_3', 'x/below_4'],
};
const pick = (k: string) => { const v = VARIANTS[k]; return v ? v[Math.floor(Math.random() * v.length)] : k; };
export function playClip(k: SanadClip | string): Promise<boolean> { return playSrc(`/sanad/${pick(k)}.mp3`, 8000); }

function playSrc(src: string, maxMs: number): Promise<boolean> {
  return new Promise(resolve => {
    const a = player(); if (!a) return resolve(false);
    stopClip();
    let done = false;
    // بعد التشغيل نفرّغ المشغّل: الآيفون يخلي جلسة الصوت على "تشغيل" والمايك ما يلقط شي لين يتفرّغ
    const fin = (ok: boolean) => { if (done) return; done = true; a.onended = null; a.onerror = null; if (stopCurrent === stop) stopCurrent = null; try { a.pause(); a.removeAttribute('src'); a.load(); } catch {} resolve(ok); };
    const stop = () => { try { a.pause(); } catch {} fin(true); };
    stopCurrent = stop;
    try {
      a.muted = false; a.onended = () => fin(true); a.onerror = () => fin(false);
      a.src = src;
      const p = a.play();
      if (p && typeof p.catch === 'function') p.catch(() => fin(false));
      setTimeout(() => fin(true), maxMs);
    } catch { fin(false); }
  });
}

// ── تركيب جملة من قطع (الأرقام تنقال فعلاً) ──
// القطع في public/sanad/{parts,words,numbers,seq} مقصوص سكوتها وبنفس الصيغة بالضبط (MP3 ثابت 24k)،
// فنلصق ملفاتها ورا بعض كما هي ونشغّلها ملف واحد. بدون Web Audio: الآيفون يتلخبط صوته معه وقت المايك.
const bytesCache = new Map<string, ArrayBuffer>();
async function bytesOf(path: string): Promise<ArrayBuffer> {
  const hit = bytesCache.get(path); if (hit) return hit;
  const r = await fetch(`/sanad/${path}.mp3`);
  if (!r.ok) throw new Error('clip ' + path);
  const buf = await r.arrayBuffer();
  bytesCache.set(path, buf);
  return buf;
}

/** يبني ملف صوت واحد من قطع ورا بعض */
export async function buildSequence(tokens: string[]): Promise<Blob> {
  // الجملة الختامية (بدون "/") تجي من seq/ وقبلها سكتة قصيرة
  // جمل ختامية (التفاصيل تحت...) قبلها سكتة قصيرة؛ والقديمة منها مخزّنة في seq/
  const tail = (t: string) => !t.includes('/') || /^x\/(below|cut|q)_/.test(t);
  const paths = tokens.map(t => (t === 'details_below' ? pick(t) : t)).flatMap((t, i) => {
    const p = t.includes('/') ? t : `seq/${t}`;
    return i && tail(t) ? ['seq/gap', p] : [p];
  });
  const parts = await Promise.all(paths.map(bytesOf));
  return new Blob(parts, { type: 'audio/mpeg' });
}

/** ينطق جملة مركّبة. false = ما قدرنا (نرجع للجملة الجاهزة) */
export async function playSequence(tokens: string[]): Promise<boolean> {
  if (tokens.length === 1 && !tokens[0].includes('/')) return playClip(tokens[0] as SanadClip);
  let src: string;
  try {
    // مهلة: لو الجوال علّق في فك الصوت ما نخلي سند ساكت — نرجع للجملة الجاهزة
    const blob = await Promise.race([buildSequence(tokens), new Promise<null>(r => setTimeout(() => r(null), 2500))]);
    if (!blob) return false;
    src = URL.createObjectURL(blob);
  } catch { return false; }
  const ok = await playSrc(src, 30000);
  try { URL.revokeObjectURL(src); } catch {}
  return ok;
}

/** يشغّل صوت جاهز (Blob) بنفس المشغّل */
export async function playBlob(b: Blob): Promise<boolean> {
  const src = URL.createObjectURL(b);
  const ok = await playSrc(src, 60000);
  try { URL.revokeObjectURL(src); } catch {}
  return ok;
}

export function stopClip() { try { stopCurrent?.(); } catch {} }

/** يحمّل الجمل في الخلفية عشان تشتغل فوراً وبدون نت بعدين */
export function preloadClips() {
  if (typeof fetch === 'undefined') return;
  (['greeting', 'let_me_see', 'one_second', 'show_answer', 'show_overdue', 'show_cheques', 'show_collection_month', 'show_today', 'not_understood'] as SanadClip[])
    .forEach(k => { fetch(url(k)).catch(() => {}); });
  // قطع الأرقام والكلمات: نحمّلها من الحين عشان أول جواب بأرقام يطلع بدون تأخير
  ['parts/you_have', 'parts/total_of', 'words/and', 'words/riyal', 'words/dirham', 'numbers/1000', 'numbers/thousands', 'seq/details_below', 'seq/gap',
    ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 200, 300, 400, 500, 600, 700, 800, 900].map(n => `numbers/${n}`)]
    .forEach((t, i) => setTimeout(() => { bytesOf(t).catch(() => {}); }, 1500 + i * 60));

}
