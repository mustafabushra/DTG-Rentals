/**
 * أسعار الصرف اليومية إلى الريال — سعر السوق، تتحدّث لحالها مرة باليوم.
 * المصدر: fawazahmed0/currency-api (مجاني، بدون مفتاح) عبر jsDelivr، وله رابط احتياطي.
 * آخر سعر ينحفظ على الجهاز، ولو ما فيه نت يُستخدم هو.
 */
import { DEFAULT_RATES_TO_SAR } from '../utils/currency';

export interface LiveFx { date: string; fetchedOn: string; rates: Record<string, number> }

const KEY = 'dtg-fx';
const URLS = [
  'https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/sar.min.json',
  'https://latest.currency-api.pages.dev/v1/currencies/sar.min.json',
];
const todayKey = () => new Date().toISOString().slice(0, 10);

/** يحوّل رد المصدر (كم يساوي الريال من كل عملة) إلى: كم ريال تساوي وحدة العملة. يتجاهل أي رقم غير معقول. */
export function parseFx(json: any): Record<string, number> | null {
  const out: Record<string, number> = {};
  for (const [code, base] of Object.entries(DEFAULT_RATES_TO_SAR)) {
    if (code === 'SAR') continue;
    const per = Number(json?.sar?.[code.toLowerCase()]);
    const rate = per > 0 ? 1 / per : NaN;
    if (rate > base / 4 && rate < base * 4) out[code] = Math.round(rate * 1e5) / 1e5;
  }
  return Object.keys(out).length ? out : null;
}

export function readCachedFx(): LiveFx | null {
  try { const v = JSON.parse(localStorage.getItem(KEY) || 'null'); return v?.rates ? v : null; } catch { return null; }
}

export async function refreshFx(): Promise<LiveFx | null> {
  const cached = readCachedFx();
  if (cached?.fetchedOn === todayKey()) return cached;
  for (const url of URLS) {
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 8000);
      const res = await fetch(url, { signal: ctl.signal }).finally(() => clearTimeout(t));
      if (!res.ok) continue;
      const json = await res.json();
      const rates = parseFx(json);
      if (!rates) continue;
      const fx = { date: String(json.date ?? todayKey()), fetchedOn: todayKey(), rates };
      try { localStorage.setItem(KEY, JSON.stringify(fx)); } catch {}
      return fx;
    } catch { /* نجرّب الرابط الثاني */ }
  }
  return cached;
}
