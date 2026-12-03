/**
 * حالة وحدات المالك: الفاضية أولاً (من كم يوم)، والمؤجرة (لمين، وموعد الدفعة الجاية).
 */
import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useAppTheme } from '../../hooks/useAppTheme';
import { CurrencyText } from '../ui/CurrencyText';
import { formatDate } from '../../data/mockData';
import type { UnitStatusRow } from '../../domain/services/OwnerReportService';

export function UnitsStatusCard({ rows }: { rows: UnitStatusRow[] }) {
  const { colors } = useAppTheme();
  if (!rows.length) return null;
  const vacant = rows.filter(r => !r.occupied).length;
  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={styles.head}>
        <Text style={[styles.title, { color: colors.text }]}>حالة الوحدات</Text>
        <Text style={{ color: vacant ? colors.warning : colors.success, fontSize: 12, fontWeight: '600' }}>
          {rows.length - vacant} مؤجرة · {vacant} فاضية
        </Text>
      </View>
      {rows.map((r, i) => (
        <TouchableOpacity key={r.unitId} onPress={() => router.push(`/unit/${r.unitId}` as any)}
          style={[styles.row, i > 0 && { borderTopWidth: 1, borderTopColor: colors.border }]}>
          <View style={[styles.dot, { backgroundColor: r.occupied ? colors.success : colors.warning }]} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[styles.name, { color: colors.text }]} numberOfLines={1}>{r.place}</Text>
            <Text style={[styles.sub, { color: colors.textMuted }]} numberOfLines={1}>
              {r.occupied
                ? `${r.tenantName ?? 'مستأجر'}${r.contractEnd ? ` · العقد لين ${formatDate(r.contractEnd)}` : ''}`
                : r.vacantDays ? `فاضية من ${r.vacantDays} يوم` : 'فاضية'}
            </Text>
          </View>
          {r.occupied && r.nextDue ? (
            <View style={{ alignItems: 'flex-start' }}>
              <CurrencyText amount={r.nextDue.amount} currency={r.currency} size={13} color={colors.text} />
              <Text style={[styles.sub, { color: r.nextDue.date < new Date().toISOString().slice(0, 10) ? colors.danger : colors.textMuted }]}>{formatDate(r.nextDue.date)}</Text>
            </View>
          ) : null}
          <Ionicons name="chevron-back" size={16} color={colors.textMuted} />
        </TouchableOpacity>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 14, padding: 16, gap: 4 },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 },
  title: { fontSize: 16, fontWeight: '600' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  name: { fontSize: 14, fontWeight: '500', textAlign: 'right' },
  sub: { fontSize: 12, textAlign: 'right' },
});
