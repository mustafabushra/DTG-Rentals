/**
 * بطاقة "تاريخ الوحدة": خط زمني بالمستأجرين وفترات الفراغ، مع ملخص الإشغال والإيجار الضايع.
 */
import React, { useMemo, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useAppTheme } from '../../hooks/useAppTheme';
import { CurrencyText } from '../ui/CurrencyText';
import { formatDate } from '../../data/mockData';
import { buildUnitHistory } from '../../domain/services/UnitHistoryService';

export function UnitHistoryCard({ unitId, contracts, tenants, currency }: { unitId: string; contracts: any[]; tenants: any[]; currency?: string }) {
  const { colors } = useAppTheme();
  const [all, setAll] = useState(false);
  const today = new Date().toISOString().slice(0, 10);
  const h = useMemo(() => buildUnitHistory(contracts, tenants, unitId, today), [contracts, tenants, unitId, today]);
  if (!h.items.length) return null;
  const cur = h.currency ?? currency;
  const shown = all ? h.items : h.items.slice(0, 5);

  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <Text style={[styles.title, { color: colors.text }]}>تاريخ الوحدة</Text>

      <View style={styles.stats}>
        <View style={[styles.stat, { backgroundColor: colors.surface }]}>
          <Text style={[styles.statLbl, { color: colors.textMuted }]}>الإشغال</Text>
          <Text style={[styles.statVal, { color: colors.text }]}>{h.occupancyPct == null ? '—' : `${h.occupancyPct}%`}</Text>
        </View>
        <View style={[styles.stat, { backgroundColor: colors.surface }]}>
          <Text style={[styles.statLbl, { color: colors.textMuted }]}>أيام فاضية</Text>
          <Text style={[styles.statVal, { color: h.vacantDays ? colors.warning : colors.text }]}>{h.vacantDays}</Text>
        </View>
        <View style={[styles.stat, { backgroundColor: colors.surface }]}>
          <Text style={[styles.statLbl, { color: colors.textMuted }]}>إيجار ضايع (تقديري)</Text>
          {h.lostRent > 0
            ? <CurrencyText amount={h.lostRent} currency={cur} size={15} color={colors.danger} />
            : <Text style={[styles.statVal, { color: colors.text }]}>—</Text>}
        </View>
      </View>

      <View style={{ marginTop: 6 }}>
        {shown.map((it, i) => {
          const last = i === shown.length - 1;
          if (it.kind === 'gap') {
            return (
              <View key={`g-${it.start}`} style={styles.row}>
                <View style={styles.rail}>
                  <View style={[styles.dot, { borderColor: colors.warning, backgroundColor: colors.card, borderStyle: 'dashed' }]} />
                  {!last && <View style={[styles.line, { backgroundColor: colors.border }]} />}
                </View>
                <View style={[styles.body, { backgroundColor: colors.warningSubtle, borderRadius: 10, padding: 10 }]}>
                  <Text style={[styles.name, { color: colors.text }]}>
                    {it.current ? `فاضية من ${it.days} يوم` : `فاضية ${it.days} يوم`}
                  </Text>
                  <Text style={[styles.sub, { color: colors.textMuted }]}>
                    {formatDate(it.start)} — {it.current ? 'الحين' : formatDate(it.end)}
                    {it.lostRent > 0 ? ' · ضاع تقريباً ' : ''}
                  </Text>
                  {it.lostRent > 0 && <CurrencyText amount={it.lostRent} currency={it.currency ?? cur} size={13} color={colors.danger} />}
                </View>
              </View>
            );
          }
          return (
            <TouchableOpacity key={it.contractId} style={styles.row} onPress={() => router.push(`/contract/${it.contractId}` as any)} activeOpacity={0.7}>
              <View style={styles.rail}>
                <View style={[styles.dot, { borderColor: it.current ? colors.success : colors.primary, backgroundColor: it.current ? colors.success : colors.card }]} />
                {!last && <View style={[styles.line, { backgroundColor: colors.border }]} />}
              </View>
              <View style={styles.body}>
                <View style={styles.nameRow}>
                  <Text style={[styles.name, { color: colors.text, flex: 1 }]} numberOfLines={1}>{it.tenantName}</Text>
                  {it.current && <Text style={[styles.badge, { color: colors.success, backgroundColor: colors.successSubtle }]}>ساكن الحين</Text>}
                  {it.endedEarly && <Text style={[styles.badge, { color: colors.warning, backgroundColor: colors.warningSubtle }]}>طلع قبل النهاية</Text>}
                </View>
                <Text style={[styles.sub, { color: colors.textMuted }]}>
                  {formatDate(it.start)} — {it.current ? 'الحين' : formatDate(it.end)} · {it.months} شهر
                </Text>
                <View style={styles.rentRow}>
                  <CurrencyText amount={it.annualValue} currency={it.currency ?? cur} size={14} color={colors.text} />
                  <Text style={[styles.sub, { color: colors.textMuted }]}> سنوياً</Text>
                  {it.changePct != null && it.changePct !== 0 && (
                    <Text style={[styles.change, { color: it.changePct > 0 ? colors.success : colors.danger }]}>
                      {it.changePct > 0 ? '▲' : '▼'} {Math.abs(it.changePct)}% عن اللي قبله
                    </Text>
                  )}
                </View>
              </View>
              <Ionicons name="chevron-back" size={16} color={colors.textMuted} style={{ alignSelf: 'center' }} />
            </TouchableOpacity>
          );
        })}
      </View>
      {h.items.length > 5 && (
        <TouchableOpacity onPress={() => setAll(v => !v)} style={{ alignSelf: 'center', paddingTop: 6 }}>
          <Text style={{ color: colors.secondary, fontSize: 13, fontWeight: '600' }}>{all ? 'عرض أقل' : `عرض الكل (${h.items.length})`}</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { marginHorizontal: 16, marginTop: 12, borderWidth: 1, borderRadius: 14, padding: 16, gap: 8 },
  title: { fontSize: 16, fontWeight: '600', textAlign: 'right' },
  stats: { flexDirection: 'row', gap: 8 },
  stat: { flex: 1, borderRadius: 10, padding: 10, gap: 4 },
  statLbl: { fontSize: 11 },
  statVal: { fontSize: 16, fontWeight: '700' },
  row: { flexDirection: 'row', gap: 10 },
  rail: { width: 16, alignItems: 'center' },
  dot: { width: 12, height: 12, borderRadius: 6, borderWidth: 2, marginTop: 14 },
  line: { width: 2, flex: 1, marginTop: 2 },
  body: { flex: 1, paddingVertical: 8, gap: 3, marginBottom: 6 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  name: { fontSize: 14, fontWeight: '600', textAlign: 'right' },
  sub: { fontSize: 12, textAlign: 'right' },
  rentRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 2 },
  change: { fontSize: 12, fontWeight: '600', marginStart: 8 },
  badge: { fontSize: 11, fontWeight: '600', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 99, overflow: 'hidden' },
});
