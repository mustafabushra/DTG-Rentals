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
export function playClip(k: SanadClip): Promise<boolean> {
  return new Promise(resolve => {
    const a = player(); if (!a) return resolve(false);
    stopClip();
    let done = false;
    const fin = (ok: boolean) => { if (done) return; done = true; a.onended = null; a.onerror = null; if (stopCurrent === stop) stopCurrent = null; resolve(ok); };
    const stop = () => { try { a.pause(); } catch {} fin(true); };
    stopCurrent = stop;
    try {
      a.muted = false; a.onended = () => fin(true); a.onerror = () => fin(false);
      a.src = url(k);
      const p = a.play();
      if (p && typeof p.catch === 'function') p.catch(() => fin(false));
      setTimeout(() => fin(true), 8000);
    } catch { fin(false); }
  });
}

export function stopClip() { try { stopCurrent?.(); } catch {} }

/** يحمّل الجمل في الخلفية عشان تشتغل فوراً وبدون نت بعدين */
export function preloadClips() {
  if (typeof fetch === 'undefined') return;
  (['greeting', 'let_me_see', 'one_second', 'show_answer', 'show_overdue', 'show_cheques', 'show_collection_month', 'show_today', 'not_understood'] as SanadClip[])
    .forEach(k => { fetch(url(k)).catch(() => {}); });
}
