import React, { useMemo, useState } from 'react';
import { OwnerTimeline } from '../../components/owners/OwnerTimeline';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, Linking, Alert } from 'react-native';
import { useLocalSearchParams, router } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Theme } from '../../constants/Theme';
import { useApp } from '../../context/AppProvider';
import { BeneficiaryPicker } from '../../components/owners/BeneficiaryPicker';
import { AppHeader } from '../../components/ui/AppHeader';
import { PropertyCard } from '../../components/ui/PropertyCard';
import { UnitCard } from '../../components/ui/UnitCard';
import { ContractCard } from '../../components/ui/ContractCard';
import { EmptyState } from '../../components/ui/EmptyState';
import { AttachmentPanel } from '../../components/features/AttachmentPanel';
import { DeleteButton } from '../../components/ui/DeleteButton';
import { ConfirmModal, AlertModal } from '../../components/ui/Modal';
import { useDelete } from '../../hooks/useDelete';
import { resolvePaymentCurrency, sumByCurrency } from '../../utils/currency';
import { MoneyStack } from '../../components/ui/MoneyStack';
import { useAppTheme } from '../../hooks/useAppTheme';
import { shareLabel } from '../../domain/services/DeedService';

export default function OwnerDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors } = useAppTheme();
  const { owners, properties, units, contracts, payments, canWrite, canDelete, isAdmin, startOwnerPreview } = useApp();
  const { pending, pendingMode, blocked, clearBlocked, requestDelete, cancelDelete, confirmDelete } = useDelete();

  const owner = owners.find(o => o.id === id);
  const [pickerOpen, setPickerOpen] = useState(false);
  const ownerProperties = properties.filter(p => p.ownerId === id);

  // الوحدات الخارجية: مُسندة لهذا المالك في عقارات غيره
  // حصص هذا المالك في سندات الملكية (الوحدات المسجّل فيها كشريك)
  const deedShares = units
    .map(u => ({ u, share: u.titleDeed?.owners?.find(o => o.ownerId === id) }))
    .filter(x => !!x.share)
    .map(x => ({ unit: x.u, percent: x.share!.sharePercent, property: properties.find(p => p.id === x.u.propertyId) }));
  const externalUnits = units.filter(u => u.ownerId === id && !ownerProperties.some(p => p.id === u.propertyId));

  const stats = useMemo(() => {
    const propIds = ownerProperties.map(p => p.id);
    const directUnits = units.filter(u => propIds.includes(u.propertyId) && (!u.ownerId || u.ownerId === id));
    const ownerUnits = [...directUnits, ...externalUnits];
    const ownerUnitIds = new Set(ownerUnits.map(u => u.id));

    // Derive rented count from active contracts — unit.status may be stale
    const activeContracts = contracts.filter(c => ownerUnitIds.has(c.unitId) && c.status === 'active');
    const rentedUnits = activeContracts.length;
    const monthlyRevenue = activeContracts.reduce((sum, c) => sum + Math.round(c.annualValue / 12), 0);

    const allOwnerContractIds = new Set(
      contracts.filter(c => ownerUnitIds.has(c.unitId)).map(c => c.id)
    );
    const ownerPayments = payments.filter(p => allOwnerContractIds.has(p.contractId));
    const cur = (p: any) => resolvePaymentCurrency(p, contracts as any, units as any, properties as any);
    const totalCollected = sumByCurrency(ownerPayments.filter(p => p.status === 'paid'), p => p.amount, cur);
    const pendingAmount = sumByCurrency(ownerPayments.filter(p => p.status === 'pending' || p.status === 'overdue'), p => p.amount, cur);

    console.log('[OWNER_STATS]', {
      ownerId: id,
      propIds,
      units: ownerUnits.map(u => ({ id: u.id, propertyId: u.propertyId, status: u.status })),
      activeContracts: activeContracts.map(c => ({ id: c.id, unitId: c.unitId, annualValue: c.annualValue })),
      rentedUnits,
      monthlyRevenue,
      totalCollected,
      pendingAmount,
    });

    return {
      totalUnits: ownerUnits.length,
      rentedUnits,
      monthlyRevenue,
      totalCollected,
      pendingAmount,
    };
  }, [ownerProperties, externalUnits, units, contracts, payments, id]);

  const ownerActiveContracts = useMemo(() => {
    const propIds = ownerProperties.map(p => p.id);
    const directUnitIds = new Set(
      units.filter(u => propIds.includes(u.propertyId) && (!u.ownerId || u.ownerId === id)).map(u => u.id)
    );
    const externalUnitIds = new Set(externalUnits.map(u => u.id));
    const allUnitIds = new Set([...directUnitIds, ...externalUnitIds]);
    return contracts.filter(c => allUnitIds.has(c.unitId) && c.status === 'active');
  }, [ownerProperties, externalUnits, units, contracts, id]);

  const getUnitStats = (propertyId: string) => {
    const propUnits = units.filter(u => u.propertyId === propertyId);
    return {
      total:  propUnits.length,
      rented: propUnits.filter(u => u.status === 'rented').length,
      vacant: propUnits.filter(u => u.status === 'vacant').length,
    };
  };

  if (!owner) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <AppHeader title="المالك" />
        <EmptyState icon="person-outline" title="المالك غير موجود" />
      </View>
    );
  }

  const initials = (owner.name ?? '؟').split(' ').slice(0, 2).map(n => n[0] ?? '').join('');

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <AppHeader
        title="تفاصيل المالك"
        rightText={canWrite ? { label: 'تعديل', onPress: () => router.push(`/edit-owner/${id}`) } : undefined}
      />

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 32 }}>
        {/* Profile Card */}
        <View style={[styles.profileCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={[styles.avatar, { backgroundColor: colors.primary }]}>
            <Text style={styles.initials}>{initials}</Text>
          </View>
          <Text style={[styles.name, { color: colors.text }]}>{owner.name}</Text>
          <Text style={[styles.role, { color: colors.textSecondary }]}>مالك عقاري</Text>

          {/* معاينة بعين المالك — للمدير فقط، عرض فقط بلا الدخول بحسابه */}
          {isAdmin && (
            <TouchableOpacity
              style={[styles.previewBtn, { borderColor: colors.secondary, backgroundColor: colors.secondary + '12' }]}
              onPress={() => { startOwnerPreview(owner.id); router.replace('/(tabs)'); }}
            >
              <Ionicons name="eye-outline" size={16} color={colors.secondary} />
              <Text style={[styles.previewText, { color: colors.secondary }]}>معاينة واجهة المالك (عقاراته بس)</Text>
            </TouchableOpacity>
          )}
          {isAdmin && (
            <TouchableOpacity
              style={[styles.previewBtn, { borderColor: colors.primary, backgroundColor: colors.primary + '10', marginTop: 8 }]}
              onPress={() => router.push(`/user-management?inviteOwner=${owner.id}` as any)}
            >
              <Ionicons name="person-add-outline" size={16} color={colors.primary} />
              <Text style={[styles.previewText, { color: colors.primary }]}>دعوة {owner.name.split(' ')[0]} للتطبيق</Text>
            </TouchableOpacity>
          )}
          {isAdmin && (
            <Text style={{ fontSize: 11, color: colors.textMuted, textAlign: 'center', marginTop: 6, paddingHorizontal: 12 }}>
              المعاينة تعرض واجهة حساب "مالك". لو غيّرت صلاحيته إلى "يشوف كل شي" أو "مدير النظام"، يشوف واجهة المدير الكاملة لما يدخل بحسابه.
            </Text>
          )}

          <View style={[styles.contactRow, { borderTopColor: colors.border }]}>
            <TouchableOpacity
              style={styles.contactItem}
              onPress={() => owner.phone && Linking.openURL(`tel:${owner.phone}`).catch(() => Alert.alert('خطأ', 'تعذّر فتح تطبيق الهاتف'))}
              disabled={!owner.phone}
            >
              <Text style={[styles.contactValue, { color: colors.text }]}>{owner.phone || '—'}</Text>
              <Text style={[styles.contactLabel, { color: colors.textMuted }]}>الهاتف</Text>
              <View style={[styles.contactIcon, { backgroundColor: colors.success + '20' }]}>
                <Ionicons name="call" size={18} color={colors.success} />
              </View>
            </TouchableOpacity>
            <View style={[styles.contactDiv, { backgroundColor: colors.border }]} />
            <TouchableOpacity
              style={styles.contactItem}
              onPress={() => owner.email && Linking.openURL(`mailto:${owner.email}`).catch(() => Alert.alert('خطأ', 'تعذّر فتح تطبيق البريد'))}
              disabled={!owner.email}
            >
              <Text style={[styles.contactValue, { color: colors.text }]} numberOfLines={1}>{owner.email || '—'}</Text>
              <Text style={[styles.contactLabel, { color: colors.textMuted }]}>البريد</Text>
              <View style={[styles.contactIcon, { backgroundColor: colors.secondary + '20' }]}>
                <Ionicons name="mail" size={18} color={colors.secondary} />
              </View>
            </TouchableOpacity>
          </View>
        </View>

        {/* KPI */}
        <View style={[styles.kpiRow, { backgroundColor: colors.card, borderColor: colors.border }]}>
          {[
            { label: 'العقارات', value: ownerProperties.length, color: colors.primary },
            { label: 'الوحدات', value: stats.totalUnits, color: colors.secondary },
            { label: 'المؤجرة', value: stats.rentedUnits, color: colors.success },
            { label: 'الإشغال', value: stats.totalUnits > 0 ? `${Math.round((stats.rentedUnits / stats.totalUnits) * 100)}%` : '0%', color: '#365A80' },
          ].map((kpi, i) => (
            <React.Fragment key={kpi.label}>
              {i > 0 && <View style={[styles.div, { backgroundColor: colors.border }]} />}
              <View style={styles.kpi}>
                <Text style={[styles.kpiVal, { color: kpi.color }]}>{kpi.value}</Text>
                <Text style={[styles.kpiLbl, { color: colors.textMuted }]}>{kpi.label}</Text>
              </View>
            </React.Fragment>
          ))}
        </View>

        {/* ID Info */}
        <View style={[styles.infoCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text style={[styles.infoTitle, { color: colors.text }]}>معلومات الهوية</Text>
          <View style={styles.infoRow}>
            <Text style={[styles.infoValue, { color: colors.text }]}>{owner.nationalId}</Text>
            <Text style={[styles.infoLabel, { color: colors.textSecondary }]}>رقم الهوية الوطنية</Text>
          </View>
          <View style={[styles.divider, { backgroundColor: colors.border }]} />
          <View style={styles.infoRow}>
            <Text style={[styles.infoValue, { color: colors.text }]} numberOfLines={1}>{owner.iban}</Text>
            <Text style={[styles.infoLabel, { color: colors.textSecondary }]}>رقم IBAN</Text>
          </View>
        </View>

        {/* Financial Summary */}
        <View style={[styles.finCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text style={[styles.infoTitle, { color: colors.text }]}>الملخص المالي</Text>
          <View style={styles.finRow}>
            <MoneyStack size={18} totals={stats.totalCollected} style={[styles.finVal, { color: colors.success }]} />
            <Text style={[styles.finLabel, { color: colors.textSecondary }]}>إجمالي المحصل</Text>
          </View>
          <View style={[styles.divider, { backgroundColor: colors.border }]} />
          <View style={styles.finRow}>
            <MoneyStack size={18} totals={stats.pendingAmount} style={[styles.finVal, { color: colors.warning }]} />
            <Text style={[styles.finLabel, { color: colors.textSecondary }]}>المتأخر والمعلق</Text>
          </View>
        </View>

        {/* Properties */}
        <View style={styles.sectionPad}>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>العقارات ({ownerProperties.length})</Text>
          {ownerProperties.length === 0 ? (
            <EmptyState icon="business-outline" title="لا توجد عقارات" />
          ) : (
            ownerProperties.map(p => {
              const s = getUnitStats(p.id);
              return <PropertyCard key={p.id} property={{ ...p, totalUnits: s.total }} rentedCount={s.rented} vacantCount={s.vacant} />;
            })
          )}
        </View>

        {/* الوحدات اللي يستفيد منها (مسجّلة باسم غيره) */}
        {(externalUnits.length > 0 || canWrite) && (
          <View style={styles.sectionPad}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 }}>
              <Text style={[styles.sectionTitle, { color: colors.text, marginBottom: 0, flex: 1 }]}>
                وحدات يستفيد منها{externalUnits.length ? ` (${externalUnits.length})` : ''}
              </Text>
              {canWrite && (
                <TouchableOpacity onPress={() => setPickerOpen(true)} style={{ paddingHorizontal: 16 }}>
                  <Text style={{ color: colors.primary, fontWeight: '600', fontSize: 14 }}>{externalUnits.length ? 'تعديل' : 'اختيار الوحدات'}</Text>
                </TouchableOpacity>
              )}
            </View>
            <Text style={{ fontSize: 12, color: colors.textMuted, textAlign: 'right', paddingHorizontal: 16, marginBottom: 8 }}>
              وحدات مسجّلة باسم شخص ثاني، بس إيجارها له وتظهر عنده.
            </Text>
            {externalUnits.map(u => (
              <UnitCard key={u.id} unit={u}
                propertyName={properties.find(p => p.id === u.propertyId)?.name} />
            ))}
          </View>
        )}

        {/* الخط الزمني للمالك */}
        <View style={{ marginHorizontal: 16, marginTop: 12 }}>
          <TouchableOpacity
            onPress={() => router.push(`/owner-statement?ownerId=${id}` as any)}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, marginBottom: 12 }}
          >
            <Ionicons name="document-text-outline" size={20} color={colors.primary} />
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 15, fontWeight: '600', color: colors.text, textAlign: 'right' }}>كشف حساب المالك</Text>
              <Text style={{ fontSize: 12, color: colors.textMuted, textAlign: 'right', marginTop: 2 }}>PDF للطباعة، أو ملخص يوصله بالواتساب</Text>
            </View>
            <Ionicons name="chevron-back" size={16} color={colors.textMuted} />
          </TouchableOpacity>
          <OwnerTimeline ownerId={id} limit={6} showAll={`/owner-timeline?ownerId=${id}`} />
        </View>

        {/* حصص الملكية في السندات */}
        {deedShares.length > 0 && (
          <View style={{ marginHorizontal: 16, marginTop: 12, borderWidth: 1, borderRadius: 14, padding: 16, backgroundColor: colors.card, borderColor: colors.border }}>
            <Text style={{ fontSize: 16, fontWeight: '600', color: colors.text, textAlign: 'right', marginBottom: 4 }}>حصص الملكية</Text>
            {deedShares.map(({ unit, percent, property }, i) => (
              <TouchableOpacity
                key={unit.id}
                onPress={() => router.push(`/unit/${unit.id}` as any)}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 11, borderTopWidth: i ? 1 : 0, borderTopColor: colors.border }}
              >
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 14, fontWeight: '500', color: colors.text, textAlign: 'right' }}>{property?.name ?? 'عقار'}، وحدة {unit.number}</Text>
                </View>
                <Text style={{ fontSize: 14, fontWeight: '600', color: colors.text }}>{shareLabel(percent)}</Text>
                <Ionicons name="chevron-back" size={16} color={colors.textMuted} />
              </TouchableOpacity>
            ))}
          </View>
        )}

        {/* Active Contracts */}
        {ownerActiveContracts.length > 0 && (
          <View style={styles.sectionPad}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>العقود النشطة ({ownerActiveContracts.length})</Text>
            {ownerActiveContracts.map(c => (
              <ContractCard key={c.id} contract={c} />
            ))}
          </View>
        )}

        {/* Attachments */}
        <View style={{ marginHorizontal: 16, marginTop: 12, borderWidth: 1, borderRadius: 14, padding: 16, backgroundColor: colors.card, borderColor: colors.border }}>
          <AttachmentPanel entityType="owner" entityId={id!} />
        </View>

        {/* Delete */}
        {canDelete && (
          <DeleteButton
            variant="full"
            label="حذف المالك"
            onPress={() => requestDelete({
              id: id!,
              entityType: 'owner',
              label: owner.name,
              onSuccess: () => router.back(),
            })}
          />
        )}
      </ScrollView>

      <BeneficiaryPicker ownerId={id!} visible={pickerOpen} onClose={() => setPickerOpen(false)} />
      <ConfirmModal
        visible={!!pending}
        onClose={cancelDelete}
        onConfirm={confirmDelete}
        title="تأكيد الحذف"
        message={`هل أنت متأكد أنك تريد حذف "${pending?.label}"؟ لا يمكن التراجع عن هذا الإجراء.`}
        confirmLabel="تأكيد الحذف"
        variant="danger"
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
  previewBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7,
    marginTop: 12, paddingVertical: 9, paddingHorizontal: 16,
    borderRadius: Theme.radius.full, borderWidth: 1,
  },
  previewText: { fontSize: Theme.fontSize.sm, fontWeight: Theme.fontWeight.semibold },
  container: { flex: 1 },
  profileCard: {
    margin: Theme.spacing.base,
    borderRadius: Theme.radius.lg,
    borderWidth: 1,
    padding: Theme.spacing.lg,
    alignItems: 'center',
    gap: 6,
  },
  avatar: { width: 80, height: 80, borderRadius: 40, justifyContent: 'center', alignItems: 'center' },
  initials: { color: '#FFF', fontSize: 28, fontWeight: '700' },
  name: { fontSize: Theme.fontSize.xl, fontWeight: Theme.fontWeight.bold, textAlign: 'center' },
  role: { fontSize: Theme.fontSize.md, textAlign: 'center' },
  contactRow: { flexDirection: 'row', width: '100%', marginTop: 12, paddingTop: 12, borderTopWidth: 1, gap: 0 },
  contactItem: { flex: 1, alignItems: 'center', gap: 3 },
  contactIcon: { width: 36, height: 36, borderRadius: 18, justifyContent: 'center', alignItems: 'center' },
  contactValue: { fontSize: Theme.fontSize.sm, fontWeight: Theme.fontWeight.semibold },
  contactLabel: { fontSize: Theme.fontSize.xs },
  contactDiv: { width: 1, marginHorizontal: 8 },
  kpiRow: {
    marginHorizontal: Theme.spacing.base,
    borderRadius: Theme.radius.lg,
    borderWidth: 1,
    flexDirection: 'row',
    padding: Theme.spacing.md,
  },
  kpi: { flex: 1, alignItems: 'center', gap: 2 },
  kpiVal: { fontSize: Theme.fontSize.base, fontWeight: Theme.fontWeight.bold },
  kpiLbl: { fontSize: 10, textAlign: 'center' },
  div: { width: 1, marginVertical: 4 },
  infoCard: {
    margin: Theme.spacing.base,
    borderRadius: Theme.radius.lg,
    borderWidth: 1,
    padding: Theme.spacing.md,
    gap: 0,
  },
  infoTitle: { fontSize: Theme.fontSize.base, fontWeight: Theme.fontWeight.bold, marginBottom: 10, textAlign: 'right' },
  infoRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 8 },
  infoLabel: { fontSize: Theme.fontSize.sm, textAlign: 'right' },
  infoValue: { fontSize: Theme.fontSize.md, fontWeight: Theme.fontWeight.semibold, flex: 1, marginStart: 12, textAlign: 'right' },
  divider: { height: 1 },
  finCard: {
    marginHorizontal: Theme.spacing.base,
    borderRadius: Theme.radius.lg,
    borderWidth: 1,
    padding: Theme.spacing.md,
  },
  finRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 10 },
  finLabel: { fontSize: Theme.fontSize.md, textAlign: 'right' },
  finVal: { fontSize: Theme.fontSize.lg, fontWeight: Theme.fontWeight.bold, textAlign: 'right' },
  sectionPad: { marginTop: 8 },
  sectionTitle: { fontSize: Theme.fontSize.lg, fontWeight: Theme.fontWeight.bold, paddingHorizontal: Theme.spacing.base, paddingVertical: 8, textAlign: 'right' },
});
