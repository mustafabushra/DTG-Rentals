import React, { useState, useEffect } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { useLocalSearchParams, router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Theme } from '../../constants/Theme';
import { useApp } from '../../context/AppProvider';
import { FormInput } from '../../components/forms/FormInput';
import { FormSelect } from '../../components/forms/FormSelect';
import { FormDatePicker } from '../../components/forms/FormDatePicker';
import { AppHeader } from '../../components/ui/AppHeader';
import { EmptyState } from '../../components/ui/EmptyState';
import { FormContainer } from '../../components/ui/FormContainer';
import { ConfirmModal, AlertModal } from '../../components/ui/Modal';
import { useAppTheme } from '../../hooks/useAppTheme';
import { COUNTRY_CURRENCY_OPTIONS, getCurrency } from '../../utils/currency';
import { DepositService, cleanDeposit } from '../../domain/services/DepositService';
import { REGISTRATION, USAGE_LABEL, suggestSystem, cleanRegistration, paymentCycleLabel, type RegistrationSystem } from '../../domain/services/RegistrationService';

export default function EditContractScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const { colors } = useAppTheme();
  const { contracts, updateContract, units, properties, payments } = useApp();

  const contract = contracts.find(c => c.id === id);
  const unit = units.find(u => u.id === contract?.unitId);
  const property = properties.find(p => p.id === (unit?.propertyId ?? (contract as any)?.propertyId));
  const location = [property?.name, property?.location, property?.city, property?.address].filter(Boolean).join(' ');

  const [form, setForm] = useState({
    startDate: contract?.startDate || '',
    endDate: contract?.endDate || '',
    annualValue: contract?.annualValue?.toString() || '',
    installmentsCount: contract?.installmentsCount?.toString() || '',
    status: contract?.status || 'active',
    notes: contract?.notes || '',
    currency: contract?.currency || 'SAR',
    deposit: contract?.deposit?.amount ? String(contract.deposit.amount) : '',
    depositReceived: contract?.deposit && contract.deposit.status !== 'pending' ? 'yes' : (contract?.deposit ? 'no' : 'yes'),
    usage: (contract as any)?.usage ?? 'residential',
    regSystem: ((contract as any)?.registration?.system ?? '') as RegistrationSystem | '',
    regNumber: (contract as any)?.registration?.number ?? '',
    regDate: (contract as any)?.registration?.date ?? '',
    incomeMode: contract?.variableIncome ? 'variable' : 'fixed',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [showConfirm, setShowConfirm] = useState(false);
  const [pendingData, setPendingData] = useState<any>(null);
  const [variableConfirm, setVariableConfirm] = useState<any>(null);

  useEffect(() => {
    if (contract) {
      setForm({
        startDate: contract.startDate,
        endDate: contract.endDate,
        annualValue: contract.annualValue?.toString() || '',
        installmentsCount: contract.installmentsCount?.toString() || '',
        status: contract.status || 'active',
        notes: contract.notes || '',
        currency: contract.currency || 'SAR',
        deposit: contract.deposit?.amount ? String(contract.deposit.amount) : '',
        depositReceived: contract.deposit && contract.deposit.status !== 'pending' ? 'yes' : (contract.deposit ? 'no' : 'yes'),
        usage: (contract as any).usage ?? 'residential',
        regSystem: ((contract as any).registration?.system ?? '') as RegistrationSystem | '',
        regNumber: (contract as any).registration?.number ?? '',
        regDate: (contract as any).registration?.date ?? '',
        incomeMode: contract.variableIncome ? 'variable' : 'fixed',
      });
    }
  }, [contract?.id]);

  if (!contract) return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <AppHeader title="تعديل العقد" />
      <EmptyState icon="document-text-outline" title="العقد غير موجود" />
    </View>
  );

  const validate = () => {
    const e: Record<string, string> = {};
    if (!form.startDate) e.startDate = 'تاريخ البداية مطلوب';
    if (!form.endDate) e.endDate = 'تاريخ النهاية مطلوب';
    if (form.endDate && form.startDate && form.endDate <= form.startDate) e.endDate = 'تاريخ النهاية يجب أن يكون بعد البداية';
    if (!form.annualValue || isNaN(Number(form.annualValue))) e.annualValue = 'القيمة السنوية مطلوبة';
    if (form.incomeMode !== 'variable' && (!form.installmentsCount || isNaN(Number(form.installmentsCount)))) e.installmentsCount = 'عدد الأقساط مطلوب';
    const dep = DepositService.fromForm(form.deposit, form.depositReceived === 'yes', contract.deposit ?? undefined);
    if (!dep.ok) e.deposit = dep.error;
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  /**
   * لا يُغلَق النموذج إلا بعد تأكيد الحفظ. الرفض (قيمة أقل من الالتزامات
   * المسجَّلة، تواريخ تُخرج سجلاً محفوظاً، فشل شبكة…) يظهر بنصّه ويبقي
   * المستخدم على بياناته ليصحّحها — لا خروج صامت ولا نجاح غير محفوظ.
   */
  const doSave = async (data: any) => {
    if (saving) return;
    setSaving(true);
    const res = await updateContract(id, data);
    setSaving(false);
    if (res.ok) { router.back(); return; }
    setSaveError(res.error ?? 'تعذّر حفظ التعديل.');
  };

  const handleSave = () => {
    if (!validate()) return;
    const newAnnualValue       = Number(form.annualValue);
    const newInstallmentsCount = Number(form.installmentsCount) || Number(contract.installmentsCount) || 12;
    const variable = form.incomeMode === 'variable';
    const data = {
      startDate: form.startDate,
      endDate: form.endDate,
      annualValue: newAnnualValue,
      installmentsCount: newInstallmentsCount,
      status: form.status as any,
      notes: form.notes.trim() || undefined,
      currency: form.currency,
      usage: form.usage as any,
      registration: cleanRegistration({ system: (form.regSystem || suggestSystem(form.currency, location)) as RegistrationSystem, number: form.regNumber, date: form.regDate }),
      variableIncome: variable,
      deposit: (() => { const r = DepositService.fromForm(form.deposit, form.depositReceived === 'yes', contract.deposit ?? undefined); return r.ok ? cleanDeposit(r.value) : contract.deposit ?? null; })(),
    };

    const financialChange =
      newAnnualValue       !== Number(contract.annualValue)       ||
      newInstallmentsCount !== Number(contract.installmentsCount) ||
      form.startDate       !== contract.startDate                 ||
      form.endDate         !== contract.endDate;

    if (variable) {
      const unpaid = contract.variableIncome ? 0 : payments.filter(p => p.contractId === id && p.status !== 'paid').length;
      if (unpaid > 0) { setVariableConfirm({ data, unpaid }); return; }
      doSave(data);
      return;
    }

    if (financialChange) {
      setPendingData({ ...data, _forceRegenerate: true });
      setShowConfirm(true);
    } else {
      doSave(data);
    }
  };

  const installmentOptions = ['1', '2', '3', '4', '6', '12', '24'].map(v => ({
    label: v === '1' ? 'قسط واحد' : v === '2' ? 'قسطان' : `${v} أقساط`,
    value: v,
  }));
  const statusOptions = [
    { label: 'نشط', value: 'active' }, { label: 'منتهي', value: 'expired' }, { label: 'ملغي', value: 'cancelled' },
  ];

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
        <Text style={[styles.headerTitle, { color: colors.text }]}>تعديل العقد</Text>
        <TouchableOpacity onPress={handleSave} style={[styles.saveBtn, { backgroundColor: colors.primary }]}>
          <Text style={[styles.saveText, { color: colors.textInverse }]}>حفظ</Text>
        </TouchableOpacity>
      </View>

      <FormContainer><ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={[styles.infoCard, { backgroundColor: colors.accent, borderColor: colors.border }]}>
          <Text style={[styles.infoText, { color: colors.text }]}>رقم العقد: {contract.contractNumber}</Text>
        </View>

        <FormDatePicker label="تاريخ البداية" value={form.startDate} onChange={set('startDate')} required error={errors.startDate} />
        <FormDatePicker label="تاريخ النهاية" value={form.endDate} onChange={set('endDate')} required error={errors.endDate} minDate={form.startDate} />
        <FormSelect label="دولة العقد" value={form.currency} options={COUNTRY_CURRENCY_OPTIONS} onSelect={set('currency')} required />
        <FormSelect label="نوع الدخل" value={form.incomeMode} onSelect={set('incomeMode')}
          options={[{ label: 'إيجار ثابت بأقساط', value: 'fixed' }, { label: 'دخل شهري متغيّر (شركة تشغيل)', value: 'variable' }]} />
        {form.incomeMode === 'variable' && (
          <Text style={{ color: colors.textMuted, fontSize: 12, textAlign: 'right', lineHeight: 18 }}>
            الشركة تحوّل كل شهر مبلغ يختلف حسب دخلها. ما فيه جدول أقساط ولا تأخير، وكل تحويل تسجّله بمبلغه من صفحة العقد.
          </Text>
        )}
        <FormInput label={`${form.incomeMode === 'variable' ? 'القيمة السنوية التقديرية' : 'القيمة السنوية'} (${getCurrency(form.currency).symbol})`} value={form.annualValue} onChangeText={set('annualValue')} keyboardType="number-pad" required icon="cash-outline" error={errors.annualValue} />
        {form.incomeMode !== 'variable' && (
          <FormSelect label="عدد الأقساط" value={form.installmentsCount} options={installmentOptions} onSelect={set('installmentsCount')} required error={errors.installmentsCount} />
        )}
        <FormSelect label="حالة العقد" value={form.status} options={statusOptions} onSelect={set('status')} required />
        <FormInput label={`مبلغ التأمين (${getCurrency(form.currency).symbol}) — اختياري`} value={form.deposit} onChangeText={set('deposit')}
          keyboardType="decimal-pad" icon="shield-checkmark-outline" error={errors.deposit} placeholder="يرجع للمستأجر عند الخروج" />
        {!!form.deposit.trim() && Number(form.deposit) > 0 && contract.deposit?.status !== 'returned' && contract.deposit?.status !== 'transferred' && (
          <FormSelect label="استلمت التأمين؟" value={form.depositReceived} onSelect={set('depositReceived')}
            options={[{ label: 'إيه، استلمته', value: 'yes' }, { label: 'لا، لسا', value: 'no' }]} />
        )}
        <View style={[styles.regBox, { borderColor: colors.border, backgroundColor: colors.card }]}>
          <Text style={[styles.regTitle, { color: colors.text }]}>التوثيق الرسمي</Text>
          <FormSelect label="نوع العقد" value={form.usage} onSelect={set('usage')}
            options={(['residential', 'commercial'] as const).map(v => ({ label: USAGE_LABEL[v], value: v }))} />
          <FormSelect label="جهة التوثيق" value={form.regSystem || suggestSystem(form.currency, location)} onSelect={set('regSystem')}
            options={(Object.keys(REGISTRATION) as RegistrationSystem[]).map(k => ({ label: REGISTRATION[k].name, value: k }))} />
          <FormInput label={`${REGISTRATION[(form.regSystem || suggestSystem(form.currency, location)) as RegistrationSystem].numberLabel} (اختياري)`}
            value={form.regNumber} onChangeText={set('regNumber')} icon="document-text-outline" placeholder="مثال: 10795067317" />
          <FormDatePicker label="تاريخ التوثيق (اختياري)" value={form.regDate} onChange={set('regDate')} />
          <Text style={{ color: colors.textMuted, fontSize: 12 }}>دورة السداد: {paymentCycleLabel(Number(form.installmentsCount))}</Text>
        </View>

        <FormInput label="ملاحظات (اختياري)" value={form.notes} onChangeText={set('notes')} multiline numberOfLines={3} icon="document-text-outline" />
      </ScrollView></FormContainer>

      <AlertModal
        visible={!!saveError}
        onClose={() => setSaveError(null)}
        title="تعذّر حفظ التعديل"
        message={saveError ?? ''}
        variant="warning"
      />
      <ConfirmModal
        visible={!!variableConfirm}
        onClose={() => setVariableConfirm(null)}
        onConfirm={() => { const d = variableConfirm?.data; setVariableConfirm(null); doSave(d); }}
        title="تحويل لدخل متغيّر"
        message={`بتنحذف ${variableConfirm?.unpaid ?? 0} دفعة غير محصّلة من هذا العقد. الدفعات المحصّلة تبقى كما هي.`}
        confirmLabel="احذفها واحفظ"
        variant="warning"
      />
      <ConfirmModal
        visible={showConfirm}
        onClose={() => { setShowConfirm(false); setPendingData(null); }}
        onConfirm={() => { setShowConfirm(false); doSave(pendingData); }}
        title="إعادة توليد الأقساط"
        message={`سيتم حذف جميع الأقساط المعلقة وإنشاء ${pendingData?.installmentsCount ?? ''} أقساط جديدة بناءً على القيمة الجديدة. الأقساط المدفوعة لن تتأثر.`}
        confirmLabel="تأكيد وحفظ"
        variant="warning"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  regBox: { borderWidth: 1, borderRadius: 12, padding: 12, gap: 10 },
  regTitle: { fontSize: 15, fontWeight: '700' },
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
  infoCard: { padding: Theme.spacing.md, borderRadius: Theme.radius.md, borderWidth: 1 },
  infoText: { fontSize: Theme.fontSize.md, fontWeight: Theme.fontWeight.medium },
});
