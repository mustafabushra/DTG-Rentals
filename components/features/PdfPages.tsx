/**
 * عارض PDF داخلي للويب (pdf.js) — يرسم الصفحات بنفسه بدل ما يعتمد على عارض المتصفح.
 * عارض المتصفح داخل iframe يطلع صفحة بيضاء في الآيفون (خصوصاً من الشاشة الرئيسية)،
 * وسياسة الأمان object-src 'none' تمنعه في بعض المتصفحات.
 * المكتبة مستضافة عندنا في /pdfjs (بدون أي طرف ثالث)، وتنحمّل أول مرة تفتح PDF بس.
 */
import React, { useEffect, useRef, useState } from 'react';
import { View, Text, ActivityIndicator } from 'react-native';

const BASE = '/pdfjs/3.11.174';
let loader: Promise<any> | null = null;

function loadPdfJs(): Promise<any> {
  const w = window as any;
  if (w.pdfjsLib) return Promise.resolve(w.pdfjsLib);
  if (!loader) {
    loader = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = `${BASE}/pdf.min.js`;
      s.onload = () => {
        const lib = (window as any).pdfjsLib;
        if (!lib) return reject(new Error('pdf.js missing'));
        lib.GlobalWorkerOptions.workerSrc = `${BASE}/pdf.worker.min.js`;
        resolve(lib);
      };
      s.onerror = () => { loader = null; reject(new Error('pdf.js failed to load')); };
      document.head.appendChild(s);
    });
  }
  return loader;
}

async function toBytes(uri: string): Promise<Uint8Array> {
  if (uri.startsWith('data:')) {
    const bin = atob(uri.slice(uri.indexOf(',') + 1));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  const res = await fetch(uri);
  return new Uint8Array(await res.arrayBuffer());
}

export function PdfPages({ uri, onError }: { uri: string; onError: () => void }) {
  const host = useRef<any>(null);
  const [status, setStatus] = useState<'loading' | 'ready'>('loading');
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  useEffect(() => {
    let cancelled = false;
    let doc: any = null;
    (async () => {
      try {
        setStatus('loading');
        const lib = await loadPdfJs();
        const data = await toBytes(uri);
        // isEvalSupported:false — يقفل ثغرة تنفيذ كود عبر خطوط PDF مصمّمة بخبث
        doc = await lib.getDocument({ data, isEvalSupported: false }).promise;
        if (cancelled) return;
        const el: HTMLElement = host.current;
        el.innerHTML = '';
        setProgress({ done: 0, total: doc.numPages });
        const width = Math.min(el.clientWidth || window.innerWidth, 1000);
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        for (let n = 1; n <= doc.numPages; n++) {
          if (cancelled) return;
          const page = await doc.getPage(n);
          const base = page.getViewport({ scale: 1 });
          const vp = page.getViewport({ scale: (width / base.width) * dpr });
          const canvas = document.createElement('canvas');
          canvas.width = Math.floor(vp.width);
          canvas.height = Math.floor(vp.height);
          canvas.style.width = '100%';
          canvas.style.display = 'block';
          canvas.style.background = '#fff';
          canvas.style.marginBottom = '10px';
          canvas.style.boxShadow = '0 1px 4px rgba(0,0,0,.35)';
          el.appendChild(canvas);
          await page.render({ canvasContext: canvas.getContext('2d')!, viewport: vp }).promise;
          if (n === 1) setStatus('ready');
          setProgress({ done: n, total: doc.numPages });
        }
      } catch (e) {
        if (!cancelled) onError();
      }
    })();
    return () => { cancelled = true; try { doc?.destroy(); } catch {} };
  }, [uri]);

  return (
    <View style={{ flex: 1 }}>
      {React.createElement('div', {
        style: { flex: 1, overflowY: 'auto', WebkitOverflowScrolling: 'touch', padding: 10, background: '#2a2a2a' },
      }, React.createElement('div', { ref: host }))}
      {status === 'loading' && (
        <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator color="#fff" />
          <Text style={{ color: '#fff', marginTop: 10 }}>جاري فتح الملف...</Text>
        </View>
      )}
      {status === 'ready' && progress && progress.done < progress.total && (
        <Text style={{ position: 'absolute', bottom: 12, alignSelf: 'center', color: '#fff', backgroundColor: 'rgba(0,0,0,.6)', paddingHorizontal: 12, paddingVertical: 4, borderRadius: 10, fontSize: 12 }}>
          صفحة {progress.done} من {progress.total}
        </Text>
      )}
    </View>
  );
}
