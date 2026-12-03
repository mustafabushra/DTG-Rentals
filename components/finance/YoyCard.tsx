/**
 * مقارنة دخل هالسنة بنفس الفترة من السنة الماضية: إجمالي لكل عملة، أعمدة شهرية، ولكل عقار.
 */
import React, { useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { router } from 'expo-router';
import { useAppTheme } from '../../hooks/useAppTheme';
import { CurrencyText } from '../ui/CurrencyText';
import type { Yoy } from '../../domain/services/OwnerReportService';

const M = ['ينا', 'فبر', 'مار', 'أبر', 'ماي', 'يون', 'يول', 'أغس', 'سبت', 'أكت', 'نوف', 'ديس'];

function Change({ pct }: { pct: number | null }) {
  const { colors } = useAppTheme();
  if (pct == null) return <Text style={{ color: colors.textMuted, fontSize: 12 }}>جديد</Text>;
  const up = pct >= 0;
  return <Text style={{ color: up ? colors.success : colors.danger, fontSize: 12, fontWeight: '700' }}>{up ? '▲' : '▼'} {Math.abs(pct)}%</Text>;
}

export function YoyCard({ yoy }: { yoy: Yoy }) {
  const { colors } = useAppTheme();
  const currencies = yoy.totals.map(t => t.currency);
  const [cur, setCur] = useState(currencies[0]);
  if (!yoy.totals.length) return null;
  const c = currencies.includes(cur) ? cur : currencies[0];
  const total = yoy.totals.find(t => t.currency === c)!;
  const months = yoy.months[c] ?? [];
  const max = Math.max(1, ...months.map(m => Math.max(m.thisYear, m.lastYear)));
  const nowMonth = new Date().getMonth() + 1;

  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <Text style={[styles.title, { color: colors.text }]}>مقارنة بالسنة الماضية</Text>
      <Text style={[styles.hint, { color: colors.textMuted }]}>الإيجار المحصَّل من 1 يناير لليوم، مقابل نفس الفترة من {yoy.year - 1}.</Text>

      {currencies.length > 1 && (
        <View style={styles.tabs}>
          {currencies.map(x => (
            <TouchableOpacity key={x} onPress={() => setCur(x)} style={[styles.tab, { borderColor: x === c ? colors.primary : colors.border, backgroundColor: x === c ? colors.accent : 'transparent' }]}>
              <Text style={{ color: x === c ? colors.primary : colors.textSecondary, fontSize: 12, fontWeight: '600' }}>{x}</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}

      <View style={styles.totals}>
        <View style={[styles.box, { backgroundColor: colors.primary }]}>
          <Text style={styles.boxLblInv}>{yoy.year}</Text>
          <CurrencyText amount={total.thisYear} currency={c} size={18} color="#fff" />
        </View>
        <View style={[styles.box, { backgroundColor: colors.surface }]}>
          <Text style={[styles.boxLbl, { color: colors.textMuted }]}>{yoy.year - 1} (نفس الفترة)</Text>
          <CurrencyText amount={total.lastYear} currency={c} size={18} color={colors.text} />
        </View>
        <View style={[styles.box, { backgroundColor: colors.surface, flex: 0.7, alignItems: 'center', justifyContent: 'center' }]}>
          <Text style={[styles.boxLbl, { color: colors.textMuted }]}>التغيّر</Text>
          <Change pct={total.changePct} />
        </View>
      </View>

      {/* أعمدة شهرية */}
      <View style={styles.chart}>
        {months.map(m => (
          <View key={m.month} style={styles.col}>
            <View style={styles.bars}>
              <View style={[styles.bar, { height: `${(m.lastYear / max) * 100}%`, backgroundColor: colors.border }]} />
              <View style={[styles.bar, { height: `${(m.thisYear / max) * 100}%`, backgroundColor: m.month > nowMonth ? 'transparent' : colors.primary }]} />
            </View>
            <Text style={[styles.mLbl, { color: m.month === nowMonth ? colors.text : colors.textMuted }]}>{M[m.month - 1]}</Text>
          </View>
        ))}
      </View>
      <View style={styles.legend}>
        <View style={styles.legItem}><View style={[styles.legDot, { backgroundColor: colors.primary }]} /><Text style={[styles.legTxt, { color: colors.textMuted }]}>{yoy.year}</Text></View>
        <View style={styles.legItem}><View style={[styles.legDot, { backgroundColor: colors.border }]} /><Text style={[styles.legTxt, { color: colors.textMuted }]}>{yoy.year - 1}</Text></View>
      </View>

      {yoy.rows.filter(r => r.currency === c).map((r, i) => (
        <TouchableOpacity key={r.propertyId} onPress={() => router.push(`/property/${r.propertyId}` as any)}
          style={[styles.row, { borderTopColor: colors.border }, i === 0 && { marginTop: 4 }]}>
          <Text style={[styles.rowName, { color: colors.text }]} numberOfLines={1}>{r.name}</Text>
          <View style={{ alignItems: 'flex-start', gap: 2 }}>
            <CurrencyText amount={r.thisYear} currency={r.currency} size={13} color={colors.text} />
            <Text style={{ color: colors.textMuted, fontSize: 11 }}>كان {r.lastYear.toLocaleString('en-US')}</Text>
          </View>
          <View style={{ width: 58, alignItems: 'flex-end' }}><Change pct={r.changePct} /></View>
        </TouchableOpacity>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 14, padding: 16, gap: 8 },
  title: { fontSize: 16, fontWeight: '600', textAlign: 'right' },
  hint: { fontSize: 12, textAlign: 'right' },
  tabs: { flexDirection: 'row', gap: 6 },
  tab: { paddingHorizontal: 12, paddingVertical: 5, borderRadius: 99, borderWidth: 1 },
  totals: { flexDirection: 'row', gap: 8 },
  box: { flex: 1, borderRadius: 10, padding: 10, gap: 4 },
  boxLbl: { fontSize: 11 },
  boxLblInv: { fontSize: 11, color: 'rgba(255,255,255,0.75)' },
  chart: { flexDirection: 'row', height: 120, alignItems: 'flex-end', gap: 3, marginTop: 6 },
  col: { flex: 1, alignItems: 'center', height: '100%', justifyContent: 'flex-end', gap: 4 },
  bars: { flexDirection: 'row', alignItems: 'flex-end', height: 96, gap: 1 },
  bar: { width: 7, borderTopLeftRadius: 2, borderTopRightRadius: 2, minHeight: 1 },
  mLbl: { fontSize: 9 },
  legend: { flexDirection: 'row', gap: 14 },
  legItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  legDot: { width: 10, height: 10, borderRadius: 3 },
  legTxt: { fontSize: 11 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, borderTopWidth: 1 },
  rowName: { flex: 1, fontSize: 14, fontWeight: '500', textAlign: 'right' },
});
