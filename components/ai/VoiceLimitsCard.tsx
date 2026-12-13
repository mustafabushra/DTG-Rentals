/**
 * ضبط صوت سند (جوجل الطبيعي) + الحدود الشهرية + استهلاك هالشهر — للمدير.
 * الحدود تمنع أي فاتورة: صوت جوجل ما يتعدى 900 ألف حرف (المجاني عند جوجل مليون)، وأسئلة سند لها حد.
 */
import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Linking } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { FormInput } from '../forms/FormInput';
import { useAppTheme } from '../../hooks/useAppTheme';
import { getActiveOrgId, setOne } from '../../lib/firestoreService';
import { loadUsage, limits, DEFAULT_LIMITS, type VoiceSettings } from '../../lib/usage';

export function VoiceLimitsCard() {
  const { colors } = useAppTheme();
  const [s, setS] = useState<VoiceSettings>({});
  const [usage, setUsage] = useState({ aiRequests: 0, ttsChars: 0 });
  const [key, setKey] = useState('');
  const [ai, setAi] = useState('');
  const [tts, setTts] = useState('');
  const [msg, setMsg] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    loadUsage(true).then(c => {
      if (!c) return;
      setS(c.settings); setUsage(c.usage);
      const l = limits(c.settings);
      setAi(String(l.aiMonthly)); setTts(String(l.ttsCharsMonthly));
    }).catch(() => {});
  }, []);

  const save = async () => {
    setSaving(true); setMsg('');
    const next: VoiceSettings = {
      ...s,
      ...(key.trim() ? { ttsKey: key.trim() } : {}),
      aiMonthly: Math.max(1, Number(ai) || DEFAULT_LIMITS.aiMonthly),
      ttsCharsMonthly: Math.min(1_000_000, Math.max(1, Number(tts) || DEFAULT_LIMITS.ttsCharsMonthly)),
    };
    try {
      await setOne(getActiveOrgId(), 'settings', 'voice', next as any);
      setS(next); setKey(''); setMsg('انحفظ.');
      await loadUsage(true);
    } catch { setMsg('ما انحفظ. جرّب مرة ثانية.'); }
    setSaving(false);
  };
  const removeKey = async () => {
    const { ttsKey, ...rest } = s;
    try { await setOne(getActiveOrgId(), 'settings', 'voice', rest as any); setS(rest); setMsg('انشال المفتاح — سند يتكلم بصوت الجوال.'); await loadUsage(true); } catch {}
  };

  const l = limits(s);
  const pct = (a: number, b: number) => Math.min(100, Math.round((a / Math.max(1, b)) * 100));

  return (
    <View style={[st.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <Text style={[st.title, { color: colors.text }]}>صوت سند والحدود الشهرية</Text>

      <Text style={[st.label, { color: colors.textSecondary }]}>استهلاك هالشهر</Text>
      <Row label="أسئلة سند" value={`${usage.aiRequests.toLocaleString('en')} من ${l.aiMonthly.toLocaleString('en')}`} pct={pct(usage.aiRequests, l.aiMonthly)} colors={colors} />
      <Row label="صوت جوجل (حروف)" value={`${usage.ttsChars.toLocaleString('en')} من ${l.ttsCharsMonthly.toLocaleString('en')}`} pct={pct(usage.ttsChars, l.ttsCharsMonthly)} colors={colors} />
      <Text style={[st.hint, { color: colors.textMuted }]}>
        لما يوصل أي واحد للحد يوقف لين أول الشهر الجاي: سند يوقف، والصوت يرجع لصوت الجوال المجاني. فما تطلع فاتورة.
      </Text>

      <View style={st.statusRow}>
        <Ionicons name={s.ttsKey ? 'checkmark-circle' : 'ellipse-outline'} size={18} color={s.ttsKey ? colors.success : colors.textMuted} />
        <Text style={{ color: s.ttsKey ? colors.success : colors.textSecondary, fontSize: 14 }}>
          {s.ttsKey ? 'صوت جوجل الطبيعي مفعّل' : 'سند يتكلم بصوت الجوال (مجاني)'}
        </Text>
      </View>
      <FormInput label={s.ttsKey ? 'مفتاح جديد لصوت جوجل (اتركه فاضي للإبقاء)' : 'مفتاح Google Cloud Text-to-Speech'} value={key} onChangeText={setKey} placeholder="AIza..." icon="key-outline" secureTextEntry />
      <TouchableOpacity style={st.link} onPress={() => Linking.openURL('https://console.cloud.google.com/apis/library/texttospeech.googleapis.com').catch(() => {})}>
        <Ionicons name="open-outline" size={15} color={colors.secondary} />
        <Text style={{ color: colors.secondary, fontSize: 13 }}>فعّل Text-to-Speech وسوّ مفتاح</Text>
      </TouchableOpacity>
      <FormInput label="حد أسئلة سند في الشهر" value={ai} onChangeText={setAi} keyboardType="number-pad" icon="chatbubbles-outline" />
      <FormInput label="حد حروف الصوت في الشهر (أقصى 1,000,000)" value={tts} onChangeText={setTts} keyboardType="number-pad" icon="volume-high-outline" />

      <TouchableOpacity style={[st.save, { backgroundColor: colors.success }]} onPress={save} disabled={saving}>
        <Text style={st.saveText}>{saving ? 'جارٍ الحفظ...' : 'حفظ'}</Text>
      </TouchableOpacity>
      {!!s.ttsKey && (
        <TouchableOpacity onPress={removeKey} style={{ alignSelf: 'center', padding: 8 }}>
          <Text style={{ color: colors.danger, fontSize: 13 }}>شيل مفتاح الصوت</Text>
        </TouchableOpacity>
      )}
      {!!msg && <Text style={[st.hint, { color: colors.textSecondary, textAlign: 'center' }]}>{msg}</Text>}
    </View>
  );
}

function Row({ label, value, pct, colors }: { label: string; value: string; pct: number; colors: any }) {
  return (
    <View style={{ gap: 6, marginBottom: 10 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Text style={{ color: colors.text, fontSize: 14 }}>{label}</Text>
        <Text style={{ color: colors.textSecondary, fontSize: 13 }}>{value}</Text>
      </View>
      <View style={{ height: 6, borderRadius: 3, backgroundColor: colors.border, overflow: 'hidden' }}>
        <View style={{ width: `${pct}%`, height: '100%', backgroundColor: pct >= 90 ? colors.danger : pct >= 70 ? colors.warning : colors.success }} />
      </View>
    </View>
  );
}

const st = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 16, padding: 16, gap: 8, marginTop: 20 },
  title: { fontSize: 17, fontWeight: '700', textAlign: 'right', marginBottom: 6 },
  label: { fontSize: 13, fontWeight: '600', textAlign: 'right' },
  hint: { fontSize: 12, lineHeight: 19, textAlign: 'right' },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8 },
  link: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: -4, marginBottom: 6 },
  save: { borderRadius: 12, paddingVertical: 13, alignItems: 'center', marginTop: 4 },
  saveText: { color: '#fff', fontSize: 15, fontWeight: '700' },
});
