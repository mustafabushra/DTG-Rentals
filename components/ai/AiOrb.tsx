/**
 * الكرة العائمة للمساعد الذكي — تظهر فوق الشريط السفلي (جوال) أو في الزاوية (كمبيوتر).
 * الضغط عليها يفتح محادثة: أسئلة جاهزة، أو سؤال حر، والجواب من بيانات التطبيق
 * اللي يحق للمستخدم يشوفها فقط. للقراءة فقط — ما ينفّذ أي إجراء.
 */
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, TextInput, StyleSheet, ActivityIndicator, Platform, useWindowDimensions,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router, usePathname } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useApp } from '../../context/AppProvider';
import { useAppTheme } from '../../hooks/useAppTheme';
import { shouldShowBottomBar } from '../navigation/WebBottomBar';
import { useSidebar } from '../../context/SidebarContext';
import { buildContext, ASSISTANT_SYSTEM } from '../../domain/services/AssistantContext';
import { instantAnswer } from '../../domain/services/InstantAnswers';
import { askAI, transcribeAudio, geminiSpeak, getAssistantKey } from '../../lib/aiEngine';
import { startLive } from '../../lib/geminiLive';
import { useBottomGap } from '../../hooks/useBottomGap';
import { voiceSupported, createSpeaker, listenOnce, sayQuick, recordOnce, openMic, closeMic, recordTurn, type OpenMic } from '../../lib/voiceTalk';
import { synthesize, playAudio, unlockAudio } from '../../lib/googleTts';
import { snowEnabled, setSnowEnabled, SNOW_EVT } from '../ui/SnowOverlay';
import { playClip, playBlob, playSequence, stopClip, unlockClips, preloadClips, type SanadClip } from '../../lib/sanadVoice';
import { cachedAnswer, storeAnswer, recordQuestion, topQuestions, hashStr } from '../../lib/aiMemory';
import { logQuestion, logBadAnswer } from '../../lib/sanadInsights';
import { SanadSphere } from './SanadSphere';
import { listMyChats, saveChat, deleteChat, newChatId, chatWhen, type AiChat } from '../../lib/aiChats';
import type { ChatTurn } from '../../lib/assistantClient';

const ORB_SIZE = 54;
/** اسم المساعد */
const ASSISTANT_NAME = 'سند';
const VOICE_NAME = 'Orus'; // صوت سند للأجوبة الجديدة (gemini-3.8-flash-tts) — يتغيّر لو عرفنا اسم صوت التسجيلات
/** حجم الكرة لما تستقر في رأس المحادثة */
const DOCK_SIZE = 40;

const EXTRA_RULES = [
  '',
  'قواعد إضافية للمحادثة السريعة:',
  '- رد بنفس لغة السؤال: سؤال بالعربي ⇒ بلهجة سعودية بسيطة وجمل قصيرة. سؤال بالإنجليزي ⇒ رد بإنجليزي طبيعي وصحيح وواضح (مو ترجمة حرفية)، والأسماء والمبالغ كما هي.',
  '- لا تستخدم جداول. استخدم نقاط قصيرة تبدأ بـ "- ".',
  '- اذكر اسم المستأجر أو العقار كما هو مكتوب في البيانات بالضبط.',
  '- فرّق بين "الدفعات/الأقساط/الإيجارات" (فلوس مستحقة أو محصّلة) وبين "العقود" (تبدأ/تنتهي/تتجدد). لو سأل عن دفعات جاوب عن الدفعات، ولو سأل عن عقود جاوب عن العقود.',
  '- "الدفعات النهائية" أو "آخر دفعات" = الدفعات المستحقة في الفترة اللي ذكرها. لو السؤال يحتمل معنيين، جاوب على الأقرب وقل في سطر إنك تقدر تجاوب عن الثاني.',
  '- اليوم: ' + new Date().toISOString().slice(0, 10),
].join('\n');

const STAFF_SUGGESTIONS = [
  'مين متأخر في الدفع وكم عليه؟',
  'وش الشيكات اللي لازم تتودع هالأسبوع؟',
  'كم حصّلنا هالشهر؟',
  'وش العقود اللي تنتهي قريب؟',
];
const OWNER_SUGGESTIONS = [
  'كم دخلي هالشهر؟',
  'فيه مستأجر متأخر عندي؟',
  'وش الوحدات الفاضية عندي؟',
  'متى الدفعة الجاية؟',
];

/** يحوّل **غامق** لمقاطع نص */
function Rich({ text, color, bold, cursor }: { text: string; color: string; bold: string; cursor?: boolean }) {
  // أثناء الكتابة ممكن يكون فيه ** مفتوحة — نقفلها مؤقتاً عشان ما تطلع النجوم
  const fixed = (text.match(/\*\*/g)?.length ?? 0) % 2 ? text + '**' : text;
  const parts = fixed.split(/(\*\*[^*]+\*\*)/g).filter(Boolean);
  return (
    <Text style={[s.msgText, { color }]}>
      {parts.map((p, i) => p.startsWith('**') && p.endsWith('**')
        ? <Text key={i} style={{ fontWeight: '700', color: bold }}>{p.slice(2, -2)}</Text>
        : <Text key={i}>{p}</Text>)}
      {cursor ? <Text style={{ color: '#5B6CF0', fontWeight: '700' }}> ▍</Text> : null}
    </Text>
  );
}

/**
 * كتابة حرف حرف مثل ChatGPT: النص يطلع تدريجياً بسرعة ثابتة ناعمة، حتى لو وصل الجواب كامل مرة وحدة
 * (من الذاكرة) أو على دفعات كبيرة (البث). يسرّع لما يكون باقي كثير عشان ما يتأخر عن الجواب.
 */
function TypeText({ text, color, bold, live, onProgress, onDone }: {
  text: string; color: string; bold: string; live: boolean; onProgress?: () => void; onDone?: () => void;
}) {
  const [n, setN] = useState(0);
  const target = useRef(text);
  target.current = text;
  useEffect(() => {
    let raf = 0, last = 0, cur = n;
    const tick = (ts: number) => {
      if (!last) last = ts;
      const dt = Math.min(64, ts - last); last = ts;
      const remain = target.current.length - cur;
      if (remain > 0) {
        // ~45 حرف/ثانية أساساً، ويتسارع مع الباقي (ما يتأخر أكثر من ثانيتين تقريباً)
        const cps = Math.max(45, remain / 1.6);
        cur = Math.min(target.current.length, cur + Math.max(1, Math.round(cps * dt / 1000)));
        setN(cur);
        onProgress?.();
      } else if (!live) { onDone?.(); return; }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live]);
  const typing = live || n < text.length;
  return <Rich text={text.slice(0, n)} color={color} bold={bold} cursor={typing} />;
}

function Orb({ onPress, size = ORB_SIZE }: { onPress?: () => void; size?: number }) {
  if (Platform.OS !== 'web') {
    return (
      <TouchableOpacity disabled={!onPress} onPress={onPress} style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: '#3F7BE0' }} />
    );
  }
  // كرة زجاجية مضيئة (DOM مباشرة عشان التدرّجات والتوهّج)
  return React.createElement('div', {
    onClick: onPress,
    role: onPress ? 'button' : undefined,
    'aria-label': onPress ? `اسأل ${ASSISTANT_NAME}` : undefined,
    tabIndex: onPress ? 0 : undefined,
    onKeyDown: onPress ? (e: any) => { if (e.key === 'Enter' || e.key === ' ') onPress(); } : undefined,
    className: 'dtg-orb-live',
    style: { width: size, height: size, position: 'relative', borderRadius: '50%', cursor: 'pointer', flexShrink: 0 },
  }, React.createElement(SanadSphere, { state: 'idle', size, compact: true }));
}

const ORB_CSS = `
.dtg-orb{border-radius:50%;cursor:pointer;position:relative;flex-shrink:0;
 background:
  radial-gradient(circle at 34% 28%, rgba(255,255,255,.95) 0 6%, rgba(255,255,255,0) 18%),
  radial-gradient(circle at 60% 70%, rgba(120,200,255,.55) 0 10%, rgba(0,0,0,0) 35%),
  radial-gradient(circle at 50% 50%, #5fa8ff 0%, #2a5fe0 45%, #0d1f6b 78%, #081236 100%);
 box-shadow: 0 0 0 2px rgba(140,190,255,.35) inset, 0 0 18px 4px rgba(64,140,255,.55), 0 6px 18px rgba(0,0,0,.35);
 animation: dtgOrbPulse 3.2s ease-in-out infinite;}
.dtg-orb::after{content:'';position:absolute;inset:0;border-radius:50%;
 background: conic-gradient(from 0deg, rgba(255,255,255,0) 0deg, rgba(190,225,255,.35) 60deg, rgba(255,255,255,0) 140deg, rgba(150,200,255,.25) 230deg, rgba(255,255,255,0) 320deg);
 mix-blend-mode: screen; animation: dtgOrbSpin 7s linear infinite;}
.dtg-orb:focus-visible{outline:3px solid #9cc4ff;outline-offset:3px}
@keyframes dtgOrbPulse{0%,100%{box-shadow:0 0 0 2px rgba(140,190,255,.35) inset,0 0 14px 3px rgba(64,140,255,.45),0 6px 18px rgba(0,0,0,.35)}
 50%{box-shadow:0 0 0 2px rgba(140,190,255,.45) inset,0 0 26px 8px rgba(64,140,255,.7),0 6px 18px rgba(0,0,0,.35)}}
@keyframes dtgOrbSpin{to{transform:rotate(360deg)}}
/* الكرة الكبيرة: تلمع في نص الشاشة، وأول سؤال تطير لرأس المحادثة جنب الاسم */
.dtg-orb-fly{position:absolute;z-index:5;pointer-events:none;border-radius:50%;
 transition: top .75s cubic-bezier(.2,.85,.25,1), left .75s cubic-bezier(.2,.85,.25,1), width .75s cubic-bezier(.2,.85,.25,1), height .75s cubic-bezier(.2,.85,.25,1);
 animation: dtgOrbIn .55s cubic-bezier(.2,.85,.25,1.15) both;}
.dtg-orb-fly .dtg-orb{width:100%!important;height:100%!important;cursor:default;
 animation: dtgBigGlow 3s ease-in-out infinite;}
.dtg-orb-fly.is-center .dtg-orb{animation: dtgBigGlow 3s ease-in-out infinite, dtgOrbFloat 5s ease-in-out infinite;}
.dtg-orb-fly .dtg-orb{
 background:
  radial-gradient(rgba(255,255,255,.28) .7px, transparent 1.2px) 0 0/5px 5px,
  radial-gradient(circle at 70% 78%, rgba(40,80,170,.35) 0 10%, rgba(0,0,0,0) 45%),
  radial-gradient(circle at 50% 45%, #7db2f7 0%, #5a8fe0 42%, #4a78cc 75%, #3a62b0 100%);}
/* اللمعة اللي تتحرك: هلال ضوء أبيض يدور على سطح الكرة */
.dtg-orb-fly .dtg-orb::before{content:'';position:absolute;inset:8%;border-radius:50%;
 background: conic-gradient(from 0deg, rgba(255,255,255,0) 0deg, rgba(255,255,255,0) 200deg, rgba(235,248,255,.95) 250deg, rgba(255,255,255,.55) 275deg, rgba(255,255,255,0) 320deg);
 -webkit-mask-image: radial-gradient(circle, transparent 52%, #000 60%, #000 70%, transparent 78%);
 mask-image: radial-gradient(circle, transparent 52%, #000 60%, #000 70%, transparent 78%);
 filter: blur(1.5px); animation: dtgOrbSpin 3.6s linear infinite;}

.dtg-orb-fly .dtg-orb::after{opacity:.4}

.dtg-rec-dot{width:10px;height:10px;border-radius:50%;background:#E5484D;flex-shrink:0;animation:dtgRecPulse 1s ease-in-out infinite}
@keyframes dtgRecPulse{0%,100%{opacity:1;transform:scale(1)}50%{opacity:.35;transform:scale(.8)}}

.dtg-voice-orb{animation:none!important}
.dtg-vdot{width:8px;height:8px;border-radius:50%;background:#5ad1a0;display:inline-block}
.dtg-vdot.is-listening{animation:dtgVdot 1.4s ease-in-out infinite}
.dtg-vdot.is-thinking{background:#f5c451;animation:dtgVdot .7s ease-in-out infinite}
.dtg-vdot.is-speaking{background:#7aa7ff}
@keyframes dtgVdot{0%,100%{opacity:.35;transform:scale(.8)}50%{opacity:1;transform:scale(1.15)}}
.dtg-voice-orb.is-listening .dtg-orb{animation: dtgBigGlow 1.6s ease-in-out infinite, dtgListen 1.6s ease-in-out infinite}
.dtg-voice-orb.is-thinking .dtg-orb{animation: dtgBigGlow 1s ease-in-out infinite}
.dtg-voice-orb.is-speaking .dtg-orb{animation: dtgBigGlow .9s ease-in-out infinite, dtgSpeak .45s ease-in-out infinite alternate}
.dtg-voice-orb.is-paused .dtg-orb{animation: dtgBigGlow 3s ease-in-out infinite; filter: saturate(.6)}
@keyframes dtgListen{0%,100%{transform:scale(1)}50%{transform:scale(1.05)}}
@keyframes dtgSpeak{from{transform:scale(.97)}to{transform:scale(1.07)}}

.dtg-wave{display:flex;align-items:center;gap:3px;height:20px}
.dtg-wave i{display:block;width:3px;border-radius:2px;background:#fff}
.dtg-wave i:nth-child(1){height:8px}.dtg-wave i:nth-child(2){height:16px}.dtg-wave i:nth-child(3){height:12px}.dtg-wave i:nth-child(4){height:6px}
@keyframes dtgBigGlow{0%,100%{box-shadow:0 0 0 2px rgba(160,205,255,.35) inset,0 0 22px 6px rgba(64,140,255,.45),0 10px 40px rgba(20,60,160,.35)}
 50%{box-shadow:0 0 0 2px rgba(190,225,255,.55) inset,0 0 46px 16px rgba(80,155,255,.75),0 10px 40px rgba(20,60,160,.35)}}
@keyframes dtgShine{0%,100%{opacity:.35;transform:scale(.96)}50%{opacity:1;transform:scale(1.02)}}
@keyframes dtgOrbFloat{0%,100%{transform:translateY(0)}50%{transform:translateY(-6px)}}
@keyframes dtgOrbIn{from{opacity:0;transform:scale(.35)}to{opacity:1;transform:scale(1)}}
@media (prefers-reduced-motion: reduce){.dtg-orb,.dtg-orb::after,.dtg-orb-fly,.dtg-orb-fly .dtg-orb,.dtg-orb-fly .dtg-orb::before{animation:none!important;transition:none!important}}
`;

export function AiOrb() {
  const { colors } = useAppTheme();
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const desktop = width >= 1024;
  const app = useApp();
  const { owners, properties, units, contracts, tenants, payments, bookings, isOwner, previewing, isAuthenticated, isAdmin, systemSettings, currentUser, dataLoading } = app as any;
  // الاسم الأول من حساب المستخدم (نتجاهل الأسماء الافتراضية)
  const rawName = String(currentUser?.name ?? '').trim();
  const fullName = ['مدير النظام', 'مستخدم'].includes(rawName) ? '' : rawName;
  const firstName = fullName.split(/\s+/)[0] || '';

  const { open: drawerOpen } = useSidebar();
  const gap = useBottomGap();
  const [open, setOpen]   = useState(false);
  // "جرّب" من نافذة الجديد يفتح سند
  useEffect(() => {
    const h = () => setOpen(true);
    try { window.addEventListener('dtg-open-sanad', h); } catch {}
    return () => { try { window.removeEventListener('dtg-open-sanad', h); } catch {} };
  }, []);
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  // الرد اللي ينكتب الحين (رقمه في المحادثة) — الردود القديمة تطلع كاملة
  const [typingIdx, setTypingIdx] = useState<number | null>(null);
  const [streamLive, setStreamLive] = useState(false);
  // سجل المحادثات: محادثات المستخدم نفسه بس، آخر 20
  const [chatId, setChatId] = useState<string | null>(null);
  const [chats, setChats] = useState<AiChat[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  // السؤال بالصوت: يسجّل، ثم Gemini يحوّله لنص (يفهم اللهجات)، ثم ينرسل كسؤال عادي
  const [rec, setRec] = useState<'idle' | 'recording' | 'transcribing'>('idle');
  const [recSecs, setRecSecs] = useState(0);
  const [liveText, setLiveText] = useState('');
  // التعرّف الصوتي في الجهاز نفسه (فوري، الكلام يظهر وأنت تتكلم). لو ما اشتغل نرجع للتسجيل + Gemini.
  const srRef = useRef<{ sr: any; cancelled: boolean; text: string; timer: any } | null>(null);
  const nativeOkRef = useRef(true);
  const recRef = useRef<{ mr: any; stream: any; chunks: Blob[]; timer: any; cancelled: boolean } | null>(null);
  const canRecord = Platform.OS === 'web' && typeof window !== 'undefined' && (
    !!((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition)
    || (!!(navigator as any).mediaDevices?.getUserMedia && typeof (globalThis as any).MediaRecorder !== 'undefined'));
  const [historyLoading, setHistoryLoading] = useState(false);
  const [draft, setDraft] = useState('');
  const [busy, setBusy]   = useState(false);
  // نسخ حيّة للحالة — المحادثة الصوتية تشتغل في حلقة وتحتاج آخر قيمة دايماً
  const turnsRef = useRef<ChatTurn[]>([]);
  const chatIdRef = useRef<string | null>(null);
  const busyRef = useRef(false);
  // ── المحادثة الصوتية ──
  const [voiceOn, setVoiceOn] = useState(false);
  const [voiceState, setVoiceState] = useState<'listening' | 'thinking' | 'speaking' | 'paused'>('listening');
  const [voiceLive, setVoiceLive] = useState('');
  const [voiceAnswer, setVoiceAnswer] = useState(''); // الرد مكتوب في شاشة المحادثة الصوتية (لو الصوت مكتوم يشوفه)
  const [speaking, setSpeaking] = useState(false); // سند يقرأ الرد بصوت (بعد سؤال بالمايك)
  const [voiceLag, setVoiceLag] = useState<number | null>(null); // كم ثانية لين بدأ يرد
  // لغة السماع في المحادثة الصوتية (الآيفون يسمع لغة وحدة بكل مرة)
  const [voiceLang, setVoiceLang] = useState<'ar' | 'en'>(() => { try { return (localStorage.getItem('dtg-voice-lang') as any) === 'en' ? 'en' : 'ar'; } catch { return 'ar'; } });
  const voiceLangRef = useRef(voiceLang);
  voiceLangRef.current = voiceLang;
  const voiceOnRef = useRef(false);
  // الشاشة تظل شغّالة طول المحادثة الصوتية (لو طفت، الآيفون يقفل المايك وتنقطع المحادثة)
  const wakeRef = useRef<any>(null);
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof navigator === 'undefined' || !(navigator as any).wakeLock) return;
    if (!voiceOn) { try { wakeRef.current?.release?.(); } catch {} wakeRef.current = null; return; }
    let alive = true;
    const grab = async () => {
      if (!alive || document.visibilityState !== 'visible' || wakeRef.current) return;
      try { const l = await (navigator as any).wakeLock.request('screen'); if (!alive) { l.release?.(); return; } wakeRef.current = l; l.addEventListener?.('release', () => { if (wakeRef.current === l) wakeRef.current = null; }); } catch {}
    };
    grab();
    document.addEventListener('visibilitychange', grab);
    return () => { alive = false; document.removeEventListener('visibilitychange', grab); try { wakeRef.current?.release?.(); } catch {} wakeRef.current = null; };
  }, [voiceOn]);
  const speakerRef = useRef<ReturnType<typeof createSpeaker> | null>(null);
  const tapRestartRef = useRef(false);
  const runIdRef = useRef(0);
  const micRef = useRef<OpenMic | null>(null);
  const liveRef = useRef<ReturnType<typeof startLive> | null>(null);
  const [micMuted, setMicMuted] = useState(false);
  const [badSent, setBadSent] = useState<Record<string, boolean>>({});
  type CardRow = { title: string; sub?: string; value?: string; tone?: 'danger' | 'ok'; route?: string };
  const [voiceCard, setVoiceCard] = useState<{ title: string; text: string; summary?: string; rows?: CardRow[] } | null>(null);
  const langFixRef = useRef(false);
  const sessionLangRef = useRef<'ar' | 'en'>('ar');
  // الصفحات اللي سند يقدر يفتحها (فتح بس — ما يعدّل ولا يحذف شي). صفحات الإدارة للمدير بس.
  const SANAD_PAGES: Record<string, { route: string; admin?: boolean; staff?: boolean }> = {
    home: { route: '/' }, properties: { route: '/properties' }, contracts: { route: '/contracts' }, owners: { route: '/owners', staff: true },
    tenants: { route: '/tenants', staff: true }, payments: { route: '/payments', staff: true }, cheques: { route: '/cheques', staff: true },
    collections: { route: '/collections', staff: true }, renewals: { route: '/renewals', staff: true }, maintenance: { route: '/maintenance', staff: true },
    expenses: { route: '/expenses', staff: true }, office_expenses: { route: '/office-expenses', staff: true }, reports: { route: '/financial-reports', staff: true },
    ledger: { route: '/ledger', staff: true }, vouchers: { route: '/vouchers', staff: true }, calendar: { route: '/calendar', staff: true }, units: { route: '/units', staff: true },
    archive: { route: '/archive', staff: true }, attachments: { route: '/attachments', staff: true }, notifications: { route: '/notifications' },
    owner_statement: { route: '/owner-statement' }, settings: { route: '/settings' }, profile: { route: '/edit-profile' },
    users: { route: '/user-management', admin: true }, audit_log: { route: '/audit-log', admin: true }, error_log: { route: '/error-log', admin: true },
    system_settings: { route: '/system-settings', admin: true }, assistant_settings: { route: '/assistant-settings', admin: true }, backup: { route: '/backup', admin: true },
  };
  const allowedPages = () => Object.keys(SANAD_PAGES).filter(k => (!SANAD_PAGES[k].admin || isAdmin) && (!SANAD_PAGES[k].staff || !isOwner));
  const [voiceMini, setVoiceMini] = useState(false); // المحادثة شغّالة والمستخدم يتصفح صفحة ثانية (شريط صغير تحت)
  const voiceMiniRef = useRef(false);
  useEffect(() => { voiceMiniRef.current = voiceMini; }, [voiceMini]);
  const [voiceLink, setVoiceLink] = useState<{ route: string; label: string } | null>(null); // تفاصيل يعرضها سند على الشاشة وهو يتكلم
  const micP = useRef<Promise<OpenMic | null> | null>(null);
  const srOkRef = useRef(true); // التعرّف على الكلام شغال؟ (الآيفون يقفله أحياناً بعد أول جواب)
  const vtrace = useRef<string[]>([]);
  const vflushT = useRef<any>(null);
  const vlog = (m: string) => {
    vtrace.current.push(`${((Date.now() % 600000) / 1000).toFixed(1)} ${m}`); if (vtrace.current.length > 40) vtrace.current.shift();
    // نرسل السجل بعد ثانيتين هدوء — عشان لو علّق ينحفظ اللي صار قبل التعليقة
    clearTimeout(vflushT.current); vflushT.current = setTimeout(() => flushVlog(), 2500);
  };
  const flushVlog = () => {
    const t = vtrace.current.join(' | '); vtrace.current = [];
    if (t) import('../../lib/errorReporter').then(m => m.reportError(new Error(`VOICE ${Date.now()} ${t}`.slice(0, 900)), 'sanad-voice')).catch(() => {});
  };
  // ثلج الشتاء فوق خانة الكتابة (مثل جوجل) + زر إخفاء
  const [snowOn, setSnowOn] = useState(() => snowEnabled());
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const f = () => setSnowOn(snowEnabled());
    window.addEventListener(SNOW_EVT, f);
    return () => window.removeEventListener(SNOW_EVT, f);
  }, []);
  const listenStopRef = useRef<(() => void) | null>(null);
  const runVoiceRef = useRef<(() => void) | null>(null);
  const canVoice = Platform.OS === 'web' && voiceSupported();
  const [error, setError] = useState<string | null>(null);
  const [notEnabled, setNotEnabled] = useState(false);
  const [copied, setCopied] = useState<number | null>(null);
  const copyText = async (i: number, text: string) => {
    const plain = text.replace(/\*\*/g, '');
    try { await (navigator as any).clipboard.writeText(plain); }
    catch {
      try { const ta = document.createElement('textarea'); ta.value = plain; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); } catch {}
    }
    setCopied(i); setTimeout(() => setCopied(c => (c === i ? null : c)), 1800);
  };
  const scrollRef = useRef<ScrollView>(null);
  // الكرة الطايرة: في الترحيب تكون في النص، وأول سؤال تنتقل لرأس المحادثة
  const panelRef = useRef<any>(null);
  const welcomeSlotRef = useRef<any>(null);
  const headSlotRef = useRef<any>(null);
  const [orbRect, setOrbRect] = useState<{ x: number; y: number; s: number } | null>(null);
  const docked = turns.length > 0 || notEnabled || showHistory;
  const { height } = useWindowDimensions();
  const measureOrb = () => {
    if (Platform.OS !== 'web') return;
    const p = panelRef.current, t = (docked ? headSlotRef : welcomeSlotRef).current;
    if (!p?.getBoundingClientRect || !t?.getBoundingClientRect) return;
    const pr = p.getBoundingClientRect(), tr = t.getBoundingClientRect();
    if (!tr.width) return;
    setOrbRect({ x: tr.left - pr.left, y: tr.top - pr.top, s: tr.width });
  };
  useLayoutEffect(() => {
    if (!open) { setOrbRect(null); return; }
    measureOrb();
    const r = requestAnimationFrame(measureOrb);
    return () => cancelAnimationFrame(r);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, docked, width, height]);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined' || document.getElementById('dtg-orb-css')) return;
    const st = document.createElement('style');
    st.id = 'dtg-orb-css'; st.textContent = ORB_CSS;
    document.head.appendChild(st);
  }, []);

  const [warm, setWarm] = useState(false); // نجهّز الأجوبة الشائعة بالخلفية
  const context = useMemo(
    () => (open || warm) ? buildContext(
      { properties, units, contracts, tenants, payments, bookings: bookings ?? [] },
      { currency: systemSettings?.currency ?? 'SAR', detail: 'named', maxRows: 80 },
    ) : '',
    [open, warm, properties, units, contracts, tenants, payments, bookings, systemSettings?.currency],
  );
  const ctxHash = useMemo(() => (context ? hashStr(context) : ''), [context]);
  const uid = String(currentUser?.id ?? '');
  const ownerModeEarly = isOwner || previewing;
  // حقائق جاهزة محسوبة من التطبيق (نفس أجوبة سند الفورية) — تنعطى للمحادثة المباشرة عشان أرقامها تطلع صح
  // الملاك والمستفيدين: المالك القانوني للعقار ≠ المستفيد من إيجار الوحدة (unit.ownerId).
  // لكل مالك: العقارات المسجّلة باسمه، والوحدات اللي هو مستفيد من إيجارها (حتى لو العقار باسم غيره).
  // يحوّل نص الجواب لصفوف مرتبة: سطر "- فلان: 1,000 درهم — ملاحظة" ⇒ عنوان + قيمة + تفصيل
  const textToCard = (text: string): { summary?: string; rows: CardRow[] } => {
    const lines = text.replace(/\*\*/g, '').split('\n').map(l => l.trim()).filter(Boolean);
    const rows: CardRow[] = []; const head: string[] = [];
    for (const l of lines) {
      const b = l.match(/^[-•▪*]\s*(.+)$/) || l.match(/^\d+[.)]\s*(.+)$/);
      if (!b) { if (!rows.length) head.push(l); else rows[rows.length - 1].sub = [rows[rows.length - 1].sub, l].filter(Boolean).join(' · '); continue; }
      let body = b[1], sub: string | undefined;
      const dash = body.split(/\s[—–]\s|\s\|\s/); if (dash.length > 1) { body = dash[0]; sub = dash.slice(1).join(' · '); }
      const m = body.match(/^(.+?)[:：]\s*(.+)$/);
      const tenant = m ? m[1] : body;
      const t = (tenants ?? []).find((x: any) => x.name && tenant.includes(x.name));
      rows.push({ title: m ? m[1] : body, value: m ? m[2] : undefined, sub, tone: /متأخر|مستحقة منذ|راجع/.test(l) ? 'danger' : undefined, route: t ? `/tenant/${t.id}` : undefined });
    }
    return { summary: head.join(' '), rows };
  };
  const ownersDetail = (): string[] => {
    try {
      const P = properties ?? [], U = units ?? [], C = contracts ?? [], T = tenants ?? [];
      const pName = (id: string) => P.find((p: any) => p.id === id)?.name || 'عقار';
      const unitLine = (u: any) => {
        const c = C.find((c: any) => c.unitId === u.id && c.status === 'active');
        const tn = c ? T.find((t: any) => t.id === c.tenantId)?.name : '';
        // المبلغ الحقيقي من العقد الشغّال (قيمة الوحدة السنوية = الشهري × 12 وممكن تزيد كسور)
        const cur = c?.currency || u.currency || P.find((p: any) => p.id === u.propertyId)?.currency || '';
        const yr = Number(c?.annualValue) || Number(u.annualRent) || 0;
        return `وحدة ${u.number} في ${pName(u.propertyId)}${yr ? ` (إيجار سنوي ${Math.round(yr).toLocaleString('en-US')} ${cur})` : ''}${tn ? `، المستأجر ${tn}` : '، فاضية'}`;
      };
      return (owners ?? []).map((o: any) => {
        const legal = P.filter((p: any) => p.ownerId === o.id);
        const benef = U.filter((u: any) => (u.ownerId || P.find((p: any) => p.id === u.propertyId)?.ownerId) === o.id);
        const elsewhere = benef.filter((u: any) => P.find((p: any) => p.id === u.propertyId)?.ownerId !== o.id);
        const toOthers = U.filter((u: any) => legal.some((p: any) => p.id === u.propertyId) && u.ownerId && u.ownerId !== o.id);
        const nm = (id: string) => (owners ?? []).find((x: any) => x.id === id)?.name || 'مالك آخر';
        const parts = [`- ${o.name}: مالك قانوني لـ ${legal.length} عقار${legal.length ? ` (${legal.map((p: any) => p.name).join('، ')})` : ''}.`];
        parts.push(`  له ${benef.length} وحدة (الوحدة مسجّلة له في التطبيق وهو اللي ياخذ إيجارها)${benef.length ? ':\n' + benef.map((u: any) => '    • ' + unitLine(u)).join('\n') : ''}`);
        if (elsewhere.length) parts.push(`  منها ${elsewhere.length} وحدة في مبنى مسجّل كعقار تحت ${[...new Set(elsewhere.map((u: any) => nm(P.find((p: any) => p.id === u.propertyId)?.ownerId)))].join(' و')}. هذا ما يعني إن الوحدة مو له: صك الوحدة نفسها ممكن يكون باسمه أو باسم غيره، والتطبيق ما يحدد. لا تقول "ما عنده شي باسمه" — قل "عنده وحدة كذا".`);
        if (toOthers.length) parts.push(`  وحدات في عقاراته إيجارها لغيره: ${toOthers.map((u: any) => `وحدة ${u.number} → ${nm(u.ownerId)}`).join('، ')}.`);
        return parts.join('\n');
      });
    } catch { return []; }
  };
  const liveFacts = () => {
    const data = { properties: properties ?? [], units: units ?? [], contracts: contracts ?? [], tenants: tenants ?? [], payments: payments ?? [], bookings: bookings ?? [] };
    const o = { userName: fullName, defaultCurrency: systemSettings?.currency ?? 'SAR', assistantName: ASSISTANT_NAME };
    const qs: [string, string][] = [['المتأخرين', 'مين المتأخرين'], ['الشيكات', 'الشيكات المستحقة'], ['اللي دفعوا هذا الشهر', 'مين دفع هذا الشهر'], ['تحصيل هذا الشهر', 'تحصيل الشهر'],
      ['تحصيل الشهر اللي فات', 'تحصيل الشهر اللي فات'], ['تحصيل السنة', 'تحصيل السنه'], ['المستحق باقي الشهر', 'الدفعات المستحقة'], ['العقود اللي تنتهي', 'العقود اللي تنتهي'],
      ['الإشغال والشاغر', 'الوحدات الشاغرة'], ['عدد العقارات', 'كم عدد العقارات'], ['عدد الوحدات', 'كم عدد الوحدات'], ['عدد المستأجرين', 'كم عدد المستأجرين'], ['عدد العقود', 'كم عدد العقود'], ['ملخص اليوم', 'ملخص']];
    const extra = `## الملاك والمستفيدين\nعدد الملاك ${(owners ?? []).length}. "المالك القانوني" = العقار مسجّل باسمه. "المستفيد" = هو اللي ياخذ إيجار الوحدة، حتى لو العقار باسم غيره (مثلاً العقار باسم الأم والإيجار لولدها). لما يسألون عن عقارات أو أملاك شخص، اذكر الاثنين.\n${ownersDetail().join('\n')}\n\n## العقارات\n${(properties ?? []).map((p: any) => p.name).join('، ')}`;
    return extra + '\n\n' + qs.map(([t, q]) => { try { const a = instantAnswer(q, data, o); return a ? `## ${t}\n${a.text.replace(/\*\*/g, '')}` : ''; } catch { return ''; } }).filter(Boolean).join('\n\n');
  };
  // يبادر: أهم تنبيهات اليوم (شيكات/دفعات تستحق اليوم أو بكرة، عقود تنتهي خلال أسبوع، متأخرات) — يقولها لحاله أول ما تفتح المحادثة
  const proactiveAlert = () => {
    try {
      const d = new Date(); const iso = (x: Date) => x.toISOString().slice(0, 10);
      const today = iso(d); const tm = new Date(d); tm.setDate(d.getDate() + 1); const tomorrow = iso(tm); const wk = new Date(d); wk.setDate(d.getDate() + 7); const week = iso(wk);
      const tn = (cid?: string) => (tenants ?? []).find((t: any) => t.id === (contracts ?? []).find((c: any) => c.id === cid)?.tenantId)?.name || 'مستأجر';
      const parts: string[] = [];
      const dueSoon = (payments ?? []).filter((p: any) => p.status !== 'paid' && (p.dueDate === today || p.dueDate === tomorrow));
      if (dueSoon.length) parts.push(`${dueSoon.length === 1 ? 'دفعة' : dueSoon.length + ' دفعات'} تستحق ${dueSoon[0].dueDate === today ? 'اليوم' : 'بكرة'} (${dueSoon.slice(0, 2).map((p: any) => tn(p.contractId)).join(' و')})`);
      const ending = (contracts ?? []).filter((c: any) => c.status === 'active' && (c.endDate ?? '') >= today && (c.endDate ?? '') <= week);
      if (ending.length) parts.push(`${ending.length === 1 ? 'عقد' : ending.length + ' عقود'} ينتهي خلال أسبوع (${ending.slice(0, 2).map((c: any) => (tenants ?? []).find((t: any) => t.id === c.tenantId)?.name || 'مستأجر').join(' و')})`);
      // المتأخرات: نفس جواب سند لسؤال "مين المتأخرين" بالضبط (عشان الرقم ما يختلف بين الترحيب والجواب)
      if (!parts.length) {
        const od = instantAnswer('مين المتأخرين', { properties: properties ?? [], units: units ?? [], contracts: contracts ?? [], tenants: tenants ?? [], payments: payments ?? [], bookings: bookings ?? [] },
          { userName: fullName, defaultCurrency: systemSettings?.currency ?? 'SAR', assistantName: ASSISTANT_NAME });
        if (od && od.voice === 'show_overdue') parts.push('المتأخرات: ' + od.text.replace(/\*\*/g, '').split('\n')[0]);
      }
      return parts.slice(0, 2).join('، و');
    } catch { return ''; }
  };
  // التنبيه يتقال مرة كل 5 ساعات بس (أو لو صار تنبيه جديد غير اللي انقال) — عشان ما يعيد نفس الكلام كل ما أحد كلّمه
  const alertOnce = () => {
    const a = proactiveAlert(); if (!a) return '';
    const KEY = 'dtg-sanad-alert';
    try {
      const prev = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (prev && prev.text === a && Date.now() - (prev.t || 0) < 5 * 3600_000) return '';
      localStorage.setItem(KEY, JSON.stringify({ text: a, t: Date.now() }));
    } catch {}
    return a;
  };
  const userRuleFor = () => (fullName && !voiceOnRef.current
    ? `\n- اسمك "${ASSISTANT_NAME}"، والمستخدم اللي تكلمه اسمه "${fullName}". ناده باسمه الأول "${firstName}" بشكل طبيعي (مو في كل رد).`
    : `\n- اسمك "${ASSISTANT_NAME}".`);

  // ── الذاكرة السريعة: بعد ما يفتح التطبيق بثواني، نجهّز أجوبة الأسئلة الأكثر طلباً بالخلفية ──
  // فلما يضغطها المستخدم يطلع الجواب في لحظتها. مرة وحدة لكل نسخة بيانات.
  // (التجهيز المسبق بالخلفية انشال: كان يستهلك حصة الذكاء المجانية ويبطّئ الأسئلة الحقيقية.
  //  الذاكرة باقية: السؤال اللي انسأل قبل بنفس البيانات يطلع جوابه فوراً.)

  // قفل المحادثة وهو يسجّل: نلغي التسجيل ونطفي المايك
  useEffect(() => {
    if (open) return;
    if (!voiceOnRef.current && speakerRef.current) { speakerRef.current.stop(); speakerRef.current = null; setSpeaking(false); }
    if (voiceOnRef.current && voiceMiniRef.current) return; // انتقل لصفحة والمحادثة مستمرة
    if (voiceOnRef.current) {
      voiceOnRef.current = false; setVoiceOn(false);
      try { liveRef.current?.stop(); } catch {} liveRef.current = null;
      closeMic(micRef.current); micRef.current = null;
      listenStopRef.current?.(); speakerRef.current?.stop();
      try { window.speechSynthesis.cancel(); } catch {}
    }
    const nat = srRef.current;
    if (nat) { nat.cancelled = true; try { nat.sr.abort(); } catch {} }
    const st = recRef.current;
    if (!st) return;
    st.cancelled = true;
    try { if (st.mr.state !== 'inactive') st.mr.stop(); } catch {}
  }, [open]);

  if (!isAuthenticated) return null;
  // شريط المحادثة الصوتية الصغير: يظهر في أي صفحة لما المحادثة شغّالة والنافذة مقفلة
  const miniBar = voiceOn && !open ? (
    <View style={[s.miniWrap, { bottom: (desktop ? 24 : (shouldShowBottomBar(pathname) ? 60 : 0) + Math.max(10, insets.bottom - gap) + 10) }]} pointerEvents="box-none">
      <TouchableOpacity onPress={() => { setVoiceMini(false); setOpen(true); }} activeOpacity={0.9} style={s.miniBar} accessibilityLabel="ارجع لمحادثة سند">
        {Platform.OS === 'web' && React.createElement('span', { className: 'dtg-vdot is-' + voiceState, 'aria-hidden': true })}
        <Text style={s.miniText} numberOfLines={1}>{voiceState === 'speaking' ? (voiceAnswer || 'سند يتكلم') : voiceState === 'thinking' ? 'يفكّر…' : micMuted ? 'المايك مكتوم — سند ما يسمعك' : 'سند يسمعك'}</Text>
        <TouchableOpacity onPress={() => { const m = !micMuted; setMicMuted(m); liveRef.current?.setMuted(m); }} hitSlop={{ top: 10, bottom: 10, left: 6, right: 6 }} style={[s.miniEnd, { marginLeft: 6, backgroundColor: micMuted ? '#ffffff' : 'rgba(255,255,255,0.18)' }]} accessibilityLabel={micMuted ? 'شغّل المايك' : 'اكتم المايك'}>
          <Ionicons name={micMuted ? 'mic-off' : 'mic'} size={17} color={micMuted ? '#070b16' : '#fff'} />
        </TouchableOpacity>
        <TouchableOpacity onPress={() => endVoice()} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} style={s.miniEnd} accessibilityLabel="إنهاء المحادثة الصوتية">
          <Ionicons name="close" size={18} color="#fff" />
        </TouchableOpacity>
      </TouchableOpacity>
    </View>
  ) : null;
  if (drawerOpen && !desktop) return miniBar;
  // في الجوال: بس في صفحات الأقسام (ما نغطي أزرار الحفظ في النماذج)
  if (!desktop && !shouldShowBottomBar(pathname)) return miniBar;
  const p = pathname.replace('/(tabs)', '');
  if (p.startsWith('/login') || p.startsWith('/register') || p.startsWith('/assistant')) return miniBar;


  const padBottom = gap > 0 ? Math.max(0, insets.bottom - gap) : insets.bottom;
  const orbBottom = desktop ? 24 : 60 + padBottom + 14;

  const ownerMode = isOwner || previewing;
  const suggestions = topQuestions(uid, ownerMode ? OWNER_SUGGESTIONS : STAFF_SUGGESTIONS);

  const scrollEnd = () => setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 60);

  turnsRef.current = turns;
  chatIdRef.current = chatId;
  busyRef.current = busy;
  const ask = async (q0: string, opts?: { onSpeech?: (full: string, clip?: string, say?: string[]) => void }): Promise<string | null> => {
    const q = q0.trim();
    if (!q || busyRef.current) return null;
    busyRef.current = true;
    setError(null); setDraft('');
    const history = turnsRef.current;
    const chatId = chatIdRef.current;
    recordQuestion(uid, q);
    // ── العقل السريع: الأسئلة اليومية تنجاوب من بيانات التطبيق مباشرة (بدون نت ولا انتظار) ──
    let quick: string | null = null;
    let quickClip: string | undefined; let quickSay: string[] | undefined;
    try {
      const ia = instantAnswer(q, { properties: properties ?? [], units: units ?? [], contracts: contracts ?? [], tenants: tenants ?? [], payments: payments ?? [], bookings: bookings ?? [] },
        { userName: fullName, defaultCurrency: systemSettings?.currency ?? 'SAR', assistantName: ASSISTANT_NAME });
      quick = ia?.text ?? null; quickClip = ia?.voice; quickSay = ia?.say;
    } catch { quick = null; }
    if (quick) {
      const all: ChatTurn[] = [...history, { role: 'user', text: q }, { role: 'model', text: quick }];
      setTurns(all);
      setTypingIdx(all.length - 1);
      const id = chatId ?? newChatId();
      if (!chatId) setChatId(id);
      saveChat(id, all).then(saved => {
        if (saved) setChats(prev => [saved, ...prev.filter(c => c.id !== id)].slice(0, 20));
      }).catch(() => {});
      turnsRef.current = all;
      chatIdRef.current = id;
      busyRef.current = false;
      opts?.onSpeech?.(quick, quickClip, quickSay);
      logQuestion(q, quick, 'instant');
      scrollEnd();
      return quick;
    }
    // سؤال ما عرفه العقل السريع: نسجّله (where=sanad-miss) عشان نضيف صيغته ونطوّر سند من أسئلة الناس الحقيقية
    import('../../lib/errorReporter').then(m => m.reportError(new Error('SANAD_MISS ' + q.slice(0, 200)), 'sanad-miss')).catch(() => {});
    // جواب جاهز من الذاكرة (أول سؤال + نفس البيانات) ⇒ فوري
    const hit = history.length === 0 && ctxHash ? cachedAnswer(uid, q, ctxHash) : null;
    if (hit) {
      setTurns([{ role: 'user', text: q }, { role: 'model', text: hit }]);
      setTypingIdx(1);
      const id = chatId ?? newChatId();
      if (!chatId) setChatId(id);
      saveChat(id, [{ role: 'user', text: q }, { role: 'model', text: hit }]).then(saved => {
        if (saved) setChats(prev => [saved, ...prev.filter(c => c.id !== id)].slice(0, 20));
      }).catch(() => {});
      turnsRef.current = [{ role: 'user', text: q }, { role: 'model', text: hit }];
      chatIdRef.current = id;
      busyRef.current = false;
      logQuestion(q, hit, 'cache');
      scrollEnd();
      return hit;
    }
    setTurns(prev => [...prev, { role: 'user', text: q }]);
    setBusy(true); scrollEnd();
    // الرد يظهر وهو ينكتب (بث)، فما ينتظر المستخدم الرد كامل
    let streaming = false;
    const onDelta = (full: string) => {
      if (!streaming) { streaming = true; setBusy(false); setStreamLive(true); setTypingIdx(history.length + 1); setTurns(prev => [...prev, { role: 'model', text: full }]); }
      else setTurns(prev => { const n = prev.slice(); n[n.length - 1] = { role: 'model', text: full }; return n; });
      opts?.onSpeech?.(full);
      scrollRef.current?.scrollToEnd({ animated: false });
    };
    const VOICE_RULES = voiceOnRef.current ? '\n\nأنت الحين في محادثة صوتية: جاوب مثل واحد يتكلم، بلهجة سعودية بيضاء، بجملة أو جملتين قصيرتين بس. بدون نقاط ولا قوائم ولا رموز ولا عناوين. قرّب المبالغ الكبيرة ("حوالي مليون وثمنمية ألف"). لو المعلومة مو موجودة قل وش الموجود بدلها بجملة وحدة، ولا تقول "البيانات الحالية". ممنوع تبدأ بالسلام أو "أهلاً" أو اسم المستخدم — ادخل في الجواب على طول.' : '';
    const res = await askAI({ system: ASSISTANT_SYSTEM + EXTRA_RULES + VOICE_RULES + userRuleFor(), context, question: q, history, onDelta, fast: voiceOnRef.current });
    setBusy(false); setStreamLive(false); busyRef.current = false;
    if (res.ok) {
      if (history.length === 0 && ctxHash) storeAnswer(uid, q, ctxHash, res.answer);
      logQuestion(q, res.answer, 'ai');
      setTurns(prev => {
        const n = prev.slice();
        if (streaming) n[n.length - 1] = { role: 'model', text: res.answer }; else n.push({ role: 'model', text: res.answer });
        return n;
      });
      setTypingIdx(history.length + 1);
      // نحفظ المحادثة في السجل (بدون ما نعطّل المستخدم لو فشل الحفظ)
      const id = chatId ?? newChatId();
      if (!chatId) setChatId(id);
      chatIdRef.current = id;
      const all: ChatTurn[] = [...history, { role: 'user', text: q }, { role: 'model', text: res.answer }];
      turnsRef.current = all;
      saveChat(id, all).then(saved => {
        if (saved) setChats(prev => [saved, ...prev.filter(c => c.id !== id)].slice(0, 20));
      }).catch(() => {});
    } else if (res.code === 'NOT_ENABLED') { setNotEnabled(true); setTurns(prev => prev.slice(0, -1)); }
    else {
      if (streaming) setTurns(prev => prev.slice(0, -1));
      setError(res.message);
    }
    scrollEnd();
    return res.ok ? res.answer : null;
  };

  // ── حلقة المحادثة الصوتية: يسمع ← يفكّر ← يتكلم ← يسمع ... لين تضغط إنهاء ──
  const endVoice = () => { try { (window as any).__sanadLvl = 0; } catch {}
    vlog('end'); flushVlog();
    voiceOnRef.current = false;
    setVoiceOn(false); setVoiceState('listening');
    listenStopRef.current?.(); listenStopRef.current = null;
    try { liveRef.current?.stop(); } catch {} liveRef.current = null; setMicMuted(false); setVoiceCard(null); setVoiceLink(null); setVoiceMini(false); voiceMiniRef.current = false;
    closeMic(micRef.current); micRef.current = null;
    if (micP.current) { micP.current.then(m => closeMic(m)).catch(() => {}); micP.current = null; }
    stopClip();
    speakerRef.current?.stop(); speakerRef.current = null;
    try { window.speechSynthesis.cancel(); } catch {}
  };
  const interruptVoice = () => {
    vlog('tap ' + voiceState);
    if (liveRef.current) { if (voiceState === 'speaking') liveRef.current.interrupt(); return; }
    // ضغطة على الكرة وهو يتكلم = قاطعه وخله يسمعك
    if (voiceState === 'speaking') { stopClip(); speakerRef.current?.stop(); runVoiceRef.current?.(); }
    else if (voiceState === 'paused') runVoiceRef.current?.();
    // ضغطة وهو "يسمع" = افتح المايك من جديد من الضغطة نفسها (لو الآيفون كان قافله بصمت)
    else if (voiceState === 'listening' && listenStopRef.current) { tapRestartRef.current = true; listenStopRef.current(); }
  };
  const runVoice = async () => {
    let empties = 0; let answered = 0;
    const my = ++runIdRef.current; // ضغطة جديدة تبدأ جولة جديدة، والقديمة ما تغيّر الحالة بعدها
    while (voiceOnRef.current) {
      setVoiceState('listening'); setVoiceLive('');
      let q = '';
      // السماع: التعرّف على الكلام من الجوال أول، ولو الآيفون رفضه (يصير غالباً بعد أول جواب) نسجّل الصوت ونحوّله نص
      const viaRecorder = async (): Promise<string | null> => {
        vlog('rec-start');
        try {
          const r = recordOnce();
          listenStopRef.current = r.stop;
          const blob = await r.promise;
          listenStopRef.current = null;
          if (!blob) { vlog('rec-empty'); return ''; }
          setVoiceState('thinking'); setVoiceLive('');
          const b64: string = await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1] ?? ''); fr.onerror = () => rej(fr.error); fr.readAsDataURL(blob); });
          const t = await transcribeAudio(b64, blob.type);
          vlog('rec-text ' + (t ? t.length : 0));
          return t || '';
        } catch (e: any) { vlog('rec-fail ' + String(e?.name || e?.message || e).slice(0, 40)); listenStopRef.current = null; return null; }
      };
      // المايك المفتوح طول المحادثة (مثل ChatGPT) — الطريق الأساسي
      if (!micRef.current && micP.current) { micRef.current = await micP.current; micP.current = null; }
      let usedMic = false;
      if (micRef.current && voiceOnRef.current) {
        usedMic = true;
        vlog('mic-turn');
        try {
          const r = recordTurn(micRef.current);
          listenStopRef.current = r.stop;
          const blob = await r.promise;
          listenStopRef.current = null;
          if (blob && voiceOnRef.current) {
            setVoiceState('thinking'); setVoiceLive('');
            const b64: string = await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1] ?? ''); fr.onerror = () => rej(fr.error); fr.readAsDataURL(blob); });
            q = (await transcribeAudio(b64, blob.type)) || '';
            // ضجّة اتحوّلت لكلام وهمي ("00:00"، "اشتركوا في القناة"...) = كأنه ما تكلم أحد
            const qn = q.replace(/[\s\-–—.،,؟?!:0-9٠-٩]/g, '');
            if (qn.length < 3 || /اشترك|المشاهده|المشاهدة|موسيقى|ترجمة|نانسي|لو سمحتي/.test(q)) { vlog('junk ' + q.slice(0, 20)); q = ''; }
          }
          vlog('mic-text ' + q.length + (blob ? '' : ' silent'));
        } catch (e: any) { vlog('mic-fail ' + String(e?.name || e?.message || e).slice(0, 40)); listenStopRef.current = null; closeMic(micRef.current); micRef.current = null; usedMic = false; }
      }
      if (!usedMic && srOkRef.current) {
        try {
          vlog('sr-start');
          const l = listenOnce(t => setVoiceLive(t), voiceLangRef.current);
          listenStopRef.current = l.stop;
          q = await l.promise;
          vlog('sr-end ' + q.length);
          // بعد أول جواب لو رجع فاضي فوراً = الآيفون قافل التعرّف ⇒ نكمل بالتسجيل
          if (!q && answered && !tapRestartRef.current) { srOkRef.current = false; }
        } catch (e: any) {
          vlog('sr-fail ' + String(e?.message || e).slice(0, 40));
          srOkRef.current = false;
        }
      }
      if (!usedMic && !q && !srOkRef.current && voiceOnRef.current && !tapRestartRef.current) {
        setVoiceState('listening'); setVoiceLive('');
        const t = await viaRecorder();
        if (t === null) { flushVlog(); if (voiceOnRef.current) setVoiceState('paused'); return; }
        q = t;
      }
      listenStopRef.current = null;
      if (!voiceOnRef.current) return;
      if (!q) {
        if (tapRestartRef.current) { tapRestartRef.current = false; continue; }
        // يظل يسمع بدون ما تضغط شي — ولو ما تكلم أحد قرابة دقيقة يوقف عشان ما يظل المايك شغال
        // بعد أول جواب: لو سمع ولا شي في جولة كاملة نوقف على "اضغط الكرة" — غالباً الآيفون قفل المايك بصمت
        if (++empties >= (micRef.current ? 4 : answered ? 1 : 3)) { setVoiceState('paused'); return; }
        continue;
      }
      empties = 0; answered++;
      setVoiceState('thinking'); setVoiceLive(q); setVoiceLag(null); setVoiceAnswer('');
      const t0 = Date.now();
      // يصبّرك مثل ChatGPT: يقول كلمة انتظار على طول، ولو طوّل يقول ثانية
      // ── العربي: صوت سند المسجّل — يقول الخلاصة، والأرقام والأسماء مكتوبة تحت الكرة ──
      if (voiceLangRef.current !== 'en') {
        let firstA = true; let gotQuick = false; let clip: SanadClip = 'show_answer'; let sayA: string[] | undefined;
        let waitP: Promise<unknown> = Promise.resolve();
        const fillA = setTimeout(() => { if (!gotQuick && voiceOnRef.current) waitP = playClip(Math.random() < 0.5 ? 'let_me_see' : 'one_second'); }, 1000);
        const markA = () => { if (firstA) { firstA = false; setVoiceLag((Date.now() - t0) / 1000); setVoiceState('speaking'); } };
        const ansA = await ask(q, { onSpeech: (full, c, sy) => { markA(); setVoiceAnswer(full); if (c || sy) gotQuick = true; if (c) clip = c as SanadClip; sayA = sy; } });
        clearTimeout(fillA);
        if (ansA) setVoiceAnswer(ansA);
        if (!voiceOnRef.current) return;
        markA();
        await waitP;
        if (!voiceOnRef.current) return;
        // 1) جواب جاهز بأرقامه من الصوت المسجّل  2) جواب جديد من النموذج: نولّد صوته بنفس الصوت  3) الجملة الجاهزة
        let spoke = !!(ansA && sayA && await playSequence(sayA));
        if (!spoke && ansA && clip === 'show_answer' && voiceOnRef.current) {
          const b = await geminiSpeak(ansA.replace(/^\s*(اهلا|أهلاً|أهلا|هلا|مرحبا|مرحباً)(\s+(يا|بك)?\s*[^\s،,.!]+)?\s*[،,.!]?\s*/, ''), VOICE_NAME);
          if (b && voiceOnRef.current) spoke = await playBlob(b);
        }
        if (!spoke && voiceOnRef.current) await playClip(ansA ? clip : 'not_understood');
        // بعد كل جواب نوقف على "اضغط الكرة وتكلّم": الآيفون ما يفتح المايك مرة ثانية إلا بضغطة، فنخليها واضحة بدل ما يعلّق
        vlog('answered'); flushVlog();
        if (micRef.current) { if (runIdRef.current !== my) return; continue; } // المايك مفتوح ⇒ يسمع السؤال الجاي لحاله
        if (typeof navigator !== 'undefined' && /iPhone|iPad|iPod/.test(navigator.userAgent)) srOkRef.current = false;
        if (voiceOnRef.current && runIdRef.current === my) setVoiceState('paused');
        return;
      }
      const FILLERS = voiceLangRef.current === 'en' ? ['One moment, let me check.', 'Just a second.'] : ['لحظة، خلني أشوف', 'ثانية بس', 'خلني أتأكد لك'];
      // كلمة الانتظار تنقال بس لو الجواب ما جا خلال ثانية (الأجوبة الفورية ما تحتاجها)
      let fillerP: Promise<void> = Promise.resolve();
      const sp = createSpeaker(synthesize, playAudio, () => fillerP); speakerRef.current = sp;
      let first = true;
      const fillT = setTimeout(() => { if (first && voiceOnRef.current) fillerP = sayQuick(FILLERS[Math.floor(Math.random() * FILLERS.length)]); }, 1000);
      const slowT = setTimeout(() => { if (first && voiceOnRef.current) fillerP = fillerP.then(() => sayQuick(voiceLangRef.current === 'en' ? 'Almost there.' : 'ثواني وأجاوبك')); }, 7000);
      const markFirst = () => { if (first) { first = false; setVoiceLag((Date.now() - t0) / 1000); setVoiceState('speaking'); } };
      const ans = await ask(q, { onSpeech: full => { markFirst(); setVoiceAnswer(full); sp.feed(full); } });
      clearTimeout(slowT); clearTimeout(fillT);
      if (ans) setVoiceAnswer(ans);
      if (!voiceOnRef.current) return;
      if (!ans) {
        // ما نوقف المحادثة: نقول إنه صار خلل ونرجع نسمع
        sp.stop();
        await new Promise(r => setTimeout(r, 200)); // الآيفون يبلع النطق لو جاء مباشرة بعد الإلغاء
        const sp2 = createSpeaker(synthesize, playAudio); speakerRef.current = sp2;
        setVoiceState('speaking'); sp2.finish('ما قدرت أجاوب الحين، عيد سؤالك.');
        await sp2.done();
        continue;
      }
      markFirst();
      setVoiceState('speaking');
      sp.finish(ans);
      await sp.done();
      speakerRef.current = null;
      vlog('answered'); flushVlog();
      if (micRef.current) { if (runIdRef.current !== my) return; continue; }
      if (typeof navigator !== 'undefined' && /iPhone|iPad|iPod/.test(navigator.userAgent)) srOkRef.current = false;
      if (voiceOnRef.current && runIdRef.current === my) setVoiceState('paused');
      return;
    }
  };
  runVoiceRef.current = () => { if (voiceOnRef.current) runVoice(); };
  const startVoice = async () => {
    if (voiceOnRef.current) return;
    setShowHistory(false); setError(null);
    voiceOnRef.current = true; srOkRef.current = true; setVoiceOn(true); setVoiceState('speaking'); setVoiceLag(null); setVoiceLive('');
    // الآيفون يسمح بالصوت بس من ضغطة — نفتح الصوتين (جوجل والجوال) هنا مباشرة
    // مهم: أول نطق لازم يطلع من الضغطة نفسها مباشرة (بدون أي انتظار قبله)، وإلا الآيفون يسكّته
    unlockAudio();
    // نفتح المايك من الضغطة نفسها ونخليه مفتوح لين نهاية المحادثة
    try { micP.current = openMic().catch(e => { vlog('mic-open-fail ' + String(e?.name || e?.message || e).slice(0, 40)); return null; }); } catch { micP.current = null; }
    // ── المحادثة المباشرة (مثل ChatGPT): صوت ⇄ صوت في اتصال واحد، الرد يبدأ خلال أقل من ثانية ──
    try {
      setVoiceState('thinking');
      const [key, mic] = await Promise.all([getAssistantKey(), micP.current]);
      if (key && mic && voiceOnRef.current) {
        micRef.current = mic; micP.current = null;
        const system = ASSISTANT_SYSTEM + EXTRA_RULES
          + '\n\nهذي محادثة صوتية مباشرة. تكلم مثل موظف سعودي ذكي وودود: جملة أو جملتين قصيرتين، بدون قوائم ولا رموز. قرّب المبالغ الكبيرة ("حوالي مية وخمسة وثلاثين ألف"). ادخل في الجواب على طول، ولا تعيد اسم المستخدم في كل رد.'
          + '\n- اللغة: الأصل العربي بلهجة سعودية بيضاء دائماً. رد بالإنجليزي بس لو المستخدم كلّمك بجملة إنجليزية كاملة. وجود أسماء إنجليزية في البيانات أو في كلامه (مثل Alex أو Blue Cloud) ما يعني إنه يبغى إنجليزي: الجملة بالعربي والاسم كما هو. ممنوع أي لغة ثانية (لا هندي ولا أوردو ولا غيرها) حتى لو الكلام مو واضح — لو ما فهمت، اسأله بالعربي يعيد.'
          + `\n- اسمك "${ASSISTANT_NAME}"${fullName ? `، واللي تكلمه "${firstName}"` : ''}.`
          + '\n- لا تقول أبداً "ما أقدر" أو "لأسباب أمنية" لشي تقدر تسويه بأداة: عندك show_details (يعرض قوائم: المتأخرين، الشيكات، اللي دفعوا، التحصيل، المستحقات، العقود، العقارات، الملاك، المستأجرين، الشاغر، الملخص) وopen_screen (يفتح الصفحة على طول).'
          + '\n- أنت تقرأ وتفتح بس: ما تعدّل ولا تحذف ولا تضيف أي شي في التطبيق، ولو طلب منك تعديل قل له يسويه من الصفحة وافتحها له. الصفحات اللي تقدر تفتحها: ' + allowedPages().join('، ') + '. أي صفحة ثانية (مثل إدارة المستخدمين لغير المدير) قل إنها مو متاحة لصلاحياته.'
          + '\n- لا تكرر نفس الجواب مرتين أبداً، ولا تعيد كلامك بعد ما تستخدم أداة.'
          + '\n- أنت تفاعلي: لما تجاوب عن قائمة (متأخرين، شيكات، اللي دفعوا، عقود تنتهي، شاغر، مستحقات، تحصيل، ملخص) نادِ الأداة show_details بنفس الموضوع عشان تطلع التفاصيل على الشاشة، وقل الخلاصة بالصوت بس. لو طلب يفتح صفحة نادِ open_screen. وبعد الجواب، لو فيه شي مهم مرتبط (مثلاً شيك يستحق بكرة أو عقد ينتهي هالأسبوع) نبّهه عليه بجملة قصيرة.'
          + '\n\n# أجوبة جاهزة محسوبة من التطبيق الحين (استخدم أرقامها كما هي)\n' + liveFacts()
          + '\n\n# بيانات التطبيق\n' + context;
        let lastUser = '';
        const alert = alertOnce();
        const lv = startLive(key, system, mic, VOICE_NAME, {
          onState: st => { if (!voiceOnRef.current) return; setVoiceState(st === 'connecting' ? 'thinking' : st); if (st === 'thinking') { setVoiceAnswer(''); } },
          onUserText: t => { lastUser = t; setVoiceLive(t); },
          onModelText: t => {
            // حارس اللغة: لو قلب ياباني/هندي/روسي... أو صار الرد كله حروف لاتينية، نوقفه ونطلب الرد بالعربي
            // اللغة المسموحة = لغة سؤال المستخدم (عربي أو إنجليزي). أي لغة ثانية (ياباني، هندي، تركي، إيطالي...) أو لغة غير لغته ⇒ نوقفه ونطلب الصح
            const langOf = (x: string): 'ar' | 'en' | 'other' => {
              if (/[\u3040-\u30FF\u4E00-\u9FFF\u0900-\u097F\uAC00-\uD7AF\u0400-\u04FF\u0E00-\u0E7F\u0590-\u05FF]/.test(x)) return 'other';
              const ar = (x.match(/[\u0600-\u06FF]/g) || []).length, lat = (x.match(/[A-Za-z\u00C0-\u024F]/g) || []).length;
              if (ar >= lat) return 'ar';
              const words = x.toLowerCase().match(/[a-z\u00C0-\u024F']+/g) || [];
              if (/[\u00C0-\u024F]/.test(x)) return 'other'; // حروف مثل é ü ş ı = مو إنجليزي
              const en = words.filter(w => /^(the|is|are|was|we|you|i|it|and|of|to|in|this|that|have|has|for|on|with|your|our|there|a|an|month|tenant|tenants|about|total|paid|due|units?|contracts?|right|now|sure|okay|yes|no|how|what|which|who)$/.test(w)).length;
              return words.length >= 4 && en === 0 ? 'other' : 'en';
            };
            // اللغة المطلوبة: أي حرف عربي في كلامه ⇒ عربي. الافتراضي عربي. إنجليزي بس لو كلامه إنجليزي واضح (3 كلمات وأكثر).
            const uAr = /[\u0600-\u06FF]/.test(lastUser), uWords = (lastUser.match(/[A-Za-z']+/g) || []).length;
            const want: 'ar' | 'en' = uAr || !lastUser.trim() || uWords < 3 ? (sessionLangRef.current === 'en' && !uAr && uWords >= 1 ? 'en' : 'ar') : (langOf(lastUser) === 'en' ? 'en' : 'ar');
            if (lastUser.trim()) sessionLangRef.current = want;
            const got = t.length > 10 ? langOf(t) : want;
            if (got !== want && !langFixRef.current) {
              langFixRef.current = true; vlog('lang-fix ' + got + '>' + want);
              liveRef.current?.interrupt(); setVoiceAnswer('');
              liveRef.current?.sendText(want === 'en' ? '(Answer my last question again in English only.)' : '(رد على آخر سؤال بالعربي السعودي بس، ولا تستخدم أي لغة ثانية أبداً)');
              setTimeout(() => { langFixRef.current = false; }, 2500);
              return;
            }
            setVoiceAnswer(t);
          },
          onTurnDone: (u, m) => {
            vlog('live-turn ' + (u || lastUser).length + '/' + m.length);
            if (!m || !(u || lastUser)) return; // التحية الأولى ما تنحفظ
            logQuestion(u || lastUser, m, 'live');
            const all: ChatTurn[] = [...turnsRef.current, { role: 'user', text: u || lastUser }, { role: 'model', text: m }];
            turnsRef.current = all; setTurns(all);
            const id = chatIdRef.current ?? newChatId(); chatIdRef.current = id; setChatId(id);
            saveChat(id, all).then(saved => { if (saved) setChats(prev => [saved, ...prev.filter(c => c.id !== id)].slice(0, 20)); }).catch(() => {});
          },
          onClose: reason => {
            vlog('live-close ' + reason); flushVlog();
            liveRef.current = null;
            if (voiceOnRef.current) runVoice(); // انقطع ⇒ نكمل بالطريقة العادية
          },
          onTool: (name, args) => {
            vlog('tool ' + name + ' ' + String(args?.topic || args?.screen || ''));
            if (name === 'show_details') {
              const map: Record<string, [string, string]> = {
                overdue: ['المتأخرين', 'مين المتأخرين'], cheques: ['الشيكات', 'الشيكات المستحقة'], paid: ['اللي دفعوا هذا الشهر', 'مين دفع هذا الشهر'],
                collected: ['تحصيل هذا الشهر', 'تحصيل الشهر'], due: ['المستحقات', 'الدفعات المستحقة'], renewals: ['العقود اللي تنتهي', 'العقود اللي تنتهي'],
                vacant: ['الشاغر والإشغال', 'الوحدات الشاغرة'], summary: ['ملخص اليوم', 'ملخص'],
              };
              const t = String(args?.topic);
              // لو المستخدم في صفحة ثانية (الشريط الصغير)، نرجّع نافذة سند عشان يشوف التفاصيل
              const showUp = () => { if (voiceMiniRef.current) { setVoiceMini(false); voiceMiniRef.current = false; setOpen(true); } };
              const card = (title: string, rows: CardRow[], summary?: string, text?: string) => {
                const tx = text ?? [summary, ...rows.map(r => `- ${r.title}${r.value ? ': ' + r.value : ''}${r.sub ? ' — ' + r.sub : ''}`)].filter(Boolean).join('\n');
                setVoiceCard({ title, text: tx, summary, rows }); showUp();
                return 'انعرضت على شاشته كبطاقة مرتبة (يقدر يضغط أي سطر ويفتح صفحته). لا تعيد اللي قلته — لو ما قلت الخلاصة قلها بجملة وحدة، وإلا اسكت. للمعلومة: ' + tx.slice(0, 700);
              };
              const list = (title: string, lines: string[]) => { const text = lines.join('\n'); setVoiceCard({ title, text }); showUp(); return 'انعرضت على شاشته. لا تعيد اللي قلته — لو ما قلت الخلاصة قلها بجملة وحدة، وإلا اسكت. للمعلومة: ' + text.slice(0, 600); };
              const actv = (contracts ?? []).filter((c: any) => c.status === 'active');
              const P = properties ?? [], U = units ?? [], T = tenants ?? [];
              const norm = (x: string) => String(x ?? '').toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').trim();
              const who = norm(String(args?.name ?? ''));
              const fmt = (n: number, cur: string) => `${Math.round(n).toLocaleString('en-US')} ${cur}`;
              const unitRow = (u: any): CardRow => {
                const c = (contracts ?? []).find((c: any) => c.unitId === u.id && c.status === 'active');
                const tn = c ? T.find((x: any) => x.id === c.tenantId)?.name : '';
                const cur = c?.currency || u.currency || P.find((p: any) => p.id === u.propertyId)?.currency || '';
                const yr = Number(c?.annualValue) || Number(u.annualRent) || 0;
                return { title: `وحدة ${u.number} · ${P.find((p: any) => p.id === u.propertyId)?.name || ''}`, sub: tn ? `المستأجر: ${tn}` : 'فاضية', value: yr ? fmt(yr, cur) + ' / سنة' : undefined, tone: tn ? undefined : 'danger', route: `/unit/${u.id}` };
              };
              if (t === 'properties') return card(`العقارات (${P.length})`, P.map((p: any) => { const n = U.filter((u: any) => u.propertyId === p.id).length; return { title: p.name, value: `${n} وحدة`, route: `/property/${p.id}` }; }));
              if (t === 'owners') {
                const os = (owners ?? []).filter((o: any) => !who || norm(o.name).includes(who) || who.split(/\s+/).some(w => w.length > 2 && norm(o.name).includes(w)));
                if (who && os.length === 1) {
                  const o = os[0]; const legal = P.filter((p: any) => p.ownerId === o.id);
                  const mine = U.filter((u: any) => (u.ownerId || P.find((p: any) => p.id === u.propertyId)?.ownerId) === o.id);
                  const rows: CardRow[] = [...mine.map(unitRow), ...legal.filter((p: any) => !mine.some((u: any) => u.propertyId === p.id)).map((p: any) => ({ title: p.name, sub: 'عقار مسجّل باسمه', route: `/property/${p.id}` }))];
                  return card(o.name, rows, `${legal.length} عقار مسجّل باسمه · ${mine.length} وحدة له (ياخذ إيجارها)`, ownersDetail().find(l => l.includes(o.name)));
                }
                return card(`الملاك (${os.length})`, os.map((o: any) => {
                  const legal = P.filter((p: any) => p.ownerId === o.id).length;
                  const mine = U.filter((u: any) => (u.ownerId || P.find((p: any) => p.id === u.propertyId)?.ownerId) === o.id).length;
                  return { title: o.name, sub: `${legal} عقار باسمه · ${mine} وحدة له`, route: `/owner/${o.id}` };
                }), undefined, ownersDetail().join('\n'));
              }
              if (t === 'tenants') { const ids = new Set(actv.map((c: any) => c.tenantId)); const ts = T.filter((x: any) => ids.has(x.id)); return card(`المستأجرين الحاليين (${ts.length})`, ts.map((x: any) => { const c = actv.find((c: any) => c.tenantId === x.id); const u = U.find((u: any) => u.id === c?.unitId); return { title: x.name, sub: u ? `وحدة ${u.number} · ${P.find((p: any) => p.id === u.propertyId)?.name || ''}` : undefined, route: `/tenant/${x.id}` }; })); }
              if (t === 'contracts') return card(`العقود السارية (${actv.length})`, [...actv].sort((a: any, b: any) => (a.endDate ?? '').localeCompare(b.endDate ?? '')).map((c: any) => { const u = U.find((u: any) => u.id === c.unitId); return { title: T.find((x: any) => x.id === c.tenantId)?.name || 'مستأجر', sub: u ? `وحدة ${u.number}` : undefined, value: `ينتهي ${String(c.endDate ?? '').slice(0, 10)}`, route: `/contract/${c.id}` }; }));
              if (t === 'collected_last_month') map.collected_last_month = ['تحصيل الشهر اللي فات', 'تحصيل الشهر اللي فات'];
              const it = map[t]; if (!it) return 'موضوع غير معروف';
              const a = instantAnswer(it[1], { properties: properties ?? [], units: units ?? [], contracts: contracts ?? [], tenants: tenants ?? [], payments: payments ?? [], bookings: bookings ?? [] },
                { userName: fullName, defaultCurrency: systemSettings?.currency ?? 'SAR', assistantName: ASSISTANT_NAME });
              if (a) { const cc = textToCard(a.text); setVoiceCard({ title: it[0], text: a.text.replace(/\*\*/g, ''), summary: cc.summary, rows: cc.rows.length ? cc.rows : undefined }); showUp(); } else setVoiceCard(null);
              return a ? 'انعرضت على شاشته. لا تعيد اللي قلته — لو ما قلت الخلاصة قلها بجملة وحدة، وإلا اسكت. للمعلومة: ' + a.text.replace(/\*\*/g, '').slice(0, 600) : 'ما فيه بيانات';
            }
            if (name === 'open_screen') {
              const screenNames: Record<string, string> = { payments: 'افتح الدفعات', cheques: 'افتح الشيكات', contracts: 'افتح العقود', tenants: 'افتح المستأجرين', properties: 'افتح العقارات', maintenance: 'افتح الصيانة', reports: 'افتح التقارير', collections: 'افتح التحصيل', calendar: 'افتح التقويم' };
              const key = String(args?.screen); const pg = SANAD_PAGES[key];
              if (!pg) return 'صفحة غير معروفة';
              if (!allowedPages().includes(key)) { vlog('tool-denied ' + key); return 'هذي الصفحة مو مسموحة لهذا المستخدم (صلاحياته ما تشملها). قل له إنها للمدير بس، ولا تفتحها.'; }
              const r = pg.route;
              // نفتح الصفحة على طول والمحادثة تكمل في شريط صغير تحت (مثل مكالمة شغّالة)
              void screenNames;
              setVoiceMini(true); voiceMiniRef.current = true; setOpen(false);
              setTimeout(() => router.push(r as any), 50);
              return 'انفتحت الصفحة قدامه، والمحادثة مستمرة. قل "تفضّل" بس، ولا تعيد أي كلام.';
            }
            if (name === 'open_item') {
              // يفتح عقار أو مستأجر بالاسم (أقرب تطابق)
              const kind = String(args?.kind); const q = String(args?.name ?? '').trim().toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه');
              const nm = (x: string) => String(x ?? '').toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه');
              const pool: any[] = kind === 'tenant' ? (tenants ?? []) : (properties ?? []);
              const score = (x: any) => { const n = nm(x.name); if (!q) return 0; if (n === q) return 3; if (n.includes(q) || q.includes(n)) return 2; return q.split(/\s+/).filter(w => w.length > 2 && n.includes(w)).length > 0 ? 1 : 0; };
              const best = pool.map(x => [x, score(x)] as const).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1])[0]?.[0];
              if (!best) return `ما لقيت ${kind === 'tenant' ? 'مستأجر' : 'عقار'} بهذا الاسم. الموجود: ${pool.slice(0, 15).map(x => x.name).join('، ')}`;
              setVoiceMini(true); voiceMiniRef.current = true; setOpen(false);
              setTimeout(() => router.push(`/${kind === 'tenant' ? 'tenant' : 'property'}/${best.id}` as any), 50);
              return `انفتحت صفحة ${best.name} قدامه. قل "تفضّل" بس، ولا تعيد أي كلام.`;
            }
            return 'أداة غير معروفة';
          },
          onLevel: v => { try { (window as any).__sanadLvl = v; } catch {} const el = typeof document !== 'undefined' ? document.querySelector('.dtg-voice-orb') as HTMLElement | null : null; if (el) el.style.setProperty('--lvl', v.toFixed(3)); },
        }, `(المستخدم فتح المحادثة الصوتية الحين. رحّب فيه بالعربي${firstName ? ' باسمه ' + firstName : ''} بكلمتين${alert ? '، وبعدها نبّهه بجملة وحدة قصيرة على أهم شي اليوم: ' + alert : ''}، وقل إنك تسمعه.)`, [
          { name: 'show_details', description: 'يعرض تفاصيل موضوع على شاشة المستخدم (أسماء ومبالغ وتواريخ) وأنت تقول الخلاصة بالصوت. owners = الملاك وأملاك كل واحد والوحدات اللي له (لو سأل عن شخص معيّن مرّر اسمه في name عشان تطلع بطاقته هو بس)',
            parameters: { type: 'OBJECT', properties: { topic: { type: 'STRING', enum: ['overdue', 'cheques', 'paid', 'collected', 'collected_last_month', 'due', 'renewals', 'vacant', 'summary', 'properties', 'owners', 'contracts', 'tenants'] }, name: { type: 'STRING', description: 'اسم الشخص لما يسأل عن أملاك شخص معيّن (مع owners) — عشان تطلع بطاقته هو بس' } }, required: ['topic'] } },
          { name: 'open_item', description: 'يفتح صفحة عقار معيّن أو مستأجر معيّن بالاسم، والمحادثة تكمل. استخدمه لما يقول افتح عمارة كذا أو ورني المستأجر فلان',
            parameters: { type: 'OBJECT', properties: { kind: { type: 'STRING', enum: ['property', 'tenant'] }, name: { type: 'STRING' } }, required: ['kind', 'name'] } },
          { name: 'open_screen', description: 'يفتح صفحة في التطبيق مباشرة والمحادثة الصوتية تكمل. استخدمه بس لما يقول صراحة افتح أو وديني أو ورني الصفحة — مو لما يسأل سؤال عادي',
            parameters: { type: 'OBJECT', properties: { screen: { type: 'STRING', enum: allowedPages() } }, required: ['screen'] } },
        ]);
        liveRef.current = lv;
        vlog('live-start');
        return;
      }
    } catch (e: any) { vlog('live-fail ' + String(e?.message || e).slice(0, 40)); }
    if (voiceLangRef.current !== 'en') {
      // الترحيب بصوت سند المسجّل، ومن الضغطة نفسها عشان الآيفون يفتح الصوت لباقي المحادثة
      preloadClips();
      await playClip('greeting');
      if (voiceOnRef.current) runVoice();
      return;
    }
    // (بدون cancel قبل النطق: في الآيفون cancel ثم speak مباشرة يبلع الجملة ويطلع ساكت)
    await sayQuick(voiceLangRef.current === 'en' ? `Hi${firstName ? ' ' + firstName : ''}, go ahead.` : (firstName ? `هلا ${firstName}، تفضّل` : 'هلا، تفضّل'));
    if (voiceOnRef.current) runVoice();
  };

  const stopTracks = () => { try { recRef.current?.stream?.getTracks().forEach((t: any) => t.stop()); } catch {} };
  // سؤال بالمايك ⇒ سند يرد كتابة وبصوت (اللي يسأل بصوته يتوقع يسمع الرد)
  const askAloud = async (q: string) => {
    speakerRef.current?.stop();
    if (voiceLangRef.current !== 'en') {
      let clip: SanadClip = 'show_answer'; let sayA: string[] | undefined;
      setSpeaking(true);
      const ansA = await ask(q, { onSpeech: (_f, c, sy) => { if (c) clip = c as SanadClip; sayA = sy; } });
      if (ansA && !(sayA && await playSequence(sayA))) {
        const b = clip === 'show_answer' ? await geminiSpeak(ansA, VOICE_NAME) : null;
        if (!(b && await playBlob(b))) await playClip(clip);
      }
      setSpeaking(false);
      return;
    }
    const sp = createSpeaker(synthesize, playAudio); speakerRef.current = sp;
    setSpeaking(true);
    const ans = await ask(q, { onSpeech: full => sp.feed(full) });
    if (ans) { sp.finish(ans); await sp.done(); } else sp.stop();
    if (speakerRef.current === sp) { speakerRef.current = null; setSpeaking(false); }
  };
  const stopSpeaking = () => { stopClip(); speakerRef.current?.stop(); speakerRef.current = null; setSpeaking(false); };
  const startRec = async () => {
    if (rec !== 'idle' || busy) return;
    setError(null); setLiveText('');
    // نفتح الصوت من الضغطة نفسها عشان الآيفون يسمح لسند يتكلم لما يوصل الرد
    stopSpeaking();
    if (voiceLangRef.current !== 'en') unlockClips();
    try { unlockAudio(); const u0 = new SpeechSynthesisUtterance(' '); u0.volume = 0; u0.lang = 'ar-SA'; window.speechSynthesis.speak(u0); } catch {}
    const SR = typeof window !== 'undefined' ? ((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition) : null;
    if (SR && nativeOkRef.current) {
      let sr: any;
      try { sr = new SR(); } catch { nativeOkRef.current = false; return startRecorder(); }
      const st = { sr, cancelled: false, text: '', timer: null as any };
      srRef.current = st;
      sr.lang = voiceLangRef.current === 'en' ? 'en-US' : 'ar-SA';
      sr.interimResults = true;
      sr.continuous = false; // يوقف لحاله لما تسكت، وينرسل على طول
      sr.maxAlternatives = 1;
      let failedOver = false;
      sr.onresult = (e: any) => {
        let t = '';
        for (let i = 0; i < e.results.length; i++) t += e.results[i][0]?.transcript ?? '';
        st.text = t.trim(); setLiveText(st.text);
      };
      sr.onerror = (e: any) => {
        const code = String(e?.error ?? '');
        if (['not-allowed', 'service-not-allowed', 'audio-capture', 'language-not-supported', 'network'].includes(code) && !st.cancelled) {
          nativeOkRef.current = false; failedOver = true;
        }
      };
      sr.onend = () => {
        clearInterval(st.timer); srRef.current = null;
        if (failedOver) { setRec('idle'); setLiveText(''); startRecorder(); return; }
        setRec('idle'); setLiveText('');
        if (st.cancelled) return;
        if (st.text) askAloud(st.text);
        else setError('ما سمعت كلام واضح. جرّب مرة ثانية وقرّب الجوال.');
      };
      try { sr.start(); } catch { nativeOkRef.current = false; srRef.current = null; return startRecorder(); }
      setRecSecs(0); setRec('recording');
      st.timer = setInterval(() => setRecSecs(x => { if (x + 1 >= 60) { try { sr.stop(); } catch {} } return x + 1; }), 1000);
      return;
    }
    return startRecorder();
  };
  const startRecorder = async () => {
    let stream: any;
    try { stream = await (navigator as any).mediaDevices.getUserMedia({ audio: true }); }
    catch { setError('ما قدرت أوصل للمايك. اسمح للتطبيق يستخدم المايك من إعدادات الجوال، وجرّب مرة ثانية.'); return; }
    const MR = (globalThis as any).MediaRecorder;
    const mime = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/aac'].find(m => MR.isTypeSupported?.(m)) || '';
    const mr = new MR(stream, mime ? { mimeType: mime } : undefined);
    const st = { mr, stream, chunks: [] as Blob[], timer: null as any, cancelled: false };
    recRef.current = st;
    mr.ondataavailable = (e: any) => { if (e.data?.size) st.chunks.push(e.data); };
    mr.onstop = async () => {
      clearInterval(st.timer); stopTracks();
      if (st.cancelled || st.chunks.length === 0) { setRec('idle'); return; }
      setRec('transcribing');
      try {
        const blob = new Blob(st.chunks, { type: mr.mimeType || mime || 'audio/webm' });
        const b64: string = await new Promise((res, rej) => {
          const fr = new FileReader();
          fr.onload = () => res(String(fr.result).split(',')[1] ?? '');
          fr.onerror = () => rej(fr.error);
          fr.readAsDataURL(blob);
        });
        const text = await transcribeAudio(b64, blob.type);
        setRec('idle');
        if (!text) { setError('ما سمعت كلام واضح. جرّب مرة ثانية وقرّب الجوال.'); return; }
        ask(text);
      } catch (e: any) {
        setRec('idle');
        setError(String(e?.message || 'ما قدرت أفهم التسجيل. جرّب مرة ثانية.'));
      }
    };
    mr.start(250);
    setRecSecs(0); setRec('recording');
    st.timer = setInterval(() => setRecSecs(x => {
      if (x + 1 >= 60) { try { mr.stop(); } catch {} }
      return x + 1;
    }), 1000);
  };
  const stopRec = (cancel = false) => {
    const nat = srRef.current;
    if (nat) {
      nat.cancelled = cancel;
      try { cancel ? nat.sr.abort() : nat.sr.stop(); } catch { setRec('idle'); }
      return;
    }
    const st = recRef.current;
    if (!st) return;
    st.cancelled = cancel;
    try { st.mr.state !== 'inactive' ? st.mr.stop() : (clearInterval(st.timer), stopTracks(), setRec('idle')); } catch { setRec('idle'); }
  };

  const newChat = () => { setTypingIdx(null); setTurns([]); setError(null); setChatId(null); setShowHistory(false); };
  const openHistory = async () => {
    setShowHistory(true); setError(null); setHistoryLoading(true);
    try { setChats(await listMyChats()); } catch { /* نعرض اللي عندنا */ }
    setHistoryLoading(false);
  };
  const openChat = (c: AiChat) => { setTypingIdx(null); setTurns(c.turns); setChatId(c.id); setShowHistory(false); setError(null); scrollEnd(); };
  const removeChat = (id: string) => {
    setChats(prev => prev.filter(c => c.id !== id));
    if (chatId === id) { setChatId(null); setTurns([]); }
    deleteChat(id).catch(() => {});
  };

  /** روابط تفتح المستأجر/العقار اللي ذكره الجواب */
  const linksFor = (text: string) => {
    const out: { label: string; route: string; icon: string }[] = [];
    for (const t of tenants as any[]) {
      if (t?.name && t.name.length > 2 && text.includes(t.name)) out.push({ label: t.name, route: `/tenant/${t.id}`, icon: 'person-outline' });
    }
    for (const pr of properties as any[]) {
      if (pr?.name && pr.name.length > 2 && text.includes(pr.name)) out.push({ label: pr.name, route: `/property/${pr.id}`, icon: 'business-outline' });
    }
    return out.slice(0, 6);
  };

  const panelStyle = desktop
    ? { left: 24, bottom: 24 + ORB_SIZE + 14, width: 400, height: 640, borderRadius: 24 }
    : { left: 0, right: 0, top: 0, bottom: 0, paddingTop: insets.top, paddingBottom: padBottom };
  const bigOrb = desktop ? 150 : Math.min(220, Math.round(width * 0.48));
  const panelBg = colors.background;

  return (
    <>
      {open && !desktop && (
        <TouchableOpacity activeOpacity={1} onPress={() => setOpen(false)} style={[StyleSheet.absoluteFillObject, { backgroundColor: colors.overlay, zIndex: 60 }]} accessibilityLabel="إغلاق المساعد" />
      )}

      {open && (
        <View ref={panelRef} style={[s.panel, panelStyle, { backgroundColor: panelBg, borderColor: desktop ? colors.border : 'transparent', borderWidth: desktop ? 1 : 0 }]} accessibilityViewIsModal>
          <View style={s.head}>
            <TouchableOpacity onPress={() => setOpen(false)} style={[s.backBtn, { backgroundColor: colors.card }]} accessibilityLabel="رجوع">
              <Ionicons name="chevron-forward" size={26} color={colors.text} />
            </TouchableOpacity>
            <View ref={headSlotRef} style={{ width: DOCK_SIZE, height: DOCK_SIZE }} />
            <View style={[{ flex: 1 }, Platform.OS === 'web' ? ({ opacity: docked ? 1 : 0, transitionProperty: 'opacity', transitionDuration: '400ms', transitionDelay: docked ? '450ms' : '0ms' } as any) : null]}>
              <Text style={[s.title, { color: colors.text }]}>{ASSISTANT_NAME}</Text>
              <Text style={[s.sub, { color: colors.textSecondary }]}>المساعد الرقمي</Text>
            </View>
            {speaking && !voiceOn && (
              <TouchableOpacity onPress={stopSpeaking} style={s.iconBtn} accessibilityLabel="إيقاف صوت سند">
                <Ionicons name="volume-mute-outline" size={22} color={colors.danger} />
              </TouchableOpacity>
            )}
            {!notEnabled && (
              <TouchableOpacity onPress={showHistory ? () => setShowHistory(false) : openHistory} style={s.iconBtn} accessibilityLabel={showHistory ? 'رجوع للمحادثة' : 'المحادثات السابقة'}>
                <Ionicons name={showHistory ? 'chatbubble-ellipses-outline' : 'time-outline'} size={22} color={colors.textSecondary} />
              </TouchableOpacity>
            )}
            {(turns.length > 0 || showHistory) && (
              <TouchableOpacity onPress={newChat} style={s.iconBtn} accessibilityLabel="محادثة جديدة">
                <Ionicons name="create-outline" size={22} color={colors.textSecondary} />
              </TouchableOpacity>
            )}
          </View>

          {showHistory ? (
            <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 14, gap: 8 }}>
              <Text style={[s.histHead, { color: colors.textSecondary }]}>محادثاتك السابقة (آخر 20)</Text>
              {historyLoading && chats.length === 0 ? (
                <ActivityIndicator color={colors.primary} style={{ marginTop: 24 }} />
              ) : chats.length === 0 ? (
                <Text style={[s.histEmpty, { color: colors.textMuted }]}>ما عندك محادثات محفوظة للحين. اسأل سند وتنحفظ هنا.</Text>
              ) : chats.map(c => (
                <View key={c.id} style={[s.histItem, { borderColor: c.id === chatId ? colors.primary : colors.border, backgroundColor: colors.card }]}>
                  <TouchableOpacity style={{ flex: 1 }} onPress={() => openChat(c)} accessibilityLabel={`فتح: ${c.title}`}>
                    <Text style={[s.histTitle, { color: colors.text }]} numberOfLines={1}>{c.title}</Text>
                    <Text style={[s.histMeta, { color: colors.textMuted }]}>{chatWhen(c.at)} · {Math.ceil(c.turns.length / 2)} سؤال</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => removeChat(c.id)} style={s.iconBtn} accessibilityLabel="حذف المحادثة">
                    <Ionicons name="trash-outline" size={19} color={colors.textMuted} />
                  </TouchableOpacity>
                </View>
              ))}
            </ScrollView>
          ) : (
          <ScrollView ref={scrollRef} style={{ flex: 1 }} onScroll={!docked ? measureOrb : undefined} scrollEventThrottle={16} contentContainerStyle={turns.length === 0 && !notEnabled ? { flexGrow: 1, justifyContent: 'center', padding: 18 } : { padding: 14, gap: 10 }} keyboardShouldPersistTaps="handled">
            {notEnabled ? (
              <View style={[s.notice, { backgroundColor: colors.warningSubtle }]}>
                <Text style={[s.noticeTitle, { color: colors.warning }]}>المساعد يحتاج تفعيل</Text>
                <Text style={[s.msgText, { color: colors.text }]}>
                  {isAdmin
                    ? 'فعّله مرة وحدة من لوحة Firebase: Build ← AI Logic ← Get started ← اختر Gemini Developer API. بعدها يشتغل لكل المستخدمين.'
                    : 'المساعد مو مفعّل لحسابك للحين. كلّم مدير النظام.'}
                </Text>
              </View>
            ) : turns.length === 0 ? (
              <View style={s.welcome}>
                <View ref={welcomeSlotRef} style={{ width: bigOrb, height: bigOrb }}>
                  {Platform.OS !== 'web' && <Orb size={bigOrb} />}
                </View>
                <Text style={[s.welcomeName, { color: colors.text }]}>{ASSISTANT_NAME}</Text>
                <Text style={[s.welcomeText, { color: colors.textSecondary }]}>
                  {firstName ? `مرحباً ${firstName}، ` : 'مرحباً، '}اسألني أي شيء عن عقاراتك
                </Text>
                <View style={s.chipsWrap}>
                  {suggestions.map(q => (
                    <TouchableOpacity key={q} onPress={() => ask(q)} style={[s.chip, { borderColor: colors.border, backgroundColor: colors.card }]}>
                      <Text style={[s.chipText, { color: colors.text }]}>{q}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            ) : turns.map((t, i) => t.role === 'user' ? (
              <View key={i} style={[s.userBubble, { backgroundColor: colors.primary }]}>
                <Text style={[s.msgText, { color: '#fff' }]}>{t.text}</Text>
              </View>
            ) : (
              <View key={i} style={[s.aiBubble, { backgroundColor: colors.background, borderColor: colors.border }]}>
                {i === typingIdx ? (
                  <TypeText
                    key={`type-${i}`}
                    text={t.text}
                    color={colors.text}
                    bold={colors.text}
                    live={streamLive}
                    onProgress={() => scrollRef.current?.scrollToEnd({ animated: false })}
                    onDone={() => setTypingIdx(null)}
                  />
                ) : (
                  <Rich text={t.text} color={colors.text} bold={colors.text} />
                )}
                {i !== typingIdx && <View style={s.actions}>
                    <TouchableOpacity onPress={() => copyText(i, t.text)} style={s.actBtn} accessibilityLabel="نسخ الرد">
                      <Ionicons name={copied === i ? 'checkmark' : 'copy-outline'} size={17} color={copied === i ? colors.success : colors.textSecondary} />
                      <Text style={[s.actText, { color: colors.textSecondary }]}>{copied === i ? 'تم النسخ' : 'نسخ'}</Text>
                    </TouchableOpacity>
                    <TouchableOpacity disabled={!!badSent['c' + i]} onPress={() => { logBadAnswer(turns[i - 1]?.text ?? '', t.text, 'chat'); setBadSent(b => ({ ...b, ['c' + i]: true })); }} style={s.actBtn} accessibilityLabel="الجواب غلط">
                      <Ionicons name={badSent['c' + i] ? 'checkmark' : 'thumbs-down-outline'} size={16} color={badSent['c' + i] ? colors.success : colors.textSecondary} />
                      <Text style={[s.actText, { color: colors.textSecondary }]}>{badSent['c' + i] ? 'وصلت ملاحظتك' : 'الجواب غلط'}</Text>
                    </TouchableOpacity>
                  </View>}
                {i !== typingIdx && linksFor(t.text).length > 0 && (
                  <View style={s.links}>
                    {linksFor(t.text).map(l => (
                      <TouchableOpacity key={l.route} onPress={() => { setOpen(false); router.push(l.route as any); }} style={[s.link, { borderColor: colors.border, backgroundColor: colors.card }]}>
                        <Ionicons name={l.icon as any} size={14} color={colors.primary} />
                        <Text style={[s.linkText, { color: colors.primary }]} numberOfLines={1}>{l.label}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                )}
              </View>
            ))}
            {busy && (
              <View style={[s.aiBubble, s.row, { backgroundColor: colors.background, borderColor: colors.border }]}>
                <ActivityIndicator size="small" color={colors.primary} />
                <Text style={[s.hint, { color: colors.textMuted }]}>يدوّر في البيانات…</Text>
              </View>
            )}
            {error && <Text style={[s.err, { color: colors.danger }]}>{error}</Text>}
          </ScrollView>
          )}

          {Platform.OS === 'web' && orbRect && React.createElement('div', {
            className: 'dtg-orb-fly' + (docked ? '' : ' is-center'),
            'aria-hidden': true,
            style: { left: orbRect.x, top: orbRect.y, width: orbRect.s, height: orbRect.s },
          }, React.createElement(SanadSphere, { state: busy ? 'thinking' : 'idle', size: bigOrb, compact: true }))}

          {voiceOn && (
            <View style={[s.voiceWrap, { backgroundColor: '#070b16', paddingTop: desktop ? 20 : Math.max(20, insets.top + 8), paddingBottom: desktop ? 28 : Math.max(28, insets.bottom + 16) }, Platform.OS === 'web' ? ({ backgroundImage: 'radial-gradient(120% 70% at 50% 38%, #1c2f5c 0%, #0d1530 45%, #070b16 80%)' } as any) : null]}>
              {/* الحالة */}
              <View style={s.vPill}>
                {Platform.OS === 'web' && React.createElement('span', { className: 'dtg-vdot is-' + voiceState, 'aria-hidden': true })}
                <Text style={s.vPillText}>{voiceState === 'listening' ? (micMuted ? 'المايك مكتوم' : 'سند يسمعك') : voiceState === 'thinking' ? 'يفكّر…' : voiceState === 'speaking' ? 'سند يتكلم' : 'اضغط الكرة وتكلّم'}</Text>
              </View>
              <View style={{ flex: 1, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 28 }}>
                <TouchableOpacity onPress={interruptVoice} activeOpacity={0.9} accessibilityLabel={voiceState === 'speaking' ? 'قاطع سند' : 'سند'}>
                  {Platform.OS === 'web'
                    ? React.createElement('div', { className: 'dtg-voice-orb', style: { position: 'relative' } }, React.createElement(SanadSphere, { state: voiceState, size: 190 }))
                    : <Orb size={210} />}
                </TouchableOpacity>
                <View style={s.vCaptions}>
                  {!!voiceLive && <Text style={s.vUser} numberOfLines={2}>«{voiceLive}»</Text>}
                  {!!voiceAnswer && !voiceCard && (
                    <ScrollView style={{ maxHeight: 190, alignSelf: 'stretch' }} contentContainerStyle={{ justifyContent: 'center' }}>
                      <Text style={s.vAnswer}>{voiceAnswer.replace(/\*\*/g, '')}</Text>
                    </ScrollView>
                  )}
                  {!!voiceCard && (
                    <View style={s.vCard}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                        <Text style={s.vCardTitle}>{voiceCard.title}</Text>
                        <TouchableOpacity onPress={() => setVoiceCard(null)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityLabel="إخفاء التفاصيل">
                          <Ionicons name="close" size={18} color="rgba(255,255,255,0.6)" />
                        </TouchableOpacity>
                      </View>
                      {!!voiceCard.summary && <Text style={s.vCardSummary}>{voiceCard.summary}</Text>}
                      <ScrollView style={{ maxHeight: 260 }} showsVerticalScrollIndicator={false}>
                        {voiceCard.rows?.length ? (() => { const num = (v?: string) => Number(String(v ?? '').replace(/[^\d.]/g, '')) || 0; const mx = Math.max(0, ...voiceCard.rows!.map(r => /سنة|درهم|ريال|AED|SAR|EGP|﷼/.test(r.value ?? '') ? num(r.value) : 0)); return voiceCard.rows!.map((r, i) => (
                          <TouchableOpacity key={i} disabled={!r.route} activeOpacity={0.7}
                            onPress={() => { if (!r.route) return; setVoiceMini(true); voiceMiniRef.current = true; setOpen(false); setTimeout(() => router.push(r.route as any), 50); }}
                            style={[s.vRow, i > 0 && s.vRowSep]} accessibilityLabel={r.route ? 'افتح ' + r.title : r.title}>
                            <View style={{ flex: 1, gap: 2 }}>
                              <Text style={s.vRowTitle} numberOfLines={1}>{r.title}</Text>
                              {!!r.sub && <Text style={[s.vRowSub, r.tone === 'danger' && { color: '#ff9b9b' }]} numberOfLines={2}>{r.sub}</Text>}
                              {mx > 0 && num(r.value) > 0 && /سنة|درهم|ريال|AED|SAR|EGP|﷼/.test(r.value ?? '') && (
                                <View style={s.vBarTrack}><View style={[s.vBarFill, { width: `${Math.max(6, (num(r.value) / mx) * 100)}%` as any, backgroundColor: r.tone === 'danger' ? '#ff6b6b' : '#7cb0ff' }]} /></View>
                              )}
                            </View>
                            {!!r.value && <Text style={[s.vRowValue, r.tone === 'danger' && { color: '#ff8a8a' }]} numberOfLines={1}>{r.value}</Text>}
                            {!!r.route && <Ionicons name="chevron-back" size={16} color="rgba(255,255,255,0.4)" />}
                          </TouchableOpacity>
                        )); })() : <Text style={s.vCardText}>{voiceCard.text}</Text>}
                      </ScrollView>
                    </View>
                  )}
                </View>
              </View>
              <View style={s.vControls}>
                <TouchableOpacity onPress={() => { const m = !micMuted; setMicMuted(m); liveRef.current?.setMuted(m); }} style={[s.vBtn, { backgroundColor: micMuted ? '#ffffff' : 'rgba(255,255,255,0.12)' }]} accessibilityLabel={micMuted ? 'شغّل المايك' : 'اكتم المايك'}>
                  <Ionicons name={micMuted ? 'mic-off' : 'mic'} size={28} color={micMuted ? '#070b16' : '#fff'} />
                </TouchableOpacity>
                <TouchableOpacity onPress={endVoice} hitSlop={{ top: 14, bottom: 14, left: 14, right: 14 }} style={[s.vBtn, { backgroundColor: '#e5484d' }]} accessibilityLabel="إنهاء المحادثة الصوتية">
                  <Ionicons name="close" size={32} color="#fff" />
                </TouchableOpacity>
              </View>
              {!!(voiceAnswer || voiceCard) && (
                <TouchableOpacity disabled={!!badSent.v} onPress={() => { logBadAnswer(voiceLive || turnsRef.current[turnsRef.current.length - 2]?.text || '', voiceCard?.text || voiceAnswer, 'voice'); setBadSent(b => ({ ...b, v: true })); setTimeout(() => setBadSent(b => ({ ...b, v: false })), 4000); }}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'center', marginTop: 12, paddingVertical: 6, paddingHorizontal: 12 }} accessibilityLabel="الجواب غلط">
                  <Ionicons name={badSent.v ? 'checkmark' : 'thumbs-down-outline'} size={15} color="rgba(255,255,255,0.55)" />
                  <Text style={{ color: 'rgba(255,255,255,0.55)', fontSize: 12.5 }}>{badSent.v ? 'وصلت ملاحظتك، شكراً' : 'الجواب غلط؟'}</Text>
                </TouchableOpacity>
              )}
              <Text style={[s.disclaimer, { color: 'rgba(255,255,255,0.45)', marginTop: 14 }]}>سند ذكاء اصطناعي وممكن يغلط. تأكد من الأرقام المهمة من صفحاتها.</Text>
            </View>
          )}

          {!notEnabled && !showHistory && !voiceOn && (
            <>
            {snowOn && (
              <TouchableOpacity onPress={() => { setSnowEnabled(false); setSnowOn(false); }} style={[s.snowChip, { borderColor: colors.border, backgroundColor: colors.card }]} accessibilityLabel="إخفاء الثلج">
                <Text style={[s.snowChipText, { color: colors.text }]}>إخفاء الثلج</Text>
                <Ionicons name="close" size={16} color={colors.text} />
              </TouchableOpacity>
            )}
            <View style={[s.inputRow, { borderColor: rec === 'recording' ? colors.danger : colors.border, backgroundColor: colors.card }]}>
              {snowOn && <View pointerEvents="none" nativeID="dtg-frost" style={s.frost} />}
              {snowOn && <View pointerEvents="none" nativeID="dtg-snowcap" style={s.snowCap} />}
              {rec !== 'idle' ? (
                <View style={[s.recInfo]}>
                  {rec === 'recording' ? (
                    <>
                      {Platform.OS === 'web' && React.createElement('span', { className: 'dtg-rec-dot', 'aria-hidden': true })}
                      <Text style={[s.recText, { color: colors.text }]} numberOfLines={2}>{liveText || `أسمعك… ${Math.floor(recSecs / 60)}:${String(recSecs % 60).padStart(2, '0')}`}</Text>
                      <TouchableOpacity onPress={() => stopRec(true)} style={s.iconBtn} accessibilityLabel="إلغاء التسجيل">
                        <Text style={[s.recCancel, { color: colors.textSecondary }]}>إلغاء</Text>
                      </TouchableOpacity>
                    </>
                  ) : (
                    <>
                      <ActivityIndicator size="small" color={colors.primary} />
                      <Text style={[s.recText, { color: colors.textSecondary }]}>أكتب اللي قلته…</Text>
                    </>
                  )}
                </View>
              ) : (
              <TextInput
                value={draft}
                onChangeText={setDraft}
                placeholder="اسألني"
                placeholderTextColor={colors.textMuted}
                style={[s.input, { color: colors.text }]}
                onSubmitEditing={() => ask(draft)}
                returnKeyType="send"
                editable={!busy}
                multiline={false}
              />
              )}
              {canVoice && !draft.trim() && rec === 'idle' ? (
                // مثل ChatGPT: مايك للإملاء، وجنبه زر المحادثة الصوتية
                <>
                  <TouchableOpacity onPress={startRec} disabled={busy} style={s.micPlain} accessibilityLabel="اكتب بالصوت">
                    <Ionicons name="mic-outline" size={25} color={busy ? colors.textMuted : colors.textSecondary} />
                  </TouchableOpacity>
                  <TouchableOpacity onPress={startVoice} disabled={busy} style={[s.send, { backgroundColor: busy ? '#C3C9F7' : '#111827' }]} accessibilityLabel="محادثة صوتية مع سند">
                    {Platform.OS === 'web'
                      ? React.createElement('span', { className: 'dtg-wave', 'aria-hidden': true }, React.createElement('i'), React.createElement('i'), React.createElement('i'), React.createElement('i'))
                      : <Ionicons name="pulse" size={22} color="#fff" />}
                  </TouchableOpacity>
                </>
              ) : canRecord && !draft.trim() && rec !== 'transcribing' ? (
                <TouchableOpacity
                  onPress={rec === 'recording' ? () => stopRec(false) : startRec}
                  disabled={busy}
                  style={[s.send, { backgroundColor: rec === 'recording' ? colors.danger : busy ? '#C3C9F7' : '#5B6CF0' }]}
                  accessibilityLabel={rec === 'recording' ? 'إيقاف وإرسال' : 'اسأل بالصوت'}
                >
                  <Ionicons name={rec === 'recording' ? 'stop' : 'mic'} size={rec === 'recording' ? 20 : 24} color="#fff" />
                </TouchableOpacity>
              ) : rec === 'transcribing' ? null : (
              <TouchableOpacity onPress={() => ask(draft)} disabled={busy || !draft.trim()} style={[s.send, { backgroundColor: busy || !draft.trim() ? '#C3C9F7' : '#5B6CF0' }]} accessibilityLabel="إرسال">
                <Ionicons name="arrow-up" size={24} color="#fff" />
              </TouchableOpacity>
              )}
            </View>
            <Text style={[s.disclaimer, { color: colors.textMuted }]}>سند ذكاء اصطناعي وممكن يغلط. تأكد من الأرقام المهمة من صفحاتها.</Text>
            </>
          )}
        </View>
      )}

      {!(open && !desktop) && (
        <View style={{ position: 'absolute', left: desktop ? 24 : 16, bottom: orbBottom, zIndex: 70 }} pointerEvents="box-none">
          <Orb onPress={() => setOpen(o => !o)} />
        </View>
      )}
    </>
  );
}

const s = StyleSheet.create({
  panel: { position: 'absolute', zIndex: 65, borderWidth: 1, overflow: 'hidden', shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 24, shadowOffset: { width: 0, height: 8 } },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
  backBtn: { width: 50, height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center', shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 12, shadowOffset: { width: 0, height: 4 } },
  title: { fontSize: 19, fontWeight: '800', textAlign: 'right' },
  sub: { fontSize: 14, textAlign: 'right', marginTop: 2 },
  welcome: { alignItems: 'center', gap: 10 },
  welcomeName: { fontSize: 24, fontWeight: '800', textAlign: 'center', marginTop: 22 },
  welcomeText: { fontSize: 16, textAlign: 'center', lineHeight: 26 },
  chipsWrap: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginTop: 18 },
  iconBtn: { padding: 6 },
  hint: { fontSize: 13, textAlign: 'right' },
  chip: { borderWidth: 1, borderRadius: 18, paddingHorizontal: 13, paddingVertical: 8 },
  chipText: { fontSize: 13, textAlign: 'center' },
  userBubble: { alignSelf: 'flex-start', maxWidth: '85%', borderRadius: 16, paddingHorizontal: 12, paddingVertical: 9 },
  aiBubble: { alignSelf: 'stretch', borderRadius: 16, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  msgText: { fontSize: 14, lineHeight: 23, textAlign: 'right' },
  links: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 },
  link: { flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderRadius: 12, paddingHorizontal: 9, paddingVertical: 6, maxWidth: 220 },
  linkText: { fontSize: 12, fontWeight: '600' },
  err: { fontSize: 13, textAlign: 'right' },
  histHead: { fontSize: 13, fontWeight: '700', textAlign: 'right', marginBottom: 4 },
  histEmpty: { fontSize: 14, textAlign: 'center', marginTop: 30, lineHeight: 22 },
  histItem: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderRadius: 14, paddingVertical: 10, paddingHorizontal: 12 },
  histTitle: { fontSize: 15, fontWeight: '600', textAlign: 'right' },
  histMeta: { fontSize: 12, textAlign: 'right', marginTop: 3 },
  recInfo: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, minHeight: 44 },
  recText: { flex: 1, fontSize: 16, textAlign: 'right' },
  recCancel: { fontSize: 14, fontWeight: '600' },
  voiceWrap: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 50, alignItems: 'center' },
  vPill: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 7, paddingHorizontal: 14, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.08)' },
  vPillText: { color: 'rgba(255,255,255,0.85)', fontSize: 14, fontWeight: '600' },
  vCaptions: { alignSelf: 'stretch', alignItems: 'center', gap: 14, marginTop: 34, minHeight: 150 },
  vUser: { color: 'rgba(255,255,255,0.55)', fontSize: 15, lineHeight: 24, textAlign: 'center' },
  vAnswer: { color: '#ffffff', fontSize: 21, lineHeight: 34, textAlign: 'center', fontWeight: '500' },
  vCard: { alignSelf: 'stretch', backgroundColor: 'rgba(255,255,255,0.07)', borderColor: 'rgba(255,255,255,0.12)', borderWidth: 1, borderRadius: 18, padding: 16, gap: 8 },
  vCardTitle: { color: '#fff', fontSize: 16, fontWeight: '700' },
  vCardSummary: { color: 'rgba(255,255,255,0.62)', fontSize: 13, textAlign: 'right' },
  vRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 11 },
  vBarTrack: { height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.08)', marginTop: 5, overflow: 'hidden' },
  vBarFill: { height: 4, borderRadius: 2 },
  vRowSep: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.12)' },
  vRowTitle: { color: '#fff', fontSize: 15, fontWeight: '600', textAlign: 'right' },
  vRowSub: { color: 'rgba(255,255,255,0.6)', fontSize: 12.5, textAlign: 'right' },
  vRowValue: { color: '#fff', fontSize: 14, fontWeight: '700', fontVariant: ['tabular-nums'] },
  vCardText: { color: 'rgba(255,255,255,0.88)', fontSize: 15, lineHeight: 26, textAlign: 'right' },
  vLink: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#fff', paddingVertical: 12, paddingHorizontal: 22, borderRadius: 26, marginBottom: 22 },
  vLinkText: { color: '#070b16', fontSize: 15, fontWeight: '700' },
  miniWrap: { position: 'absolute', left: 14, right: 14, zIndex: 70, alignItems: 'center' },
  miniBar: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#0d1530', borderRadius: 28, paddingVertical: 10, paddingStart: 16, paddingEnd: 8, maxWidth: 520, alignSelf: 'stretch', shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 12, shadowOffset: { width: 0, height: 4 } },
  miniText: { flex: 1, color: '#fff', fontSize: 14, fontWeight: '600' },
  miniEnd: { width: 34, height: 34, borderRadius: 17, backgroundColor: '#e5484d', alignItems: 'center', justifyContent: 'center' },
  disclaimer: { fontSize: 11.5, textAlign: 'center', marginTop: 6, marginBottom: 2, paddingHorizontal: 16, lineHeight: 16 },
  vControls: { flexDirection: 'row', gap: 36, alignItems: 'center', justifyContent: 'center' },
  vBtn: { width: 68, height: 68, borderRadius: 34, alignItems: 'center', justifyContent: 'center' },
  voiceState: { fontSize: 18, fontWeight: '700', textAlign: 'center' },
  voiceLive: { fontSize: 16, textAlign: 'center', lineHeight: 26 },
  micPlain: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  voiceTopClose: { position: 'absolute', top: 14, left: 16, zIndex: 2, paddingVertical: 8, paddingHorizontal: 12 },
  voiceTopCloseText: { fontSize: 16, fontWeight: '700' },
  voiceLag: { fontSize: 12, textAlign: 'center' },
  voiceAnswer: { fontSize: 15, lineHeight: 25, textAlign: 'center' },
  langRow: { flexDirection: 'row', gap: 8 },
  langChip: { borderWidth: 1, borderRadius: 16, paddingVertical: 6, paddingHorizontal: 14 },
  voiceEnd: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center' },
  actions: { flexDirection: 'row', gap: 4, marginTop: 8 },
  actBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingVertical: 5, paddingHorizontal: 8, borderRadius: 10 },
  actText: { fontSize: 12, fontWeight: '600' },
  notice: { borderRadius: 14, padding: 14, gap: 6 },
  noticeTitle: { fontSize: 15, fontWeight: '700', textAlign: 'right' },
  snowCap: { position: 'absolute', top: -11, left: 16, right: 16, height: 13 },
  frost: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: 36, overflow: 'hidden' },
  snowChip: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', marginHorizontal: 20, marginBottom: 14, paddingVertical: 7, paddingHorizontal: 14, borderRadius: 20, borderWidth: 1 },
  snowChipText: { fontSize: 13, fontWeight: '600' },
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 16, marginBottom: 12, marginTop: 6, paddingVertical: 8, paddingHorizontal: 10, borderWidth: 1, borderRadius: 36 },
  input: { flex: 1, paddingHorizontal: 12, paddingVertical: 10, fontSize: 17, textAlign: 'right', ...(Platform.OS === 'web' ? { outlineStyle: 'none' } as any : null) },
  send: { width: 50, height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center' },
});
