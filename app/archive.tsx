/**
 * الأرشيف: العقود المنتهية والمستأجرين السابقين — كل بياناتهم محفوظة (الدفعات، كشوف الحساب، المرفقات)،
 * بس ما تزحم القوائم الأساسية. الضغط على أي عنصر يفتح صفحته كاملة.
 */
import React, { useMemo, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useApp } from '../context/AppProvider';
import { useAppTheme } from '../hooks/useAppTheme';
import { AppHeader } from '../components/ui/AppHeader';
import { SearchBar } from '../components/ui/SearchBar';
import { FilterBar } from '../components/ui/FilterBar';
import { EmptyState } from '../components/ui/EmptyState';
import { ContractCard } from '../components/ui/ContractCard';
import { splitArchive } from '../domain/services/ArchiveService';
import { formatDate } from '../data/mockData';

export default function ArchiveScreen() {
  const { colors } = useAppTheme();
  const { contracts, payments, tenants, units, properties, archivedProperties, setPropertyArchived, isAdmin } = useApp();
  const params = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState<'contracts' | 'tenants' | 'properties'>(
    params.tab === 'tenants' ? 'tenants' : params.tab === 'properties' ? 'properties' : 'contracts');
  const [search, setSearch] = useState('');

  const today = new Date().toISOString().slice(0, 10);
  const { archived, formerTenantIds } = useMemo(() => splitArchive(contracts, payments, today), [contracts, payments, today]);

  const q = search.trim().toLowerCase();
  const label = (c: typeof contracts[0]) => {
    const t = tenants.find(x => x.id === c.tenantId);
    const u = units.find(x => x.id === c.unitId);
    const p = u ? properties.find(x => x.id === u.propertyId) : undefined;
    return [c.contractNumber, t?.name, u?.number, p?.name].filter(Boolean).join(' ').toLowerCase();
  };

  const archivedList = useMemo(() =>
    archived.filter(c => !q || label(c).includes(q)).sort((a, b) => (b.endDate ?? '').localeCompare(a.endDate ?? '')),
  [archived, q, tenants, units, properties]);

  const formerList = useMemo(() =>
    tenants.filter(t => formerTenantIds.has(t.id) && (!q || (t.name ?? '').toLowerCase().includes(q) || (t.phone ?? '').includes(q)))
      .map(t => {
        const cs = contracts.filter(c => c.tenantId === t.id);
        const last = cs.map(c => c.endDate ?? '').sort().pop() ?? '';
        const unitNames = [...new Set(cs.map(c => units.find(u => u.id === c.unitId)?.number).filter(Boolean))];
        return { t, count: cs.length, last, unitNames };
      })
      .sort((a, b) => b.last.localeCompare(a.last)),
  [tenants, formerTenantIds, contracts, units, q]);

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <AppHeader title="الأرشيف" />
      <Text style={[styles.intro, { color: colors.textMuted }]}>
        هنا العقود اللي خلصت والمستأجرين اللي طلعوا. ما انمسح منها شي: الدفعات وكشوف الحساب والمرفقات كلها محفوظة.
      </Text>

      <FilterBar
        options={[
          { value: 'contracts', label: `العقود المنتهية ${archived.length}` },
          { value: 'tenants', label: `المستأجرين السابقين ${formerTenantIds.size}` },
          ...(archivedProperties.length ? [{ value: 'properties', label: `العقارات ${archivedProperties.length}` }] : []),
        ]}
        value={tab}
        onChange={v => setTab(v as any)}
      />
      <SearchBar value={search} onChangeText={setSearch} placeholder={tab === 'contracts' ? 'ابحث باسم المستأجر أو الوحدة أو رقم العقد...' : 'ابحث بالاسم أو الهاتف...'} />

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingVertical: 8, paddingBottom: 40 }}>
        {tab === 'properties' ? (
          archivedProperties.filter(p => !q || (p.name ?? '').toLowerCase().includes(q)).map(p => (
            <View key={p.id} style={[styles.row, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={[styles.avatar, { backgroundColor: colors.textMuted }]}>
                <Ionicons name="business-outline" size={18} color="#FFF" />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={{ color: colors.text, fontSize: 15, fontWeight: '700', textAlign: 'right' }}>{p.name}</Text>
                <Text style={{ color: colors.textMuted, fontSize: 12, textAlign: 'right' }}>
                  {p.unitsCount} {p.unitsCount === 1 ? 'وحدة' : 'وحدات'}{p.archivedAt ? ` · مؤرشف ${formatDate(p.archivedAt.slice(0, 10))}` : ''}
                </Text>
              </View>
              {isAdmin && (
                <TouchableOpacity onPress={() => setPropertyArchived(p.id, false)} activeOpacity={0.8}
                  style={{ paddingHorizontal: 12, paddingVertical: 7, borderRadius: 8, backgroundColor: colors.primary }}>
                  <Text style={{ color: colors.textInverse, fontSize: 13, fontWeight: '700' }}>استرجاع</Text>
                </TouchableOpacity>
              )}
            </View>
          ))
        ) : tab === 'contracts' ? (
          archivedList.length === 0
            ? <EmptyState icon="archive-outline" title="ما فيه عقود منتهية" subtitle={q ? 'ما لقيت نتائج' : 'العقود اللي تخلص وتنسدّ دفعاتها تنتقل هنا لحالها'} />
            : archivedList.map(c => <ContractCard key={c.id} contract={c} />)
        ) : (
          formerList.length === 0
            ? <EmptyState icon="people-outline" title="ما فيه مستأجرين سابقين" subtitle={q ? 'ما لقيت نتائج' : ''} />
            : formerList.map(({ t, count, last, unitNames }) => (
              <TouchableOpacity key={t.id} onPress={() => router.push(`/tenant/${t.id}`)} activeOpacity={0.85}
                style={[styles.row, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <View style={[styles.avatar, { backgroundColor: colors.textMuted }]}>
                  <Text style={styles.initials}>{(t.name ?? '؟').split(' ').slice(0, 2).map((n: string) => n[0] ?? '').join('')}</Text>
                </View>
                <View style={{ flex: 1, gap: 3 }}>
                  <Text style={[styles.name, { color: colors.text }]} numberOfLines={1}>{t.name}</Text>
                  <Text style={{ color: colors.textMuted, fontSize: 12 }} numberOfLines={1}>
                    {count} {count === 1 ? 'عقد' : 'عقود'}{unitNames.length ? ` — وحدة ${unitNames.join('، ')}` : ''}{last ? ` — آخر عقد انتهى ${formatDate(last)}` : ''}
                  </Text>
                </View>
                <Ionicons name="chevron-back" size={16} color={colors.textMuted} />
              </TouchableOpacity>
            ))
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  intro: { fontSize: 13, lineHeight: 21, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: 16, marginBottom: 8, padding: 14, borderRadius: 12, borderWidth: 1 },
  avatar: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  initials: { color: '#fff', fontWeight: '700', fontSize: 14 },
  name: { fontSize: 15, fontWeight: '600' },
});
