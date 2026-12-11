/**
 * صفحة التعريف (أول ما يفتح الموقع بدون دخول، وبعد تسجيل الخروج).
 * هوية DTG: كحلي بوهج ذهبي، والشعار الحقيقي بدل أيقونة المبنى.
 */
import React from 'react';
import { View, Text, ScrollView, StyleSheet, TouchableOpacity, Image, Platform, useWindowDimensions } from 'react-native';
import { router } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const NAVY = '#071729';
const GOLD = '#D4BC8A';

const FEATURES: { icon: string; title: string; desc: string }[] = [
  { icon: 'cash-outline',            title: 'التحصيل والشيكات',     desc: 'كل قسط وحالته، تنبيه قبل إيداع الشيك، ومتابعة المتأخرات والشيكات المرتدة.' },
  { icon: 'document-text-outline',   title: 'العقود والتأمين',      desc: 'عقود بأقساط شهرية أو ربعية أو سنوية، والتأمين وانتقاله للمستأجر الجديد.' },
  { icon: 'people-outline',          title: 'الملاك وكشوف الحساب',  desc: 'كل مالك يدخل ويشوف عقاراته بس، وتقرير شهري جاهز للإرسال.' },
  { icon: 'shield-checkmark-outline',title: 'التوثيق حسب الدولة',   desc: 'رقم عقد إيجار، إيجاري دبي، الشارقة، أبوظبي، والشهر العقاري في مصر.' },
  { icon: 'sparkles-outline',        title: 'مساعد ذكي بالعربي',    desc: 'اسأل "مين متأخر؟" أو "كم حصّلنا هالشهر؟" ويجاوبك من بياناتك.' },
  { icon: 'notifications-outline',   title: 'تنبيهات في وقتها',     desc: 'انتهاء العقود والمستندات، مهلة نموذج الاستلام، والأقساط المستحقة.' },
];

export default function AboutScreen() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const wide = width >= 760;

  return (
    <View style={styles.root}>
      {Platform.OS === 'web' && (
        <View pointerEvents="none" style={[StyleSheet.absoluteFillObject, { backgroundImage: 'radial-gradient(80% 55% at 100% 0%, rgba(212,188,138,0.20) 0%, rgba(212,188,138,0) 60%), radial-gradient(60% 40% at 0% 100%, rgba(47,107,255,0.10) 0%, rgba(47,107,255,0) 70%)' } as any]} />
      )}

      {/* الشريط العلوي */}
      <View style={[styles.topBar, { paddingTop: insets.top + 12 }]}>
        <View />
        <TouchableOpacity style={styles.topLogin} onPress={() => router.replace('/login')} accessibilityRole="button">
          <Text style={styles.topLoginText}>تسجيل الدخول</Text>
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 40 }} showsVerticalScrollIndicator={false}>
        {/* البطل */}
        <View style={styles.hero}>
          <Image source={require('../assets/images/sidebar-logo.png')} style={[styles.heroLogo, wide && { width: 360, height: 120 }]} resizeMode="contain" />
          <Text style={[styles.heroTitle, wide && { fontSize: 40, lineHeight: 54 }]}>عقاراتك وتحصيلك{'\n'}في مكان واحد</Text>
          <Text style={styles.heroDesc}>
            نظام إدارة عقارات عربي للملاك ومكاتب الإدارة: العقود، الأقساط، الشيكات، التأمين، وكشوف حساب الملاك — من الجوال أو الكمبيوتر.
          </Text>

          <View style={[styles.ctaRow, wide && { flexDirection: 'row' }]}>
            <TouchableOpacity style={styles.ctaPrimary} onPress={() => router.replace('/login')} activeOpacity={0.85}>
              <Ionicons name="log-in-outline" size={20} color={NAVY} />
              <Text style={styles.ctaPrimaryText}>تسجيل الدخول</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.ctaSecondary} onPress={() => router.push('/register-code')} activeOpacity={0.85}>
              <Ionicons name="key-outline" size={18} color={GOLD} />
              <Text style={styles.ctaSecondaryText}>عندك كود دعوة؟</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.trustRow}>
            {['يشتغل على الآيفون والأندرويد والكمبيوتر', 'كل مالك يشوف بياناته بس', 'عملات متعددة'].map(t => (
              <View key={t} style={styles.trustItem}>
                <Ionicons name="checkmark-circle" size={14} color={GOLD} />
                <Text style={styles.trustText}>{t}</Text>
              </View>
            ))}
          </View>
        </View>

        {/* المميزات */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>وش يسوي لك التطبيق</Text>
          <View style={[styles.grid, wide && { flexDirection: 'row', flexWrap: 'wrap' }]}>
            {FEATURES.map(f => (
              <View key={f.title} style={[styles.feature, wide && { width: '48.5%' }]}>
                <View style={styles.featureIcon}>
                  <Ionicons name={f.icon as any} size={22} color={GOLD} />
                </View>
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={styles.featureTitle}>{f.title}</Text>
                  <Text style={styles.featureDesc}>{f.desc}</Text>
                </View>
              </View>
            ))}
          </View>
        </View>

        {/* الذيل */}
        <View style={styles.footer}>
          {[
            ['سياسة الخصوصية', '/privacy-policy'],
            ['شروط الخدمة', '/terms-of-service'],
            ['تواصل معنا', '/contact-us'],
          ].map(([label, href], i) => (
            <React.Fragment key={href}>
              {i > 0 && <Text style={styles.footerDot}>·</Text>}
              <TouchableOpacity onPress={() => router.push(href as any)}>
                <Text style={styles.footerLink}>{label}</Text>
              </TouchableOpacity>
            </React.Fragment>
          ))}
        </View>
        <Text style={styles.copyright}>© {new Date().getFullYear()} DTG Rentals</Text>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root:            { flex: 1, backgroundColor: NAVY },
  topBar:          { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingBottom: 12, },
  topLogo:         { width: 132, height: 44 },
  topLogin:        { borderWidth: 1, borderColor: 'rgba(212,188,138,0.6)', paddingHorizontal: 16, paddingVertical: 8, borderRadius: 999 },
  topLoginText:    { color: GOLD, fontSize: 14, fontWeight: '700' },

  hero:            { alignItems: 'center', paddingHorizontal: 24, paddingTop: 40, paddingBottom: 36, maxWidth: 760, width: '100%', alignSelf: 'center' },
  heroLogo:        { width: 260, height: 88, marginBottom: 28 },
  heroTitle:       { color: '#FFFFFF', fontSize: 30, lineHeight: 42, fontWeight: '800', textAlign: 'center', marginBottom: 14 },
  heroDesc:        { color: 'rgba(255,255,255,0.72)', fontSize: 15, lineHeight: 26, textAlign: 'center', maxWidth: 560, marginBottom: 28 },
  ctaRow:          { width: '100%', maxWidth: 520, gap: 12, justifyContent: 'center' },
  ctaPrimary:      { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: GOLD, paddingVertical: 15, borderRadius: 14 },
  ctaPrimaryText:  { color: NAVY, fontSize: 16, fontWeight: '800' },
  ctaSecondary:    { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderWidth: 1.5, borderColor: 'rgba(212,188,138,0.55)', paddingVertical: 14, borderRadius: 14 },
  ctaSecondaryText:{ color: GOLD, fontSize: 15, fontWeight: '700' },
  trustRow:        { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 14, marginTop: 22 },
  trustItem:       { flexDirection: 'row', alignItems: 'center', gap: 5 },
  trustText:       { color: 'rgba(255,255,255,0.6)', fontSize: 12 },

  section:         { paddingHorizontal: 20, maxWidth: 900, width: '100%', alignSelf: 'center' },
  sectionTitle:    { color: '#FFFFFF', fontSize: 20, fontWeight: '800', marginBottom: 16, textAlign: 'center' },
  grid:            { gap: 12, justifyContent: 'space-between' },
  feature:         { flexDirection: 'row', alignItems: 'flex-start', gap: 14, backgroundColor: 'rgba(255,255,255,0.045)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.09)', borderRadius: 16, padding: 16 },
  featureIcon:     { width: 44, height: 44, borderRadius: 12, backgroundColor: 'rgba(212,188,138,0.12)', alignItems: 'center', justifyContent: 'center' },
  featureTitle:    { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
  featureDesc:     { color: 'rgba(255,255,255,0.62)', fontSize: 13, lineHeight: 21 },

  footer:          { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 10, marginTop: 40, flexWrap: 'wrap', paddingHorizontal: 20 },
  footerLink:      { color: 'rgba(255,255,255,0.7)', fontSize: 13 },
  footerDot:       { color: 'rgba(255,255,255,0.3)', fontSize: 13 },
  copyright:       { color: 'rgba(255,255,255,0.3)', fontSize: 12, textAlign: 'center', marginTop: 10 },
});
