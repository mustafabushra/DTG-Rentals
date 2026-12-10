import React, { useState, useMemo } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Theme } from '../constants/Theme';
import { useApp } from '../context/AppProvider';
import { FormInput } from '../components/forms/FormInput';
import { FormSelect } from '../components/forms/FormSelect';
import { FormDatePicker } from '../components/forms/FormDatePicker';
import { Contract } from '../data/mockData';
import { FormContainer } from '../components/ui/FormContainer';
import { AlertModal } from '../components/ui/Modal';
import { useAppTheme } from '../hooks/useAppTheme';
import { COUNTRY_CURRENCY_OPTIONS, getCurrency } from '../utils/currency';
import { REGISTRATION, USAGE_LABEL, suggestSystem, cleanRegistration } from '../domain/services/RegistrationService';
import { DepositService, cleanDeposit } from '../domain/services/DepositService';

export default function AddContractScreen() {
  const insets = useSafeAreaInsets();
  const { colors } = useAppTheme();
  const { units, tenants, properties, contracts, addContract, updateContract, systemSettings, externalOwnedUnits, financialUnitIds } = useApp();

  const [form, setForm] = useState({
    unitId: '', tenantId: '', startDate: '', endDate: '',
    annualValue: '', installmentsCount: '', notes: '', currency: '',
    deposit: '', depositReceived: 'yes', depositSource: 'transfer',
    usage: 'residential', regNumber: '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  // عند اختيار الوحدة → نرث عملة العقار تلقائياً
  const selectedUnit = units.find(u => u.id === form.unitId);
  const selectedProperty = selectedUnit ? properties.find(p => p.id === selectedUnit.propertyId) : null;
  const effectiveCurrency = form.currency || selectedProperty?.currency || systemSettings?.currency || 'SAR';
  const currencyMeta = getCurrency(effectiveCurrency);
  const regSystem = suggestSystem(effectiveCurrency, [selectedProperty?.name, selectedProperty?.location, (selectedProperty as any)?.city, (selectedProperty as any)?.address].filter(Boolean).join(' '));

  // التأمين: لو المستأجر السابق على نفس الوحدة تأمينه لسا عندنا، ممكن ينتقل للجديد
  // (الجديد يدفع للقديم مباشرة، والمبلغ يبقى عندنا)
  const prevDepositContract = form.unitId ? DepositService.transferableFrom(contracts as any[], form.unitId) : undefined;
  const prevTenantName = prevDepositContract ? tenants.find(t => t.id === prevDepositContract.tenantId)?.name : undefined;
  const transferring = !!prevDepositContract && form.depositSource === 'transfer';

  const validate = () => {
    const e: Record<string, string> = {};
    if (!form.unitId) {
      e.unitId = 'الوحدة مطلوبة';
    } else {
      const activeOnUnit = contracts.find(c => c.unitId === form.unitId && c.status === 'active');
      if (activeOnUnit) e.unitId = `الوحدة مؤجرة بالفعل — العقد: ${activeOnUnit.contractNumber}`;
    }
    if (!form.tenantId) e.tenantId = 'المستأجر مطلوب';
    if (!form.startDate) e.startDate = 'تاريخ البداية مطلوب';
    if (!form.endDate) e.endDate = 'تاريخ النهاية مطلوب';
    if (form.startDate && form.endDate && form.endDate <= form.startDate) e.endDate = 'تاريخ النهاية يجب أن يكون بعد البداية';
    if (!form.annualValue || isNaN(Number(form.annualValue)) || Number(form.annualValue) <= 0) e.annualValue = 'القيمة السنوية مطلوبة';
    if (!form.installmentsCount || isNaN(Number(form.installmentsCount)) || Number(form.installmentsCount) < 1) e.installmentsCount = 'عدد الأقساط مطلوب';
    if (!transferring) {
      const dep = DepositService.fromForm(form.deposit, form.depositReceived === 'yes');
      if (!dep.ok) e.deposit = dep.error;
    }
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const handleSave = async () => {
    if (!validate()) return;
    const newId = `c${Date.now()}`;
    const transfer = transferring && prevDepositContract
      ? DepositService.transfer(prevDepositContract, newId, form.startDate)
      : null;
    const contract: Contract = {
      id:               newId,
      contractNumber:   `CNT-${new Date().getFullYear()}-${String(Date.now()).slice(-6)}`,
      unitId:           form.unitId,
      tenantId:         form.tenantId,
      startDate:        form.startDate,
      endDate:          form.endDate,
      annualValue:      Number(form.annualValue),
      installmentsCount:Number(form.installmentsCount),
      status:           'active',
      currency:         effectiveCurrency,
      notes:            form.notes.trim() || undefined,
      usage:            form.usage as any,
      registration:     cleanRegistration({ system: regSystem, number: form.regNumber }) ?? undefined,
      deposit:          transfer?.ok
        ? cleanDeposit(transfer.value.newDeposit) ?? undefined
        : (() => { const r = DepositService.fromForm(form.deposit, form.depositReceived === 'yes'); return r.ok && r.value ? cleanDeposit(r.value) : undefined; })(),
      createdAt:        new Date().toISOString().split('T')[0],
    };
    // لا يُغلق النموذج إلا بعد تأكيد الحفظ: المعاملة قد ترفض وحدةً صارت مؤجَّرة
    if (saving) return;
    setSaving(true);
    const res = await addContract(contract);
    setSaving(false);
    if (res.ok) {
      // العقد الجديد انحفظ ⇒ نقفل تأمين القديم كمنقول
      if (transfer?.ok && prevDepositContract) {
        await updateContract(prevDepositContract.id, { deposit: cleanDeposit(transfer.value.oldDeposit) } as any);
      }
      router.back(); return;
    }
    setSaveError(res.error ?? 'تعذّر حفظ العقد.');
  };

  // فلترة الوحدات بالعقود الفعلية — أدق من unit.status الذي قد يكون stale
  const activeContractUnitIds = new Set(contracts.filter(c => c.status === 'active').map(c => c.unitId));
  // financialUnitIds تضمن عرض وحدات المالك فقط (تستثني وحدات الآخرين في عقاراته)
  const vacantUnits = units.filter(u => !activeContractUnitIds.has(u.id) && financialUnitIds.has(u.id));
  const externalUnitNames = new Map(externalOwnedUnits.map(u => [u.id, u.parentPropertyName]));
  const unitOptions = vacantUnits.map(u => {
    const prop = properties.find(p => p.id === u.propertyId);
    const propName = prop?.name ?? externalUnitNames.get(u.id) ?? '';
    const label = u.number === 'رئيسية'
      ? propName
      : propName ? `${propName} — ${u.number}` : u.number;
    return { label, value: u.id };
  });
  const tenantOptions = tenants.map(t => ({ label: t.name, value: t.id }));
  const installmentOptions = ['1', '2', '3', '4', '6', '12', '24'].map(v => {
    const n = Number(v);
    const label = n === 1 ? 'قسط واحد' : n === 2 ? 'قسطان' : `${v} أقساط`;
    return { label, value: v };
  });

  const set = (key: string) => (val: string) => {
    setForm(f => ({ ...f, [key]: val }));
    if (errors[key]) setErrors(e => { const n = { ...e }; delete n[key]; return n; });
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { paddingTop: insets.top + 8, backgroundColor: colors.card, borderBottomWidth: 1, borderBottomColor: colors.border }]}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name="close" size={24} color={colors.textSecondary} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: colors.text }]}>إضافة عقد جديد</Text>
        <TouchableOpacity onPress={handleSave} style={[styles.saveBtn, { backgroundColor: colors.primary }]}>
          <Text style={[styles.saveText, { color: colors.textInverse }]}>حفظ</Text>
        </TouchableOpacity>
      </View>

      <FormContainer>
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <FormSelect label="الوحدة" value={form.unitId} options={unitOptions} onSelect={set('unitId')} required placeholder="اختر الوحدة الشاغرة..." error={errors.unitId} />
          <FormSelect label="المستأجر" value={form.tenantId} options={tenantOptions} onSelect={set('tenantId')} required placeholder="اختر المستأجر..." error={errors.tenantId} />
          <FormDatePicker label="تاريخ البداية" value={form.startDate} onChange={set('startDate')} required error={errors.startDate} />
          <FormDatePicker label="تاريخ النهاية" value={form.endDate} onChange={set('endDate')} required error={errors.endDate} minDate={form.startDate} />
          {/* العملة — تُورَث من العقار، قابلة للتغيير */}
          <FormSelect
            label={`دولة العقد${selectedProperty ? ` (مورَّثة من العقار)` : ''}`}
            value={effectiveCurrency}
            options={COUNTRY_CURRENCY_OPTIONS}
            onSelect={set('currency')}
            required
          />
          <FormInput
            label={`القيمة السنوية (${currencyMeta.symbol})`}
            value={form.annualValue}
            onChangeText={set('annualValue')}
            placeholder="مثال: 60000"
            keyboardType="number-pad"
            required
            icon="cash-outline"
            error={errors.annualValue}
          />
          <FormSelect label="عدد الأقساط" value={form.installmentsCount} options={installmentOptions} onSelect={set('installmentsCount')} required placeholder="اختر عدد الأقساط..." error={errors.installmentsCount} />
          {prevDepositContract && (
            <FormSelect
              label="التأمين"
              value={form.depositSource}
              onSelect={set('depositSource')}
              options={[
                { label: `ينتقل من المستأجر السابق${prevTenantName ? ` (${prevTenantName})` : ''} — ${prevDepositContract.deposit!.amount.toLocaleString('en-US')} ${currencyMeta.symbol}`, value: 'transfer' },
                { label: 'تأمين جديد يدفعه المستأجر الجديد', value: 'new' },
              ]}
            />
          )}
          {transferring && (
            <Text style={{ color: colors.textMuted, fontSize: 13, lineHeight: 20 }}>
              المستأجر الجديد يدفع التأمين للسابق مباشرة، والمبلغ يبقى عندنا باسم الجديد. تأمين السابق ينقفل تلقائياً.
            </Text>
          )}
          {!transferring && <FormInput
            label={`مبلغ التأمين (${currencyMeta.symbol}) — اختياري`}
            value={form.deposit}
            onChangeText={set('deposit')}
            placeholder="يرجع للمستأجر عند الخروج"
            keyboardType="decimal-pad"
            icon="shield-checkmark-outline"
            error={errors.deposit}
          />}
          {!transferring && !!form.deposit.trim() && Number(form.deposit) > 0 && (
            <FormSelect label="استلمت التأمين؟" value={form.depositReceived} onSelect={set('depositReceived')}
              options={[{ label: 'إيه، استلمته', value: 'yes' }, { label: 'لا، لسا', value: 'no' }]} />
          )}
          <FormSelect label="نوع العقد" value={form.usage} onSelect={set('usage')}
            options={(['residential', 'commercial'] as const).map(v => ({ label: USAGE_LABEL[v], value: v }))} />
          <FormInput label={`${REGISTRATION[regSystem].numberLabel} (اختياري)`} value={form.regNumber} onChangeText={set('regNumber')}
            icon="document-text-outline" placeholder={regSystem === 'ejar' ? 'مثال: 10795067317' : ''} />
          <FormInput label="ملاحظات (اختياري)" value={form.notes} onChangeText={set('notes')} placeholder="أي ملاحظات إضافية..." multiline numberOfLines={3} icon="document-text-outline" />
        </ScrollView>
      </FormContainer>
      <AlertModal
        visible={!!saveError}
        onClose={() => setSaveError(null)}
        title="تعذّر حفظ العقد"
        message={saveError ?? ''}
        variant="warning"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingBottom: 14, paddingHorizontal: Theme.spacing.base,
  },
  headerTitle: { color: '#FFF', fontSize: 18, fontWeight: '600'},
  backBtn: { padding: 4 },
  saveBtn: { backgroundColor: 'rgba(255,255,255,0.2)', paddingHorizontal: 14, paddingVertical: 6, borderRadius: Theme.radius.sm },
  saveText: { color: '#FFF', fontSize: Theme.fontSize.md, fontWeight: Theme.fontWeight.medium },
  content: { padding: Theme.spacing.base, gap: Theme.spacing.lg, paddingBottom: 48 },
});
