/**
 * بطاقة التأمين في صفحة العقد: المبلغ وحالته، وتسجيل الاستلام والرد (مع الخصم وسببه).
 */
import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Modal } from '../ui/Modal';
import { FormInput } from '../forms/FormInput';
import { FormDatePicker } from '../forms/FormDatePicker';
import { CurrencyText } from '../ui/CurrencyText';
import { useAppTheme } from '../../hooks/useAppTheme';
import { formatDate } from '../../data/mockData';
import { router } from 'expo-router';
import {
  DepositService, DEPOSIT_STATUS, DEPOSIT_METHOD_LABEL, cleanDeposit,
  type Deposit, type DepositMethod,
} from '../../domain/services/DepositService';

const today = () => new Date().toISOString().slice(0, 10);

type Props = {
  contract: { id: string; status: string; endDate: string; closedAt?: string; currency?: string; deposit?: Deposit | null };
  canWrite: boolean;
  onSave: (deposit: Deposit | null) => Promise<{ ok: boolean; error?: string }>;
};

export function DepositCard({ contract, canWrite, onSave }: Props) {
  const { colors } = useAppTheme();
  const d = contract.deposit ?? null;
  const [mode, setMode] = useState<null | 'add' | 'receive' | 'settle'>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // حقول النوافذ
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(today());
  const [method, setMethod] = useState<DepositMethod>('cheque');
  const [chequeNo, setChequeNo] = useState('');
  const [returned, setReturned] = useState('');
  const [reason, setReason] = useState('');

  useEffect(() => {
    if (!mode) return;
    setError(null); setDate(today()); setAmount(''); setChequeNo(''); setReason('');
    setMethod('cheque'); setReturned(d ? String(d.amount) : '');
  }, [mode]);

  const save = async (next: Deposit | null) => {
    setBusy(true);
    const r = await onSave(cleanDeposit(next));
    setBusy(false);
    if (r.ok) setMode(null); else setError(r.error ?? 'تعذّر الحفظ.');
  };

  const submit = () => {
    setError(null);
    if (mode === 'add') {
      const r = DepositService.fromForm(amount, false);
      if (!r.ok) return setError(r.error);
      if (!r.value) return setError('اكتب مبلغ التأمين.');
      const rec = DepositService.receive(r.value, { date, method, chequeNumber: chequeNo });
      return rec.ok ? save(rec.value) : setError(rec.error);
    }
    if (!d) return;
    if (mode === 'receive') {
      const r = DepositService.receive(d, { date, method, chequeNumber: chequeNo });
      return r.ok ? save(r.value) : setError(r.error);
    }
    if (mode === 'settle') {
      const r = DepositService.settle(d, { returnedAmount: Number(returned || 0), reason, date });
      return r.ok ? save(r.value) : setError(r.error);
    }
  };

  const toneColor = (t: 'warning' | 'info' | 'success') => t === 'warning' ? colors.warning : t === 'success' ? colors.success : colors.primary;
  const needsSettle = DepositService.needsSettlement({ ...contract, deposit: d ?? undefined });
  const deducted = d ? Math.max(0, d.amount - Number(returned || 0)) : 0;

  const MethodPicker = (
    <View style={styles.methods}>
      {(['cheque', 'cash', 'transfer'] as DepositMethod[]).map(m => (
        <TouchableOpacity key={m} onPress={() => setMethod(m)}
          style={[styles.methodBtn, { borderColor: method === m ? colors.primary : colors.border, backgroundColor: method === m ? colors.accent : 'transparent' }]}>
          <Text style={{ color: method === m ? colors.primary : colors.textSecondary, fontWeight: method === m ? '600' : '400' }}>{DEPOSIT_METHOD_LABEL[m]}</Text>
        </TouchableOpacity>
      ))}
    </View>
  );

  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: needsSettle ? colors.warning : colors.border }]}>
      <View style={styles.head}>
        <Text style={[styles.title, { color: colors.text }]}>التأمين</Text>
        {d && (
          <View style={[styles.chip, { backgroundColor: `${toneColor(DEPOSIT_STATUS[d.status].tone)}1A` }]}>
            <Text style={{ color: toneColor(DEPOSIT_STATUS[d.status].tone), fontSize: 12, fontWeight: '600' }}>{DEPOSIT_STATUS[d.status].label}</Text>
          </View>
        )}
      </View>

      {!d ? (
        <View style={styles.empty}>
          <Text style={{ color: colors.textMuted, fontSize: 13 }}>ما فيه تأمين مسجّل على هذا العقد.</Text>
          {canWrite && (
            <TouchableOpacity onPress={() => setMode('add')} style={[styles.action, { backgroundColor: colors.primary }]}>
              <Ionicons name="add" size={16} color={colors.textInverse} />
              <Text style={[styles.actionText, { color: colors.textInverse }]}>تسجيل تأمين</Text>
            </TouchableOpacity>
          )}
        </View>
      ) : (
        <>
          <CurrencyText amount={d.amount} currency={contract.currency} size={24} color={colors.text} />
          <Text style={{ color: colors.textMuted, fontSize: 13 }}>{DEPOSIT_STATUS[d.status].hint}</Text>

          {d.transferredFromContractId && (
            <TouchableOpacity onPress={() => router.push(`/contract/${d.transferredFromContractId}` as any)}>
              <Text style={[styles.line, { color: colors.secondary }]}>منقول من المستأجر السابق ← عرض عقده</Text>
            </TouchableOpacity>
          )}
          {d.status === 'transferred' && d.transferredToContractId && (
            <TouchableOpacity onPress={() => router.push(`/contract/${d.transferredToContractId}` as any)}>
              <Text style={[styles.line, { color: colors.secondary }]}>
                انتقل للمستأجر الجديد{d.transferredDate ? ` بتاريخ ${formatDate(d.transferredDate)}` : ''} ← عرض عقده
              </Text>
            </TouchableOpacity>
          )}
          {d.receivedDate && !d.transferredFromContractId && (
            <Text style={[styles.line, { color: colors.textSecondary }]}>
              استُلم {formatDate(d.receivedDate)}{d.method ? ` · ${DEPOSIT_METHOD_LABEL[d.method]}` : ''}{d.chequeNumber ? ` رقم ${d.chequeNumber}` : ''}
            </Text>
          )}
          {d.status === 'returned' && (
            <View style={[styles.settleBox, { backgroundColor: colors.surface }]}>
              <View style={styles.settleRow}>
                <Text style={{ color: colors.textMuted }}>رجع للمستأجر</Text>
                <CurrencyText amount={d.returnedAmount ?? 0} currency={contract.currency} size={15} color={colors.text} />
              </View>
              {!!d.deductedAmount && (
                <View style={styles.settleRow}>
                  <Text style={{ color: colors.textMuted }}>انخصم: {d.deductionReason}</Text>
                  <CurrencyText amount={d.deductedAmount} currency={contract.currency} size={15} color={colors.danger} />
                </View>
              )}
              {d.returnedDate && <Text style={{ color: colors.textMuted, fontSize: 12 }}>بتاريخ {formatDate(d.returnedDate)}</Text>}
            </View>
          )}

          {needsSettle && (
            <View style={[styles.alert, { backgroundColor: colors.warningSubtle }]}>
              <Ionicons name="alert-circle-outline" size={16} color={colors.warning} />
              <Text style={{ color: colors.text, fontSize: 13, flex: 1 }}>العقد انتهى والتأمين لسا عندنا. سجّل كم رجع للمستأجر، أو لو المستأجر الجديد دفعه له: أضف عقد الجديد واختر "ينتقل من المستأجر السابق".</Text>
            </View>
          )}

          {canWrite && d.status === 'pending' && (
            <TouchableOpacity onPress={() => setMode('receive')} style={[styles.action, { backgroundColor: colors.primary }]}>
              <Ionicons name="checkmark" size={16} color={colors.textInverse} />
              <Text style={[styles.actionText, { color: colors.textInverse }]}>استلمت التأمين</Text>
            </TouchableOpacity>
          )}
          {canWrite && d.status === 'held' && (
            <TouchableOpacity onPress={() => setMode('settle')} style={[styles.action, { backgroundColor: needsSettle ? colors.primary : 'transparent', borderWidth: needsSettle ? 0 : 1, borderColor: colors.border }]}>
              <Ionicons name="return-down-back-outline" size={16} color={needsSettle ? colors.textInverse : colors.text} />
              <Text style={[styles.actionText, { color: needsSettle ? colors.textInverse : colors.text }]}>رد التأمين للمستأجر</Text>
            </TouchableOpacity>
          )}
        </>
      )}

      <Modal
        visible={!!mode}
        onClose={() => setMode(null)}
        scrollable
        title={mode === 'settle' ? 'رد التأمين' : mode === 'receive' ? 'استلام التأمين' : 'تسجيل تأمين'}
        footer={
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <TouchableOpacity onPress={submit} disabled={busy} style={[styles.btn, { flex: 2, backgroundColor: busy ? colors.border : colors.primary }]}>
              <Text style={[styles.btnText, { color: colors.textInverse }]}>{busy ? 'جاري الحفظ…' : 'حفظ'}</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setMode(null)} style={[styles.btn, { flex: 1, borderWidth: 1, borderColor: colors.border }]}>
              <Text style={[styles.btnText, { color: colors.text }]}>إلغاء</Text>
            </TouchableOpacity>
          </View>
        }
      >
        {mode === 'add' && (
          <FormInput label="مبلغ التأمين" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" icon="shield-checkmark-outline" required placeholder="مثال: 5000" />
        )}
        {(mode === 'add' || mode === 'receive') && (
          <>
            <Text style={[styles.fieldLabel, { color: colors.text }]}>كيف استلمته؟</Text>
            {MethodPicker}
            {method === 'cheque' && <FormInput label="رقم الشيك" value={chequeNo} onChangeText={setChequeNo} icon="barcode-outline" required />}
            <FormDatePicker label="تاريخ الاستلام" value={date} onChange={setDate} required />
          </>
        )}
        {mode === 'settle' && d && (
          <>
            <View style={[styles.settleBox, { backgroundColor: colors.surface }]}>
              <View style={styles.settleRow}>
                <Text style={{ color: colors.textMuted }}>مبلغ التأمين</Text>
                <CurrencyText amount={d.amount} currency={contract.currency} size={16} color={colors.text} />
              </View>
            </View>
            <FormInput label="كم رجع للمستأجر؟" value={returned} onChangeText={setReturned} keyboardType="decimal-pad" icon="cash-outline" required />
            {deducted > 0 && (
              <>
                <View style={[styles.settleRow, { paddingHorizontal: 4 }]}>
                  <Text style={{ color: colors.textMuted }}>الخصم</Text>
                  <CurrencyText amount={deducted} currency={contract.currency} size={15} color={colors.danger} />
                </View>
                <FormInput label="سبب الخصم" value={reason} onChangeText={setReason} placeholder="أضرار، فواتير كهرباء، إيجار متأخر..." icon="document-text-outline" required />
              </>
            )}
            <FormDatePicker label="تاريخ الرد" value={date} onChange={setDate} required />
          </>
        )}
        {error && <Text style={{ color: colors.danger, fontSize: 13 }}>{error}</Text>}
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { marginHorizontal: 16, marginBottom: 8, borderWidth: 1, borderRadius: 12, padding: 14, gap: 8 },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { fontSize: 15, fontWeight: '700' },
  chip: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  empty: { gap: 10 },
  line: { fontSize: 13 },
  action: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 11, borderRadius: 10, marginTop: 4 },
  actionText: { fontSize: 14, fontWeight: '600' },
  settleBox: { borderRadius: 10, padding: 12, gap: 6 },
  settleRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  alert: { flexDirection: 'row', gap: 8, alignItems: 'center', padding: 10, borderRadius: 10 },
  methods: { flexDirection: 'row', gap: 8 },
  methodBtn: { flex: 1, alignItems: 'center', paddingVertical: 10, borderRadius: 10, borderWidth: 1 },
  fieldLabel: { fontSize: 14, fontWeight: '500' },
  btn: { paddingVertical: 13, borderRadius: 10, alignItems: 'center' },
  btnText: { fontSize: 15, fontWeight: '600' },
});
