/** أسئلة سند — للمدير: وش يسألون الناس، وش ما عرف له سند، ووش قالوا جوابه غلط */
import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, ActivityIndicator } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useApp } from '../context/AppProvider';
import { AppHeader } from '../components/ui/AppHeader';
import { useAppTheme } from '../hooks/useAppTheme';
import { loadSanadInsights, SanadInsights, QGroup } from '../lib/sanadInsights';

const SRC: Record<string, string> = { instant: 'فوري', cache: 'من الذاكرة', ai: 'ذكاء اصطناعي', live: 'محادثة صوتية' };

export default function SanadInsightsScreen() {
  const { isAdmin } = useApp() as any;
  const { colors } = useAppTheme();
  const [data, setData] = useState<SanadInsights | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'top' | 'missed' | 'bad'>('top');
  const [openQ, setOpenQ] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try { setData(await loadSanadInsights()); } catch { setData(null); }
    setLoading(false);
  }, []);
  useEffect(() => { if (isAdmin) load(); else setLoading(false); }, [isAdmin, load]);

  const list: QGroup[] = data ? data[tab] : [];
  const max = Math.max(1, ...list.map(g => g.count));
  const tabs: [typeof tab, string, number][] = data ? [['top', 'الأكثر سؤالاً', data.top.length], ['missed', 'ما عرف لها', data.missed.length], ['bad', 'قالوا غلط', data.bad.length]] : [];

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <AppHeader title="أسئلة سند" showBack />
      {!isAdmin ? (
        <Text style={[st.empty, { color: colors.textSecondary }]}>هذي الصفحة للمدير بس.</Text>
      ) : loading ? (
        <ActivityIndicator style={{ marginTop: 40 }} color={colors.primary} />
      ) : !data ? (
        <Text style={[st.empty, { color: colors.textSecondary }]}>ما قدرنا نحمّل البيانات. اسحب للتحديث أو جرّب بعد شوي.</Text>
      ) : (
        <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 60 }}>
          <View style={st.kpis}>
            {[[String(data.week), 'سؤال هالأسبوع'], [String(data.users), 'مستخدم سأل'], [data.instantPct + '%', 'انجاوب بدون تكلفة']].map(([v, l]) => (
              <View key={l} style={[st.kpi, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <Text style={[st.kpiV, { color: colors.text }]}>{v}</Text>
                <Text style={[st.kpiL, { color: colors.textSecondary }]}>{l}</Text>
              </View>
            ))}
          </View>
          <Text style={[st.note, { color: colors.textSecondary }]}>
            "بدون تكلفة" = جواب محسوب من التطبيق أو محفوظ من قبل، بدون ما نطلب الذكاء الاصطناعي. كل ما زادت هالنسبة، صار سند أسرع وأرخص.
          </Text>

          <View style={[st.tabs, { backgroundColor: colors.card, borderColor: colors.border }]}>
            {tabs.map(([k, label, n]) => (
              <TouchableOpacity key={k} onPress={() => setTab(k)} style={[st.tab, tab === k && { backgroundColor: colors.primary }]}>
                <Text style={[st.tabText, { color: tab === k ? '#fff' : colors.text }]}>{label} ({n})</Text>
              </TouchableOpacity>
            ))}
          </View>

          {list.length === 0 ? (
            <Text style={[st.empty, { color: colors.textSecondary }]}>
              {tab === 'bad' ? 'ما أحد قال إن فيه جواب غلط. ممتاز.' : tab === 'missed' ? 'سند عرف يجاوب على كل الأسئلة.' : 'لسه ما انسأل سند شي.'}
            </Text>
          ) : list.map(g => (
            <TouchableOpacity key={g.q} activeOpacity={0.8} onPress={() => setOpenQ(openQ === g.q ? null : g.q)}
              style={[st.row, { backgroundColor: colors.card, borderColor: tab === 'bad' ? colors.danger + '55' : colors.border }]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <Text style={[st.q, { color: colors.text }]} numberOfLines={openQ === g.q ? undefined : 2}>{g.q}</Text>
                <Text style={[st.count, { color: colors.primary }]}>{g.count}×</Text>
              </View>
              <View style={[st.track, { backgroundColor: colors.border }]}>
                <View style={[st.fill, { width: `${Math.max(4, (g.count / max) * 100)}%` as any, backgroundColor: tab === 'bad' ? colors.danger : colors.primary }]} />
              </View>
              <Text style={[st.meta, { color: colors.textSecondary }]}>
                {g.users.slice(0, 3).join('، ')}{g.users.length > 3 ? ` و${g.users.length - 3} غيرهم` : ''}{g.src ? ` · ${SRC[g.src] ?? g.src}` : ''} · آخر مرة {String(g.lastAt).slice(0, 10)}
              </Text>
              {openQ === g.q && !!g.answer && (
                <View style={[st.ans, { backgroundColor: colors.background, borderColor: colors.border }]}>
                  <Ionicons name="chatbubble-ellipses-outline" size={14} color={colors.textSecondary} />
                  <Text style={[st.ansText, { color: colors.text }]}>{g.answer}</Text>
                </View>
              )}
            </TouchableOpacity>
          ))}
        </ScrollView>
      )}
    </View>
  );
}

const st = StyleSheet.create({
  empty: { textAlign: 'center', marginTop: 30, fontSize: 14, paddingHorizontal: 20 },
  kpis: { flexDirection: 'row', gap: 10 },
  kpi: { flex: 1, borderWidth: 1, borderRadius: 14, paddingVertical: 14, alignItems: 'center', gap: 4 },
  kpiV: { fontSize: 22, fontWeight: '800' },
  kpiL: { fontSize: 12 },
  note: { fontSize: 12.5, lineHeight: 19, textAlign: 'right' },
  tabs: { flexDirection: 'row', borderWidth: 1, borderRadius: 12, padding: 4, gap: 4 },
  tab: { flex: 1, paddingVertical: 9, borderRadius: 9, alignItems: 'center' },
  tabText: { fontSize: 13, fontWeight: '700' },
  row: { borderWidth: 1, borderRadius: 14, padding: 14, gap: 8 },
  q: { flex: 1, fontSize: 15, fontWeight: '600', textAlign: 'right' },
  count: { fontSize: 15, fontWeight: '800' },
  track: { height: 4, borderRadius: 2, overflow: 'hidden' },
  fill: { height: 4, borderRadius: 2 },
  meta: { fontSize: 12, textAlign: 'right' },
  ans: { flexDirection: 'row', gap: 8, borderWidth: 1, borderRadius: 10, padding: 10, alignItems: 'flex-start' },
  ansText: { flex: 1, fontSize: 13.5, lineHeight: 20, textAlign: 'right' },
});
