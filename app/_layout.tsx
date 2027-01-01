import { WhatsNew } from '../components/ui/WhatsNew';
import { PushPrompt } from '../components/ui/PushPrompt';
import { SnowOverlay } from '../components/ui/SnowOverlay';
import { Stack, router, usePathname } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AppProvider, useApp } from '../context/AppProvider';
import { SidebarProvider, useSidebar } from '../context/SidebarContext';
import { FinanceProvider } from '../context/FinanceProvider';
import { RequestsProvider } from '../context/RequestsProvider';
import { UpdateBanner } from '../components/ui/UpdateBanner';
import { NoticeBanner } from '../components/ui/NoticeBanner';
import { installGlobalErrorHandlers } from '../lib/errorReporter';
installGlobalErrorHandlers();
import { useColorScheme, Platform, View, ActivityIndicator, I18nManager } from 'react-native';
import { Colors } from '../constants/Colors';
import { useEffect, useRef, useState } from 'react';
import { onAuthChange } from '../lib/auth';
import { useScreenSize } from '../hooks/useScreenSize';
import { WebSidebar, WebDrawer } from '../components/navigation/WebSidebar';
import { WebBottomBar, shouldShowBottomBar } from '../components/navigation/WebBottomBar';
import { AiOrb } from '../components/ai/AiOrb';
import * as Font from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import Ionicons from '@expo/vector-icons/Ionicons';
import { ErrorBoundary } from '../components/ui/ErrorBoundary';
import { OfflineBanner } from '../components/ui/OfflineBanner';
import { OwnerPreviewBanner } from '../components/ui/OwnerPreviewBanner';
import { PWAInstallPrompt } from '../components/ui/PWAInstallPrompt';
import { OnboardingTour } from '../components/ui/OnboardingTour';
import { initSessionManager } from '../lib/sessionManager';
import { shouldEnterApp, signedOutRedirect, AUTH_SCREENS } from '../lib/authRouting';
import { ChoosePasswordPrompt } from '../components/ui/ChoosePasswordPrompt';

SplashScreen.preventAutoHideAsync();


if (Platform.OS !== 'web' && !I18nManager.isRTL) {
  I18nManager.allowRTL(true);
  I18nManager.forceRTL(true);
}

function StackContent() {
  const { isDesktop } = useScreenSize();
  const pathname = usePathname();
  // '/' هو مسار home tab للمستخدم المسجل — لا يُدرج هنا
  const NO_SIDEBAR_PATHS = ['/login', '/register-code', '/about', '/privacy-policy', '/terms-of-service', '/contact-us'];
  const isLogin = NO_SIDEBAR_PATHS.includes(pathname);
  const { theme } = useApp();
  const systemScheme = useColorScheme();
  const resolvedScheme = theme === 'system' ? (systemScheme ?? 'light') : theme;
  const colors = Colors[resolvedScheme];
  const { open: drawerOpen } = useSidebar();

  const stack = (
    <Stack
      screenOptions={{
        headerShown: false,
        animation: 'slide_from_left',
        contentStyle: { backgroundColor: colors.background },
      }}
    >
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="login" options={{ headerShown: false, animation: 'fade' }} />
      <Stack.Screen name="register-code" options={{ headerShown: false, animation: 'fade' }} />
      <Stack.Screen name="property/[id]" options={{ headerShown: false }} />
      <Stack.Screen name="owner/[id]" options={{ headerShown: false }} />
      <Stack.Screen name="tenant/[id]" options={{ headerShown: false }} />
      <Stack.Screen name="contract/[id]" options={{ headerShown: false }} />
      <Stack.Screen name="unit/[id]" options={{ headerShown: false }} />
      <Stack.Screen name="payment/[id]" options={{ headerShown: false }} />
      <Stack.Screen name="maintenance/[id]" options={{ headerShown: false }} />
      <Stack.Screen name="add-property" options={{ headerShown: false, presentation: 'modal' }} />
      <Stack.Screen name="add-owner" options={{ headerShown: false, presentation: 'modal' }} />
      <Stack.Screen name="add-tenant" options={{ headerShown: false, presentation: 'modal' }} />
      <Stack.Screen name="add-contract" options={{ headerShown: false, presentation: 'modal' }} />
      <Stack.Screen name="scan-contract" options={{ headerShown: false, presentation: 'modal' }} />
      <Stack.Screen name="assistant" options={{ headerShown: false }} />
      <Stack.Screen name="assistant-settings" options={{ headerShown: false }} />
      <Stack.Screen name="sanad-insights" options={{ headerShown: false }} />
      <Stack.Screen name="add-unit" options={{ headerShown: false, presentation: 'modal' }} />
      <Stack.Screen name="add-maintenance" options={{ headerShown: false, presentation: 'modal' }} />
      <Stack.Screen name="add-booking" options={{ headerShown: false, presentation: 'modal' }} />
      <Stack.Screen name="edit-booking/[id]" options={{ headerShown: false, presentation: 'modal' }} />
      <Stack.Screen name="edit-property/[id]" options={{ headerShown: false, presentation: 'modal' }} />
      <Stack.Screen name="edit-owner/[id]" options={{ headerShown: false, presentation: 'modal' }} />
      <Stack.Screen name="edit-tenant/[id]" options={{ headerShown: false, presentation: 'modal' }} />
      <Stack.Screen name="edit-contract/[id]" options={{ headerShown: false, presentation: 'modal' }} />
      <Stack.Screen name="transfer-tenant/[id]" options={{ headerShown: false, presentation: 'modal' }} />
      <Stack.Screen name="edit-unit/[id]" options={{ headerShown: false, presentation: 'modal' }} />
      <Stack.Screen name="edit-profile" options={{ headerShown: false }} />
      <Stack.Screen name="record-payment" options={{ headerShown: false, presentation: 'modal' }} />
      <Stack.Screen name="add-expense" options={{ headerShown: false, presentation: 'modal' }} />
      <Stack.Screen name="edit-deed/[unitId]" options={{ headerShown: false, presentation: 'modal' }} />
      <Stack.Screen name="audit-log" options={{ headerShown: false }} />
      <Stack.Screen name="calendar" options={{ headerShown: false }} />
      <Stack.Screen name="tenants" options={{ headerShown: false }} />
      <Stack.Screen name="units" options={{ headerShown: false }} />
      <Stack.Screen name="payments" options={{ headerShown: false }} />
      <Stack.Screen name="collections" options={{ headerShown: false }} />
      <Stack.Screen name="renewals" options={{ headerShown: false }} />
      <Stack.Screen name="maintenance" options={{ headerShown: false }} />
      <Stack.Screen name="filter-properties" options={{ headerShown: false, presentation: 'modal' }} />
      <Stack.Screen name="notifications" options={{ headerShown: false }} />
      <Stack.Screen name="financial-reports" options={{ headerShown: false }} />
      <Stack.Screen name="settings" options={{ headerShown: false }} />
      <Stack.Screen name="change-password" options={{ headerShown: false }} />
      <Stack.Screen name="help-center" options={{ headerShown: false }} />
      <Stack.Screen name="contact-us" options={{ headerShown: false }} />
      <Stack.Screen name="privacy-policy"   options={{ headerShown: false }} />
      <Stack.Screen name="terms-of-service" options={{ headerShown: false }} />
      <Stack.Screen name="about"            options={{ headerShown: false }} />
      <Stack.Screen name="user-management" options={{ headerShown: false }} />
      <Stack.Screen name="backup" options={{ headerShown: false }} />
      <Stack.Screen name="ledger" options={{ headerShown: false }} />
      <Stack.Screen name="system-settings" options={{ headerShown: false }} />
      <Stack.Screen name="dashboard"    options={{ headerShown: false }} />
      <Stack.Screen name="reports"      options={{ headerShown: false }} />
      <Stack.Screen name="action-log"   options={{ headerShown: false }} />
      <Stack.Screen name="payment-log"  options={{ headerShown: false }} />
    </Stack>
  );

  if (Platform.OS === 'web' && !isLogin) {
    if (isDesktop) {
      return (
        <View style={{ flex: 1, flexDirection: 'row', backgroundColor: colors.background }}>
          <WebSidebar />
          <View style={{ flex: 1 }}><NoticeBanner topInset={false} />{stack}</View>
          <AiOrb />
          <WhatsNew />
          <PushPrompt />
          <SnowOverlay />
        </View>
      );
    }
    if (typeof document !== 'undefined') {
      // الجزء اللي يرسمه النظام تحت التطبيق ياخذ لون الصفحة: لون الشريط السفلي لو ظاهر، وإلا لون الخلفية
      const under = drawerOpen ? colors.chromeRaised : shouldShowBottomBar(pathname) ? colors.card : colors.background;
      document.documentElement.style.background = under;
      document.body.style.background = under;
    }
    return (
      <View style={{ flex: 1, backgroundColor: colors.background }}>
        <View style={{ flex: 1 }}>{stack}</View>
        <NoticeBanner topInset={false} />
        <WebBottomBar />
        <AiOrb />
        <WhatsNew />
          <PushPrompt />
          <SnowOverlay />
        <WebDrawer />
      </View>
    );
  }

  return stack;
}

function AuthWatcher({ onReady }: { onReady: () => void }) {
  const pathname = usePathname();
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  // Keep a ref so the onAuthChange closure always reads the current pathname
  // without needing to re-subscribe every time the URL changes.
  const pathnameRef = useRef(pathname);
  // Track the session manager cleanup so we never stack listeners across logins.
  const sessionCleanupRef = useRef<(() => void) | null>(null);
  useEffect(() => { pathnameRef.current = pathname; }, [pathname]);

  useEffect(() => {
    console.log('[APP_START] AuthWatcher mounted');
    let lastState: boolean | null = null;

    const navigate = (user: import('firebase/auth').User | null) => {
      if (user) {
        // Ensure session manager is running
        if (!sessionCleanupRef.current) {
          sessionCleanupRef.current = initSessionManager(() => router.replace('/login'));
        }
        // الانتقال بعد الدخول يتولاه الحارس التفاعلي أدناه لا هذه اللقطة:
        // هذا النداء يقع مرة واحدة عند تغيّر حالة المصادقة، وقد يقع قبل أن يستقر
        // المسار، فيُقرَّر "لا تنقّل" ولا يُعاد النظر أبداً — وهو سبب بقاء المستخدم
        // على شاشة الدخول حتى يحدّث الصفحة يدوياً.
      } else {
        sessionCleanupRef.current?.();
        sessionCleanupRef.current = null;
        const target = signedOutRedirect(pathnameRef.current);
        if (target) {
          console.log('[AUTH_STATE_CHANGED] user=signed-out → navigating to', target);
          router.replace(target as any);
        }
      }
    };

    // Fallback: if Firebase never calls back (offline + no cached token), unblock UI after 5s
    // We do NOT call navigate(null) here — we let the user stay on whatever screen they're on
    // and only redirect if we know for certain there is no user.
    // فتح فوري: لو آخر مستخدم فتح التطبيق محفوظ ملفه على الجهاز، نعرض التطبيق على طول
    // بدون ما ننتظر Firebase يتأكد (يأخذ ثواني في الآيفون). لو طلع مو مسجّل، يتحوّل للدخول.
    try {
      const last = localStorage.getItem('dtg-last-uid');
      if (last && JSON.parse(localStorage.getItem(`dtg-profile-${last}`) || 'null')?.role) onReady();
    } catch { /* ننتظر Firebase */ }

    const fallbackTimeout = setTimeout(() => {
      console.warn('[AUTH_STATE_CHANGED] fallback timeout — unblocking UI without redirect');
      onReady();
    }, 5000);

    const unsub = onAuthChange(user => {
      console.log('[AUTH_STATE_CHANGED]', user ? `uid=${user.uid}` : 'signed-out');
      // Always clear fallback on first real Firebase callback
      clearTimeout(fallbackTimeout);
      onReady();

      const loggedIn = !!user;
      setSignedIn(loggedIn);
      // Only act when auth state actually changes (prevents double-navigate on rapid events)
      if (lastState !== loggedIn) {
        lastState = loggedIn;
        navigate(user);
      }
    });

    return () => {
      clearTimeout(fallbackTimeout);
      unsub();
      sessionCleanupRef.current?.();
      sessionCleanupRef.current = null;
    };
  }, []);

  /**
   * حارس الدخول: متى اجتمع "مسجَّل دخول" و"ما زال على شاشة عامة" ⇒ انتقل.
   * تفاعلي لا لقطة واحدة، فلا يهمّ أيّهما استقر أولاً — حالة المصادقة أم المسار.
   * لا ينطلق إلا من الشاشات العامة، فلا يُعيد تركيب الجذر عندما يكون المستخدم
   * داخل التطبيق أصلاً (المسار '/').
   */
  useEffect(() => {
    if (!shouldEnterApp(signedIn, pathname)) return;
    console.log('[AUTH_GUARD] signed-in on', pathname, '→ entering app');
    // انتقال داخلي أولاً (بدون إعادة تحميل): إعادة التحميل الكاملة في وضع
    // "أُضيف للشاشة الرئيسية" على الآيفون كانت أحياناً تعلق وهي تقرأ الجلسة من
    // جديد، فيبقى المستخدم على شاشة الدخول حتى يقفل التطبيق ويفتحه.
    router.replace('/(tabs)');
    // احتياط: لو بعد ثانيتين ما زلنا على شاشة عامة، نعيد التحميل مرة وحدة
    const t = setTimeout(() => {
      if (typeof window === 'undefined') return;
      const still = AUTH_SCREENS.includes(window.location.pathname);
      if (still) window.location.replace('/');
    }, 2000);
    return () => clearTimeout(t);
  }, [signedIn, pathname]);

  return null;
}

function ThemedApp() {
  const { theme } = useApp();
  const systemScheme = useColorScheme();
  const resolvedScheme = theme === 'system' ? (systemScheme ?? 'light') : theme;

  return (
    <>
      <StatusBar style={resolvedScheme === 'dark' ? 'light' : 'dark'} />
      <StackContent />
    </>
  );
}

export default function RootLayout() {
  const [fontsLoaded] = Font.useFonts({ ...Ionicons.font });
  const [authReady, setAuthReady] = useState(false);
  const ready = Platform.OS === 'web' ? true : fontsLoaded;

  // الضغط على إشعار الجوال والتطبيق مفتوح: يروح للصفحة المقصودة (الشيكات، الدفعات...)
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof navigator === 'undefined' || !navigator.serviceWorker) return;
    const h = (e: MessageEvent) => { if (e.data?.type === 'dtg-nav' && typeof e.data.url === 'string') { try { router.push(e.data.url as any); } catch {} } };
    navigator.serviceWorker.addEventListener('message', h);
    return () => navigator.serviceWorker.removeEventListener('message', h);
  }, []);

  // علامة إن كود التطبيق اشتغل — بدونها app/+html.tsx يعتبر الصفحة ميتة ويعيد فتحها
  useEffect(() => { if (Platform.OS === 'web' && typeof window !== 'undefined') (window as any).__dtgBooted = true; }, []);

  // شاشة الافتتاح (من app/+html.tsx) تختفي أول ما يجهز التطبيق ويرسم أول شاشة
  useEffect(() => {
    if (!authReady || Platform.OS !== 'web') return;
    requestAnimationFrame(() => requestAnimationFrame(() => { try { (window as any).__dtgHideBoot?.(); } catch {} }));
  }, [authReady]);

  useEffect(() => {
    // On web, fonts are already loaded via CSS @font-face — don't block the splash on the JS font loader
    if (Platform.OS === 'web' || fontsLoaded) {
      SplashScreen.hideAsync();
    }
  }, [fontsLoaded]);

  if (!ready) return null;

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <ErrorBoundary>
          <AppProvider>
            <FinanceProvider>
            <RequestsProvider>
            <SidebarProvider>
              <AuthWatcher onReady={() => setAuthReady(true)} />
              {authReady ? (
                <>
                  <OwnerPreviewBanner />
                  <ThemedApp />
                  <OfflineBanner />
                  <UpdateBanner />
                  <ChoosePasswordPrompt />
                  <PWAInstallPrompt />
                  <OnboardingTour />
                </>
              ) : (
                // شاشة انتظار Auth — تمنع الشاشة البيضاء والـ touch warnings
                // على الويب شاشة الافتتاح الكحلية فوقها؛ هنا نفس اللون عشان ما يبان أي وميض
                <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: Platform.OS === 'web' ? '#021C36' : '#F9FAFB' }}>
                  {Platform.OS !== 'web' && <ActivityIndicator size="large" color="#0F2A47" />}
                </View>
              )}
            </SidebarProvider>
            </RequestsProvider>
            </FinanceProvider>
          </AppProvider>
        </ErrorBoundary>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
