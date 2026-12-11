/**
 * الكرة العائمة للمساعد الذكي — تظهر فوق الشريط السفلي (جوال) أو في الزاوية (كمبيوتر).
 * الضغط عليها يفتح محادثة: أسئلة جاهزة، أو سؤال حر، والجواب من بيانات التطبيق
 * اللي يحق للمستخدم يشوفها فقط. للقراءة فقط — ما ينفّذ أي إجراء.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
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
import { askAI } from '../../lib/aiEngine';
import type { ChatTurn } from '../../lib/assistantClient';

const ORB_SIZE = 54;

const EXTRA_RULES = [
  '',
  'قواعد إضافية للمحادثة السريعة:',
  '- اكتب بلهجة سعودية بسيطة وواضحة، وجمل قصيرة.',
  '- لا تستخدم جداول. استخدم نقاط قصيرة تبدأ بـ "- ".',
  '- اذكر اسم المستأجر أو العقار كما هو مكتوب في البيانات بالضبط.',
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
function Rich({ text, color, bold }: { text: string; color: string; bold: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g).filter(Boolean);
  return (
    <Text style={[s.msgText, { color }]}>
      {parts.map((p, i) => p.startsWith('**') && p.endsWith('**')
        ? <Text key={i} style={{ fontWeight: '700', color: bold }}>{p.slice(2, -2)}</Text>
        : <Text key={i}>{p}</Text>)}
    </Text>
  );
}

function Orb({ onPress, size = ORB_SIZE }: { onPress?: () => void; size?: number }) {
  if (Platform.OS !== 'web') {
    return (
      <TouchableOpacity onPress={onPress} style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: '#2F6BFF' }} />
    );
  }
  // كرة زجاجية مضيئة (DOM مباشرة عشان التدرّجات والتوهّج)
  return React.createElement('div', {
    onClick: onPress,
    role: onPress ? 'button' : undefined,
    'aria-label': onPress ? 'اسأل المساعد' : undefined,
    tabIndex: onPress ? 0 : undefined,
    onKeyDown: onPress ? (e: any) => { if (e.key === 'Enter' || e.key === ' ') onPress(); } : undefined,
    className: 'dtg-orb',
    style: { width: size, height: size },
  });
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
@media (prefers-reduced-motion: reduce){.dtg-orb,.dtg-orb::after{animation:none}}
`;

export function AiOrb() {
  const { colors } = useAppTheme();
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const desktop = width >= 1024;
  const app = useApp();
  const { properties, units, contracts, tenants, payments, bookings, isOwner, previewing, isAuthenticated, isAdmin, systemSettings } = app as any;

  const { open: drawerOpen } = useSidebar();
  const [open, setOpen]   = useState(false);
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy]   = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notEnabled, setNotEnabled] = useState(false);
  const scrollRef = useRef<ScrollView>(null);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined' || document.getElementById('dtg-orb-css')) return;
    const st = document.createElement('style');
    st.id = 'dtg-orb-css'; st.textContent = ORB_CSS;
    document.head.appendChild(st);
  }, []);

  const context = useMemo(
    () => open ? buildContext(
      { properties, units, contracts, tenants, payments, bookings: bookings ?? [] },
      { currency: systemSettings?.currency ?? 'SAR', detail: 'named', maxRows: 80 },
    ) : '',
    [open, properties, units, contracts, tenants, payments, bookings, systemSettings?.currency],
  );

  if (!isAuthenticated || (drawerOpen && !desktop)) return null;
  // في الجوال: بس في صفحات الأقسام (ما نغطي أزرار الحفظ في النماذج)
  if (!desktop && !shouldShowBottomBar(pathname)) return null;
  const p = pathname.replace('/(tabs)', '');
  if (p.startsWith('/login') || p.startsWith('/register') || p.startsWith('/assistant')) return null;

  const gap = typeof window !== 'undefined' ? ((window as any).__dtgBottomGap ?? 0) : 0;
  const padBottom = gap > 0 ? Math.max(0, insets.bottom - gap) : insets.bottom;
  const orbBottom = desktop ? 24 : 60 + padBottom + 14;

  const ownerMode = isOwner || previewing;
  const suggestions = ownerMode ? OWNER_SUGGESTIONS : STAFF_SUGGESTIONS;

  const scrollEnd = () => setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 60);

  const ask = async (q0: string) => {
    const q = q0.trim();
    if (!q || busy) return;
    setError(null); setDraft('');
    const history = turns;
    setTurns(prev => [...prev, { role: 'user', text: q }]);
    setBusy(true); scrollEnd();
    // الرد يظهر وهو ينكتب (بث)، فما ينتظر المستخدم الرد كامل
    let streaming = false;
    const onDelta = (full: string) => {
      if (!streaming) { streaming = true; setBusy(false); setTurns(prev => [...prev, { role: 'model', text: full }]); }
      else setTurns(prev => { const n = prev.slice(); n[n.length - 1] = { role: 'model', text: full }; return n; });
      scrollRef.current?.scrollToEnd({ animated: false });
    };
    const res = await askAI({ system: ASSISTANT_SYSTEM + EXTRA_RULES, context, question: q, history, onDelta });
    setBusy(false);
    if (res.ok) {
      setTurns(prev => {
        const n = prev.slice();
        if (streaming) n[n.length - 1] = { role: 'model', text: res.answer }; else n.push({ role: 'model', text: res.answer });
        return n;
      });
    } else if (res.code === 'NOT_ENABLED') { setNotEnabled(true); setTurns(prev => prev.slice(0, -1)); }
    else {
      if (streaming) setTurns(prev => prev.slice(0, -1));
      setError(res.message);
    }
    scrollEnd();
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
    ? { left: 24, bottom: 24 + ORB_SIZE + 14, width: 400, height: 580, borderRadius: 20 }
    : { left: 0, right: 0, bottom: 0, height: '82%' as any, borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingBottom: padBottom };

  return (
    <>
      {open && !desktop && (
        <TouchableOpacity activeOpacity={1} onPress={() => setOpen(false)} style={[StyleSheet.absoluteFillObject, { backgroundColor: colors.overlay, zIndex: 60 }]} accessibilityLabel="إغلاق المساعد" />
      )}

      {open && (
        <View style={[s.panel, panelStyle, { backgroundColor: colors.card, borderColor: colors.border }]} accessibilityViewIsModal>
          <View style={[s.head, { borderBottomColor: colors.border }]}>
            <Orb size={30} />
            <View style={{ flex: 1 }}>
              <Text style={[s.title, { color: colors.text }]}>اسأل عن عقاراتك</Text>
              <Text style={[s.sub, { color: colors.textMuted }]}>يجاوب من بيانات التطبيق، وما يغيّر شي</Text>
            </View>
            {turns.length > 0 && (
              <TouchableOpacity onPress={() => { setTurns([]); setError(null); }} style={s.iconBtn} accessibilityLabel="محادثة جديدة">
                <Ionicons name="refresh-outline" size={20} color={colors.textSecondary} />
              </TouchableOpacity>
            )}
            <TouchableOpacity onPress={() => setOpen(false)} style={s.iconBtn} accessibilityLabel="إغلاق">
              <Ionicons name="close" size={22} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <ScrollView ref={scrollRef} style={{ flex: 1 }} contentContainerStyle={{ padding: 14, gap: 10 }} keyboardShouldPersistTaps="handled">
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
              <>
                <Text style={[s.hint, { color: colors.textSecondary }]}>جرّب سؤال من هذي، أو اكتب سؤالك:</Text>
                {suggestions.map(q => (
                  <TouchableOpacity key={q} onPress={() => ask(q)} style={[s.chip, { borderColor: colors.border, backgroundColor: colors.background }]}>
                    <Ionicons name="chatbubble-ellipses-outline" size={16} color={colors.primary} />
                    <Text style={[s.chipText, { color: colors.text }]}>{q}</Text>
                  </TouchableOpacity>
                ))}
              </>
            ) : turns.map((t, i) => t.role === 'user' ? (
              <View key={i} style={[s.userBubble, { backgroundColor: colors.primary }]}>
                <Text style={[s.msgText, { color: '#fff' }]}>{t.text}</Text>
              </View>
            ) : (
              <View key={i} style={[s.aiBubble, { backgroundColor: colors.background, borderColor: colors.border }]}>
                <Rich text={t.text} color={colors.text} bold={colors.text} />
                {linksFor(t.text).length > 0 && (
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

          {!notEnabled && (
            <View style={[s.inputRow, { borderTopColor: colors.border }]}>
              <TextInput
                value={draft}
                onChangeText={setDraft}
                placeholder="اكتب سؤالك…"
                placeholderTextColor={colors.textMuted}
                style={[s.input, { color: colors.text, backgroundColor: colors.background, borderColor: colors.border }]}
                onSubmitEditing={() => ask(draft)}
                returnKeyType="send"
                editable={!busy}
                multiline={false}
              />
              <TouchableOpacity onPress={() => ask(draft)} disabled={busy || !draft.trim()} style={[s.send, { backgroundColor: colors.primary, opacity: busy || !draft.trim() ? 0.4 : 1 }]} accessibilityLabel="إرسال">
                <Ionicons name="arrow-up" size={20} color="#fff" />
              </TouchableOpacity>
            </View>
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
  head: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 12, borderBottomWidth: 1 },
  title: { fontSize: 16, fontWeight: '700', textAlign: 'right' },
  sub: { fontSize: 12, textAlign: 'right', marginTop: 2 },
  iconBtn: { padding: 6 },
  hint: { fontSize: 13, textAlign: 'right' },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 11 },
  chipText: { fontSize: 14, flex: 1, textAlign: 'right' },
  userBubble: { alignSelf: 'flex-start', maxWidth: '85%', borderRadius: 16, paddingHorizontal: 12, paddingVertical: 9 },
  aiBubble: { alignSelf: 'stretch', borderRadius: 16, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  msgText: { fontSize: 14, lineHeight: 23, textAlign: 'right' },
  links: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 },
  link: { flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderRadius: 12, paddingHorizontal: 9, paddingVertical: 6, maxWidth: 220 },
  linkText: { fontSize: 12, fontWeight: '600' },
  err: { fontSize: 13, textAlign: 'right' },
  notice: { borderRadius: 14, padding: 14, gap: 6 },
  noticeTitle: { fontSize: 15, fontWeight: '700', textAlign: 'right' },
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderTopWidth: 1 },
  input: { flex: 1, borderWidth: 1, borderRadius: 22, paddingHorizontal: 14, paddingVertical: 10, fontSize: 15, textAlign: 'right' },
  send: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
});
