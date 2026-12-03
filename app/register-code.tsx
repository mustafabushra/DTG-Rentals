/**
 * الدخول بالكود: يكتب الكود اللي وصله ويدخل مباشرة — بدون إيميل ولا كلمة مرور.
 * بعد أول دخول يطلع له اقتراح يختار كلمة مرور (اختياري).
 */
import React, { useState } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet,
  KeyboardAvoidingView, Platform, Image, ActivityIndicator, TextInput,
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Theme } from '../constants/Theme';
import { enterWithCode, normalizeInviteCode, formatInviteCode } from '../lib/invites';
import { useAppTheme } from '../hooks/useAppTheme';

export default function RegisterCodeScreen() {
  const insets = useSafeAreaInsets();
  const { colors } = useAppTheme();
  const params = useLocalSearchParams<{ code?: string }>();

  const [code, setCode] = useState(params.code ? formatInviteCode(String(params.code)) : '');
  const [showPw, setShowPw] = useState(false);
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const onCode = (v: string) => {
    const n = normalizeInviteCode(v).slice(0, 6);
    setCode(n.length > 3 ? `${n.slice(0, 3)}-${n.slice(3)}` : n);
    setError('');
  };
  const ready = normalizeInviteCode(code).length === 6;

  const submit = async () => {
    if (!ready || loading) return;
    setLoading(true); setError('');
    try {
      await enterWithCode(code, showPw ? password : undefined);
      // التنقّل يتكفّل به onAuthChange
    } catch (e: any) {
      const msg = String(e?.message ?? '');
      setError(msg || 'تعذّر الدخول. تأكد من الكود وجرّب مرة ثانية.');
      if (/كلمة مرور/.test(msg)) setShowPw(true);
    } finally {
      setLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <View style={styles.topBg} />
        <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled"
          contentContainerStyle={[styles.content, { paddingTop: insets.top + 40, paddingBottom: insets.bottom + 32 }]}>
          <View style={styles.logoSection}>
            <Image source={require('../assets/images/icon.png')} style={styles.logo} resizeMode="contain" />
            <Text style={styles.title}>الدخول بالكود</Text>
            <Text style={styles.subtitle}>اكتب الكود اللي وصلك وادخل مباشرة</Text>
          </View>

          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.label, { color: colors.textSecondary }]}>الكود</Text>
            <TextInput
              value={code}
              onChangeText={onCode}
              placeholder="ABC-7K9"
              placeholderTextColor={colors.textMuted}
              autoCapitalize="characters"
              autoCorrect={false}
              autoFocus={!params.code}
              maxLength={7}
              onSubmitEditing={submit}
              style={[styles.codeInput, { color: colors.text, borderColor: error ? colors.danger : colors.border, backgroundColor: colors.surface }]}
            />

            {showPw ? (
              <View style={{ gap: 6 }}>
                <Text style={[styles.label, { color: colors.textSecondary }]}>كلمة المرور (لو اخترت وحدة)</Text>
                <TextInput value={password} onChangeText={v => { setPassword(v); setError(''); }} secureTextEntry
                  placeholder="اتركها فاضية لو ما اخترت كلمة مرور" placeholderTextColor={colors.textMuted}
                  onSubmitEditing={submit}
                  style={[styles.pwInput, { color: colors.text, borderColor: colors.border, backgroundColor: colors.surface }]} />
              </View>
            ) : (
              <TouchableOpacity onPress={() => setShowPw(true)}>
                <Text style={[styles.link, { color: colors.secondary }]}>اخترت كلمة مرور قبل؟</Text>
              </TouchableOpacity>
            )}

            {!!error && (
              <View style={[styles.errorBox, { backgroundColor: colors.dangerSubtle }]}>
                <Ionicons name="alert-circle-outline" size={16} color={colors.danger} />
                <Text style={[styles.errorText, { color: colors.danger }]}>{error}</Text>
              </View>
            )}

            <TouchableOpacity onPress={submit} disabled={!ready || loading} activeOpacity={0.85}
              style={[styles.btn, { backgroundColor: ready ? '#0F2A47' : colors.border }]}>
              {loading ? <ActivityIndicator color="#fff" /> : <Text style={styles.btnText}>دخول</Text>}
            </TouchableOpacity>
          </View>

          <TouchableOpacity onPress={() => router.replace('/login')} style={{ alignSelf: 'center', padding: 12 }}>
            <Text style={[styles.link, { color: colors.textSecondary }]}>عندك إيميل وكلمة مرور؟ سجّل دخول من هنا</Text>
          </TouchableOpacity>
        </ScrollView>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  topBg: { position: 'absolute', top: 0, left: 0, right: 0, height: 300, backgroundColor: '#071729', borderBottomLeftRadius: 28, borderBottomRightRadius: 28 },
  content: { paddingHorizontal: 20, width: '100%', maxWidth: 460, alignSelf: 'center' },
  logoSection: { alignItems: 'center', marginBottom: 22, gap: 6 },
  logo: { width: 72, height: 72, borderRadius: 18 },
  title: { color: '#fff', fontSize: 24, fontWeight: '700', marginTop: 8 },
  subtitle: { color: 'rgba(255,255,255,0.7)', fontSize: 14 },
  card: { borderRadius: 18, borderWidth: 1, padding: 20, gap: 12, ...Theme.shadow.md },
  label: { fontSize: 13, fontWeight: '600', textAlign: 'right' },
  codeInput: { height: 64, borderWidth: 1.5, borderRadius: 14, fontSize: 28, fontWeight: '700', letterSpacing: 6, textAlign: 'center', writingDirection: 'ltr' },
  pwInput: { height: 50, borderWidth: 1, borderRadius: 12, fontSize: 16, paddingHorizontal: 14, textAlign: 'right' },
  link: { fontSize: 13, fontWeight: '600', textAlign: 'center' },
  errorBox: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderRadius: 10 },
  errorText: { flex: 1, fontSize: 13, textAlign: 'right' },
  btn: { height: 52, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  btnText: { color: '#fff', fontSize: 17, fontWeight: '700' },
});
