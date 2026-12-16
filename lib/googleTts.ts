/**
 * صوت جوجل الطبيعي (Cloud Text-to-Speech) — اختياري: يشتغل بس لو المدير حط المفتاح،
 * وضمن الحد الشهري (lib/usage). غير كذا نرجع لصوت الجوال.
 * الآيفون ما يشغّل صوت إلا بعد ضغطة: unlockAudio() تنادى من ضغطة زر المحادثة الصوتية.
 */
import { ttsAllowed, bump, ttsKeyCached } from './usage';

let audioEl: HTMLAudioElement | null = null;
const SILENT = 'data:audio/mp3;base64,SUQzBAAAAAAAI1RTU0UAAAAPAAADTGF2ZjU4Ljc2LjEwMAAAAAAAAAAAAAAA//tQxAADB8AhSmxhIIEVCSiJrDCQBTcu3UrAIwUdkRgQbFAZC1CQEwTJ9mjRvBA4UOLD8nKVOWfh+UlK3z/177OXrfOdKl7pyn3Xf//WreyTRUoAWgBgkOAGbZHBgG1OF6zM82DWbZaUmMBptgQhGjsyYqc9ae9XFz280948NMBWInljyzsNRFLPWdnZGWrddDsjK1unuSrVN9jJsK8KuQtQCtMBjCEtImISdNKJOopIpBFpNSMbIHCSRpRR5iakjTiyzLhchUUBwCgyKiweBv/7UsQbg8isVNoMPMjAAAA0gAAABEVFGmgqK////9bP/6XCykxBTUUzLjEwMKqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq';

export function unlockAudio() {
  // بدون مفتاح صوت جوجل ما نحتاج نفتح مشغّل الصوت — وتشغيله كان يطلّع صوت "طق" مع كل ضغطة
  if (!ttsKeyCached()) return;
  try {
    if (!audioEl) audioEl = new Audio();
    audioEl.src = SILENT;
    audioEl.play().catch(() => {});
  } catch { /* ما فيه صوت */ }
}

/** يجهّز صوت جملة (mp3 base64) — يرجع null لو ما فيه مفتاح أو تعدّينا الحد أو فشل */
export async function synthesize(text: string): Promise<string | null> {
  const chars = text.length;
  const allow = await ttsAllowed(chars);
  if (!allow.ok || !allow.key) return null;
  try {
    const r = await fetch(`https://texttospeech.googleapis.com/v1/text:synthesize?key=${encodeURIComponent(allow.key)}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        input: { text },
        // الإنجليزي بصوت إنجليزي طبيعي، والعربي بالصوت العربي
        voice: /[A-Za-z]/.test(text) && (text.match(/[A-Za-z]/g) || []).length > (text.match(/[\u0600-\u06FF]/g) || []).length
          ? { languageCode: 'en-US', name: 'en-US-Neural2-F' }
          : { languageCode: 'ar-XA', name: allow.voice || 'ar-XA-Wavenet-B' },
        audioConfig: { audioEncoding: 'MP3', speakingRate: 1.0 },
      }),
    });
    if (!r.ok) return null;
    const j = await r.json();
    if (!j?.audioContent) return null;
    bump('ttsChars', chars);
    return j.audioContent as string;
  } catch { return null; }
}

/** يشغّل صوت (base64 mp3) ويرجع لما يخلص أو ينقطع */
export function playAudio(b64: string, onStop: (fn: () => void) => void): Promise<boolean> {
  // يرجع false لو ما قدر يشغّل الصوت — عشان نرجع لصوت الجوال بدل السكوت
  return new Promise(resolve => {
    try {
      if (!audioEl) audioEl = new Audio();
      const a = audioEl;
      let done = false;
      const fin = (ok: boolean) => { if (done) return; done = true; a.onended = null; a.onerror = null; resolve(ok); };
      a.onended = () => fin(true); a.onerror = () => fin(false);
      onStop(() => { try { a.pause(); } catch {} fin(true); });
      a.src = `data:audio/mp3;base64,${b64}`;
      a.play().catch(() => fin(false));
      setTimeout(() => fin(true), 60_000);
    } catch { resolve(false); }
  });
}
