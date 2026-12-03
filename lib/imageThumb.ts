/**
 * نسخة مصغّرة من الصورة للقوائم والبطاقات (~20-40KB بدل ~100-200KB).
 * الصورة الكاملة تنحفظ على أجزاء وتنحمّل لما تفتحها بس.
 */
import { Platform } from 'react-native';

export const THUMB_PX = 560;

export function makeThumb(dataUri: string, maxPx = THUMB_PX, quality = 0.72): Promise<string> {
  if (Platform.OS !== 'web' || typeof document === 'undefined' || !dataUri.startsWith('data:image')) return Promise.resolve(dataUri);
  return new Promise(resolve => {
    const img = new (window as any).Image() as HTMLImageElement;
    img.onload = () => {
      try {
        const scale = Math.min(1, maxPx / Math.max(img.naturalWidth, img.naturalHeight));
        const w = Math.max(1, Math.round(img.naturalWidth * scale));
        const h = Math.max(1, Math.round(img.naturalHeight * scale));
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        const ctx = c.getContext('2d')!;
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        const out = c.toDataURL('image/jpeg', quality);
        resolve(out.length < dataUri.length ? out : dataUri);
      } catch { resolve(dataUri); }
    };
    img.onerror = () => resolve(dataUri);
    img.src = dataUri;
  });
}
