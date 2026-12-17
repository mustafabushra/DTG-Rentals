/**
 * ثلج الشتاء: ندف خفيفة تنزل على الشاشة في ديسمبر ويناير وفبراير. شكل بس — ما تمنع أي ضغطة.
 * تنطفي من الإعدادات ← "ثلج الشتاء" (ينحفظ على الجهاز). ما تشتغل لو الجهاز طالب تقليل الحركة.
 * كل الشغل داخل useEffect واحد ويرسم خارج React (عنصر في body)، والمكوّن يرجع null دايماً.
 */
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { useAppTheme } from '../../hooks/useAppTheme';

const KEY = 'dtg-snow';
const EVT = 'dtg-snow-change';
export const SNOW_EVT = EVT;

/** موسم الثلج: من 1 ديسمبر لين آخر فبراير */
export function snowSeason(d = new Date()): boolean { const m = d.getMonth(); return m === 11 || m <= 1; }
export function snowEnabled(): boolean {
  if (Platform.OS !== 'web' || typeof window === 'undefined' || !snowSeason()) return false;
  try { return localStorage.getItem(KEY) !== 'off'; } catch { return true; }
}
export function setSnowEnabled(on: boolean) {
  try { localStorage.setItem(KEY, on ? 'on' : 'off'); window.dispatchEvent(new Event(EVT)); } catch { /* تخزين مقفول */ }
}

/** الثلج شغّال الحين؟ (يتحدّث لما ينطفي من الإعدادات أو زر الإخفاء) */
export function useSnow(): boolean {
  const [on, setOn] = useState(() => snowEnabled());
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const f = () => setOn(snowEnabled());
    window.addEventListener(EVT, f);
    return () => window.removeEventListener(EVT, f);
  }, []);
  return on;
}

/** حافة ثلج فوق خانة الكتابة (صورة SVG كخلفية) */
export const SNOW_CAP_BG = `url("data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 10" preserveAspectRatio="none"><path d="M0 10 Q6 6 14 7 T32 5 Q40 2 50 5 T72 6 Q84 3 96 6 T120 4 Q132 1 142 5 T166 6 Q178 3 190 6 T214 5 Q226 3 240 10 Z" fill="#f4f8fd"/></svg>'
)}")`;

export function SnowOverlay() {
  const { colors } = useAppTheme();
  const bg = String(colors.background || '#ffffff');
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    // على الخلفية الفاتحة الأبيض ما يبان، فنخلي الندف أزرق رمادي خفيف
    const hex = /^#([0-9a-f]{6})$/i.exec(bg)?.[1];
    const dark = hex ? (parseInt(hex.slice(0, 2), 16) * 0.299 + parseInt(hex.slice(2, 4), 16) * 0.587 + parseInt(hex.slice(4, 6), 16) * 0.114) < 128 : false;
    // تراكم الثلج فوق خانة سند (يكبر شوي شوي) + صقيع على زوايا الخانة — مثل جوجل
    if (!document.getElementById('dtg-snow-css')) {
      const g = document.createElement('style'); g.id = 'dtg-snow-css';
      const speck = (x: string, y: string) => `radial-gradient(circle at ${x} ${y}, rgba(235,243,252,.55) 0, rgba(235,243,252,.18) 18px, transparent 46px)`;
      void speck;
      // مثل جوجل: كومة ثلج فوق الحافة تكبر مع الوقت، وصقيع (بلورات + ذرات) يزحف من الحافة العلوية والزوايا
      g.textContent = '@keyframes dtgCap{0%{transform:scaleY(.2);opacity:.5}100%{transform:scaleY(1);opacity:1}}'
        + '@keyframes dtgFrost{0%{opacity:0}100%{opacity:1}}'
        + '#dtg-snowcap,[data-snow="cap"]{background:url(/snow/cap.svg) 0 0/100% 100% no-repeat!important;border-radius:9px 9px 0 0;transform-origin:50% 100%;animation:dtgCap 40s ease-out forwards;pointer-events:none}'
        + 'html[data-snow-theme="light"] #dtg-snowcap,html[data-snow-theme="light"] [data-snow="cap"]{filter:drop-shadow(0 1px 1px rgba(60,90,130,.5))}'
        + '#dtg-frost,[data-snow="frost"]{background:url(/snow/frost-dark.svg) right top/360px 126px no-repeat;animation:dtgFrost 25s ease-out forwards;pointer-events:none}'
        + 'html[data-snow-theme="light"] #dtg-frost,html[data-snow-theme="light"] [data-snow="frost"]{background-image:url(/snow/frost-light.svg)}'
        // البطاقات والأزرار والجداول: طبقة ثلج رقيقة على الحافة الفوقانية + صقيع خفيف في الزوايا (من غير ما يغطي الأرقام)
        + '[data-snowy]::before{content:"";position:absolute;top:0;left:16px;right:16px;height:5px;background:url(/snow/cap.svg) 0 0/100% 100% no-repeat;border-radius:5px 5px 0 0;opacity:.85;pointer-events:none;z-index:3;transform-origin:50% 0;animation:dtgCapIn 30s ease-out forwards}'
        // الصقيع في الزاوية بس (مثل جوجل) وبحجم ثابت — ما يتمدد على طول البطاقة
        + '[data-snowy]::after{content:"";position:absolute;inset:0;border-radius:inherit;background:url(/snow/frost-dark.svg) right top/240px 84px no-repeat;opacity:.38;pointer-events:none;z-index:2;animation:dtgFrost 30s ease-out forwards;-webkit-mask-image:radial-gradient(120% 140% at 100% 0,#000 0,#000 35%,transparent 70%);mask-image:radial-gradient(120% 140% at 100% 0,#000 0,#000 35%,transparent 70%)}'
        + 'html[data-snow-theme="light"] [data-snowy]::after{background-image:url(/snow/frost-light.svg);opacity:.5}'
        + 'html[data-snow-theme="light"] [data-snowy]::before{filter:drop-shadow(0 1px 0.5px rgba(60,90,130,.45))}'
        + '@keyframes dtgCapIn{0%{transform:scaleY(.2);opacity:.4}100%{transform:scaleY(1);opacity:1}}';
      document.head.appendChild(g);
    }
    try { document.documentElement.setAttribute('data-snow-theme', dark ? 'dark' : 'light'); } catch {}
    let host: HTMLDivElement | null = null;
    // نلقى البطاقات والأزرار (عناصر لها حواف دائرية وخلفية أو إطار) ونعلّمها عشان يتراكم عليها الثلج
    let mo: MutationObserver | null = null; let scanT: any = null; let seen = new WeakSet<Element>();
    const unmark = () => { document.querySelectorAll('[data-snowy]').forEach(e => e.removeAttribute('data-snowy')); seen = new WeakSet<Element>(); };
    const scan = () => {
      scanT = null;
      const els = document.querySelectorAll('#root div');
      let n = document.querySelectorAll('[data-snowy]').length, checked = 0;
      // كل عنصر نفحصه مرة وحدة بس (عشان ما يثقّل الجوال)
      for (let i = 0; i < els.length && n < 80 && checked < 600; i++) {
        const el = els[i] as HTMLElement;
        if (seen.has(el)) continue;
        seen.add(el); checked++;
        if (el.closest('[data-snow],#dtg-frost,#dtg-snowcap,.dtg-voice-orb')) continue;
        const r = el.getBoundingClientRect();
        if (r.width < 90 || r.height < 34 || r.width > window.innerWidth - 4 || r.bottom < 0 || r.top > window.innerHeight * 2) continue;
        const cs = getComputedStyle(el);
        const rad = parseFloat(cs.borderTopLeftRadius) || 0;
        if (rad < 8 || cs.position === 'static' || cs.overflow === 'visible' && false) continue;
        const bg = cs.backgroundColor; const hasBg = bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent';
        const hasBorder = parseFloat(cs.borderTopWidth) > 0;
        if (!hasBg && !hasBorder) continue;
        // ما نعلّم عنصر داخل عنصر معلّم (الأب يكفي)
        if (el.parentElement?.closest('[data-snowy]')) continue;
        el.setAttribute('data-snowy', '1'); n++;
      }
    };
    const kick = () => { if (!scanT) scanT = setTimeout(() => { scan(); if (scanT === null) { /* لو باقي عناصر ما انفحصت نكمّل */ } }, 700); };
    const draw = () => {
      host?.remove(); host = null;
      let still = false;
      try { still = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch {}
      if (mo) { mo.disconnect(); mo = null; } unmark();
      if (!snowEnabled() || still) return;
      kick(); try { mo = new MutationObserver(kick); mo.observe(document.getElementById('root') || document.body, { childList: true, subtree: true }); } catch {}
      host = document.createElement('div');
      host.setAttribute('aria-hidden', 'true');
      host.style.cssText = 'position:fixed;inset:0;overflow:hidden;pointer-events:none;z-index:66;';
      const style = document.createElement('style');
      style.textContent = '@keyframes dtgSnow{0%{transform:translate3d(0,-12px,0)}100%{transform:translate3d(var(--dx),102vh,0)}}'
        + '@keyframes dtgFlake{0%{transform:translate3d(0,-30px,0) rotate(0deg)}100%{transform:translate3d(var(--dx),104vh,0) rotate(var(--rot))}}';
      host.appendChild(style);
      for (let i = 0; i < 26; i++) {
        const f = document.createElement('span');
        const size = 2 + Math.random() * 3.5, dur = 10 + Math.random() * 10;
        f.style.cssText = `position:absolute;top:0;left:${(Math.random() * 100).toFixed(1)}%;width:${size.toFixed(1)}px;height:${size.toFixed(1)}px;border-radius:50%;`
          + `background:${dark ? '#ffffff' : '#9fb6d3'};opacity:${(0.35 + Math.random() * 0.45).toFixed(2)};`
          + `--dx:${(Math.random() * 60 - 30).toFixed(0)}px;animation:dtgSnow ${dur.toFixed(1)}s linear ${(-Math.random() * dur).toFixed(1)}s infinite;will-change:transform;`;
        host.appendChild(f);
      }
      // كم ندفة بلورية (ست أذرع) أكبر شوي، تنزل ببطء وتلف — بين النقط الناعمة
      const col = dark ? '#ffffff' : '#8fa9c9';
      const arm = '<line x1="12" y1="12" x2="12" y2="2"/><line x1="12" y1="5" x2="9.5" y2="3"/><line x1="12" y1="5" x2="14.5" y2="3"/><line x1="12" y1="8" x2="10" y2="6.4"/><line x1="12" y1="8" x2="14" y2="6.4"/>';
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="${col}" stroke-width="1.3" stroke-linecap="round">${[0, 60, 120, 180, 240, 300].map(a => `<g transform="rotate(${a} 12 12)">${arm}</g>`).join('')}</svg>`;
      const bg = `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
      for (let i = 0; i < 5; i++) {
        const f = document.createElement('span');
        const size = 13 + Math.random() * 8, dur = 18 + Math.random() * 12;
        f.style.cssText = `position:absolute;top:0;left:${(5 + Math.random() * 90).toFixed(1)}%;width:${size.toFixed(0)}px;height:${size.toFixed(0)}px;background:${bg} center/contain no-repeat;`
          + `opacity:${(0.55 + Math.random() * 0.35).toFixed(2)};--dx:${(Math.random() * 80 - 40).toFixed(0)}px;--rot:${(Math.random() < 0.5 ? -1 : 1) * (180 + Math.random() * 360)}deg;`
          + `animation:dtgFlake ${dur.toFixed(1)}s linear ${(-Math.random() * dur).toFixed(1)}s infinite;will-change:transform;`;
        host.appendChild(f);
      }
      document.body.appendChild(host);
    };
    draw();
    window.addEventListener(EVT, draw);
    return () => { window.removeEventListener(EVT, draw); host?.remove(); mo?.disconnect(); clearTimeout(scanT); unmark(); };
  }, [bg]);
  return null;
}
