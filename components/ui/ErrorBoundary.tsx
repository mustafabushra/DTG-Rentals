import React, { Component, ErrorInfo } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ScrollView } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { trackError } from '../../lib/analytics';
import { logger } from '../../lib/logger';
import { reportError } from '../../lib/errorReporter';

interface Props { children: React.ReactNode; fallbackLabel?: string; }
interface State { hasError: boolean; error: Error | null; }

/** يمسح نسخة التطبيق المحفوظة على الجهاز ويعيد التحميل — عشان اللي ماسك نسخة قديمة فيها خلل يتحدّث لحاله */
export async function hardReload() {
  if (typeof window === 'undefined') return;
  try { const ks = await caches.keys(); await Promise.all(ks.map(k => caches.delete(k))); } catch {}
  try { const rs = await navigator.serviceWorker?.getRegistrations?.(); await Promise.all((rs ?? []).map(r => r.update().catch(() => {}))); } catch {}
  window.location.reload();
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, error: null };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    logger.error('ErrorBoundary', error.message, { stack: info.componentStack?.slice(0, 300) });
    trackError(error, 'ErrorBoundary');
    // أول مرة يطيح في هذي الجلسة: نجيب أحدث نسخة من السيرفر تلقائياً (مرة وحدة كل دقيقتين عشان ما يدخل في حلقة)
    try {
      if (typeof window !== 'undefined' && typeof sessionStorage !== 'undefined') {
        const last = Number(sessionStorage.getItem('dtg-heal') || 0);
        if (Date.now() - last > 120_000) { sessionStorage.setItem('dtg-heal', String(Date.now())); setTimeout(() => { hardReload(); }, 300); }
      }
    } catch {}
    reportError(error, 'شاشة توقفت (ErrorBoundary)', { component: (info.componentStack ?? '').split('\n').filter(Boolean)[0]?.trim().slice(0, 80) ?? '' });
  }

  reset = () => this.setState({ hasError: false, error: null });

  render() {
    if (!this.state.hasError) return this.props.children;

    return (
      <View style={s.container}>
        <Ionicons name="alert-circle-outline" size={56} color="#D92D20" />
        <Text style={s.title}>حدث خطأ غير متوقع</Text>
        <Text style={s.sub}>
          {this.props.fallbackLabel ?? 'انرسل تقرير بالخطأ للمدير تلقائياً. جرّب مرة ثانية.'}
        </Text>
        {!!this.state.error && (
          <Text selectable style={{ color: '#98A2B3', fontSize: 11, textAlign: 'center', marginTop: 10, paddingHorizontal: 24 }} numberOfLines={4}>
            {String(this.state.error.message || this.state.error).slice(0, 160)}{'\n'}{(typeof navigator !== 'undefined' ? navigator.userAgent : '').replace(/^Mozilla\/5\.0 /, '').slice(0, 110)}
          </Text>
        )}
        {__DEV__ && this.state.error && (
          <ScrollView style={s.debugBox}>
            <Text style={s.debugText}>{this.state.error.message}</Text>
            <Text style={[s.debugText, { marginTop: 8, opacity: 0.7 }]}>{this.state.error.stack?.slice(0, 400)}</Text>
          </ScrollView>
        )}
        <TouchableOpacity style={s.btn} onPress={() => { if (typeof window !== 'undefined' && typeof caches !== 'undefined') hardReload(); else this.reset(); }}>
          <Ionicons name="refresh" size={18} color="#FFF" />
          <Text style={s.btnText}>إعادة المحاولة</Text>
        </TouchableOpacity>
      </View>
    );
  }
}

const s = StyleSheet.create({
  container: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 32, gap: 16 },
  title:     { fontSize: 20, fontWeight: '700', textAlign: 'center', color: '#161616' },
  sub:       { fontSize: 14, textAlign: 'center', color: '#6C737F', lineHeight: 22 },
  debugBox:  { maxHeight: 120, backgroundColor: '#FFF5F5', borderRadius: 8, padding: 12, width: '100%' },
  debugText: { fontSize: 11, color: '#C53030', fontFamily: 'monospace' },
  btn:       { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#0F2A47', paddingHorizontal: 24, paddingVertical: 12, borderRadius: 12 },
  btnText:   { color: '#FFF', fontSize: 15, fontWeight: '600' },
});
