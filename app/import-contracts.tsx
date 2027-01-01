/**
 * استيراد عقود من ملف (JSON) — للمدير فقط.
 *
 * الملف يتجهّز من العقود الموقّعة: الوحدة، المستأجر، المدة،
 * جدول الدفعات بالضبط (مبالغ وتواريخ الشيكات)، والتأمين. الصفحة تعرض معاينة،
 * تطابق كل عقد مع وحدته في التطبيق، وما تضيف شي إلا بعد ضغط "استورد".
 *
 * الإضافة تمشي بنفس دوال التطبيق العادية (addTenant / addContract / updatePayment)،
 * فالتشفير والصلاحيات والسجل كلها نفس الإضافة اليدوية.
 */
import React, { useMemo, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, TextInput, Platform, ActivityIndicator } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { waitForPendingWrites } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { Theme } from '../constants/Theme';
import { useApp } from '../context/AppProvider';
import { useAppTheme } from '../hooks/useAppTheme';
import { ConfirmModal } from '../components/ui/Modal';

// ─── شكل الملف ───────────────────────────────────────────────────────────────
interface ImpPayment {
  dueDate: string; amount: number;
  status?: 'paid' | 'pending';
  paidDate?: string; method?: 'cash' | 'transfer' | 'cheque' | 'bank_transfer' | string;
  cheque?: { number: string; bank?: string; date?: string; status?: 'held' | 'deposited' | 'cleared' | 'bounced' };
  note?: string;
}
interface ImpContract {
  unit: string; property?: string;
  tenant: { name: string; phone?: string; email?: string; nationalId?: string; nationality?: string };
  startDate: string; endDate: string;
  annualValue: number; currency?: string;
  contractNumber?: string; notes?: string;
  usage?: 'residential' | 'commercial';
  deposit?: { amount: number; status?: 'pending' | 'held'; method?: 'cash' | 'cheque' | 'transfer'; receivedDate?: string; chequeNumber?: string };
  payments: ImpPayment[];
}

const norm = (s: any) => String(s ?? '').trim().toLowerCase()
  .replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
  .replace(/[إأآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/\s+/g, ' ');
const unitKey = (s: any) => norm(s).replace(/^(وحده|شقه|unit|apt|apartment)\s*/, '').replace(/[^a-z0-9\u0600-\u06ff-]/g, '');
const isDate = (s: any) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
const uid = (p: string) => `${p}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

/** ينتظر لين تنحفظ الكتابات المعلّقة على السيرفر */
const flush = () => Promise.race([
  waitForPendingWrites(db),
  new Promise<never>((_, rej) => setTimeout(() => rej(new Error('الاتصال ضعيف — تأكد من العقد في صفحته قبل ما تعيد المحاولة')), 20000)),
]);

function validate(c: ImpContract): string | null {
  if (!c || typeof c !== 'object') return 'سطر غير صالح';
  if (!c.unit) return 'رقم الوحدة ناقص';
  if (!c.tenant?.name?.trim()) return 'اسم المستأجر ناقص';
  if (!isDate(c.startDate) || !isDate(c.endDate)) return 'التواريخ لازم تكون بصيغة 2027-01-06';
  if (c.endDate <= c.startDate) return 'نهاية العقد قبل بدايته';
  if (!(Number(c.annualValue) > 0)) return 'القيمة السنوية ناقصة';
  if (!Array.isArray(c.payments) || c.payments.length === 0) return 'جدول الدفعات فاضي';
  for (const p of c.payments) {
    if (!isDate(p.dueDate)) return `تاريخ دفعة غلط: ${p.dueDate}`;
    if (!(Number(p.amount) > 0)) return 'فيه دفعة بدون مبلغ';
  }
  return null;
}

export default function ImportContractsScreen() {
  const insets = useSafeAreaInsets();
  const { colors } = useAppTheme();
  const { isAdmin, units, properties, tenants, contracts, addTenant, addContract, updatePayment } = useApp();

  const [raw, setRaw] = useState('');
  const [items, setItems] = useState<ImpContract[]>([]);
  const [parseErr, setParseErr] = useState<string | null>(null);
  const [picked, setPicked] = useState<Record<number, string>>({});   // اختيار الوحدة يدوياً
  const [skip, setSkip] = useState<Record<number, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState(false);
  const [results, setResults] = useState<Record<number, { ok: boolean; msg: string }>>({});

  const propName = (id?: string) => properties.find(p => p.id === id)?.name ?? '';

  const parse = (text: string) => {
    setRaw(text); setResults({}); setPicked({}); setSkip({});
    try {
      const j = JSON.parse(text);
      const arr: ImpContract[] = Array.isArray(j) ? j : j.contracts;
      if (!Array.isArray(arr) || arr.length === 0) throw new Error('ما لقيت عقود في الملف');
      setItems(arr); setParseErr(null);
    } catch (e: any) { setItems([]); setParseErr(e?.message?.includes('JSON') ? 'الملف مو بالصيغة الصحيحة (JSON)' : (e?.message || 'تعذّرت قراءة الملف')); }
  };

  const pickFile = () => {
    if (Platform.OS !== 'web') return;
    const input = document.createElement('input');
    input.type = 'file'; input.accept = '.json,application/json,text/plain';
    input.onchange = async () => { const f = input.files?.[0]; if (f) parse(await f.text()); };
    input.click();
  };

  // ─── المعاينة: مطابقة كل عقد مع وحدته ─────────────────────────────────────
  const rows = useMemo(() => items.map((c, i) => {
    const err = validate(c);
    // مطابقة أكيدة = نفس الرقم (واسم العقار لو مكتوب) ووحدة واحدة بس. غير كذا المستخدم يختار بنفسه.
    const key = unitKey(c.unit);
    const exact = units.filter(u => unitKey(u.number) === key);
    const hinted = c.property ? exact.filter(u => norm(propName(u.propertyId)).includes(norm(c.property))) : exact;
    const similar = key ? units.filter(u => unitKey(u.number).endsWith(key) || norm(propName(u.propertyId)).split(/[^a-z0-9\u0600-\u06ff]+/).includes(key)) : [];
    const all = hinted.length ? hinted : exact.length ? exact : similar;
    const unitId = picked[i] ?? (hinted.length === 1 ? hinted[0].id : undefined);
    const unit = units.find(u => u.id === unitId);
    // الحفظ يرفض أي وحدة مربوطة بعقد (currentContractId) حتى لو مدته خلصت — نبيّنها هنا قبل الضغط
    const active = unit ? contracts.find(k => k.id === unit.currentContractId)
      ?? contracts.find(k => k.unitId === unit.id && k.status === 'active' && !k.closedAt && !k.cancelledAt && (k.endDate ?? '') >= c.startDate) : undefined;
    const dup = unit ? contracts.find(k => k.unitId === unit.id && k.startDate === c.startDate) : undefined;
    const tenant = tenants.find(t => norm(t.name) === norm(c.tenant?.name));
    const total = (c.payments ?? []).reduce((s, p) => s + Number(p.amount || 0), 0);
    const paid = (c.payments ?? []).filter(p => p.status === 'paid').reduce((s, p) => s + Number(p.amount || 0), 0);
    let problem = err;
    if (!problem && !unitId) problem = all.length ? 'اختر الوحدة الصحيحة من تحت' : 'ما لقيت الوحدة في التطبيق';
    if (!problem && dup) problem = 'العقد موجود من قبل (نفس الوحدة ونفس تاريخ البداية)';
    if (!problem && active) problem = `الوحدة مربوطة بعقد سابق (${tenants.find(t => t.id === active.tenantId)?.name || active.contractNumber}) — أنهه من صفحته أول، وبعدها ارجع هنا`;
    return { c, i, all, unitId, unit, tenant, total, paid, problem };
  }), [items, units, properties, tenants, contracts, picked]);

  const ready = rows.filter(r => !r.problem && !skip[r.i] && !results[r.i]?.ok);

  const runImport = async () => {
    setBusy(true);
    const out: Record<number, { ok: boolean; msg: string }> = { ...results };
    for (const r of ready) {
      const c = r.c;
      try {
        // ① المستأجر: موجود بنفس الاسم أو جديد
        let tenantId = r.tenant?.id;
        if (!tenantId) {
          tenantId = uid('ten');
          addTenant({
            id: tenantId, name: c.tenant.name.trim(), phone: (c.tenant.phone || '-').trim(),
            email: (c.tenant.email || '').trim(), nationalId: (c.tenant.nationalId || '').trim(),
            nationality: (c.tenant.nationality || '').trim(), contractIds: [], createdAt: new Date().toISOString(),
          } as any);
          // المستأجر لازم يوصل السيرفر قبل معاملة العقد، وإلا ترفضها القواعد أو ينمسح ربط العقد
          await flush();
        }
        // ② العقد (التطبيق يولّد الأقساط بعدد الدفعات، ونعدّلها تحت للمبالغ والتواريخ الفعلية)
        const contractId = uid('con');
        const deposit = c.deposit && Number(c.deposit.amount) > 0 ? {
          amount: Number(c.deposit.amount), status: c.deposit.status ?? 'pending',
          ...(c.deposit.method ? { method: c.deposit.method } : {}),
          ...(c.deposit.receivedDate ? { receivedDate: c.deposit.receivedDate } : {}),
          ...(c.deposit.chequeNumber ? { chequeNumber: c.deposit.chequeNumber } : {}),
        } : null;
        const res = await addContract({
          id: contractId,
          contractNumber: c.contractNumber || `IMP-${c.startDate.replace(/-/g, '')}-${r.unit?.number ?? ''}`,
          unitId: r.unitId!, tenantId,
          startDate: c.startDate, endDate: c.endDate,
          annualValue: Number(c.annualValue), installmentsCount: c.payments.length,
          status: 'active', currency: c.currency || (r.unit as any)?.currency || undefined,
          ...(c.notes ? { notes: c.notes } : {}),
          ...(c.usage ? { usage: c.usage } : {}),
          ...(deposit ? { deposit } : {}),
          createdAt: new Date().toISOString(),
        } as any);
        if (!res.ok) { out[r.i] = { ok: false, msg: res.error || 'تعذّر الحفظ' }; continue; }
        // ③ الدفعات بالضبط كما في العقد
        c.payments.forEach((p, k) => {
          const patch: any = { amount: Math.round(Number(p.amount) * 100) / 100, dueDate: p.dueDate };
          if (p.status === 'paid') {
            patch.status = 'paid'; patch.paidDate = isDate(p.paidDate) ? p.paidDate : p.dueDate;
            patch.receiptNumber = `IMP-${(patch.paidDate as string).replace(/-/g, '')}-${k + 1}`;
          }
          if (p.method) patch.method = ({ bank_transfer: 'transfer', transfer: 'transfer', cheque: 'check', check: 'check', cash: 'cash' } as any)[p.method] ?? 'transfer';
          if (p.cheque?.number) patch.cheque = { number: String(p.cheque.number), date: p.cheque.date || p.dueDate, status: p.cheque.status || 'held', ...(p.cheque.bank ? { bank: p.cheque.bank } : {}) };
          if (p.note) patch.notes = p.note;
          updatePayment(`pay_${contractId}_${k + 1}`, patch);
        });
        await flush();
        out[r.i] = { ok: true, msg: `انضاف ✓ — ${c.payments.length} دفعة` };
      } catch (e: any) {
        out[r.i] = { ok: false, msg: e?.message || 'خطأ غير متوقع' };
      }
    }
    setResults(out); setBusy(false);
  };

  const fmt = (n: number, cur?: string) => `${n.toLocaleString('en-US')} ${cur || ''}`.trim();

  if (!isAdmin) {
    return <View style={[s.center, { backgroundColor: colors.background }]}><Text style={{ color: colors.text }}>هذي الصفحة للمدير فقط</Text></View>;
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <View style={[s.header, { paddingTop: insets.top + 10, backgroundColor: colors.card, borderBottomColor: colors.border }]}>
        <TouchableOpacity onPress={() => router.back()} style={s.back} accessibilityLabel="رجوع">
          <Ionicons name="arrow-forward" size={22} color={colors.text} />
        </TouchableOpacity>
        <Text style={[s.title, { color: colors.text }]}>استيراد عقود</Text>
        <View style={{ width: 36 }} />
      </View>

      <ScrollView contentContainerStyle={{ padding: Theme.spacing.base, paddingBottom: 140, gap: 12 }}>
        <Text style={[s.hint, { color: colors.textMuted }]}>
          ارفع ملف العقود (JSON) أو الصق محتواه. بتشوف معاينة لكل عقد، وما ينضاف شي إلا لما تضغط "استورد".
        </Text>

        <TouchableOpacity onPress={pickFile} style={[s.btn, { backgroundColor: colors.primary }]} activeOpacity={0.85}>
          <Ionicons name="cloud-upload-outline" size={18} color={colors.textInverse} />
          <Text style={[s.btnText, { color: colors.textInverse }]}>اختر الملف</Text>
        </TouchableOpacity>

        <TextInput
          value={raw} onChangeText={parse} multiline placeholder="أو الصق محتوى الملف هنا"
          placeholderTextColor={colors.textMuted}
          style={[s.paste, { color: colors.text, borderColor: colors.border, backgroundColor: colors.card }]}
        />
        {parseErr && <Text style={{ color: colors.danger, textAlign: 'right' }}>{parseErr}</Text>}

        {rows.map(r => {
          const res = results[r.i];
          const off = !!r.problem || skip[r.i];
          return (
            <View key={r.i} style={[s.card, { backgroundColor: colors.card, borderColor: res?.ok ? colors.success : r.problem ? colors.warning : colors.border }]}>
              <View style={s.rowBetween}>
                <Text style={[s.cardTitle, { color: colors.text }]}>
                  وحدة {r.c.unit}{r.unit ? ` — ${propName(r.unit.propertyId)}` : r.c.property ? ` — ${r.c.property}` : ''}
                </Text>
                {!r.problem && !res?.ok && (
                  <TouchableOpacity onPress={() => setSkip(p => ({ ...p, [r.i]: !p[r.i] }))}>
                    <Text style={{ color: skip[r.i] ? colors.primary : colors.textMuted, fontSize: 13 }}>{skip[r.i] ? 'ضمّه' : 'تجاهله'}</Text>
                  </TouchableOpacity>
                )}
              </View>
              <Text style={[s.line, { color: colors.textSecondary }]}>
                المستأجر: {r.c.tenant?.name}{r.tenant ? ' (موجود في التطبيق)' : ' (جديد)'}
              </Text>
              <Text style={[s.line, { color: colors.textSecondary }]}>
                من {r.c.startDate} إلى {r.c.endDate} · سنوي {fmt(Number(r.c.annualValue), r.c.currency)}
              </Text>
              <Text style={[s.line, { color: colors.textSecondary }]}>
                {r.c.payments?.length ?? 0} دفعة بمجموع {fmt(r.total, r.c.currency)}{r.paid ? ` · محصّل ${fmt(r.paid, r.c.currency)}` : ''}
                {r.c.deposit?.amount ? ` · تأمين ${fmt(Number(r.c.deposit.amount), r.c.currency)}` : ''}
              </Text>

              {(r.all.length > 1 || (r.all.length === 1 && !r.unitId)) && !res?.ok && (
                <View style={s.chips}>
                  {r.all.map(u => (
                    <TouchableOpacity key={u.id} onPress={() => setPicked(p => ({ ...p, [r.i]: u.id }))}
                      style={[s.chip, { borderColor: r.unitId === u.id ? colors.primary : colors.border, backgroundColor: r.unitId === u.id ? colors.primary : 'transparent' }]}>
                      <Text style={{ color: r.unitId === u.id ? colors.textInverse : colors.text, fontSize: 12 }}>{u.number} — {propName(u.propertyId)}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}

              {r.problem && !res?.ok && <Text style={[s.line, { color: colors.warning, fontWeight: '600' }]}>⚠ {r.problem}</Text>}
              {res && <Text style={[s.line, { color: res.ok ? colors.success : colors.danger, fontWeight: '700' }]}>{res.msg}</Text>}
              {off && !res && !r.problem && <Text style={[s.line, { color: colors.textMuted }]}>متجاهَل</Text>}
            </View>
          );
        })}
      </ScrollView>

      {rows.length > 0 && (
        <View style={[s.footer, { paddingBottom: insets.bottom + 12, backgroundColor: colors.card, borderTopColor: colors.border }]}>
          <TouchableOpacity disabled={!ready.length || busy} onPress={() => setAsk(true)} activeOpacity={0.85}
            style={[s.btn, { backgroundColor: ready.length ? colors.primary : colors.border }]}>
            {busy ? <ActivityIndicator color={colors.textInverse} /> : (
              <Text style={[s.btnText, { color: colors.textInverse }]}>
                {ready.length ? `استورد ${ready.length} ${ready.length === 1 ? 'عقد' : 'عقود'}` : 'ما فيه عقود جاهزة'}
              </Text>
            )}
          </TouchableOpacity>
        </View>
      )}

      <ConfirmModal
        visible={ask} onClose={() => setAsk(false)}
        onConfirm={() => { setAsk(false); runImport(); }}
        title="استيراد العقود"
        message={`بينضاف ${ready.length} عقد بمستأجريها ودفعاتها. تقدر تعدّل أو تحذف أي عقد بعدين من صفحته.`}
        confirmLabel="استورد" variant="primary"
      />
    </View>
  );
}

const s = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  header: { flexDirection: 'row-reverse', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingBottom: 12, borderBottomWidth: 1 },
  back: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 17, fontWeight: '700' },
  hint: { fontSize: 13, textAlign: 'right', lineHeight: 20 },
  btn: { flexDirection: 'row-reverse', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 13, borderRadius: 10 },
  btnText: { fontSize: 15, fontWeight: '700' },
  paste: { minHeight: 90, borderWidth: 1, borderRadius: 10, padding: 10, textAlign: 'left', fontSize: 12, fontFamily: Platform.OS === 'web' ? 'monospace' : undefined },
  card: { borderWidth: 1.5, borderRadius: 12, padding: 12, gap: 4 },
  rowBetween: { flexDirection: 'row-reverse', justifyContent: 'space-between', alignItems: 'center' },
  cardTitle: { fontSize: 15, fontWeight: '700', textAlign: 'right', flex: 1 },
  line: { fontSize: 13, textAlign: 'right', lineHeight: 20 },
  chips: { flexDirection: 'row-reverse', flexWrap: 'wrap', gap: 6, marginTop: 6 },
  chip: { borderWidth: 1, borderRadius: 16, paddingHorizontal: 10, paddingVertical: 5 },
  footer: { position: 'absolute', left: 0, right: 0, bottom: 0, padding: 12, borderTopWidth: 1 },
});
