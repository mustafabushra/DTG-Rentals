/**
 * كرة سند في المحادثة الصوتية: كرة زجاجية فيها موجات سائلة زرقاء وبنفسجية،
 * وخط موجة صوت مضيء في نصها يتحرك مع الصوت، وحلقة مدار مائلة تلف حولها، وانعكاس ضوء تحتها.
 * مرسومة على canvas (ويب بس). مستوى الصوت يجي من window.__sanadLvl (0..1).
 */
import React, { useEffect, useRef } from 'react';

type VState = 'idle' | 'listening' | 'thinking' | 'speaking' | string;

/** compact = الكرة الصغيرة اللي في زاوية التطبيق: نفس الشكل، موجات أقل، 30 إطار بالثانية، والمربع يطلع حواليها بدون ما يغيّر مكانها */
export function SanadSphere({ state, size = 220, compact = false }: { state: VState; size?: number; compact?: boolean }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const stRef = useRef(state);
  stRef.current = state;

  useEffect(() => {
    const cv = ref.current; if (!cv) return;
    const W = Math.round(size * (compact ? 1.7 : 1.6)), H = Math.round(size * (compact ? 1.7 : 1.3));
    const dpr = Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
    cv.width = W * dpr; cv.height = H * dpr;
    const ctx = cv.getContext('2d'); if (!ctx) return;
    ctx.scale(dpr, dpr);
    const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const cx = W / 2, cy = compact ? H / 2 : H * 0.46, R = size / 2;
    let lastDraw = 0;
    let raf = 0, lvl = 0, start = performance.now();

    const ring = (t: number, front: boolean) => {
      const rx = R * (compact ? 1.3 : 1.42), ry = R * (0.32 + 0.05 * Math.sin(t * 0.45)), tilt = -0.2 + 0.09 * Math.sin(t * 0.33);
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(tilt);
      const g = ctx.createLinearGradient(-rx, 0, rx, 0);
      g.addColorStop(0, 'rgba(90,150,255,0.15)'); g.addColorStop(0.5, 'rgba(150,120,255,0.95)'); g.addColorStop(1, 'rgba(110,190,255,0.25)');
      ctx.strokeStyle = g; ctx.lineWidth = 1.6; ctx.shadowColor = 'rgba(120,140,255,0.9)'; ctx.shadowBlur = 10;
      ctx.beginPath();
      // الجزء الخلفي (فوق) يتغطى بالكرة، والأمامي (تحت) يطلع قدامها
      if (front) ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI); else ctx.ellipse(0, 0, rx, ry, 0, Math.PI, Math.PI * 2);
      ctx.stroke();
      // نقطة ضوء تمشي على المدار
      const a = (t * 0.6) % (Math.PI * 2);
      const isFront = a < Math.PI;
      if (isFront === front) {
        ctx.shadowBlur = 16; ctx.fillStyle = 'rgba(235,240,255,0.95)';
        ctx.beginPath(); ctx.arc(rx * Math.cos(a), ry * Math.sin(a), 2.4, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    };

    const frame = (now: number) => {
      if (compact && now - lastDraw < 33) { raf = requestAnimationFrame(frame); return; }
      lastDraw = now;
      const t = reduce ? 0 : (now - start) / 1000;
      const s = stRef.current;
      const target = Math.max(0, Math.min(1, Number((window as any).__sanadLvl) || 0));
      // لما يتكلم سند ما عندنا مستوى صوته دايماً، فنحرّك الموجة بنبض طبيعي
      const synth = s === 'speaking' ? 0.35 + 0.3 * Math.abs(Math.sin(t * 5.3)) * Math.abs(Math.sin(t * 2.1 + 1)) : s === 'thinking' ? 0.12 + 0.08 * Math.sin(t * 9) : compact ? 0.22 + 0.14 * Math.sin(t * 1.6) : 0.06 + 0.05 * Math.sin(t * 1.3);
      lvl += (Math.max(target, synth) - lvl) * 0.25;
      const speed = s === 'thinking' ? 1.8 : s === 'speaking' ? 1.3 : 0.7;

      ctx.clearRect(0, 0, W, H);

      // انعكاس الضوء تحت الكرة
      if (!compact) {
      const fl = ctx.createRadialGradient(cx, cy + R * 1.12, 2, cx, cy + R * 1.12, R * 1.1);
      fl.addColorStop(0, `rgba(110,120,255,${0.6 + lvl * 0.3})`); fl.addColorStop(1, 'rgba(60,60,200,0)');
      ctx.save(); ctx.scale(1, 0.18); ctx.fillStyle = fl;
      ctx.beginPath(); ctx.arc(cx, (cy + R * 1.12) / 0.18, R * 1.1, 0, Math.PI * 2); ctx.fill(); ctx.restore();
      }

      // هالة حول الكرة
      const halo = ctx.createRadialGradient(cx, cy, R * 0.85, cx, cy, R * 1.35);
      halo.addColorStop(0, `rgba(80,110,255,${0.32 + lvl * 0.3})`); halo.addColorStop(1, 'rgba(40,40,160,0)');
      ctx.fillStyle = halo; ctx.beginPath(); ctx.arc(cx, cy, R * 1.35, 0, Math.PI * 2); ctx.fill();

      ring(t, false);

      // جسم الكرة
      ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.clip();
      const base = ctx.createRadialGradient(cx - R * 0.2, cy - R * 0.25, R * 0.1, cx, cy, R);
      base.addColorStop(0, '#16308f'); base.addColorStop(0.6, '#0c1a63'); base.addColorStop(1, '#060c34');
      ctx.fillStyle = base; ctx.fillRect(cx - R, cy - R, R * 2, R * 2);

      // الموجات السائلة: تنفتح حول خط النص مثل العين
      ctx.globalCompositeOperation = 'lighter';
      // الطبقة كلها تتمايل وتلف شوي حول مركز الكرة
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(0.12 * Math.sin(t * 0.25) + 0.05 * Math.sin(t * 0.9)); ctx.translate(-cx, -cy);
      const N = compact ? 14 : 30;
      for (let i = 0; i < N; i++) {
        const v = (i + 0.5) / N * 2 - 1;            // -1..1 من فوق لتحت
        if (Math.abs(v) < 0.07) continue;
        const purple = i % 4 === 1 || i % 7 === 3, hi = i % 5 === 2;
        const a = 0.14 + 0.22 * (1 - Math.abs(v));
        ctx.strokeStyle = hi ? `rgba(170,225,255,${a + 0.18})` : purple ? `rgba(150,95,255,${a})` : `rgba(60,140,255,${a})`;
        ctx.lineWidth = hi ? (compact ? 0.7 : 1.1) : R * (0.03 + 0.022 * (0.5 + 0.5 * Math.sin(i * 1.7 + t * 0.8)));
        ctx.beginPath();
        for (let k = 0; k <= 44; k++) {
          const x = -1.05 + (k / 44) * 2.1;
          const lens = Math.sign(v) * 0.3 * Math.exp(-(x * x) / 0.3) * (1 + lvl * 0.8); // تنفتح أكثر مع الصوت
          // تتدفق أفقياً حول الكرة (كأنها تلف) + نبض مع الصوت
          const wave = (0.06 + lvl * 0.05) * Math.sin(x * 5.2 - t * speed * 1.6 + i * 0.9) + 0.03 * Math.sin(x * 9 + t * speed * 1.1 + i) + 0.015 * Math.sin(t * 2 + i * 2.1);
          const y = v + lens * (1 - Math.abs(v)) + wave;
          const px = cx + x * R, py = cy + y * R;
          k ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
        }
        ctx.stroke();
      }
      ctx.restore();

      // خط موجة الصوت في النص
      const bars = compact ? 18 : 46;
      for (let b = 0; b < bars; b++) {
        const x = -0.98 + (b / (bars - 1)) * 1.96;
        const env = Math.exp(-(x * x) / 0.22);
        const n = 0.55 + 0.45 * Math.sin(b * 2.3 + t * 11) * Math.sin(b * 0.7 - t * 6.5);
        const h = R * (0.03 + env * (0.08 + lvl * 0.34) * Math.abs(n));
        const px = cx + x * R;
        const gg = ctx.createLinearGradient(px, cy - h, px, cy + h);
        gg.addColorStop(0, 'rgba(120,110,255,0)'); gg.addColorStop(0.5, `rgba(235,240,255,${0.65 + env * 0.35})`); gg.addColorStop(1, 'rgba(120,110,255,0)');
        ctx.fillStyle = gg; ctx.fillRect(px - 1, cy - h, 2, h * 2);
      }
      const line = ctx.createLinearGradient(cx - R, cy, cx + R, cy);
      line.addColorStop(0, 'rgba(120,140,255,0)'); line.addColorStop(0.5, `rgba(240,245,255,${0.8 + lvl * 0.2})`); line.addColorStop(1, 'rgba(120,140,255,0)');
      ctx.fillStyle = line; ctx.fillRect(cx - R, cy - 1, R * 2, 2);
      ctx.globalCompositeOperation = 'source-over';

      // لمعة الزجاج
      const hl = ctx.createRadialGradient(cx - R * 0.42, cy - R * 0.5, 2, cx - R * 0.42, cy - R * 0.5, R * 0.55);
      hl.addColorStop(0, 'rgba(255,255,255,0.32)'); hl.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = hl; ctx.fillRect(cx - R, cy - R, R * 2, R * 2);
      const edge = ctx.createRadialGradient(cx, cy, R * 0.78, cx, cy, R);
      edge.addColorStop(0, 'rgba(0,0,0,0)'); edge.addColorStop(1, 'rgba(110,160,255,0.35)');
      ctx.fillStyle = edge; ctx.fillRect(cx - R, cy - R, R * 2, R * 2);
      ctx.restore();

      // حافة الكرة
      ctx.strokeStyle = 'rgba(150,190,255,0.55)'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.arc(cx, cy, R - 0.5, 0, Math.PI * 2); ctx.stroke();

      ring(t, true);
      if (!reduce) raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [size]);

  if (compact) {
    // بالنسبة المئوية عشان لو الحاوية كبرت أو صغرت (مثل لما الكرة تطير لفوق) تتمدد معها بنعومة
    return React.createElement('canvas', { ref, 'aria-hidden': true, style: { position: 'absolute', left: '-35%', top: '-35%', width: '170%', height: '170%', pointerEvents: 'none', display: 'block' } });
  }
  return React.createElement('canvas', {
    ref, 'aria-hidden': true,
    style: { width: Math.round(size * 1.6), height: Math.round(size * 1.3), display: 'block' },
  });
}
