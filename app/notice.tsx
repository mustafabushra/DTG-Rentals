/**
 * المدير يكتب رسالة تطلع لكل المستخدمين (مثلاً وقت التحديثات)، ويشغّلها ويطفّيها.
 */
import React, { useState } from 'react';
import { setOne, getActiveOrgId } from '../lib/firestoreService';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, Switch } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useApp } from '../context/AppProvider';
import { useAppTheme } from '../hooks/useAppTheme';
import { AppHeader } from '../components/ui/AppHeader';
import { FormInput } from '../components/forms/FormInput';

const PRESETS = [
  { text: 'نشتغل الحين على تحديث للتطبيق 🛠️ ممكن تلاحظ بطء بسيط أو تغيّر في بعض الصفحات. شكراً لصبركم.', tone: 'warning' as const },
  { text: 'نزل تحديث جديد للتطبيق ✨ لو ما ظهر لك، سكّر التطبيق وافتحه من جديد.', tone: 'info' as const },
];

export default function NoticeScreen() {
  const { colors } = useAppTheme();
  const { systemSettings, updateSystemSettings, isAdmin } = useApp() as any;
  const cur = systemSettings?.notice ?? { enabled: false, text: '', tone: 'info' };
  const [text, setText] = useState<string>(cur.text ?? '');
  const [tone, setTone] = useState<'info' | 'warning'>(cur.tone ?? 'info');
  const [enabled, setEnabled] = useState<boolean>(!!cur.enabled);
  const [saved, setSaved] = useState(false);
  // إرسالها كإشعار على الجوال بعد (توصل خلال 5 إلى 10 دقائق للي مفعّلين الإشعارات)
  const [asPush, setAsPush] = useState(true);
  const [pushMsg, setPushMsg] = useState('');
  const sendPush = async () => {
    const body = text.trim();
    if (!body) return;
    try {
      const id = `m${Date.now().toString(36)}`;
      await setOne(getActiveOrgId(), 'pushOutbox', id, { title: 'DTG Rentals', body: body.slice(0, 300), url: '/', sent: false, createdAt: new Date().toISOString() } as any);
      setPushMsg('الإشعار في الطريق — يوصل جوالاتهم خلال 5 إلى 10 دقائق.');
    } catch { setPushMsg('ما انرسل الإشعار. جرّب مرة ثانية.'); }
  };

  if (!isAdmin) return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <AppHeader title="رسالة للمستخدمين" />
      <Text style={{ color: colors.textMuted, textAlign: 'center', marginTop: 24 }}>هذي الصفحة لمدير النظام بس.</Text>
    </View>
  );

  const save = async (on = enabled) => {
    await updateSystemSettings({ notice: { enabled: on && !!text.trim(), text: text.trim(), tone } });
    setSaved(true); setTimeout(() => setSaved(false), 1800);
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <AppHeader title="رسالة للمستخدمين" rightText={{ label: 'حفظ', onPress: () => save() }} />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={[styles.hint, { color: colors.textMuted }]}>
          الرسالة تطلع لكل المستخدمين تحت الصفحة (وفوق في الكمبيوتر)، وكل واحد يقدر يخفيها لنفسه. لو غيّرت النص ترجع تطلع للكل.
        </Text>

        <View style={[styles.row, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text style={[styles.label, { color: colors.text }]}>إظهار الرسالة الحين</Text>
          <Switch value={enabled} onValueChange={v => { setEnabled(v); save(v); }} />
        </View>

        <Text style={[styles.label, { color: colors.text }]}>رسائل جاهزة</Text>
        {PRESETS.map(p => (
          <TouchableOpacity key={p.text} onPress={() => { setText(p.text); setTone(p.tone); }}
            style={[styles.preset, { borderColor: colors.border, backgroundColor: colors.card }]}>
            <Ionicons name={p.tone === 'warning' ? 'construct-outline' : 'sparkles-outline'} size={16} color={colors.primary} />
            <Text style={{ flex: 1, color: colors.text, fontSize: 13, lineHeight: 20 }}>{p.text}</Text>
          </TouchableOpacity>
        ))}

        <FormInput label="نص الرسالة" value={text} onChangeText={setText} multiline placeholder="اكتب رسالتك..." icon="chatbubble-outline" />

        <Text style={[styles.label, { color: colors.text }]}>نوعها</Text>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {([['info', 'معلومة'], ['warning', 'تنبيه / صيانة']] as const).map(([v, l]) => (
            <TouchableOpacity key={v} onPress={() => setTone(v)}
              style={[styles.choice, { borderColor: tone === v ? colors.primary : colors.border, backgroundColor: tone === v ? colors.accent : 'transparent' }]}>
              <Text style={{ color: tone === v ? colors.primary : colors.textSecondary, fontWeight: tone === v ? '700' : '400' }}>{l}</Text>
            </TouchableOpacity>
          ))}
        </View>

        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.label, { color: colors.text }]}>أرسلها إشعار على الجوال بعد</Text>
            <Text style={{ color: colors.textSecondary, fontSize: 12, textAlign: 'right' }}>توصل خلال 5 إلى 10 دقائق للي مفعّلين الإشعارات</Text>
          </View>
          <Switch value={asPush} onValueChange={setAsPush} />
        </View>

        <TouchableOpacity onPress={() => { setEnabled(true); save(true); if (asPush) sendPush(); }} disabled={!text.trim()}
          style={[styles.btn, { backgroundColor: colors.primary, opacity: text.trim() ? 1 : 0.4 }]}>
          <Text style={{ color: colors.textInverse, fontWeight: '700', fontSize: 15 }}>نشر الرسالة للكل</Text>
        </TouchableOpacity>
        {enabled && (
          <TouchableOpacity onPress={() => { setEnabled(false); save(false); }} style={[styles.btn, { borderWidth: 1, borderColor: colors.border }]}>
            <Text style={{ color: colors.text, fontWeight: '600', fontSize: 15 }}>إخفاء الرسالة عن الكل</Text>
          </TouchableOpacity>
        )}
        <TouchableOpacity onPress={sendPush} disabled={!text.trim()} style={[styles.btn, { borderWidth: 1, borderColor: colors.primary, opacity: text.trim() ? 1 : 0.4 }]}>
          <Text style={{ color: colors.primary, fontWeight: '700', fontSize: 15 }}>أرسل إشعار جوال بس (بدون رسالة داخل التطبيق)</Text>
        </TouchableOpacity>
        {saved && <Text style={{ color: colors.success, textAlign: 'center' }}>انحفظ ✓</Text>}
        {!!pushMsg && <Text style={{ color: colors.textSecondary, textAlign: 'center' }}>{pushMsg}</Text>}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 12, paddingBottom: 48, width: '100%', maxWidth: 720, alignSelf: 'center' },
  hint: { fontSize: 13, lineHeight: 21 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderWidth: 1, borderRadius: 12, padding: 14 },
  label: { fontSize: 14, fontWeight: '600' },
  preset: { flexDirection: 'row', gap: 10, alignItems: 'flex-start', borderWidth: 1, borderRadius: 12, padding: 12 },
  choice: { flex: 1, alignItems: 'center', paddingVertical: 10, borderRadius: 10, borderWidth: 1 },
  btn: { alignItems: 'center', paddingVertical: 13, borderRadius: 12 },
});
