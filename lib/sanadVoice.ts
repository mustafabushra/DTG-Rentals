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
export function playClip(k: SanadClip): Promise<boolean> { return playSrc(url(k), 8000); }

function playSrc(src: string, maxMs: number): Promise<boolean> {
  return new Promise(resolve => {
    const a = player(); if (!a) return resolve(false);
    stopClip();
    let done = false;
    const fin = (ok: boolean) => { if (done) return; done = true; a.onended = null; a.onerror = null; if (stopCurrent === stop) stopCurrent = null; resolve(ok); };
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

// ── تركيب جملة من قطع (الأرقام تنقال فعلاً): نفك القطع، نقص السكوت من أطرافها، ونلصقها في ملف واحد ──
const RATE = 44100;
const pcmCache = new Map<string, Float32Array>();
let decoder: any = null;

async function pcmOf(token: string): Promise<Float32Array> {
  const hit = pcmCache.get(token); if (hit) return hit;
  const r = await fetch(`/sanad/${token}.mp3`);
  if (!r.ok) throw new Error('clip ' + token);
  const buf = await r.arrayBuffer();
  const w = window as any;
  if (!decoder) { const C = w.OfflineAudioContext || w.webkitOfflineAudioContext; decoder = new C(1, RATE, RATE); }
  const audio: AudioBuffer = await new Promise((res, rej) => {
    const p = decoder.decodeAudioData(buf, res, rej);
    if (p && typeof p.then === 'function') p.then(res, rej);
  });
  const d = audio.getChannelData(0);
  // نقص السكوت من البداية والنهاية (نخلي 12 ملّي ثانية عشان ما ينقطع الحرف)
  const TH = 0.012, PAD = Math.round(RATE * 0.012);
  let a = 0, b = d.length - 1;
  while (a < b && Math.abs(d[a]) < TH) a++;
  while (b > a && Math.abs(d[b]) < TH) b--;
  const out = d.slice(Math.max(0, a - PAD), Math.min(d.length, b + PAD));
  pcmCache.set(token, out);
  return out;
}

/** يبني ملف صوت واحد (WAV) من قطع ورا بعض */
export async function buildSequence(tokens: string[]): Promise<Blob> {
  const parts = await Promise.all(tokens.map(pcmOf));
  // سكتة قصيرة بين الكلمات، وأطول قبل الجملة الختامية
  const gaps = tokens.map((t, i) => (i === 0 ? 0 : Math.round(RATE * (!t.includes('/') ? 0.28 : t === 'words/and' || tokens[i - 1] === 'words/and' ? 0.02 : 0.06))));
  const total = parts.reduce((n, p, i) => n + p.length + gaps[i], 0);
  const wav = new DataView(new ArrayBuffer(44 + total * 2));
  const str = (o: number, t: string) => { for (let i = 0; i < t.length; i++) wav.setUint8(o + i, t.charCodeAt(i)); };
  str(0, 'RIFF'); wav.setUint32(4, 36 + total * 2, true); str(8, 'WAVEfmt '); wav.setUint32(16, 16, true);
  wav.setUint16(20, 1, true); wav.setUint16(22, 1, true); wav.setUint32(24, RATE, true); wav.setUint32(28, RATE * 2, true);
  wav.setUint16(32, 2, true); wav.setUint16(34, 16, true); str(36, 'data'); wav.setUint32(40, total * 2, true);
  let o = 44;
  parts.forEach((p, i) => {
    o += gaps[i] * 2;
    for (let k = 0; k < p.length; k++, o += 2) wav.setInt16(o, Math.max(-1, Math.min(1, p[k])) * 32767, true);
  });
  return new Blob([wav.buffer], { type: 'audio/wav' });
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

export function stopClip() { try { stopCurrent?.(); } catch {} }

/** يحمّل الجمل في الخلفية عشان تشتغل فوراً وبدون نت بعدين */
export function preloadClips() {
  if (typeof fetch === 'undefined') return;
  (['greeting', 'let_me_see', 'one_second', 'show_answer', 'show_overdue', 'show_cheques', 'show_collection_month', 'show_today', 'not_understood'] as SanadClip[])
    .forEach(k => { fetch(url(k)).catch(() => {}); });
  // قطع الأرقام والكلمات: نفكها من الحين عشان أول جواب بأرقام يطلع بدون تأخير
  ['parts/you_have', 'parts/total_of', 'words/and', 'words/riyal', 'words/dirham', 'numbers/1000', 'numbers/thousands', 'details_below',
    ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 200, 300, 400, 500, 600, 700, 800, 900].map(n => `numbers/${n}`)]
    .forEach((t, i) => setTimeout(() => { pcmOf(t).catch(() => {}); }, 300 + i * 40));
}
