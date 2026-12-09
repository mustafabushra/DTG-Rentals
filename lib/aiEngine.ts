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
import app from './firebase';
import { askAssistant, loadAssistantConfig, type AssistantConfig, type ChatTurn } from './assistantClient';
import { getActiveOrgId } from './firestoreService';

export type AiResult =
  | { ok: true; answer: string; via: 'firebase' | 'key' }
  | { ok: false; code: 'NOT_ENABLED' | 'ERROR'; message: string };

/** نماذج تُجرَّب بالترتيب في Firebase AI Logic. الأول اسم مستعار لأحدث flash فلا يتعفّن. */
const FIREBASE_MODELS = ['gemini-flash-latest', 'gemini-2.5-flash'];

// null = ما جرّبنا بعد، false = غير مفعّل (لا نعيد المحاولة كل سؤال)
let firebaseState: null | false | { model: string } = null;
let keyConfig: AssistantConfig | null | undefined;
/** آخر نموذج نجح بالمفتاح — يُجرَّب أول */
let KEY_MODEL: string | undefined;
/** مجرَّبة ديسمبر 2026: 3.5-flash يرد بسرعة، و3.8 وflash-latest يعلّقون وقت الزحمة */
const KEY_FALLBACKS = ['gemini-3.5-flash-lite', 'gemini-flash-latest'];

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([p, new Promise<null>(r => setTimeout(() => r(null), ms))]);
}

function isNotEnabled(e: unknown): boolean {
  const s = String((e as any)?.code ?? '') + ' ' + String((e as any)?.message ?? e);
  return /api-not-enabled|config-not-found|genai config|not been used|PERMISSION_DENIED|403|disabled|SERVICE_DISABLED/i.test(s);
}
function isModelMissing(e: unknown): boolean {
  const s = String((e as any)?.message ?? e);
  return /404|not found|is not supported|NOT_FOUND/i.test(s) && !/config/i.test(s);
}

async function viaFirebase(system: string, context: string, question: string, history: ChatTurn[]): Promise<string> {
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
    try {
      const m = getGenerativeModel(ai, {
        model,
        systemInstruction: system,
        generationConfig: { temperature: 0.2, maxOutputTokens: 1536 },
      });
      const res = await m.generateContent({ contents } as any);
      const text = res.response.text().trim();
      if (!text) throw new Error('EMPTY');
      firebaseState = { model };
      return text;
    } catch (e) {
      last = e;
      if (!isModelMissing(e)) throw e;
    }
  }
  throw last;
}

export async function askAI(args: { system: string; context: string; question: string; history?: ChatTurn[] }): Promise<AiResult> {
  const history = args.history ?? [];

  if (firebaseState !== false) {
    try {
      const answer = await withTimeout(viaFirebase(args.system, args.context, args.question, history), 25_000);
      if (answer === null) throw new Error('TIMEOUT');
      return { ok: true, answer, via: 'firebase' };
    } catch (e) {
      if (isNotEnabled(e) || String((e as any)?.message) === 'TIMEOUT') firebaseState = false;
      else console.warn('[ai] firebase', e);
    }
  }

  if (keyConfig === undefined) {
    try { keyConfig = await loadAssistantConfig(getActiveOrgId()); } catch { keyConfig = null; }
  }
  if (keyConfig?.apiKey && keyConfig.enabled !== false) {
    // النموذج المحفوظ ممكن يكون مزحوم (503) — نجرّب بدائل بالترتيب بدل ما نوقف
    const models = [...new Set([KEY_MODEL, 'gemini-3.5-flash', keyConfig.model, ...KEY_FALLBACKS].filter(Boolean) as string[])];
    let lastMsg = 'المساعد مزحوم الحين. جرّب بعد دقيقة.';
    for (const model of models) {
      const res = await withTimeout(
        askAssistant({ config: { ...keyConfig, model }, system: args.system, context: args.context, question: args.question, history }),
        25_000,
      );
      if (!res) { lastMsg = 'المساعد تأخر في الرد. جرّب مرة ثانية.'; continue; }
      if (res.ok) { KEY_MODEL = model; return { ok: true, answer: res.answer, via: 'key' }; }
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
