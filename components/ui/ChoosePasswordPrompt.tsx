/**
 * بعد أول دخول بالكود: اقتراح يختار كلمة مرور (اختياري).
 * - "احفظ": تنحفظ، وبعدها يدخل بالكود + كلمة المرور.
 * - "لا، خلّني بالكود": ما نسأله مرة ثانية.
 * - إغلاق: نسأله المرة الجاية.
 */
import React, { useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet, ActivityIndicator } from 'react-native';
import { updatePassword } from 'firebase/auth';
import { doc, setDoc } from 'firebase/firestore';
import { Modal } from './Modal';
import { useApp } from '../../context/AppProvider';
import { useAppTheme } from '../../hooks/useAppTheme';
import { getFirebaseAuth, db } from '../../lib/firebase';
import { formatInviteCode } from '../../lib/invites';

export function ChoosePasswordPrompt() {
  const { currentUser, isAuthenticated } = useApp() as any;
  const { colors } = useAppTheme();
  const [dismissed, setDismissed] = useState(false);
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const show = isAuthenticated && !!currentUser?.loginCode && currentUser?.pwChosen === false && !dismissed;
  if (!show) return null;

  const mark = (v: boolean) => setDoc(doc(db, 'users', currentUser.id), { pwChosen: v }, { merge: true }).catch(() => {});

  const save = async () => {
    if (pw.length < 6) { setErr('6 أحرف أو أرقام على الأقل'); return; }
    setBusy(true); setErr('');
    try {
      const u = getFirebaseAuth()?.currentUser;
      if (!u) throw new Error('no-user');
      await updatePassword(u, pw);
      await mark(true);
      setDismissed(true);
    } catch (e: any) {
      setErr(e?.code === 'auth/requires-recent-login' ? 'سجّل خروج وادخل بالكود مرة ثانية، وبعدها اختر كلمة المرور.' : 'ما قدرنا نحفظها. جرّب مرة ثانية.');
    } finally { setBusy(false); }
  };

  return (
    <Modal visible onClose={() => setDismissed(true)} title="أهلاً فيك 👋" scrollable
      footer={
        <View style={{ gap: 8 }}>
          <TouchableOpacity onPress={save} disabled={busy} style={[styles.btn, { backgroundColor: colors.primary }]}>
            {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.btnText}>احفظ كلمة المرور</Text>}
          </TouchableOpacity>
          <TouchableOpacity onPress={() => { mark(true); setDismissed(true); }} style={styles.skip}>
            <Text style={[styles.skipText, { color: colors.textSecondary }]}>لا، خلّني أدخل بالكود بس</Text>
          </TouchableOpacity>
        </View>
      }>
      <Text style={[styles.p, { color: colors.text }]}>
        دخلت بالكود <Text style={{ fontWeight: '700' }}>{formatInviteCode(currentUser.loginCode)}</Text>. احفظه عندك، لأنك تدخل فيه كل مرة.
      </Text>
      <Text style={[styles.p, { color: colors.textSecondary }]}>
        تبي تحمي حسابك بكلمة مرور؟ هذا اختياري. لو اخترت وحدة، تدخل بعدين بالكود وكلمة المرور.
      </Text>
      <TextInput value={pw} onChangeText={v => { setPw(v); setErr(''); }} secureTextEntry placeholder="كلمة مرور جديدة (6 على الأقل)"
        placeholderTextColor={colors.textMuted}
        style={[styles.input, { color: colors.text, borderColor: err ? colors.danger : colors.border, backgroundColor: colors.surface }]} />
      {!!err && <Text style={{ color: colors.danger, fontSize: 13, textAlign: 'right' }}>{err}</Text>}
    </Modal>
  );
}

const styles = StyleSheet.create({
  p: { fontSize: 15, lineHeight: 24, textAlign: 'right' },
  input: { height: 50, borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, fontSize: 16, textAlign: 'right' },
  btn: { height: 50, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  btnText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  skip: { alignItems: 'center', padding: 10 },
  skipText: { fontSize: 14, fontWeight: '600' },
});
