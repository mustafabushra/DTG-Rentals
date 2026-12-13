/**
 * محادثة صوتية مع سند (الطريقة المجانية): الجوال يسمع (SpeechRecognition) والجوال يتكلم (speechSynthesis).
 * الرد ينقال جملة جملة وهو يوصل، فما ينتظر الرد كامل عشان يبدأ يتكلم.
 */

export function voiceSupported(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as any;
  return !!(w.SpeechRecognition || w.webkitSpeechRecognition) && 'speechSynthesis' in w;
}

/** نص مناسب للنطق: بدون نجوم ولا رموز قوائم ولا روابط */
export function speakable(t: string): string {
  return t
    .replace(/\*\*/g, '')
    .replace(/^[\s]*[-•·*]\s+/gm, '')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[#_`>|]/g, ' ')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function pickVoice(): SpeechSynthesisVoice | null {
  try {
    const vs = window.speechSynthesis.getVoices();
    return vs.find(v => /^ar[-_]SA/i.test(v.lang)) || vs.find(v => /^ar/i.test(v.lang)) || null;
  } catch { return null; }
}

/** يقول النص قطعة قطعة وهو يوصل. feed(النص_الكامل_لين_الحين) ثم finish(النص_النهائي) ثم await done() */
export function createSpeaker() {
  let spokenTo = 0;
  let pending = 0;
  let final = false;
  let stopped = false;
  let resolveDone: () => void = () => {};
  const donePromise = new Promise<void>(r => { resolveDone = r; });
  const check = () => { if ((final && pending === 0) || stopped) resolveDone(); };
  const say = (chunk: string) => {
    const txt = speakable(chunk);
    if (!txt || stopped) return;
    const u = new SpeechSynthesisUtterance(txt);
    u.lang = 'ar-SA';
    const v = pickVoice(); if (v) u.voice = v;
    u.rate = 1.05;
    pending++;
    const end = () => { pending = Math.max(0, pending - 1); check(); };
    u.onend = end; u.onerror = end;
    window.speechSynthesis.speak(u);
  };
  return {
    feed(full: string) {
      if (stopped) return;
      // نقول لين آخر نهاية جملة وصلت
      const rest = full.slice(spokenTo);
      const m = rest.match(/^[\s\S]*[.!؟?\n،:](?=\s|$)/);
      if (m && m[0].trim().length >= 12) { say(m[0]); spokenTo += m[0].length; }
    },
    finish(full: string) {
      if (stopped) return;
      say(full.slice(spokenTo)); spokenTo = full.length;
      final = true; check();
    },
    stop() { stopped = true; try { window.speechSynthesis.cancel(); } catch {} resolveDone(); },
    done: () => donePromise,
  };
}

/** يسمع جملة وحدة (يوقف لحاله لما تسكت). يرجع النص، و onLive يعطيك الكلام وهو ينقال */
export function listenOnce(onLive: (t: string) => void): { promise: Promise<string>; stop: () => void } {
  const w = window as any;
  const SR = w.SpeechRecognition || w.webkitSpeechRecognition;
  const sr = new SR();
  sr.lang = 'ar-SA'; sr.interimResults = true; sr.continuous = false; sr.maxAlternatives = 1;
  let text = '';
  let aborted = false;
  const promise = new Promise<string>((resolve, reject) => {
    sr.onresult = (e: any) => {
      let t = '';
      for (let i = 0; i < e.results.length; i++) t += e.results[i][0]?.transcript ?? '';
      text = t.trim(); onLive(text);
    };
    sr.onerror = (e: any) => {
      const code = String(e?.error ?? '');
      if (['not-allowed', 'service-not-allowed', 'audio-capture'].includes(code)) reject(new Error(code));
    };
    sr.onend = () => resolve(aborted ? '' : text);
    try { sr.start(); } catch (e) { reject(e); }
  });
  return { promise, stop: () => { aborted = true; try { sr.abort(); } catch {} } };
}

/** iOS يحتاج أول نطق يكون من ضغطة المستخدم — نفتح الصوت بجملة قصيرة */
export function unlockSpeech(greeting: string) {
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(greeting);
    u.lang = 'ar-SA';
    const v = pickVoice(); if (v) u.voice = v;
    u.rate = 1.05;
    window.speechSynthesis.speak(u);
    return new Promise<void>(r => { u.onend = () => r(); u.onerror = () => r(); setTimeout(r, 4000); });
  } catch { return Promise.resolve(); }
}
