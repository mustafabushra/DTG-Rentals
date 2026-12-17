/**
 * أسماء المستأجرين والعقارات الحالية جاهزة للنسخ — عشان تتسجّل بصوت سند (كل اسم في سطر).
 * سند يشيّك أي اسم له تسجيل في public/sanad/names وينطقه، والباقي يطلع مكتوب بس.
 */
import React, { useMemo, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useApp } from '../../context/AppProvider';
import { useAppTheme } from '../../hooks/useAppTheme';

export function VoiceNamesCard() {
  const { colors } = useAppTheme();
  const { tenants, contracts, properties } = useApp() as any;
  const [copied, setCopied] = useState(false);
  const text = useMemo(() => {
    const active = new Set((contracts ?? []).filter((c: any) => c.status === 'active').map((c: any) => c.tenantId));
    const tn = (tenants ?? []).filter((t: any) => active.has(t.id)).map((t: any) => String(t.name || '').trim()).filter(Boolean);
    const pn = (properties ?? []).map((p: any) => String(p.name || '').trim()).filter(Boolean);
    return [...new Set([...tn, ...pn])].map(x => x + '.').join('\n');
  }, [tenants, contracts, properties]);
  const count = text ? text.split('\n').length : 0;
  const copy = async () => {
    try { await (navigator as any).clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch {}
  };
  return (
    <View style={[st.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <Text style={[st.title, { color: colors.text }]}>أسماء للتسجيل بصوت سند</Text>
      <Text style={[st.sub, { color: colors.textSecondary }]}>
        المستأجرين الحاليين والعقارات ({count} اسم). انسخها وولّدها بنفس صوت سند، كل اسم في سطر، وأرسل الملف عشان سند ينطق الأسماء.
      </Text>
      <TouchableOpacity onPress={copy} style={[st.btn, { backgroundColor: colors.primary }]} disabled={!count}>
        <Ionicons name={copied ? 'checkmark' : 'copy-outline'} size={18} color="#fff" />
        <Text style={st.btnText}>{copied ? 'انسخت' : 'انسخ الأسماء'}</Text>
      </TouchableOpacity>
    </View>
  );
}

const st = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 16, padding: 16, marginTop: 16, gap: 10 },
  title: { fontSize: 16, fontWeight: '700', textAlign: 'right' },
  sub: { fontSize: 13, lineHeight: 21, textAlign: 'right' },
  btn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 12, borderRadius: 12 },
  btnText: { color: '#fff', fontSize: 15, fontWeight: '700' },
});
