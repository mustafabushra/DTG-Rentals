/**
 * نافذة "جديد في التطبيق": تطلع مرة وحدة لكل مستخدم بعد كل تحديث فيه ميزة جديدة.
 * لإضافة ميزة جديدة: زِد إصدار في RELEASES (أحدث واحد أول) بـ id جديد — تطلع للكل مرة وحدة.
 */
import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Modal as RNModal, ScrollView, Platform } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router, usePathname } from 'expo-router';
import { useApp } from '../../context/AppProvider';
import { useAppTheme } from '../../hooks/useAppTheme';

type Item = { icon: keyof typeof Ionicons.glyphMap; title: string; text: string; cta?: string; action?: 'sanad' | string };
const RELEASES: { id: string; title: string; items: Item[] }[] = [
  {
    id: '2026-12-16',
    title: 'جديد في التطبيق',
    items: [
      { icon: 'snow', title: 'ثلج الشتاء', text: 'ندف خفيفة تنزل على الشاشة أيام الشتاء. لو ما تبيها، طفّها من الإعدادات.', cta: 'الإعدادات', action: '/settings' },
    ],
  },
  {
    id: '2026-12-13b',
    title: 'جديد في التطبيق',
    items: [
      { icon: 'notifications', title: 'إشعارات على جوالك', text: 'ملخص الصبح الساعة 9 وتذكير العصر الساعة 4: الشيكات اللي تتودع، والمتأخرات، والعقود اللي تنتهي.', cta: 'فعّلها من الإعدادات', action: '/settings' },
    ],
  },
  {
    id: '2026-12-13',
    title: 'جديد في التطبيق',
    items: [
      { icon: 'sparkles', title: 'سند، مساعدك الذكي', text: 'اسأله عن المتأخرين والشيكات والتحصيل، ويرد عليك من بياناتك على طول.', cta: 'اسأل سند', action: 'sanad' },
      { icon: 'mic', title: 'كلّمه بصوتك', text: 'اضغط زر الموجات جنب المايك، وتكلّم معه كأنه مكالمة.', cta: 'جرّب', action: 'sanad' },
      { icon: 'flash', title: 'يفتح بلمحة', text: 'التطبيق صار يفتح على طول ببياناتك، والجديد ينزل بالخلفية.' },
      { icon: 'archive', title: 'أرشيف العقود القديمة', text: 'العقود والمستأجرين السابقين صاروا في الإعدادات ← الأرشيف، والقوائم فيها الحالي بس.', cta: 'افتح الأرشيف', action: '/archive' },
    ],
  },
];

const KEY = 'dtg-whatsnew-seen';

export function openSanad() {
  try { window.dispatchEvent(new Event('dtg-open-sanad')); } catch {}
}

export function WhatsNew() {
  const { isAuthenticated } = useApp() as any;
  const { colors } = useAppTheme();
  const pathname = usePathname() ?? '';
  const [show, setShow] = useState(false);
  // كل الإصدارات اللي ما شافها (الأحدث أول) في نافذة وحدة
  const [seen, setSeen] = useState('');
  const unseen = RELEASES.filter(r => r.id > seen);
  const rel = { id: RELEASES[0].id, title: 'جديد في التطبيق', items: unseen.flatMap(r => r.items) };

  useEffect(() => {
    if (!isAuthenticated || Platform.OS !== 'web') return;
    if (/^\/(login|register|about|auth)/.test(pathname)) return;
    let sv = '';
    try { sv = localStorage.getItem(KEY) || ''; } catch {}
    setSeen(sv);
    if (sv >= RELEASES[0].id) return;
    const t = setTimeout(() => setShow(true), 1500); // بعد ما تستقر الشاشة
    return () => clearTimeout(t);
  }, [isAuthenticated, pathname]);

  const close = () => { setShow(false); try { localStorage.setItem(KEY, rel.id); } catch {} };
  const run = (it: Item) => {
    close();
    if (it.action === 'sanad') setTimeout(openSanad, 250);
    else if (it.action) router.push(it.action as any);
  };

  if (!show) return null;
  return (
    <RNModal transparent visible animationType="fade" onRequestClose={close}>
      <View style={st.backdrop}>
        <View style={[st.sheet, { backgroundColor: colors.card }]}>
          <View style={st.head}>
            <View style={[st.badge, { backgroundColor: '#D4BC8A22' }]}>
              <Ionicons name="gift-outline" size={26} color="#B8975A" />
            </View>
            <Text style={[st.title, { color: colors.text }]}>{rel.title}</Text>
          </View>
          <ScrollView style={{ maxHeight: 420 }} contentContainerStyle={{ gap: 14, paddingVertical: 6 }}>
            {rel.items.map((it, i) => (
              <View key={i} style={st.item}>
                <View style={[st.icon, { backgroundColor: colors.primary + '14' }]}>
                  <Ionicons name={it.icon} size={20} color={colors.primary} />
                </View>
                <View style={{ flex: 1, gap: 3 }}>
                  <Text style={[st.itemTitle, { color: colors.text }]}>{it.title}</Text>
                  <Text style={[st.itemText, { color: colors.textSecondary }]}>{it.text}</Text>
                  {it.cta && (
                    <TouchableOpacity onPress={() => run(it)} style={st.cta}>
                      <Text style={[st.ctaText, { color: colors.primary }]}>{it.cta}</Text>
                    </TouchableOpacity>
                  )}
                </View>
              </View>
            ))}
          </ScrollView>
          <TouchableOpacity onPress={close} style={[st.ok, { backgroundColor: colors.primary }]}>
            <Text style={st.okText}>تمام</Text>
          </TouchableOpacity>
        </View>
      </View>
    </RNModal>
  );
}

const st = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(5,15,30,0.55)', alignItems: 'center', justifyContent: 'center', padding: 20 },
  sheet: { width: '100%', maxWidth: 420, borderRadius: 22, padding: 20, gap: 14 },
  head: { alignItems: 'center', gap: 10 },
  badge: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 20, fontWeight: '800', textAlign: 'center' },
  item: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  icon: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  itemTitle: { fontSize: 15, fontWeight: '700', textAlign: 'right' },
  itemText: { fontSize: 13.5, lineHeight: 21, textAlign: 'right' },
  cta: { alignSelf: 'flex-start', paddingVertical: 4 },
  ctaText: { fontSize: 14, fontWeight: '700' },
  ok: { borderRadius: 14, paddingVertical: 14, alignItems: 'center' },
  okText: { color: '#fff', fontSize: 16, fontWeight: '700' },
});
