/**
 * DashboardHero — الواجهة الكحلية أعلى الرئيسية.
 * سطر واحد يقول حالة المحفظة اليوم، وشريط ذهبي يقول كم تحصّل من مستحقات هذا الشهر.
 * هي العنصر المميز الوحيد في الصفحة؛ كل ما تحتها أبيض هادئ.
 */
import React, { useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Platform } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useAppTheme } from '../../hooks/useAppTheme';
import { useScreenSize } from '../../hooks/useScreenSize';
import { CurrencyText } from '../ui/CurrencyText';
import { useApp } from '../../context/AppProvider';
import { convertToSAR, countryLabel, getCurrency, type MoneyTotal } from '../../utils/currency';

const MONTHS = ['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر'];
const DAYS = ['الأحد','الإثنين','الثلاثاء','الأربعاء','الخميس','الجمعة','السبت'];

const GOLD = '#D4BC8A';
const GOLD_SOFT = '#E7D8B8';

interface Props {
  firstName: string;
  topInset: number;
  notifCount: number;
  onMenu?: () => void;
  stats: { properties: number; rented: number; totalUnits: number; monthlyRevenue: MoneyTotal[]; contractCount: MoneyTotal[]; openMaintenance: number };
  /** مستحق هذا الشهر وكم وصل منه، صف لكل عملة */
  collection: { currency: string; collected: number; totalDue: number }[];
}

function greeting(h: number) {
  if (h < 12) return 'صباح الخير';
  if (h < 18) return 'مساء الخير';
  return 'مساء النور';
}

export function DashboardHero({ firstName, topInset, notifCount, onMenu, stats, collection }: Props) {
  const { colors } = useAppTheme();
  const { isMobile, isSmallPhone, hPad } = useScreenSize();
  const { liveFx } = useApp();
  const now = new Date();
  // آخر دولة اختارها المستخدم تنحفظ على جهازه
  const [picked, setPicked] = useState<string | null>(() => { try { return localStorage.getItem('dtg-home-country'); } catch { return null; } });
  const pick = (c: string) => { setPicked(c); try { localStorage.setItem('dtg-home-country', c); } catch {} };
  const num = (n: number) => Math.round(n).toLocaleString('en-US');
  const codes = [...new Set([...stats.monthlyRevenue.map(r => r.currency), ...collection.map(c => c.currency)])];
  const countries = (codes.length ? codes : ['SAR']).map(currency => {
    const c = collection.find(x => x.currency === currency);
    return {
      key: currency, currency, label: countryLabel(currency),
      revenue: stats.monthlyRevenue.find(r => r.currency === currency)?.amount ?? 0,
      count: stats.contractCount.find(r => r.currency === currency)?.amount ?? 0,
      collected: c?.collected ?? 0, totalDue: c?.totalDue ?? 0,
    };
  }).sort((a, b) => convertToSAR(b.revenue, b.currency) - convertToSAR(a.revenue, a.currency));
  // "الكل": كل عملة تتحوّل للريال بسعر اليوم أول، وبعدها تنجمع
  const inSar = (f: (c: typeof countries[number]) => number) => countries.reduce((s, c) => s + convertToSAR(f(c), c.currency), 0);
  const panels = countries.length < 2 ? countries : [{
    key: 'all', currency: 'SAR', label: 'الكل',
    revenue: inSar(c => c.revenue), count: countries.reduce((s, c) => s + c.count, 0),
    collected: inSar(c => c.collected), totalDue: inSar(c => c.totalDue),
  }, ...countries];
  const p = panels.find(x => x.key === picked) ?? panels[0];
  const count = p.count;
  const fxNote = p.key !== 'all' ? null : countries.filter(c => c.currency !== 'SAR')
    .map(c => `1 ${getCurrency(c.currency).label} = ${+convertToSAR(1, c.currency).toFixed(3)} ريال`).join(' · ');
  const pct = p.totalDue > 0 ? Math.min(100, Math.round((p.collected / p.totalDue) * 100)) : 0;
  const left = Math.max(0, p.totalDue - p.collected);
  const occupancy = stats.totalUnits > 0 ? Math.round((stats.rented / stats.totalUnits) * 100) : 0;

  const figures = [
    { label: 'عقار', value: stats.properties.toLocaleString('en-US'), route: '/(tabs)/properties' },
    { label: `مؤجرة من ${stats.totalUnits}`, value: stats.rented.toLocaleString('en-US'), hint: `${occupancy}%`, route: '/units' },
    { label: 'صيانة مفتوحة', value: stats.openMaintenance.toLocaleString('en-US'), route: '/maintenance' },
  ];

  return (
    <View style={[styles.wrap, { backgroundColor: colors.chrome, paddingTop: topInset + (isSmallPhone ? 10 : 18), paddingHorizontal: hPad + (isMobile ? 4 : 12) }]}>
      {/* الصف العلوي */}
      <View style={styles.top}>
        {onMenu && (
          <TouchableOpacity onPress={onMenu} style={styles.iconBtn} accessibilityLabel="فتح القائمة">
            <Ionicons name="menu-outline" size={24} color={colors.chromeText} />
          </TouchableOpacity>
        )}
        <View style={{ flex: 1 }}>
          <Text style={[styles.hello, { color: colors.chromeText }, isSmallPhone && { fontSize: 20 }]}>
            {greeting(now.getHours())}{firstName ? `، ${firstName}` : ''}
          </Text>
          <Text style={[styles.date, { color: colors.chromeMuted }]}>
            {DAYS[now.getDay()]} {now.getDate()} {MONTHS[now.getMonth()]} {now.getFullYear()}
          </Text>
        </View>
        <TouchableOpacity onPress={() => router.push('/notifications')} style={[styles.iconBtn, { backgroundColor: 'rgba(255,255,255,0.06)' }]} accessibilityLabel="الإشعارات">
          <Ionicons name="notifications-outline" size={21} color={colors.chromeText} />
          {notifCount > 0 && (
            <View style={styles.badge}><Text style={styles.badgeTxt}>{notifCount > 99 ? '99+' : notifCount}</Text></View>
          )}
        </TouchableOpacity>
      </View>

      <View style={[styles.figRow, { marginTop: isMobile ? 20 : 24 }]}>
        {figures.map((f, i) => (
          <TouchableOpacity
            key={f.label}
            onPress={() => router.push(f.route as any)}
            activeOpacity={0.8}
            style={[styles.fig, isMobile ? { flex: 1 } : { minWidth: 150 }, i > 0 && { borderRightWidth: 1, borderRightColor: colors.chromeBorder }, i === 0 && { paddingRight: 0 }]}
          >
            <View style={styles.figValRow}>
              <Text style={[styles.figVal, isSmallPhone && { fontSize: 22 }]}>{f.value}</Text>
              {f.hint && <Text style={[styles.figHint, { color: GOLD }]}>{f.hint}</Text>}
            </View>
            <Text style={[styles.figLabel, { color: colors.chromeMuted }]}>{f.label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {/* عملة وحدة في كل مرة: زر التبديل يختار الدولة، والأرقام تحته كلها لها */}
      <View style={[styles.money, { borderTopColor: colors.chromeBorder }]}>
        {panels.length > 1 && (
          <View style={[styles.toggle, !isMobile && { alignSelf: 'flex-start' }]} accessibilityRole="tablist">
            {panels.map(x => {
              const on = x.key === p.key;
              return (
                <TouchableOpacity key={x.key} onPress={() => pick(x.key)} activeOpacity={0.85}
                  accessibilityRole="tab" accessibilityState={{ selected: on }}
                  style={[styles.toggleBtn, isMobile && { flex: 1, minWidth: 0, paddingHorizontal: 4 }, on && { backgroundColor: GOLD }]}>
                  <Text style={[styles.toggleTxt, { color: on ? '#0F2A47' : colors.chromeText }]}>{x.label}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        )}

        <View style={[styles.moneyRow, isMobile && { flexDirection: 'column', alignItems: 'stretch', gap: 18 }]}>
          <TouchableOpacity onPress={() => router.push('/financial-reports' as any)} activeOpacity={0.8} style={{ gap: 4 }}>
            <Text style={[styles.figLabel, { color: colors.chromeMuted }]}>
              الإيراد الشهري المتوقع{count ? ` من ${count === 1 ? 'عقد واحد' : count === 2 ? 'عقدين' : `${count} ${count <= 10 ? 'عقود' : 'عقد'}`}` : ''}
            </Text>
            <CurrencyText amount={p.revenue} currency={p.currency} size={isSmallPhone ? 28 : 36} color="#FFFFFF" style={{ fontWeight: '600' }} />
          </TouchableOpacity>

          <TouchableOpacity onPress={() => router.push('/collections' as any)} activeOpacity={0.85} style={[{ gap: 8 }, !isMobile && { flex: 1 }]}>
            <View style={styles.collectHead}>
              <Text style={[styles.collectTitle, { color: colors.chromeText }]}>تحصيل {MONTHS[now.getMonth()]}</Text>
              {p.totalDue > 0 && <Text style={[styles.collectPct, { color: GOLD_SOFT }]}>{pct}%</Text>}
            </View>
            <View style={[styles.track, { backgroundColor: 'rgba(255,255,255,0.08)' }]}>
              <View style={[styles.fill, { width: `${pct}%` as any }]} />
            </View>
            {p.totalDue > 0 ? (
              <View style={styles.collectHead}>
                <Text style={[styles.collectTxt, { color: colors.chromeMuted }]}>وصل <Text style={styles.collectNum}>{num(p.collected)}</Text> من {num(p.totalDue)}</Text>
                <Text style={[styles.collectTxt, { color: left > 0 ? GOLD_SOFT : colors.chromeMuted }]}>{left > 0 ? `باقي ${num(left)}` : 'تحصّل كامل'}</Text>
              </View>
            ) : (
              <Text style={[styles.collectTxt, { color: colors.chromeMuted }]}>ما فيه دفعات مستحقة هذا الشهر</Text>
            )}
          </TouchableOpacity>
        </View>
        {fxNote && (
          <Text style={[styles.figLabel, { color: colors.chromeMuted }]}>
            محوّل للريال {liveFx ? 'بسعر السوق اليومي' : 'بآخر سعر محفوظ'}: {fxNote}
          </Text>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    paddingBottom: 22,
    borderBottomLeftRadius: 20, borderBottomRightRadius: 20,
    ...(Platform.OS === 'web' ? { backgroundImage: 'radial-gradient(120% 140% at 100% 0%, rgba(176,141,79,0.16) 0%, rgba(176,141,79,0) 55%)' } as any : {}),
  },
  top: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  hello: { fontSize: 24, fontWeight: '600', textAlign: 'right' },
  date: { fontSize: 13, marginTop: 2, textAlign: 'right' },
  iconBtn: { width: 42, height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', top: 4, left: 4, minWidth: 18, height: 18, borderRadius: 9, backgroundColor: '#D9432F', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  badgeTxt: { color: '#FFFFFF', fontSize: 10, fontWeight: '700' },
  money: { marginTop: 20, paddingTop: 18, borderTopWidth: 1, gap: 18 },
  moneyRow: { flexDirection: 'row', alignItems: 'center', gap: 48 },
  toggle: { flexDirection: 'row', alignSelf: 'stretch', padding: 4, gap: 4, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.07)' },
  toggleBtn: { minHeight: 44, minWidth: 96, paddingHorizontal: 14, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  toggleTxt: { fontSize: 15, fontWeight: '700' },
  figRow: { flexDirection: 'row' },
  fig: { paddingHorizontal: 16, gap: 2 },
  figValRow: { flexDirection: 'row', alignItems: 'baseline', gap: 6 },
  figVal: { color: '#FFFFFF', fontSize: 26, fontWeight: '600', textAlign: 'right' },
  figHint: { fontSize: 13, fontWeight: '600' },
  figLabel: { fontSize: 12, textAlign: 'right' },
  collectHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  collectTitle: { fontSize: 14, fontWeight: '500' },
  collectPct: { fontSize: 16, fontWeight: '700' },
  track: { height: 8, borderRadius: 4, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 5, backgroundColor: GOLD },
  collectTxt: { fontSize: 13, textAlign: 'right' },
  collectNum: { color: '#FFFFFF', fontWeight: '600' },
});
