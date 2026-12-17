/**
 * محادثة سند الصوتية المباشرة (مثل ChatGPT): صوت داخل ← صوت طالع في اتصال واحد مفتوح (Gemini Live).
 * أول كلمة من الرد توصل خلال أقل من ثانية. Gemini يعرف متى سكتّ لحاله.
 * نرسل صوت المايك 16 كيلو، ونشغّل الرد 24 كيلو أول بأول، ونعرض اللي انقال مكتوب.
 * ما نرسل صوت وهو يتكلم (عشان ما يسمع نفسه من السماعة)؛ ضغطة الكرة تقاطعه.
 */
import type { OpenMic } from './voiceTalk';

export type LiveState = 'connecting' | 'listening' | 'thinking' | 'speaking';
export type LiveHandlers = {
  onState: (s: LiveState) => void;
  onUserText: (t: string) => void;   // اللي قلته (يتجمّع)
  onModelText: (t: string) => void;  // رد سند مكتوب (يتجمّع)
  onTurnDone?: (user: string, model: string) => void;
  onClose: (reason: string) => void;
  onLevel?: (v: number) => void;
  /** أدوات سند (يعرض على الشاشة، يفتح صفحة...). يرجع نتيجة نصية ترجع للنموذج */
  onTool?: (name: string, args: any) => string | Promise<string>;    // مستوى الصوت 0..1 (صوتك وهو يسمع، وصوته وهو يتكلم) — يحرّك الكرة
};
const MODELS = ['gemini-3.8-live', 'gemini-3.1-flash-live-preview', 'gemini-4-live'];

export function startLive(key: string, system: string, mic: OpenMic, voice: string, h: LiveHandlers, greet?: string, tools?: any[]) {
  const ac: AudioContext = mic.ac;
  let ws: WebSocket | null = null;
  let closed = false, ready = false, mi = 0;
  let nextT = 0; const sources = new Set<AudioBufferSourceNode>();
  let userT = '', modelT = '', turnOpen = false, speakingUntil = 0, muted = false, inLvl = 0;
  const outAn = ac.createAnalyser(); outAn.fftSize = 512; outAn.connect(ac.destination);
  const lvBuf = new Float32Array(512);
  const lvlT = setInterval(() => {
    let v = inLvl;
    if (ac.currentTime < speakingUntil) { outAn.getFloatTimeDomainData(lvBuf); let s2 = 0; for (let i = 0; i < lvBuf.length; i++) s2 += lvBuf[i] * lvBuf[i]; v = Math.sqrt(s2 / lvBuf.length) * 4; }
    h.onLevel?.(Math.min(1, v));
  }, 60);
  const td = new TextDecoder();

  // ── الإرسال: نلقط صوت المايك وننزّله لـ16 كيلو PCM ──
  const src = ac.createMediaStreamSource(mic.stream);
  const proc = ac.createScriptProcessor(4096, 1, 1);
  const ratio = ac.sampleRate / 16000;
  proc.onaudioprocess = e => {
    if (!ready || !ws || ws.readyState !== 1) return;
    const inp = e.inputBuffer.getChannelData(0);
    { let s2 = 0; for (let i = 0; i < inp.length; i += 4) s2 += inp[i] * inp[i]; inLvl = muted ? 0 : Math.min(1, Math.sqrt(s2 / (inp.length / 4)) * 6); }
    if (muted || ac.currentTime < speakingUntil + 0.25) return; // سند يتكلم / المايك مكتوم
    const n = Math.floor(inp.length / ratio); const out = new Int16Array(n);
    for (let i = 0; i < n; i++) { const v = inp[Math.floor(i * ratio)]; out[i] = Math.max(-1, Math.min(1, v)) * 0x7fff; }
    const b = new Uint8Array(out.buffer); let s = '';
    for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000) as any);
    try { ws.send(JSON.stringify({ realtimeInput: { audio: { data: btoa(s), mimeType: 'audio/pcm;rate=16000' } } })); } catch {}
  };
  src.connect(proc);
  // ScriptProcessor ما يشتغل إلا إذا موصول بالسماعة — نوصله بصوت صفر
  const mute = ac.createGain(); mute.gain.value = 0; proc.connect(mute); mute.connect(ac.destination);

  // ── التشغيل: نرتّب قطع الرد ورا بعض بدون فراغات ──
  const play = (b64: string, rate: number) => {
    const bin = atob(b64); const n = bin.length >> 1; const f = new Float32Array(n);
    for (let i = 0; i < n; i++) { let v = bin.charCodeAt(2 * i) | (bin.charCodeAt(2 * i + 1) << 8); if (v >= 0x8000) v -= 0x10000; f[i] = v / 0x8000; }
    const buf = ac.createBuffer(1, n, rate); buf.copyToChannel(f, 0);
    const node = ac.createBufferSource(); node.buffer = buf; node.connect(outAn);
    const t = Math.max(ac.currentTime + 0.03, nextT); node.start(t); nextT = t + buf.duration; speakingUntil = nextT;
    sources.add(node); node.onended = () => { sources.delete(node); if (!sources.size && !turnOpen) h.onState('listening'); };
    h.onState('speaking');
  };
  const stopAudio = () => { sources.forEach(s => { try { s.stop(); } catch {} }); sources.clear(); nextT = 0; speakingUntil = 0; };

  const connect = () => {
    const model = MODELS[mi];
    h.onState('connecting');
    ws = new WebSocket(`wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${encodeURIComponent(key)}`);
    ws.binaryType = 'arraybuffer';
    ws.onopen = () => ws!.send(JSON.stringify({ setup: {
      model: `models/${model}`,
      generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } } }, // اللغة مو مقفولة (يرد عربي أو إنجليزي حسب السائل) — حارس اللغة في AiOrb يمنع أي لغة ثانية
      systemInstruction: { parts: [{ text: system }] },
      inputAudioTranscription: {}, outputAudioTranscription: {},
      ...(tools?.length ? { tools: [{ functionDeclarations: tools }] } : {}),
    } }));
    ws.onmessage = ev => {
      let m: any; try { m = JSON.parse(typeof ev.data === 'string' ? ev.data : td.decode(ev.data)); } catch { return; }
      if (m.setupComplete) {
        ready = true; try { ac.resume(); } catch {}
        if (greet) { turnOpen = true; h.onState('thinking'); try { ws!.send(JSON.stringify({ clientContent: { turns: [{ role: 'user', parts: [{ text: greet }] }], turnComplete: true } })); } catch {} }
        else h.onState('listening');
        return;
      }
      if (m.toolCall?.functionCalls?.length) {
        (async () => {
          const functionResponses = [];
          for (const fc of m.toolCall.functionCalls) {
            let result = 'تم';
            try { result = String(await h.onTool?.(fc.name, fc.args ?? {}) ?? 'تم'); } catch (e: any) { result = 'ما قدرت: ' + String(e?.message || e).slice(0, 80); }
            functionResponses.push({ id: fc.id, name: fc.name, response: { result } });
          }
          try { ws?.send(JSON.stringify({ toolResponse: { functionResponses } })); } catch {}
        })();
        return;
      }
      const sc = m.serverContent; if (!sc) { if (m.goAway) h.onClose('goaway'); return; }
      if (sc.inputTranscription?.text) {
        if (!turnOpen) { turnOpen = true; userT = ''; modelT = ''; h.onState('thinking'); }
        userT += sc.inputTranscription.text; h.onUserText(userT);
      }
      if (sc.outputTranscription?.text) { turnOpen = true; modelT += sc.outputTranscription.text; h.onModelText(modelT); }
      for (const p of sc.modelTurn?.parts ?? []) {
        if (p.inlineData?.data) { turnOpen = true; play(p.inlineData.data, Number(/rate=(\d+)/.exec(p.inlineData.mimeType || '')?.[1] || 24000)); }
      }
      if (sc.interrupted) stopAudio();
      if (sc.turnComplete) { turnOpen = false; h.onTurnDone?.(userT, modelT); if (!sources.size) h.onState('listening'); }
    };
    ws.onclose = ev => {
      if (closed) return;
      // النموذج مو متاح/الإعداد رفض قبل ما نبدأ ⇒ نجرّب اللي بعده
      if (!ready && mi < MODELS.length - 1) { mi++; connect(); return; }
      closed = true; cleanup(); h.onClose(`closed ${ev.code} ${String(ev.reason || '').slice(0, 60)}`);
    };
  };
  const cleanup = () => { clearInterval(lvlT); stopAudio(); try { proc.disconnect(); src.disconnect(); mute.disconnect(); outAn.disconnect(); } catch {} };
  connect();
  return {
    stop() { closed = true; cleanup(); try { ws?.close(); } catch {} },
    /** ضغطة الكرة وهو يتكلم: يسكت ويسمعك */
    interrupt() { stopAudio(); turnOpen = false; h.onState('listening'); },
    /** كتم المايك: ما ينرسل أي صوت، والمايك نفسه يتقفل، ونقول للسيرفر إن الكلام انتهى عشان ما يجاوب على نص جملة */
    setMuted(b: boolean) {
      muted = b;
      try { mic.stream.getAudioTracks().forEach((t: MediaStreamTrack) => { t.enabled = !b; }); } catch {}
      if (b) { try { if (ready && ws?.readyState === 1) ws.send(JSON.stringify({ realtimeInput: { audioStreamEnd: true } })); } catch {} }
    },
    /** نص يوصل للنموذج كأنه رسالة (مثلاً تصحيح لغة) */
    sendText(t: string) { try { turnOpen = true; ws?.send(JSON.stringify({ clientContent: { turns: [{ role: 'user', parts: [{ text: t }] }], turnComplete: true } })); } catch {} },
    get open() { return ready && !closed; },
  };
}
