/**
 * بطاقة استلام الوحدة في صفحة العقد: تاريخ الاستلام، نموذج الاستلام في منصة إيجار
 * ومهلته (تنبيه قبل ما تنتهي)، حالة الوحدة، وصور حالتها.
 */
import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Modal } from '../ui/Modal';
import { FormInput } from '../forms/FormInput';
import { FormDatePicker } from '../forms/FormDatePicker';
import { AttachmentPanel } from '../features/AttachmentPanel';
import { useAppTheme } from '../../hooks/useAppTheme';
import { formatDate } from '../../data/mockData';
import {
  HandoverService, cleanHandover, type Handover, type HandoverCondition,
} from '../../domain/services/HandoverService';

const today = () => new Date().toISOString().slice(0, 10);

type Props = {
  contract: { id: string; startDate?: string; handover?: Handover | null; registration?: { system?: string; number?: string } | null };
  canWrite: boolean;
  onSave: (handover: Handover | null) => Promise<{ ok: boolean; error?: string }>;
};

export function HandoverCard({ contract, canWrite, onSave }: Props) {
  const { colors } = useAppTheme();
  const h = contract.handover ?? null;
  const st = HandoverService.state(h, today());

  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [received, setReceived]   = useState('');
  const [ejarNo, setEjarNo]       = useState('');
  const [deadline, setDeadline]   = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [condition, setCondition] = useState<HandoverCondition>('good');
  const [notes, setNotes]         = useState('');

  useEffect(() => {
    if (!open) return;
    setError(null);
    setReceived(h?.receivedDate ?? contract.startDate ?? today());
    setEjarNo(h?.ejarContractNo ?? (contract.registration?.system === 'ejar' ? contract.registration?.number ?? '' : ''));
    setDeadline(h?.formDeadline ?? '');
    setSubmitted(h?.formSubmitted ?? false);
    setCondition(h?.condition ?? 'good');
    setNotes(h?.notes ?? '');
  }, [open]);

  const save = async (next: Handover) => {
    setBusy(true);
    const r = await onSave(cleanHandover(next));
    setBusy(false);
    if (r.ok) setOpen(false); else setError(r.error ?? 'تعذّر الحفظ.');
    return r.ok;
  };

  const submit = () => {
    const next: Handover = {
      receivedDate: received,
      ejarContractNo: ejarNo,
      formDeadline: deadline,
      formSubmitted: submitted,
      formSubmittedDate: submitted ? (h?.formSubmittedDate ?? today()) : undefined,
      condition,
      notes,
    };
    const err = HandoverService.validate(next);
    if (err) return setError(err);
    save(next);
  };

  const markSubmitted = () => h && save({ ...h, formSubmitted: true, formSubmittedDate: today() });

  // حالة النموذج: نص ولون
  const badge = (() => {
    switch (st.kind) {
      case 'submitted':   return { label: 'تعبّى النموذج', color: colors.success };
      case 'due':         return { label: st.daysLeft === 0 ? 'المهلة تنتهي اليوم' : `باقي ${st.daysLeft} ${st.daysLeft === 1 ? 'يوم' : 'أيام'}`, color: colors.danger };
      case 'open':        return { label: `باقي ${st.daysLeft} يوم`, color: colors.warning };
      case 'expired':     return { label: 'انتهت المهلة', color: colors.textMuted };
      case 'no_deadline': return { label: 'النموذج ما تعبّى', color: colors.warning };
      default:            return null;
    }
  })();
  const urgent = st.kind === 'due';

  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: urgent ? colors.danger : colors.border }]}>
      <View style={styles.head}>
        <Text style={[styles.title, { color: colors.text }]}>استلام الوحدة</Text>
        {badge && (
          <View style={[styles.chip, { backgroundColor: `${badge.color}1A` }]}>
            <Text style={{ color: badge.color, fontSize: 12, fontWeight: '600' }}>{badge.label}</Text>
          </View>
        )}
      </View>

      {!h ? (
        <View style={{ gap: 10 }}>
          <Text style={{ color: colors.textMuted, fontSize: 13 }}>
            سجّل متى استلم المستأجر الوحدة، ومهلة نموذج الاستلام في إيجار، عشان يجيك تنبيه قبل ما تنتهي.
          </Text>
          {canWrite ? (
            <TouchableOpacity onPress={() => setOpen(true)} style={[styles.action, { backgroundColor: colors.primary }]}>
              <Ionicons name="key-outline" size={16} color={colors.textInverse} />
              <Text style={[styles.actionText, { color: colors.textInverse }]}>تسجيل الاستلام</Text>
            </TouchableOpacity>
          ) : (
            <View style={[styles.alert, { backgroundColor: colors.surface }]}>
              <Ionicons name="lock-closed-outline" size={16} color={colors.textMuted} />
              <Text style={{ color: colors.textMuted, fontSize: 13, flex: 1 }}>
                حسابك الحالي للعرض بس، أو أنت في وضع معاينة المالك. التسجيل يكون من حساب المدير.
              </Text>
            </View>
          )}
        </View>
      ) : (
        <>
          <Row label="استلم الوحدة" value={formatDate(h.receivedDate)} colors={colors} />
          {!!h.ejarContractNo && <Row label="رقم العقد في إيجار" value={h.ejarContractNo} colors={colors} />}
          {!!h.formDeadline && <Row label="مهلة نموذج الاستلام" value={formatDate(h.formDeadline)} colors={colors} />}
          {h.formSubmitted && h.formSubmittedDate && <Row label="تعبّى النموذج" value={formatDate(h.formSubmittedDate)} colors={colors} />}
          <Row
            label="حالة الوحدة"
            value={h.condition === 'issues' ? 'فيها ملاحظات' : 'جيدة'}
            valueColor={h.condition === 'issues' ? colors.warning : colors.success}
            colors={colors}
          />
          {!!h.notes && (
            <View style={[styles.noteBox, { backgroundColor: colors.surface }]}>
              <Text style={{ color: colors.textSecondary, fontSize: 13, lineHeight: 21 }}>{h.notes}</Text>
            </View>
          )}

          {urgent && (
            <View style={[styles.alert, { backgroundColor: colors.dangerSubtle }]}>
              <Ionicons name="alarm-outline" size={16} color={colors.danger} />
              <Text style={{ color: colors.text, fontSize: 13, flex: 1 }}>
                لو ما تعبّى النموذج قبل المهلة، إيجار تعتمد إن الوحدة استُلمت بحالة جيدة.
              </Text>
            </View>
          )}

          {canWrite && (
            <View style={styles.actions}>
              {!h.formSubmitted && (
                <TouchableOpacity onPress={markSubmitted} disabled={busy} style={[styles.action, { flex: 1, backgroundColor: colors.primary }]}>
                  <Ionicons name="checkmark" size={16} color={colors.textInverse} />
                  <Text style={[styles.actionText, { color: colors.textInverse }]}>تعبّى النموذج</Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity onPress={() => setOpen(true)} style={[styles.action, { flex: 1, borderWidth: 1, borderColor: colors.border }]}>
                <Ionicons name="create-outline" size={16} color={colors.text} />
                <Text style={[styles.actionText, { color: colors.text }]}>تعديل</Text>
              </TouchableOpacity>
            </View>
          )}
        </>
      )}

      {/* صور حالة الوحدة — مرفقات العقد من نوع "صور استلام الوحدة" */}
      <View style={[styles.photos, { borderTopColor: colors.border }]}>
        <AttachmentPanel entityType="contract" entityId={contract.id} onlyCategory="handover" title="صور حالة الوحدة" compact addLabel="إضافة صور حالة الوحدة" />
      </View>

      <Modal
        visible={open}
        onClose={() => setOpen(false)}
        scrollable
        title="استلام الوحدة"
        footer={
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <TouchableOpacity onPress={submit} disabled={busy} style={[styles.btn, { flex: 2, backgroundColor: busy ? colors.border : colors.primary }]}>
              <Text style={[styles.btnText, { color: colors.textInverse }]}>{busy ? 'جاري الحفظ…' : 'حفظ'}</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setOpen(false)} style={[styles.btn, { flex: 1, borderWidth: 1, borderColor: colors.border }]}>
              <Text style={[styles.btnText, { color: colors.text }]}>إلغاء</Text>
            </TouchableOpacity>
          </View>
        }
      >
        <FormDatePicker label="تاريخ استلام الوحدة" value={received} onChange={setReceived} required />
        <FormInput label="رقم العقد في منصة إيجار" value={ejarNo} onChangeText={setEjarNo} keyboardType="number-pad" icon="document-text-outline" placeholder="مثال: 10993866368" />
        <FormDatePicker label="آخر موعد لتعبئة نموذج الاستلام" value={deadline} onChange={setDeadline} />
        <Text style={[styles.hint, { color: colors.textMuted }]}>تلقاه في رسالة إيجار. يجيك تنبيه قبل المهلة بـ 3 أيام.</Text>

        <Text style={[styles.fieldLabel, { color: colors.text }]}>تعبّى النموذج؟</Text>
        <View style={styles.choices}>
          {[{ v: false, l: 'لسا' }, { v: true, l: 'إيه، تعبّى' }].map(o => (
            <TouchableOpacity key={String(o.v)} onPress={() => setSubmitted(o.v)}
              style={[styles.choice, { borderColor: submitted === o.v ? colors.primary : colors.border, backgroundColor: submitted === o.v ? colors.accent : 'transparent' }]}>
              <Text style={{ color: submitted === o.v ? colors.primary : colors.textSecondary, fontWeight: submitted === o.v ? '600' : '400' }}>{o.l}</Text>
            </TouchableOpacity>
          ))}
        </View>

        <Text style={[styles.fieldLabel, { color: colors.text }]}>حالة الوحدة عند الاستلام</Text>
        <View style={styles.choices}>
          {([['good', 'جيدة'], ['issues', 'فيها ملاحظات']] as [HandoverCondition, string][]).map(([v, l]) => (
            <TouchableOpacity key={v} onPress={() => setCondition(v)}
              style={[styles.choice, { borderColor: condition === v ? colors.primary : colors.border, backgroundColor: condition === v ? colors.accent : 'transparent' }]}>
              <Text style={{ color: condition === v ? colors.primary : colors.textSecondary, fontWeight: condition === v ? '600' : '400' }}>{l}</Text>
            </TouchableOpacity>
          ))}
        </View>
        <FormInput label="ملاحظات" value={notes} onChangeText={setNotes} multiline placeholder="مثلاً: كسر في باب المطبخ، المكيف ما يبرد..." icon="create-outline" />
        {error && <Text style={{ color: colors.danger, fontSize: 13 }}>{error}</Text>}
      </Modal>
    </View>
  );
}

function Row({ label, value, colors, valueColor }: { label: string; value: string; colors: any; valueColor?: string }) {
  return (
    <View style={styles.row}>
      <Text style={{ color: colors.textMuted, fontSize: 13 }}>{label}</Text>
      <Text style={{ color: valueColor ?? colors.text, fontSize: 14, fontWeight: '500' }}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { marginHorizontal: 16, marginBottom: 8, borderWidth: 1, borderRadius: 12, padding: 14, gap: 8 },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { fontSize: 15, fontWeight: '700' },
  chip: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 2 },
  alert: { flexDirection: 'row', gap: 8, alignItems: 'center', padding: 10, borderRadius: 10 },
  actions: { flexDirection: 'row', gap: 8 },
  action: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 11, borderRadius: 10, marginTop: 4 },
  actionText: { fontSize: 14, fontWeight: '600' },
  noteBox: { borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8 },
  photos: { borderTopWidth: 1, marginTop: 4, paddingTop: 12 },
  hint: { fontSize: 12, marginTop: -4 },
  fieldLabel: { fontSize: 14, fontWeight: '500' },
  choices: { flexDirection: 'row', gap: 8 },
  choice: { flex: 1, alignItems: 'center', paddingVertical: 10, borderRadius: 10, borderWidth: 1 },
  btn: { paddingVertical: 13, borderRadius: 10, alignItems: 'center' },
  btnText: { fontSize: 15, fontWeight: '600' },
});
