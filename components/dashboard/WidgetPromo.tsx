/**
 * بطاقة في الرئيسية تعرّف مستخدمي الآيفون بالويدجت (كانت مخفية داخل الإعدادات).
 * تطلع للآيفون بس، وتختفي للأبد لما يضغط × أو يفتح صفحة التركيب.
 */
import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Platform } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useAppTheme } from '../../hooks/useAppTheme';

const KEY = 'dtg-widget-promo-done';

export function WidgetPromo() {
  const { colors } = useAppTheme();
  const [show, setShow] = useState(false);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof navigator === 'undefined') return;
    const ios = /iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && (navigator as any).maxTouchPoints > 1);
    let done = false;
    try { done = !!localStorage.getItem(KEY); } catch {}
    setShow(ios && !done);
  }, []);

  if (!show) return null;
  const close = () => { try { localStorage.setItem(KEY, '1'); } catch {} setShow(false); };
  const open = () => { close(); window.open('/widget/', '_blank'); };

  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={[styles.icon, { backgroundColor: colors.accent }]}>
        <Ionicons name="grid-outline" size={22} color={colors.primary} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[styles.title, { color: colors.text }]}>أرقامك على شاشة الآيفون</Text>
        <Text style={[styles.sub, { color: colors.textMuted }]}>ويدجت يعرض المتأخرات والشيكات بدون ما تفتح التطبيق. يركب بدقيقتين.</Text>
        <TouchableOpacity onPress={open} style={[styles.btn, { backgroundColor: colors.primary }]} accessibilityRole="button">
          <Text style={[styles.btnText, { color: colors.textInverse }]}>ركّب الويدجت</Text>
        </TouchableOpacity>
      </View>
      <TouchableOpacity onPress={close} style={styles.x} accessibilityLabel="إخفاء">
        <Ionicons name="close" size={18} color={colors.textMuted} />
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, borderWidth: 1, borderRadius: 14, padding: 14 },
  icon: { width: 42, height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 15, fontWeight: '700' },
  sub: { fontSize: 13, lineHeight: 20 },
  btn: { alignSelf: 'flex-start', marginTop: 8, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 10 },
  btnText: { fontSize: 13, fontWeight: '700' },
  x: { padding: 4 },
});
