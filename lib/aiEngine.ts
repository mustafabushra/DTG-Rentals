/**
 * محرّك المساعد للكرة العائمة — يجرّب طريقين بالترتيب:
 *
 * 1. **Firebase AI Logic** (Gemini عبر Firebase): المفتاح يبقى عند Firebase ولا يصل
 *    لأي متصفح، فيصلح لكل المستخدمين. يحتاج تفعيل مرة وحدة من لوحة Firebase
 *    (Build ← AI Logic ← Get started ← Gemini Developer API).
 * 2. **مفتاح المساعد المحفوظ** (settings/assistant): القاعدة تقصر قراءته على المدير،
 *    فيشتغل للمدير حتى لو الطريق الأول مو مفعّل.
 *
 * البيانات المرسلة تُبنى من اللي محمّل عند المستخدم أصلاً — والقواعد تعزل كل مالك
 * ببياناته — فالمساعد ما يعرف إلا اللي يحق للسائل يشوفه.
 */
import { aiAllowed, bump } from './usage';
import app from './firebase';
import { askAssistant, loadAssistantConfig, type AssistantConfig, type ChatTurn } from './assistantClient';
import { getActiveOrgId } from './firestoreService';

export type AiResult =
  | { ok: true; answer: string; via: 'firebase' | 'key' }
  | { ok: false; code: 'NOT_ENABLED' | 'ERROR'; message: string };

/** نماذج تُجرَّب بالترتيب في Firebase AI Logic. الأول اسم مستعار لأحدث flash فلا يتعفّن. */
const FIREBASE_MODELS = ['gemini-3.5-flash', 'gemini-flash-lite-latest', 'gemini-3.5-flash-lite'];

/**
 * السرعة: "التفكير" في نماذج flash يأخر أول حرف ثواني. نطفيه (أو نخليه أقل شي)،
 * ولو نموذج رفض الإعداد نرجع بدونه ونتذكّر.
 */
let THINK_OFF_OK = true;
// قياس فعلي (16 ديسمبر): 3.5-flash و 3.5-flash-lite يقبلون MINIMAL (أول حرف ~1 ث بدل ~2.5 ث).
// النماذج "latest" و 3.8 ترفضه بـ400 — فنرسله بس للي نعرف إنه يقبله، ونتذكّر اللي يرفض.
const NO_THINK = new Set<string>();
function thinkingFor(model: string, rest = false): Record<string, unknown> | undefined {
  if (!THINK_OFF_OK || NO_THINK.has(model) || !/3\.5/.test(model)) return undefined;
  return { thinkingLevel: rest ? 'minimal' : 'MINIMAL' };
}
// نماذج تعلّق بدون رد على هذا المفتاح (قياس 16 ديسمبر) — ما نجرّبها أبداً
const HANGING = new Set(['gemini-3.8-flash', 'gemini-flash-latest']);
function isBadRequest(e: unknown): boolean {
  return /400|INVALID_ARGUMENT|thinking/i.test(String((e as any)?.message ?? e));
}

// null = ما جرّبنا بعد، false = غير مفعّل (لا نعيد المحاولة كل سؤال)
let firebaseState: null | false | { model: string } = (() => {
  // لو جرّبنا AI Logic وطلع مو مفعّل، لا نضيّع ثواني نجرّبه كل مرة (نعيد بعد 12 ساعة)
  try { const t = Number(localStorage.getItem('dtg-ai-fb-off-v2') || 0); if (t && Date.now() - t < 12 * 3600_000) return false; } catch {}
  return null;
})();
let keyConfig: AssistantConfig | null | undefined;
/** آخر نموذج نجح بالمفتاح — يُجرَّب أول */
// النموذج اللي ردّ بسرعة آخر مرة — نبدأ فيه المرة الجاية (محفوظ على الجهاز)
let KEY_MODEL: string | undefined = (() => { try { return localStorage.getItem('dtg-ai-key-model') || undefined; } catch { return undefined; } })();
// lite أحياناً يعلّق — ما نحفظه كأول اختيار
const rememberModel = (m: string) => { if (/lite/.test(m)) return; KEY_MODEL = m; try { localStorage.setItem('dtg-ai-key-model', m); } catch {} };
if (KEY_MODEL && (/lite/.test(KEY_MODEL) || /3\.8|flash-latest/.test(KEY_MODEL))) KEY_MODEL = undefined;
/** مجرَّبة ديسمبر 2026: 3.5-flash يرد بسرعة، و3.8 وflash-latest يعلّقون وقت الزحمة */
const KEY_FALLBACKS = ['gemini-flash-lite-latest', 'gemini-3.5-flash-lite'];

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([p, new Promise<null>(r => setTimeout(() => r(null), ms))]);
}

function isNotEnabled(e: unknown): boolean {
  const s = String((e as any)?.code ?? '') + ' ' + String((e as any)?.message ?? e);
  return /api-not-enabled|config-not-found|genai config|not been used|PERMISSION_DENIED|403|disabled|SERVICE_DISABLED|App Check|app-check|401|UNAUTHENTICATED/i.test(s);
}
function isModelMissing(e: unknown): boolean {
  const s = String((e as any)?.message ?? e);
  return /404|not found|is not supported|NOT_FOUND/i.test(s) && !/config/i.test(s);
}

async function viaFirebase(system: string, context: string, question: string, history: ChatTurn[], onDelta?: (full: string) => void): Promise<string> {
  const { getAI, getGenerativeModel, GoogleAIBackend } = await import('firebase/ai');
  const ai = getAI(app, { backend: new GoogleAIBackend() });
  const contents = [
    { role: 'user',  parts: [{ text: `بيانات التطبيق الحالية:\n\n${context}` }] },
    { role: 'model', parts: [{ text: 'تلقّيت البيانات. اسأل.' }] },
    ...history.map(t => ({ role: t.role, parts: [{ text: t.text }] })),
    { role: 'user',  parts: [{ text: question }] },
  ];
  const fbModels = firebaseState && typeof firebaseState === 'object' ? [firebaseState.model] : FIREBASE_MODELS;
  let last: unknown;
  for (const model of fbModels) {
    for (let tryThink = 0; tryThink < 2; tryThink++) {
      try {
        const thinkingConfig = thinkingFor(model);
        const m = getGenerativeModel(ai, {
          model,
          systemInstruction: system,
          generationConfig: { temperature: 0.2, maxOutputTokens: 1536, ...(thinkingConfig ? { thinkingConfig } : {}) } as any,
        });
        let text = '';
        if (onDelta) {
          // بث: أول كلمات توصل خلال ثانية تقريباً بدل انتظار الرد كامل
          const res = await m.generateContentStream({ contents } as any);
          for await (const chunk of res.stream) {
            let piece = '';
            try { piece = chunk.text(); } catch { piece = ''; }
            if (piece) { text += piece; onDelta(text); }
          }
        } else {
          const res = await m.generateContent({ contents } as any);
          text = res.response.text();
        }
        text = text.trim();
        if (!text) throw new Error('EMPTY');
        firebaseState = { model };
        return text;
      } catch (e) {
        last = e;
        if (tryThink === 0 && thinkingFor(model) && isBadRequest(e) && !isNotEnabled(e)) { NO_THINK.add(model); continue; }
        if (!isModelMissing(e)) throw e;
        break;
      }
    }
  }
  throw last;
}

const GEMINI = 'https://generativelanguage.googleapis.com/v1beta/models';

/**
 * يطلب الرد بالبث (SSE): النص يوصل قطعة قطعة ونعرضه وهو يكتب، بدل ما ننتظر الرد كامل.
 * يرجع null لو ما وصل أول حرف خلال firstMs (النموذج مزحوم) عشان نجرّب غيره.
 */
async function streamKey(key: string, model: string, body: string, onDelta: (full: string) => void, firstMs = 7_000):
  Promise<{ ok: true; text: string } | { ok: false; status?: number; timeout?: boolean }> {
  const ctrl = new AbortController();
  let gotFirst = false;
  const t = setTimeout(() => { if (!gotFirst) ctrl.abort(); }, firstMs);
  try {
    const res = await fetch(`${GEMINI}/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key }, body, signal: ctrl.signal,
    });
    if (!res.ok || !res.body) return { ok: false, status: res.status };
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = '', full = '';
    let idle: any = null;
    const bump = () => { clearTimeout(idle); idle = setTimeout(() => ctrl.abort(), 15_000); }; // لو وقف البث 15 ثانية
    bump();
    for (;;) {
      const { value, done } = await reader.read();
      bump();
      if (done) { clearTimeout(idle); break; }
      buf += dec.decode(value, { stream: true });
      let i: number;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
        if (!line.startsWith('data:')) continue;
        try {
          const j = JSON.parse(line.slice(5));
          const parts = j?.candidates?.[0]?.content?.parts ?? [];
          const piece = parts.filter((p: any) => !p.thought).map((p: any) => p.text ?? '').join('');
          if (piece) { full += piece; gotFirst = true; onDelta(full); }
        } catch {}
      }
    }
    clearTimeout(idle);
    return full.trim() ? { ok: true, text: full.trim() } : { ok: false };
  } catch {
    return { ok: false, timeout: !gotFirst };
  } finally { clearTimeout(t); }
}

export async function askAI(args: { system: string; context: string; question: string; history?: ChatTurn[]; onDelta?: (full: string) => void; fast?: boolean }): Promise<AiResult> {
  // الحد الشهري (عشان ما تطلع فاتورة)
  if (!(await aiAllowed())) {
    return { ok: false, code: 'ERROR', message: 'وصلنا الحد الشهري لأسئلة سند. يرجع يشتغل أول الشهر الجاي، أو المدير يرفع الحد من ضبط المساعد.' };
  }
  const t0 = Date.now();
  TRACE = [];
  const res = await askAIInner(args);
  if (res.ok) bump('aiRequests', 1);
  // قياس: لو الرد أخذ أكثر من 6 ثواني نسجّل وين راح الوقت (في سجل الأخطاء) عشان نعرف السبب
  const total = Date.now() - t0;
  if (total > 10000) {
    try {
      const { reportError } = await import('./errorReporter');
      reportError(new Error(`AI_SLOW ${total}ms ok=${res.ok} ` + TRACE.join(' | ')), 'ai-perf');
    } catch {}
  }
  return res;
}

let TRACE: string[] = [];
const tr = (s: string) => { TRACE.push(s); };

async function askAIInner(args: { system: string; context: string; question: string; history?: ChatTurn[]; onDelta?: (full: string) => void; fast?: boolean }): Promise<AiResult> {
  const history = args.history ?? [];

  if (firebaseState !== false && !args.fast) {
    try {
      // مهلة لأول حرف (مو للرد كامل): لو النموذج ما بدأ خلال 5 ثواني ننتقل للطريق الثاني
      let started = false;
      const onDelta = args.onDelta ? (full: string) => { started = true; args.onDelta!(full); } : undefined;
      const tf = Date.now();
      let firstAt = 0;
      let abandoned = false; // بعد ما نتركه ونجرّب غيره، أي كلام يوصل منه متأخر ما يختلط بالرد الجديد
      const onDelta2 = onDelta ? (full: string) => { if (abandoned) return; if (!firstAt) firstAt = Date.now() - tf; onDelta(full); } : undefined;
      const run = viaFirebase(args.system, args.context, args.question, history, onDelta2);
      run.catch(e => tr(`fb-err ${Date.now() - tf}ms ${String((e as any)?.message ?? e).replace(/https:\/\/\S+?\/models\//, '…/models/').slice(0, 300)}`));
      let answer = await withTimeout(run, 5_000);
      tr(`fb ${Date.now() - tf}ms first=${firstAt} ${answer === null ? (started ? 'slow' : 'timeout') : 'ok'} model=${firebaseState && typeof firebaseState === 'object' ? firebaseState.model : '?'} ctx=${args.context.length}`);
      // بدأ يكتب: نعطيه وقت يكمّل، بس مو للأبد (لو علّق البث ننتقل للطريق الثاني)
      if (answer === null && started) answer = await withTimeout(run, 30_000);
      if (answer === null) { abandoned = true; throw new Error('TIMEOUT'); }
      return { ok: true, answer, via: 'firebase' };
    } catch (e) {
      if (isNotEnabled(e) || String((e as any)?.message) === 'TIMEOUT') {
        firebaseState = false;
        try { localStorage.setItem('dtg-ai-fb-off-v2', String(Date.now())); } catch {}
      }
      else console.warn('[ai] firebase', e);
    }
  }

  if (keyConfig === undefined) {
    try { keyConfig = await loadAssistantConfig(getActiveOrgId()); } catch { keyConfig = null; }
  }
  if (keyConfig?.apiKey && keyConfig.enabled !== false) {
    // النموذج المحفوظ ممكن يكون مزحوم (503) — نجرّب بدائل بالترتيب بدل ما نوقف
    // المحادثة الصوتية: النموذج السريع أول (أول كلمة ~0.4 ثانية)
    const models = [...new Set((args.fast ? [...KEY_FALLBACKS, 'gemini-3.5-flash'] : [KEY_MODEL, 'gemini-3.5-flash', ...KEY_FALLBACKS, keyConfig.model]).filter(Boolean) as string[])].filter(m => !HANGING.has(m));
    let lastMsg = 'المساعد مزحوم الحين. جرّب بعد دقيقة.';
    if (args.onDelta) {
      const body = JSON.stringify({
        systemInstruction: { parts: [{ text: args.system }] },
        contents: [
          { role: 'user',  parts: [{ text: `بيانات التطبيق الحالية:\n\n${args.context}` }] },
          { role: 'model', parts: [{ text: 'تلقّيت البيانات. اسأل.' }] },
          ...history.map(t => ({ role: t.role, parts: [{ text: t.text }] })),
          { role: 'user',  parts: [{ text: args.question }] },
        ],
        generationConfig: { temperature: 0.2, maxOutputTokens: 1536 },
      });
      const bodyFor = (model: string) => {
        const tc = thinkingFor(model, true);
        if (!tc) return body;
        const j = JSON.parse(body); j.generationConfig.thinkingConfig = tc; return JSON.stringify(j);
      };
      // سباق: نبدأ بأسرع نموذج، ولو ما بدأ يكتب خلال ثانيتين ونص نشغّل اللي بعده معه،
      // وأول واحد يبدأ يكتب هو اللي نكمل معه. كذا نموذج مزحوم ما يأخرنا 7 ثواني.
      const onDeltaUser = args.onDelta;
      const apiKey = keyConfig.apiKey;
      const raced = await new Promise<{ ok: true; text: string; model: string } | { ok: false; fatal?: boolean }>(resolve => {
        let winner = -1, launched = 0, finished = 0, settled = false;
        const timers: any[] = [];
        const done = (v: any) => { if (settled) return; settled = true; timers.forEach(clearTimeout); resolve(v); };
        const launch = (i: number) => {
          if (settled || i >= models.length || i < launched) return;
          launched = i + 1;
          const model = models[i];
          const tk = Date.now();
          const run = async () => {
            let r = await streamKey(apiKey, model, bodyFor(model), full => { if (winner === -1) winner = i; if (winner === i) onDeltaUser(full); });
            if (!r.ok && r.status === 400 && thinkingFor(model, true) && winner !== i) {
              NO_THINK.add(model);
              r = await streamKey(apiKey, model, body, full => { if (winner === -1) winner = i; if (winner === i) onDeltaUser(full); });
            }
            return r;
          };
          run().then(r => {
            tr(`key ${model} ${Date.now() - tk}ms ${r.ok ? 'ok' : `fail status=${(r as any).status ?? '-'} timeout=${(r as any).timeout ?? '-'}`}${winner === i ? ' WIN' : ''}`);
            finished++;
            if (r.ok && (winner === i || winner === -1)) { winner = i; return done({ ok: true, text: r.text, model }); }
            if (winner === i) return done({ ok: false });            // الفايز انقطع في النص
            if (!r.ok && launched < models.length) launch(launched);  // فشل بسرعة ⇒ اللي بعده فوراً
            else if (finished >= launched && launched >= models.length && winner === -1) done({ ok: false, fatal: [401, 403].includes((r as any).status) });
          });
          // لو هذا ما بدأ يكتب خلال 2.5 ثانية، نشغّل اللي بعده معه
          timers.push(setTimeout(() => { if (winner === -1) launch(i + 1); }, 2500));
        };
        launch(0);
      });
      if (raced.ok) { rememberModel(raced.model); return { ok: true, answer: raced.text, via: 'key' }; }
      if (raced.fatal) return { ok: false, code: 'ERROR', message: 'مفتاح المساعد فيه مشكلة. راجع "ضبط المساعد".' };
      return { ok: false, code: 'ERROR', message: lastMsg };
    }
    for (const model of models) {
      // مهلة 12 ثانية لكل نموذج (كانت 25): لو علّق ننتقل للي بعده بسرعة، وتكفي لرد كامل بدون بث
      const tk = Date.now();
      const res = await withTimeout(
        askAssistant({ config: { ...keyConfig, model }, system: args.system, context: args.context, question: args.question, history }),
        12_000,
      );
      tr(`key ${model} ${Date.now() - tk}ms ${!res ? 'timeout' : res.ok ? 'ok' : `fail ${res.code}`}`);
      if (!res) { lastMsg = 'المساعد تأخر في الرد. جرّب مرة ثانية.'; continue; }
      if (res.ok) { rememberModel(model); return { ok: true, answer: res.answer, via: 'key' }; }
      // خطأ في المفتاح أو الصلاحية: ما ينفع نجرّب نموذج ثاني
      if (/HTTP_(400|401|403)|NO_KEY/.test(res.code)) return { ok: false, code: 'ERROR', message: res.message };
      lastMsg = res.code === 'NETWORK' ? 'المساعد مزحوم الحين. جرّب بعد دقيقة.' : res.message;
    }
    return { ok: false, code: 'ERROR', message: lastMsg };
  }

  if (firebaseState === false) {
    return { ok: false, code: 'NOT_ENABLED', message: 'المساعد مو مفعّل لحسابك للحين.' };
  }
  return { ok: false, code: 'ERROR', message: 'ما قدرت أوصل للمساعد. جرّب بعد شوي.' };
}

const TRANSCRIBE_PROMPT =
  'هذا تسجيل صوتي لسؤال من مستخدم تطبيق إدارة عقارات. اكتب الكلام اللي انقال حرفياً بالعربي وبنفس لهجته، ' +
  'وأسماء الأشخاص والأماكن والأرقام كما انقالت. اكتب النص فقط بدون أي مقدمة أو شرح. ' +
  'لو ما فيه كلام واضح، اكتب علامة - بس.';

/**
 * يحوّل تسجيل صوتي لنص (Gemini يفهم اللهجات). نفس ترتيب askAI: Firebase AI Logic، ثم مفتاح المساعد.
 * يرجع النص، أو '' لو ما فيه كلام، أو يرمي خطأ برسالة جاهزة للمستخدم.
 */
export async function transcribeAudio(base64: string, mimeType: string): Promise<string> {
  const mime = (mimeType || 'audio/webm').split(';')[0];
  const clean = (t: string) => { const x = t.trim().replace(/^["«]|["»]$/g, '').trim(); return x === '-' || x === '—' ? '' : x; };

  if (firebaseState !== false) {
    try {
      const { getAI, getGenerativeModel, GoogleAIBackend } = await import('firebase/ai');
      const ai = getAI(app, { backend: new GoogleAIBackend() });
      const model = firebaseState && typeof firebaseState === 'object' ? firebaseState.model : FIREBASE_MODELS[0];
      const tc = thinkingFor(model);
      const m = getGenerativeModel(ai, { model, generationConfig: { temperature: 0, maxOutputTokens: 512, ...(tc ? { thinkingConfig: tc } : {}) } as any });
      const res = await withTimeout(m.generateContent([{ inlineData: { data: base64, mimeType: mime } }, { text: TRANSCRIBE_PROMPT }] as any), 20_000);
      if (res) return clean(res.response.text());
    } catch (e) {
      if (isNotEnabled(e)) { firebaseState = false; try { localStorage.setItem('dtg-ai-fb-off-v2', String(Date.now())); } catch {} }
    }
  }

  if (keyConfig === undefined) {
    try { keyConfig = await loadAssistantConfig(getActiveOrgId()); } catch { keyConfig = null; }
  }
  if (keyConfig?.apiKey && keyConfig.enabled !== false) {
    // تحويل الصوت لنص: السريع أول
    const models = [...new Set([...KEY_FALLBACKS, 'gemini-3.5-flash'].filter(Boolean) as string[])].filter(m => !HANGING.has(m));
    const body = JSON.stringify({
      contents: [{ role: 'user', parts: [{ inlineData: { mimeType: mime, data: base64 } }, { text: TRANSCRIBE_PROMPT }] }],
      generationConfig: { temperature: 0, maxOutputTokens: 512 },
    });
    for (const model of models) {
      const tc = thinkingFor(model, true);
      const mBody = tc ? (() => { const j = JSON.parse(body); j.generationConfig.thinkingConfig = tc; return JSON.stringify(j); })() : body;
      try {
        const call = (b: string) => withTimeout(fetch(`${GEMINI}/${encodeURIComponent(model)}:generateContent`, {
          method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': String(keyConfig!.apiKey) }, body: b,
        }), 20_000);
        let r = await call(mBody);
        if (r && r.status === 400 && tc) { NO_THINK.add(model); r = await call(body); }
        if (!r) continue;
        if (!r.ok) { if ([400, 401, 403].includes(r.status)) break; continue; }
        const j = await r.json();
        const parts = j?.candidates?.[0]?.content?.parts ?? [];
        return clean(parts.filter((p: any) => !p.thought).map((p: any) => p.text ?? '').join(''));
      } catch { /* نجرّب اللي بعده */ }
    }
    throw new Error('ما قدرت أفهم التسجيل الحين. جرّب مرة ثانية أو اكتب سؤالك.');
  }
  throw new Error(firebaseState === false ? 'المساعد مو مفعّل لحسابك للحين.' : 'ما قدرت أفهم التسجيل الحين. جرّب مرة ثانية.');
}

// ── صوت سند للأجوبة الجديدة: نفس نموذج الصوت اللي انسجّلت منه الجمل (gemini-3.8-flash-tts) وبنفس المفتاح ──
// مجاني ضمن حصة جوجل اليومية. لو خلصت الحصة (429) نوقفه لين بكرة ونرجع للجملة الجاهزة.
const TTS_MODEL = 'gemini-3.8-flash-tts';
const TTS_DAY_KEY = 'dtg-tts-off-day';
export async function geminiSpeak(text: string, voice = 'Orus'): Promise<Blob | null> {
  const today = new Date().toISOString().slice(0, 10);
  try { if (localStorage.getItem(TTS_DAY_KEY) === today) return null; } catch {}
  if (keyConfig === undefined) {
    try { keyConfig = await loadAssistantConfig(getActiveOrgId()); } catch { keyConfig = null; }
  }
  if (!keyConfig?.apiKey || keyConfig.enabled === false) return null;
  const clean = text.replace(/\*\*/g, '').replace(/^[-•]\s*/gm, '').replace(/\n+/g, '، ').slice(0, 400);
  try {
    const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const t = setTimeout(() => ctl?.abort(), 9000);
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${TTS_MODEL}:generateContent`, {
      method: 'POST', signal: ctl?.signal,
      headers: { 'content-type': 'application/json', 'x-goog-api-key': String(keyConfig.apiKey) },
      body: JSON.stringify({
        contents: [{ parts: [{ text: clean }] }], // النص بس — أي تعليمات قبله كان ينطقها
        generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } } },
      }),
    });
    clearTimeout(t);
    if (r.status === 429) { try { localStorage.setItem(TTS_DAY_KEY, today); } catch {} return null; }
    if (!r.ok) return null;
    const j = await r.json();
    const part = j?.candidates?.[0]?.content?.parts?.find((p: any) => p?.inlineData?.data)?.inlineData;
    if (!part?.data) return null;
    const bin = atob(part.data); const u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    const mime = String(part.mimeType || '');
    if (mime.includes('wav') || mime.includes('mpeg')) return new Blob([u8], { type: mime });
    // PCM خام (L16) ⇒ نلفّه WAV
    const rate = Number(/rate=(\d+)/.exec(mime)?.[1] || 24000);
    const h = new DataView(new ArrayBuffer(44)); const w = (o: number, s: string) => { for (let i = 0; i < s.length; i++) h.setUint8(o + i, s.charCodeAt(i)); };
    w(0, 'RIFF'); h.setUint32(4, 36 + u8.length, true); w(8, 'WAVEfmt '); h.setUint32(16, 16, true); h.setUint16(20, 1, true); h.setUint16(22, 1, true);
    h.setUint32(24, rate, true); h.setUint32(28, rate * 2, true); h.setUint16(32, 2, true); h.setUint16(34, 16, true); w(36, 'data'); h.setUint32(40, u8.length, true);
    return new Blob([h.buffer, u8], { type: 'audio/wav' });
  } catch { return null; }
}

/** مفتاح Gemini (لمحادثة سند الصوتية المباشرة) */
export async function getAssistantKey(): Promise<string | null> {
  if (keyConfig === undefined) {
    try { keyConfig = await loadAssistantConfig(getActiveOrgId()); } catch { keyConfig = null; }
  }
  return keyConfig?.apiKey && keyConfig.enabled !== false ? String(keyConfig.apiKey) : null;
}
