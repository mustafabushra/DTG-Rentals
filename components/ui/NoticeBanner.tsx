/**
 * رسالة عامة لكل المستخدمين (مثل: "نشتغل على تحديث") — يكتبها المدير من أقسام النظام.
 * تطلع فوق كل الصفحات، ويقدر المستخدم يخفيها لنفس الرسالة.
 */
import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useApp } from '../../context/AppProvider';
import { useAppTheme } from '../../hooks/useAppTheme';

export function NoticeBanner({ topInset = true }: { topInset?: boolean }) {
  const { systemSettings, isAuthenticated } = useApp() as any;
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const n = systemSettings?.notice;
  const key = n?.text ? `dtg-notice-hide-${n.text.length}-${n.text.slice(0, 40)}` : '';
  const [hidden, setHidden] = useState(false);
  useEffect(() => { try { setHidden(!!key && !!localStorage.getItem(key)); } catch { setHidden(false); } }, [key]);

  if (!isAuthenticated || !n?.enabled || !n.text?.trim() || hidden) return null;
  const warn = n.tone === 'warning';
  const fg = warn ? colors.warning : colors.primary;
  return (
    <View style={[styles.bar, { backgroundColor: warn ? colors.warningSubtle : colors.accent, borderBottomColor: colors.border, paddingTop: (topInset ? insets.top : 0) + 10 }]}>
      <Ionicons name={warn ? 'construct-outline' : 'information-circle-outline'} size={18} color={fg} />
      <Text style={[styles.text, { color: colors.text }]}>{n.text.trim()}</Text>
      <TouchableOpacity onPress={() => { try { localStorage.setItem(key, '1'); } catch {} setHidden(true); }} accessibilityLabel="إخفاء الرسالة" style={{ padding: 4 }}>
        <Ionicons name="close" size={18} color={colors.textMuted} />
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingBottom: 10, borderBottomWidth: 1 },
  text: { flex: 1, fontSize: 14, lineHeight: 21, fontWeight: '500' },
});
