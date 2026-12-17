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
};
const MODELS = ['gemini-3.8-live', 'gemini-3.1-flash-live-preview', 'gemini-4-live'];

export function startLive(key: string, system: string, mic: OpenMic, voice: string, h: LiveHandlers, greet?: string) {
  const ac: AudioContext = mic.ac;
  let ws: WebSocket | null = null;
  let closed = false, ready = false, mi = 0;
  let nextT = 0; const sources = new Set<AudioBufferSourceNode>();
  let userT = '', modelT = '', turnOpen = false, speakingUntil = 0;
  const td = new TextDecoder();

  // ── الإرسال: نلقط صوت المايك وننزّله لـ16 كيلو PCM ──
  const src = ac.createMediaStreamSource(mic.stream);
  const proc = ac.createScriptProcessor(4096, 1, 1);
  const ratio = ac.sampleRate / 16000;
  proc.onaudioprocess = e => {
    if (!ready || !ws || ws.readyState !== 1) return;
    if (ac.currentTime < speakingUntil + 0.25) return; // سند يتكلم
    const inp = e.inputBuffer.getChannelData(0);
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
    const node = ac.createBufferSource(); node.buffer = buf; node.connect(ac.destination);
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
      generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } } },
      systemInstruction: { parts: [{ text: system }] },
      inputAudioTranscription: {}, outputAudioTranscription: {},
    } }));
    ws.onmessage = ev => {
      let m: any; try { m = JSON.parse(typeof ev.data === 'string' ? ev.data : td.decode(ev.data)); } catch { return; }
      if (m.setupComplete) {
        ready = true; try { ac.resume(); } catch {}
        if (greet) { turnOpen = true; h.onState('thinking'); try { ws!.send(JSON.stringify({ clientContent: { turns: [{ role: 'user', parts: [{ text: greet }] }], turnComplete: true } })); } catch {} }
        else h.onState('listening');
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
  const cleanup = () => { stopAudio(); try { proc.disconnect(); src.disconnect(); mute.disconnect(); } catch {} };
  connect();
  return {
    stop() { closed = true; cleanup(); try { ws?.close(); } catch {} },
    /** ضغطة الكرة وهو يتكلم: يسكت ويسمعك */
    interrupt() { stopAudio(); turnOpen = false; h.onState('listening'); },
    get open() { return ready && !closed; },
  };
}
