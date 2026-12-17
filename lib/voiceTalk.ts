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

/** لغة الجملة: لو أغلب حروفها إنجليزية ننطقها بصوت إنجليزي (الصوت العربي يكسّر الإنجليزي) */
export function langOf(t: string): 'ar' | 'en' {
  const ar = (t.match(/[\u0600-\u06FF]/g) || []).length;
  const en = (t.match(/[A-Za-z]/g) || []).length;
  return en > ar ? 'en' : 'ar';
}

function pickVoice(lang: 'ar' | 'en' = 'ar'): SpeechSynthesisVoice | null {
  try {
    const vs = window.speechSynthesis.getVoices();
    if (lang === 'en') {
      // أفضل الأصوات الإنجليزية الطبيعية في الآيفون أول
      return vs.find(v => /^en[-_]US/i.test(v.lang) && /(premium|enhanced|samantha|ava|zoe|evan)/i.test(v.name))
        || vs.find(v => /^en[-_]US/i.test(v.lang)) || vs.find(v => /^en/i.test(v.lang)) || null;
    }
    return vs.find(v => /^ar[-_]SA/i.test(v.lang) && /(premium|enhanced)/i.test(v.name))
      || vs.find(v => /^ar[-_]SA/i.test(v.lang)) || vs.find(v => /^ar/i.test(v.lang)) || null;
  } catch { return null; }
}

/** كلمة انتظار قصيرة بصوت الجوال (فورية، بدون نت) — مثل "لحظة، خلني أشوف" */
export function sayQuick(txt: string): Promise<void> {
  return deviceSay(txt, () => {});
}

/** ينطق جملة بصوت الجوال ويرجع لما يخلص (مع مهلة احتياط لأن الآيفون أحياناً ما يبلّغ) */
function deviceSay(txt: string, onStop: (fn: () => void) => void): Promise<void> {
  return new Promise(resolve => {
    let ended = false;
    const end = () => { if (ended) return; ended = true; resolve(); };
    try {
      const u = new SpeechSynthesisUtterance(txt);
      const lg = langOf(txt);
      // نحدد اللغة بس ونخلي الآيفون يختار صوته: اختيار صوت بعينه (خصوصاً "المحسّن") كان يطلع ساكت في بعض الأجهزة
      u.lang = lg === 'en' ? 'en-US' : 'ar-SA';
      u.rate = lg === 'en' ? 1.0 : 1.05;
      u.onend = end; u.onerror = end;
      onStop(() => { try { window.speechSynthesis.cancel(); } catch {} end(); });
      // الآيفون أحياناً يخلي النطق "موقوف مؤقتاً" بعد استخدام المايك — نرجّعه
      try { window.speechSynthesis.resume(); } catch {}
      window.speechSynthesis.speak(u);
      setTimeout(() => { try { if (window.speechSynthesis.paused) window.speechSynthesis.resume(); } catch {} }, 300);
      setTimeout(end, 4000 + txt.length * 110);
    } catch { end(); }
  });
}

/**
 * يقول الرد قطعة قطعة وهو يوصل: feed(النص لين الحين) ثم finish(النص النهائي) ثم await done().
 * الصوت: جوجل الطبيعي لو مفعّل وضمن الحد الشهري، وإلا صوت الجوال. القطعة الجاية تتجهّز وهو يتكلم.
 */
export function createSpeaker(synth?: (t: string) => Promise<string | null>, play?: (b64: string, onStop: (fn: () => void) => void) => Promise<boolean | void>, waitFirst?: () => Promise<void>) {
  let spokenTo = 0;
  let final = false;
  let stopped = false;
  let useDevice = !synth;
  const queue: { txt: string; audio: Promise<string | null> | null }[] = [];
  let running = false;
  let stopCurrent: (() => void) | null = null;
  let resolveDone: () => void = () => {};
  const donePromise = new Promise<void>(r => { resolveDone = r; });

  const pump = async () => {
    if (running) return;
    running = true;
    // ما يتكلم فوق كلمة الانتظار
    if (waitFirst) { try { await waitFirst(); } catch {} }
    while (queue.length && !stopped) {
      const item = queue.shift()!;
      let b64: string | null = null;
      if (item.audio) b64 = await item.audio;
      if (stopped) break;
      let played = false;
      if (b64 && play) played = (await play(b64, fn => { stopCurrent = fn; })) !== false;
      // ما اشتغل صوت جوجل (الآيفون منعه أو فشل) ⇒ نقولها بصوت الجوال بدل ما يسكت
      if (!played && !stopped) { useDevice = true; await deviceSay(item.txt, fn => { stopCurrent = fn; }); }
      stopCurrent = null;
    }
    running = false;
    if (stopped || (final && !queue.length)) resolveDone();
  };
  const enqueue = (chunk: string) => {
    const txt = speakable(chunk);
    if (!txt || stopped) return;
    queue.push({ txt, audio: !useDevice && synth ? synth(txt) : null });
    pump();
  };
  return {
    feed(full: string) {
      if (stopped) return;
      const rest = full.slice(spokenTo);
      const m = rest.match(/^[\s\S]*[.!؟?\n،:](?=\s|$)/);
      if (m && m[0].trim().length >= 12) { enqueue(m[0]); spokenTo += m[0].length; }
    },
    finish(full: string) {
      if (stopped) return;
      enqueue(full.slice(spokenTo)); spokenTo = full.length;
      final = true;
      if (!running && !queue.length) resolveDone();
    },
    stop() { stopped = true; queue.length = 0; stopCurrent?.(); try { window.speechSynthesis.cancel(); } catch {} resolveDone(); },
    done: () => donePromise,
  };
}

/**
 * يسمع جملة وحدة. ما نعتمد على المتصفح يحدد نهاية الكلام (الآيفون أحياناً يعلّق):
 * - لو سكت 1.2 ثانية بعد ما تكلم ⇒ نوقف ونرسل.
 * - لو ما تكلم أبداً خلال 9 ثواني ⇒ نرجع فاضي (والحلقة تعيد تسمع).
 * - لو المتصفح ما بلّغ بالنهاية خلال ثانية ونص من الإيقاف ⇒ ننهي بأنفسنا.
 */
export function listenOnce(onLive: (t: string) => void, lang: 'ar' | 'en' = 'ar'): { promise: Promise<string>; stop: () => void } {
  const w = window as any;
  const SR = w.SpeechRecognition || w.webkitSpeechRecognition;
  const sr = new SR();
  sr.lang = lang === 'en' ? 'en-US' : 'ar-SA'; sr.interimResults = true; sr.continuous = true; sr.maxAlternatives = 1;
  let text = '';
  let aborted = false;
  let settled = false;
  let silence: any = null, maxT: any = null, endT: any = null, startT: any = null;
  let started = false; const t0 = Date.now();
  let finish: (t: string) => void = () => {};
  const clearAll = () => { clearTimeout(silence); clearTimeout(maxT); clearTimeout(endT); clearTimeout(startT); };
  const requestStop = () => {
    try { sr.stop(); } catch {}
    clearTimeout(endT);
    endT = setTimeout(() => finish(aborted ? '' : text), 1500);
  };
  const promise = new Promise<string>((resolve, reject) => {
    finish = (t: string) => { if (settled) return; settled = true; clearAll(); resolve(t); };
    sr.onresult = (e: any) => {
      let t = '';
      for (let i = 0; i < e.results.length; i++) t += e.results[i][0]?.transcript ?? '';
      text = t.trim(); onLive(text);
      clearTimeout(maxT);
      clearTimeout(silence);
      silence = setTimeout(requestStop, 1200);
    };
    sr.onerror = (e: any) => {
      const code = String(e?.error ?? '');
      if (['not-allowed', 'service-not-allowed', 'audio-capture'].includes(code)) { settled = true; clearAll(); reject(new Error(code)); }
    };
    const dead = () => { if (settled) return; settled = true; clearAll(); try { sr.abort(); } catch {} reject(new Error('mic-dead')); };
    sr.onstart = () => { started = true; }; sr.onaudiostart = () => { started = true; };
    // الآيفون أحياناً "يفتح" المايك بدون ضغطة وهو فعلياً ما يسمع: ينتهي فوراً بدون نص، أو ما يبدأ أصلاً.
    // هذي نعتبرها رفض ⇒ المحادثة توقف على "اضغط الكرة وتكلّم" بدل ما تعلّق على "أسمعك".
    sr.onend = () => { if (!aborted && !text && Date.now() - t0 < 2500) return dead(); finish(aborted ? '' : text); };
    try { sr.start(); } catch (e) { settled = true; reject(e); return; }
    maxT = setTimeout(requestStop, 9000);
  });
  return { promise, stop: () => { aborted = true; try { sr.abort(); } catch {} finish(''); } };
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


/**
 * بديل السماع لما الآيفون يرفض التعرّف على الكلام مرة ثانية: نسجّل الصوت نفسه (MediaRecorder)
 * ونوقف لحالنا لما يسكت المتكلم (قياس مستوى الصوت)، والتسجيل يتحوّل نص بعدين (transcribeAudio).
 */
export function recordOnce(onLevel?: (speaking: boolean) => void): { promise: Promise<Blob | null>; stop: () => void } {
  let stopFn = () => {};
  const promise = new Promise<Blob | null>(async (resolve, reject) => {
    let stream: MediaStream;
    try {
      stream = await Promise.race([navigator.mediaDevices.getUserMedia({ audio: true }), new Promise<never>((_, rj) => setTimeout(() => rj(new Error('mic-timeout')), 5000))]);
    } catch (e) { reject(e); return; }
    const MR = (globalThis as any).MediaRecorder;
    const mime = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/aac'].find(m => MR?.isTypeSupported?.(m)) || '';
    let mr: any;
    try { mr = new MR(stream, mime ? { mimeType: mime } : undefined); } catch (e) { stream.getTracks().forEach(t => t.stop()); reject(e); return; }
    const chunks: Blob[] = [];
    let heard = false, aborted = false, lastLoud = Date.now(); const t0 = Date.now();
    const w = window as any; const AC = w.AudioContext || w.webkitAudioContext;
    let ac: any = null, an: any = null, timer: any = null;
    try { ac = new AC(); const src = ac.createMediaStreamSource(stream); an = ac.createAnalyser(); an.fftSize = 1024; src.connect(an); } catch { /* بدون قياس: نوقف بالمهلة */ }
    const buf = new Float32Array(1024);
    const end = () => { clearInterval(timer); try { if (mr.state !== 'inactive') mr.stop(); } catch {} };
    mr.ondataavailable = (e: any) => { if (e.data?.size) chunks.push(e.data); };
    mr.onstop = () => {
      stream.getTracks().forEach(t => t.stop()); try { ac?.close(); } catch {}
      resolve(aborted || !heard || !chunks.length ? null : new Blob(chunks, { type: mr.mimeType || mime || 'audio/mp4' }));
    };
    stopFn = () => { aborted = true; end(); };
    mr.start(200);
    timer = setInterval(() => {
      const now = Date.now();
      if (an) {
        an.getFloatTimeDomainData(buf);
        let sum = 0; for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
        const loud = Math.sqrt(sum / buf.length) > 0.025;
        if (loud) { heard = true; lastLoud = now; }
        onLevel?.(loud);
        if (heard && now - lastLoud > 1300) return end();
      } else heard = true;
      if (!heard && now - t0 > 7000) return end();
      if (now - t0 > (an ? 12000 : 6000)) end();
    }, 100);
  });
  return { promise, stop: () => stopFn() };
}

// ── مثل ChatGPT: نفتح المايك مرة وحدة أول المحادثة ونخليه مفتوح لين تنتهي ──
// كل سؤال = تسجيل جديد من نفس المايك، ويوقف لحاله لما يسكت المتكلم. ما فيه "تحويل كلام" من المتصفح يعلّق،
// وما فيه طلب إذن كل مرة.
export type OpenMic = { stream: MediaStream; ac: any; an: any };
export function openMic(): Promise<OpenMic> {
  // getUserMedia تنادى فوراً (من الضغطة نفسها) — الآيفون يرفض لو جات بعد انتظار
  const p = navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } as any });
  const w = window as any; const AC = w.AudioContext || w.webkitAudioContext;
  let ac: any = null; try { ac = new AC(); ac.resume?.(); } catch {}
  return Promise.race([p, new Promise<never>((_, rj) => setTimeout(() => rj(new Error('mic-timeout')), 8000))]).then(stream => {
    let an: any = null;
    try { const src = ac.createMediaStreamSource(stream); an = ac.createAnalyser(); an.fftSize = 1024; src.connect(an); } catch {}
    return { stream, ac, an };
  });
}
export function closeMic(m: OpenMic | null) {
  if (!m) return;
  try { m.stream.getTracks().forEach(t => t.stop()); } catch {}
  try { m.ac?.close(); } catch {}
}
/** تسجيل سؤال واحد من المايك المفتوح. null = ما تكلم أحد */
export function recordTurn(m: OpenMic, onLevel?: (loud: boolean) => void): { promise: Promise<Blob | null>; stop: () => void } {
  let stopFn = () => {};
  const promise = new Promise<Blob | null>((resolve, reject) => {
    try { m.ac?.resume?.(); } catch {}
    const MR = (globalThis as any).MediaRecorder;
    const mime = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/aac'].find(x => MR?.isTypeSupported?.(x)) || '';
    let mr: any;
    try { mr = new MR(m.stream, mime ? { mimeType: mime } : undefined); } catch (e) { reject(e); return; }
    const chunks: Blob[] = [];
    let heard = false, aborted = false, lastLoud = Date.now(), timer: any = null; const t0 = Date.now();
    const buf = new Float32Array(1024);
    // مستوى الهدوء نقيسه أول نص ثانية ونعتبر الكلام اللي فوقه بوضوح
    let floor = 0.01, samples = 0, loudMs = 0;
    const end = () => { clearInterval(timer); try { if (mr.state !== 'inactive') mr.stop(); } catch {} };
    mr.ondataavailable = (e: any) => { if (e.data?.size) chunks.push(e.data); };
    mr.onstop = () => resolve(aborted || !heard || !chunks.length ? null : new Blob(chunks, { type: mr.mimeType || mime || 'audio/mp4' }));
    mr.onerror = () => end();
    stopFn = () => { aborted = true; end(); };
    mr.start(200);
    timer = setInterval(() => {
      const now = Date.now();
      if (m.an) {
        m.an.getFloatTimeDomainData(buf);
        let sum = 0; for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
        const rms = Math.sqrt(sum / buf.length);
        if (now - t0 < 500) { floor = (floor * samples + rms) / (samples + 1); samples++; onLevel?.(false); return; }
        const loud = rms > Math.max(0.02, floor * 3);
        // كلام = ثلث ثانية صوت عالي على الأقل (مو طقّة أو نفَس)
        if (loud) { loudMs += 100; lastLoud = now; if (loudMs >= 300) heard = true; }
        onLevel?.(loud);
        if (heard && now - lastLoud > 850) return end();
      } else if (now - t0 > 5000) { heard = true; return end(); }
      if (!heard && now - t0 > 15000) return end();
      if (now - t0 > 30000) end();
    }, 100);
  });
  return { promise, stop: () => stopFn() };
}
