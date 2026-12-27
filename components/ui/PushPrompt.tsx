/**
 * طلب تفعيل الإشعارات أول ما يفتح التطبيق (بدل ما يدوّر عليه في الإعدادات).
 * الآيفون ما يسمح يطلع طلب الإذن إلا من ضغطة زر، فنطلّع بطاقة صغيرة فيها زر "فعّل".
 * تطلع بس لو: التطبيق مثبّت (في الآيفون)، والإذن لسه ما انطلب، وما ضغط "لاحقاً" خلال أسبوع.
 */
import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Platform } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useApp } from '../../context/AppProvider';
import { useAppTheme } from '../../hooks/useAppTheme';
import { pushState, enablePush } from '../../lib/push';
import { reportError } from '../../lib/errorReporter';

const KEY = 'dtg-push-ask';
const WEEK = 7 * 864e5;

export function PushPrompt() {
  const { isAuthenticated, previewing, currentUser, dataLoading } = useApp() as any;
  const { colors } = useAppTheme();
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    if (Platform.OS !== 'web' || !isAuthenticated || previewing || dataLoading) return;
    let t: any;
    try {
      if (pushState() !== 'default') return;
      if (localStorage.getItem('dtg-push-on')) return;
      if (Date.now() - Number(localStorage.getItem(KEY) || 0) < WEEK) return;
      t = setTimeout(() => setShow(true), 6000);
    } catch { return; }
    return () => clearTimeout(t);
  }, [isAuthenticated, previewing, dataLoading]);

  if (!show) return null;
  const later = () => { try { localStorage.setItem(KEY, String(Date.now())); } catch {} setShow(false); };
  // أي نتيجة غير النجاح: نعرض السبب، نأجّل البطاقة أسبوع، ونقفلها لحالها بعد ثواني (ما تعلق على الشاشة)
  const fail = (text: string) => {
    setMsg(text);
    try { localStorage.setItem(KEY, String(Date.now())); } catch {}
    setTimeout(() => setShow(false), 6000);
  };
  const enable = async () => {
    if (busy) return;
    setBusy(true); setMsg(null);
    try {
      const err = await enablePush({ id: currentUser.id, role: currentUser.role, ownerId: currentUser.ownerId });
      if (err) fail(err);
      else { setMsg('تم ✓ بيوصلك تنبيه الدفعات والعقود على جوالك.'); setTimeout(() => setShow(false), 2200); }
    } catch (e: any) {
      reportError(e, 'push-enable');
      fail(`ما زبط التفعيل (${String(e?.name || e?.message || e).slice(0, 60)}). جرّب من الإعدادات ← الإشعارات.`);
    }
    setBusy(false);
  };

  return (
    <View pointerEvents="box-none" style={st.wrap}>
      <View style={[st.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <View style={st.row}>
          <View style={[st.icon, { backgroundColor: colors.primary + '1f' }]}>
            <Ionicons name="notifications" size={22} color={colors.primary} />
          </View>
          <View style={{ flex: 1, gap: 3 }}>
            <Text style={[st.title, { color: colors.text }]}>فعّل الإشعارات</Text>
            <Text style={[st.body, { color: colors.textSecondary }]}>{msg ?? 'عشان يوصلك تنبيه لما تستحق دفعة أو يقرب عقد ينتهي، حتى والتطبيق مسكّر.'}</Text>
          </View>
        </View>
        {!msg && (
          <View style={st.btns}>
            <TouchableOpacity onPress={later} style={[st.btn, { borderColor: colors.border }]} accessibilityLabel="لاحقاً">
              <Text style={[st.btnText, { color: colors.textSecondary }]}>لاحقاً</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={enable} disabled={busy} style={[st.btn, { backgroundColor: colors.primary, borderColor: colors.primary, flex: 1.4 }]} accessibilityLabel="فعّل الإشعارات">
              <Text style={[st.btnText, { color: '#fff' }]}>{busy ? 'لحظة…' : 'فعّل'}</Text>
            </TouchableOpacity>
          </View>
        )}
      </View>
    </View>
  );
}

const st = StyleSheet.create({
  wrap: { position: 'absolute', top: 0, left: 0, right: 0, alignItems: 'center', paddingTop: 54, paddingHorizontal: 16, zIndex: 80 },
  card: { width: '100%', maxWidth: 440, borderWidth: 1, borderRadius: 18, padding: 16, gap: 14, shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 20, shadowOffset: { width: 0, height: 8 } },
  row: { flexDirection: 'row', gap: 12, alignItems: 'center' },
  icon: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 16, fontWeight: '800', textAlign: 'right' },
  body: { fontSize: 13.5, lineHeight: 20, textAlign: 'right' },
  btns: { flexDirection: 'row', gap: 10 },
  btn: { flex: 1, borderWidth: 1, borderRadius: 12, paddingVertical: 11, alignItems: 'center' },
  btnText: { fontSize: 15, fontWeight: '700' },
});
