/**
 * الآيفون من الشاشة الرئيسية: الفرق بين طول الشاشة والمساحة اللي يعطيها النظام للتطبيق
 * (يحسبه سكربت في app/+html.tsx في window.__dtgBottomGap).
 * الآيفون أحياناً يغيّر المساحة بعد الفتح أو بعد الرجوع للتطبيق، فهذا الخطاف يعيد الرسم
 * كل ما تغيّرت القيمة — عشان الشريط السفلي ما يعلق على قيمة قديمة ويرتفع.
 */
import { useEffect, useState } from 'react';

const read = () => (typeof window !== 'undefined' ? Number((window as any).__dtgBottomGap ?? 0) || 0 : 0);

export function useBottomGap(): number {
  const [gap, setGap] = useState(read);
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const sync = () => {
      const fit = (window as any).__dtgFit;
      if (typeof fit === 'function') fit();
      setGap(read());
    };
    const later = () => { sync(); setTimeout(sync, 300); setTimeout(sync, 1000); };
    later();
    window.addEventListener('resize', sync);
    window.addEventListener('orientationchange', later);
    window.addEventListener('pageshow', later);
    document.addEventListener('visibilitychange', later);
    return () => {
      window.removeEventListener('resize', sync);
      window.removeEventListener('orientationchange', later);
      window.removeEventListener('pageshow', later);
      document.removeEventListener('visibilitychange', later);
    };
  }, []);
  return gap;
}
