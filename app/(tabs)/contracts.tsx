import { AppHeader } from '../../components/ui/AppHeader';
import React, { useState, useMemo, useEffect } from 'react';
import { HubTabs } from '../../components/navigation/HubTabs';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, Platform } from 'react-native';
import { useScreenSize } from '../../hooks/useScreenSize';
import { useSidebar } from '../../context/SidebarContext';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { Theme } from '../../constants/Theme';
import { useApp } from '../../context/AppProvider';
import { ContractCard } from '../../components/ui/ContractCard';
import { SearchBar } from '../../components/ui/SearchBar';
import { EmptyState } from '../../components/ui/EmptyState';
import { ListSkeleton } from '../../components/ui/Skeleton';
import { FilterBar, CONTRACT_FILTERS } from '../../components/ui/FilterBar';
import { ConfirmModal, AlertModal } from '../../components/ui/Modal';
import { useDelete } from '../../hooks/useDelete';
import { ContractStatus } from '../../data/mockData';
import { trackScreen } from '../../lib/analytics';
import { useAppTheme } from '../../hooks/useAppTheme';
import { splitArchive } from '../../domain/services/ArchiveService';
import { RenewalService } from '../../domain/services/RenewalService';

type FilterStatus = 'all' | ContractStatus;

export default function ContractsScreen() {
  const insets = useSafeAreaInsets();
  const { colors } = useAppTheme();
  const { contracts: allContracts, payments, tenants, units, properties, canWrite, canDelete, dataLoading, closeEndedContract } = useApp();
  // العقود اللي خلصت تروح للأرشيف (الإعدادات ← الأرشيف) — القائمة هنا للعقود الحالية بس
  const todayIso = new Date().toISOString().slice(0, 10);
  const { current: contracts, archived } = useMemo(() => splitArchive(allContracts, payments, todayIso), [allContracts, payments, todayIso]);
  const { isSmallPhone: cSmallPhone, hPad: cHPad } = useScreenSize();

  useEffect(() => { trackScreen('Contracts'); }, []);
  const [search, setSearch] = useState('');
  const [activeFilter, setActiveFilter] = useState<FilterStatus>('all');
  const { pending, pendingMode, blocked, clearBlocked, requestDelete, cancelDelete, confirmDelete } = useDelete();
  const { isWide, isDesktop } = useScreenSize();
  const { toggle: toggleSidebar } = useSidebar();

  // البحث باسم المستأجر أو رقم الوحدة أو اسم العقار أو رقم العقد
  const haystack = (c: typeof contracts[0]) => {
    const t = tenants.find(x => x.id === c.tenantId);
    const u = units.find(x => x.id === c.unitId);
    const p = u ? properties.find(x => x.id === u.propertyId) : undefined;
    return [c.contractNumber, t?.name, u?.number, p?.name].filter(Boolean).join(' ').toLowerCase();
  };
  // عقود خلص تاريخها بس ما راحت للأرشيف لأن عليها أقساط ما انسدّت — تحتاج قرار
  const needsDecision = useMemo(() => contracts
    .filter(c => (c.endDate ?? '') !== '' && (c.endDate ?? '') < todayIso)
    .map(c => {
      const unpaid = payments.filter(p => p.contractId === c.id && p.status !== 'paid');
      const days = Math.round((Date.parse(todayIso) - Date.parse(c.endDate!)) / 86_400_000);
      return { c, unpaid: unpaid.length, amount: unpaid.reduce((a, p) => a + (Number(p.amount) || 0), 0), days, replaced: RenewalService.isSuperseded(c as any, allContracts as any) };
    })
    .sort((a, b) => b.days - a.days), [contracts, payments, todayIso]);
  const [showDecision, setShowDecision] = useState(false);

  const statusCounts = useMemo(() => {
    const m: Record<string, number> = { all: contracts.length };
    for (const c of contracts) m[c.status] = (m[c.status] ?? 0) + 1;
    return m;
  }, [contracts]);
  const filterOptions = useMemo(() => [
    { value: 'all', label: `الكل ${contracts.length}` },
    ...[['active', 'ساري'], ['pending', 'معلّق']]
      .filter(([v]) => statusCounts[v])
      .map(([v, l]) => ({ value: v, label: `${l} ${statusCounts[v]}` })),
  ], [statusCounts, contracts.length]);

  const filteredContracts = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = contracts.filter(c => (!q || haystack(c).includes(q)) && (activeFilter === 'all' || c.status === activeFilter));
    // الساري أولاً بالأقرب انتهاءً، ثم البقية بالأحدث
    return list.sort((a, b) => {
      const aa = a.status === 'active' ? 0 : 1, bb = b.status === 'active' ? 0 : 1;
      if (aa !== bb) return aa - bb;
      return aa === 0 ? (a.endDate ?? "").localeCompare(b.endDate ?? "") : (b.endDate ?? "").localeCompare(a.endDate ?? "");
    });
  }, [contracts, tenants, units, properties, search, activeFilter]);

  if (dataLoading) return <ListSkeleton count={5} />;

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Header */}
      <AppHeader title="العقود والمستأجرون" showBack={false} actions={[
        canWrite && { icon: 'camera-outline', label: 'قراءة عقد من صورة', onPress: () => router.push('/scan-contract') },
        canWrite && { icon: 'add', label: 'إضافة عقد', primary: true, onPress: () => router.push('/add-contract') },
      ].filter(Boolean) as any} />
      <HubTabs hub="contracts" />

      <SearchBar
        value={search}
        onChangeText={setSearch}
        placeholder="ابحث باسم المستأجر أو الوحدة أو رقم العقد..."
      />

      <FilterBar options={filterOptions} value={activeFilter} onChange={v => setActiveFilter(v as FilterStatus)} />

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          { paddingVertical: Theme.spacing.sm, paddingBottom: 32 },
          isWide && { paddingHorizontal: Theme.spacing.base },
        ]}
      >
        {needsDecision.length > 0 && !search && (
          <View style={[styles.decision, { backgroundColor: colors.card, borderColor: colors.warning + '60' }]}>
            <TouchableOpacity onPress={() => setShowDecision(v => !v)} style={styles.decisionHead} activeOpacity={0.8}>
              <Ionicons name="alert-circle-outline" size={18} color={colors.warning} />
              <View style={{ flex: 1 }}>
                <Text style={{ color: colors.text, fontWeight: '700', fontSize: 14 }}>{needsDecision.length} {needsDecision.length === 1 ? 'عقد خلص تاريخه' : 'عقود خلص تاريخها'} وتحتاج قرار</Text>
                <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 2 }}>عليها أقساط مسجّلة إنها ما انسدّت، فما راحت للأرشيف</Text>
              </View>
              <Ionicons name={showDecision ? 'chevron-up' : 'chevron-down'} size={16} color={colors.textMuted} />
            </TouchableOpacity>
            {showDecision && (
              <>
                <Text style={{ color: colors.textSecondary, fontSize: 12, lineHeight: 19, paddingHorizontal: 14, paddingBottom: 6 }}>
                  لكل عقد: لو الأقساط فعلاً انسدّت سجّلها مدفوعة، ولو المستأجر جدّد سوّ تجديد، ولو طلع وعليه فلوس تابعها. بعد ما تنسدّ ينتقل للأرشيف لحاله.
                </Text>
                {needsDecision.map(({ c, unpaid, amount, days, replaced }) => {
                  const t = tenants.find(x => x.id === c.tenantId);
                  const u = units.find(x => x.id === c.unitId);
                  return (
                    <TouchableOpacity key={c.id} onPress={() => router.push(`/contract/${c.id}`)} style={[styles.decisionRow, { borderTopColor: colors.border }]}>
                      <View style={{ flex: 1 }}>
                        <Text style={{ color: colors.text, fontSize: 14, fontWeight: '600' }} numberOfLines={1}>{t?.name ?? 'مستأجر'}{u ? ` — وحدة ${u.number}` : ''}</Text>
                        <Text style={{ color: colors.textMuted, fontSize: 12 }}>انتهى من {days} يوم · {unpaid} {unpaid === 1 ? 'قسط' : 'أقساط'} ما انسدّت · {amount.toLocaleString('en-US')} {(c as any).currency ?? ''}</Text>
                        {replaced && (
                          <Text style={{ color: colors.primary, fontSize: 12, marginTop: 2 }}>فيه عقد أحدث على نفس الوحدة أو لنفس المستأجر</Text>
                        )}
                      </View>
                      {canWrite && replaced && unpaid === 0 && (
                        <TouchableOpacity onPress={() => closeEndedContract?.(c.id)} style={[styles.closeBtn, { borderColor: colors.border }]}>
                          <Text style={{ color: colors.text, fontSize: 12, fontWeight: '600' }}>إغلاق</Text>
                        </TouchableOpacity>
                      )}
                      <Ionicons name="chevron-back" size={16} color={colors.textMuted} />
                    </TouchableOpacity>
                  );
                })}
              </>
            )}
          </View>
        )}
        {filteredContracts.length === 0 ? (
          <EmptyState
            icon="document-text-outline"
            title="لا توجد عقود"
            subtitle={search ? 'لم يتم العثور على نتائج' : 'ابدأ بإضافة عقد جديد'}
            actionLabel={canWrite ? 'إضافة عقد' : undefined}
            onAction={canWrite ? () => router.push('/add-contract') : undefined}
          />
        ) : isWide ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: Theme.spacing.sm }}>
            {filteredContracts.map(c => (
              <View key={c.id} style={{ width: '48%', flexGrow: 1 }}>
                <ContractCard contract={c} style={{ marginHorizontal: 0, marginBottom: 0 }} />
              </View>
            ))}
          </View>
        ) : (
          filteredContracts.map(c => (
            <ContractCard
              key={c.id}
              contract={c}
            />
          ))
        )}
        {archived.length > 0 && (
          <TouchableOpacity onPress={() => router.push('/archive' as any)} style={[styles.archiveLink, { borderColor: colors.border, backgroundColor: colors.card }]} activeOpacity={0.8}>
            <Ionicons name="archive-outline" size={18} color={colors.textSecondary} />
            <Text style={{ flex: 1, color: colors.textSecondary, fontSize: 14 }}>العقود المنتهية في الأرشيف ({archived.length})</Text>
            <Ionicons name="chevron-back" size={16} color={colors.textMuted} />
          </TouchableOpacity>
        )}
      </ScrollView>

      <ConfirmModal
        visible={!!pending}
        onClose={cancelDelete}
        onConfirm={confirmDelete}
        title={pendingMode === 'archive' ? 'أرشفة العقد' : 'تأكيد الحذف'}
        message={
          pendingMode === 'archive'
            ? `يحتوي عقد "${pending?.label}" على دفعات مسددة ولا يمكن حذفه.\nسيتم إلغاؤه وأرشفته مع الاحتفاظ بسجل الدفعات.`
            : `هل أنت متأكد أنك تريد حذف عقد "${pending?.label}"؟ لا يمكن التراجع عن هذا الإجراء.`
        }
        confirmLabel={pendingMode === 'archive' ? 'أرشفة العقد' : 'تأكيد الحذف'}
        variant={pendingMode === 'archive' ? 'warning' : 'danger'}
      />
      <AlertModal
        visible={!!blocked}
        onClose={clearBlocked}
        title="لا يمكن الحذف"
        message={blocked ?? ''}
        variant="warning"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  decision: { marginHorizontal: 16, marginBottom: 10, borderWidth: 1, borderRadius: 12, overflow: 'hidden' },
  decisionHead: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14 },
  closeBtn: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6 },
  decisionRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingVertical: 11, borderTopWidth: 1 },
  archiveLink: { flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 16, marginTop: 12, padding: 14, borderRadius: 12, borderWidth: 1 },
  container: { flex: 1 },
  header: {
    paddingBottom: 14,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 44,
  },
  headerTitle: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '600',
  },
  addBtn: {
    width: 36, height: 36, borderRadius: 18,
    justifyContent: 'center', alignItems: 'center',
  },
  countBadge: {
    backgroundColor: 'rgba(255,255,255,0.25)',
    paddingHorizontal: 10, paddingVertical: 3,
    borderRadius: Theme.radius.full,
  },
  countText: { color: '#FFFFFF', fontSize: Theme.fontSize.sm, fontWeight: Theme.fontWeight.bold },
});
