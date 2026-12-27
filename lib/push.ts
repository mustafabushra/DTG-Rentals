/**
 * اشتراك الجهاز في إشعارات الجوال. الإرسال من GitHub (scripts/push-daily.ts) مرتين باليوم.
 * الآيفون: لازم التطبيق مثبّت على الشاشة الرئيسية (iOS 16.4+)، والطلب من ضغطة زر.
 */
import { doc, setDoc, deleteDoc } from 'firebase/firestore';
import { db, auth } from './firebase';
import { getActiveOrgId, getOne } from './firestoreService';

export function pushSupported(): boolean {
  if (typeof window === 'undefined') return false;
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

export function isIOS(): boolean {
  return typeof navigator !== 'undefined' && /iPad|iPhone|iPod/.test(navigator.userAgent);
}
export function isStandalone(): boolean {
  try { return window.matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true; } catch { return false; }
}

export function pushState(): 'unsupported' | 'needs-install' | 'granted' | 'denied' | 'default' {
  if (isIOS() && !isStandalone()) return 'needs-install';
  if (!pushSupported()) return 'unsupported';
  return Notification.permission as any;
}

function b64ToBytes(b64: string): Uint8Array {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const s = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(s, c => c.charCodeAt(0));
}
async function hashId(s: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return Array.from(new Uint8Array(d)).slice(0, 12).map(b => b.toString(16).padStart(2, '0')).join('');
}

/** يطلب الإذن ويشترك ويحفظ الاشتراك. يرجع رسالة خطأ أو null */
export async function enablePush(user: { id: string; role: string; ownerId?: string }): Promise<string | null> {
  const st = pushState();
  if (st === 'needs-install') return 'في الآيفون: أضف التطبيق للشاشة الرئيسية أول، وافتحه من الأيقونة.';
  if (st === 'unsupported') return 'جهازك أو متصفحك ما يدعم الإشعارات.';
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return 'ما انسمح بالإشعارات. تقدر تفعّلها من إعدادات الجوال ← التطبيق ← الإشعارات.';
  const org = getActiveOrgId();
  const cfg: any = await getOne(org, 'settings', 'push').catch(() => null);
  if (!cfg?.vapidPublic) return 'الإشعارات تتجهّز من جهتنا. جرّب بعد ساعة.';
  // ready ما يرجع أبداً لو ما فيه service worker مسجّل — نحطّ له مهلة بدل ما يعلّق الزر
  const reg = await Promise.race([
    navigator.serviceWorker.ready,
    new Promise<never>((_, rej) => setTimeout(() => rej(new Error('sw-timeout')), 10000)),
  ]);
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(cfg.vapidPublic) as any });
  const json = sub.toJSON();
  const id = await hashId(json.endpoint || '');
  await setDoc(doc(db, 'orgs', org, 'pushSubs', id), {
    userId: auth?.currentUser?.uid ?? user.id,
    role: user.role,
    ownerId: user.ownerId ?? null,
    sub: { endpoint: json.endpoint, keys: json.keys },
    device: isIOS() ? 'iphone' : /Android/i.test(navigator.userAgent) ? 'android' : 'desktop',
    createdAt: new Date().toISOString(),
  });
  try { localStorage.setItem('dtg-push-on', '1'); } catch {}
  return null;
}

export async function disablePush(): Promise<void> {
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub) {
      const id = await hashId(sub.endpoint);
      await deleteDoc(doc(db, 'orgs', getActiveOrgId(), 'pushSubs', id)).catch(() => {});
      await sub.unsubscribe();
    }
  } catch {}
  try { localStorage.removeItem('dtg-push-on'); } catch {}
}

/** إشعار تجريبي من الجهاز نفسه (بدون سيرفر) — يتأكد إن الجوال يعرض إشعارات التطبيق */
export async function localTest(): Promise<string | null> {
  try {
    if (Notification.permission !== 'granted') return 'الإشعارات مو مسموحة للتطبيق.';
    const reg = await navigator.serviceWorker.ready;
    await reg.showNotification('DTG Rentals', { body: 'إشعار تجريبي من جوالك ✅', tag: 'dtg-local-' + Date.now(), icon: '/icon-192.png' } as any);
    return null;
  } catch (e: any) { return 'ما قدرت أعرض الإشعار: ' + String(e?.message ?? e).slice(0, 80); }
}
