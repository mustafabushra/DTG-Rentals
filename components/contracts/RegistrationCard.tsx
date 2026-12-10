/**
 * بطاقة التوثيق الرسمي في صفحة العقد: جهة التوثيق حسب الدولة (إيجار، إيجاري، ...)
 * ورقمها، ونوع العقد ودورة السداد بنفس مسميات المنصات.
 */
import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useAppTheme } from '../../hooks/useAppTheme';
import { formatDate } from '../../data/mockData';
import {
  REGISTRATION, USAGE_LABEL, suggestSystem, paymentCycleLabel, vatNote,
  type ContractRegistration, type ContractUsage,
} from '../../domain/services/RegistrationService';

type Props = {
  contract: { id: string; currency?: string; installmentsCount?: number; usage?: ContractUsage; registration?: ContractRegistration | null; handover?: { ejarContractNo?: string } | null };
  location?: string;
  canWrite: boolean;
};

export function RegistrationCard({ contract, location, canWrite }: Props) {
  const { colors } = useAppTheme();
  const system = contract.registration?.system ?? suggestSystem(contract.currency, location);
  const meta = REGISTRATION[system];
  // رقم إيجار ممكن يكون انسجّل من بطاقة الاستلام قبل
  const number = contract.registration?.number ?? (system === 'ejar' ? contract.handover?.ejarContractNo : undefined);
  const note = vatNote(contract.usage, contract.currency);

  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={styles.head}>
        <Text style={[styles.title, { color: colors.text }]}>التوثيق الرسمي</Text>
        <View style={[styles.chip, { backgroundColor: colors.accent }]}>
          <Text style={{ color: colors.primary, fontSize: 12, fontWeight: '600' }}>{meta.name}</Text>
        </View>
      </View>

      <Row label={meta.numberLabel} value={number ?? 'ما انسجّل'} muted={!number} colors={colors} />
      {!!contract.registration?.date && <Row label="تاريخ التوثيق" value={formatDate(contract.registration.date)} colors={colors} />}
      <Row label="نوع العقد" value={contract.usage ? USAGE_LABEL[contract.usage] : 'سكني'} colors={colors} />
      <Row label="دورة السداد" value={paymentCycleLabel(contract.installmentsCount)} colors={colors} />
      {note && <Text style={{ color: colors.textMuted, fontSize: 12 }}>{note}</Text>}

      {canWrite && !number && (
        <TouchableOpacity onPress={() => router.push(`/edit-contract/${contract.id}` as any)} style={[styles.add, { borderColor: colors.border }]}>
          <Ionicons name="add-circle-outline" size={18} color={colors.primary} />
          <Text style={{ color: colors.primary, fontSize: 14, fontWeight: '600' }}>أضف {meta.numberLabel}</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

function Row({ label, value, colors, muted }: { label: string; value: string; colors: any; muted?: boolean }) {
  return (
    <View style={styles.row}>
      <Text style={{ color: colors.textMuted, fontSize: 13 }}>{label}</Text>
      <Text style={{ color: muted ? colors.textMuted : colors.text, fontSize: 14, fontWeight: muted ? '400' : '500' }}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { marginHorizontal: 16, marginBottom: 8, borderWidth: 1, borderRadius: 12, padding: 14, gap: 8 },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { fontSize: 15, fontWeight: '700' },
  chip: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 2 },
  add: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderStyle: 'dashed', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 11, marginTop: 4 },
});
