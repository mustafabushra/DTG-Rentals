/**
 * إشعارات الجوال اليومية (بدون سيرفر ولا خطة مدفوعة): GitHub Actions يشغّل هذا مرتين باليوم
 * (9 الصبح و4 العصر بتوقيت السعودية)، يقرأ البيانات من Firestore، ويرسل لكل مشترك اللي يخصه:
 *   الصبح: ملخص اليوم (شيكات تتودع، شيكات مرتدة، دفعات متأخرة، نماذج استلام، عقود تنتهي).
 *   العصر: تذكير بس بالعاجل (شيك موعده اليوم أو فات، ونموذج استلام آخر يوم).
 * المالك يوصله عن عقاراته بس. (التشغيل بعد أي تعديل هنا يرسل إشعار تجريبي) الاشتراكات في orgs/{org}/pushSubs، ومفاتيح VAPID في _ops/vapid.
 */
import webpush from 'web-push';
import { ChequeService } from '../domain/services/ChequeService';
import { HandoverService } from '../domain/services/HandoverService';

const PROJECT = 'dtg-rentals';
const BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;
const SLOT = (process.env.SLOT || '').trim() || (new Date().getUTCHours() < 10 ? 'morning' : 'afternoon');
const DRY = process.env.DRY === '1';

async function token(): Promise<string> {
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: '563584335869-fgrhgmd47bqnekij5i8b5pr03ho849e6.apps.googleusercontent.com',
      client_secret: 'j9iVZfS8kkCEFUPaAeJV0sAi',
      grant_type: 'refresh_token',
      refresh_token: process.env.RT || '',
    }),
  });
  const j: any = await r.json();
  if (!j.access_token) throw new Error('no token');
  return j.access_token;
}

// ── تحويل قيم Firestore REST ──
function dec(v: any): any {
  if (!v || typeof v !== 'object') return null;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('booleanValue' in v) return v.booleanValue;
  if ('timestampValue' in v) return v.timestampValue;
  if ('nullValue' in v) return null;
  if ('mapValue' in v) return decFields(v.mapValue.fields || {});
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(dec);
  return null;
}
function decFields(f: Record<string, any>) { const o: any = {}; for (const k of Object.keys(f)) o[k] = dec(f[k]); return o; }
function enc(v: any): any {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'string') return { stringValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(enc) } };
  return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, enc(x)])) } };
}

let AT = '';
const H = () => ({ Authorization: `Bearer ${AT}`, 'content-type': 'application/json' });

async function list(parent: string, col: string): Promise<any[]> {
  const r = await fetch(`${BASE}${parent ? '/' + parent : ''}:runQuery`, {
    method: 'POST', headers: H(), body: JSON.stringify({ structuredQuery: { from: [{ collectionId: col }] } }),
  });
  const j: any = await r.json();
  return (Array.isArray(j) ? j : []).filter(x => x.document).map(x => ({ id: x.document.name.split('/').pop(), ...decFields(x.document.fields || {}) }));
}
async function getDoc(path: string): Promise<any | null> {
  const r = await fetch(`${BASE}/${path}`, { headers: H() });
  if (!r.ok) return null;
  const j: any = await r.json();
  return decFields(j.fields || {});
}
async function setDoc(path: string, data: any) {
  const fields = Object.fromEntries(Object.entries(data).map(([k, v]) => [k, enc(v)]));
  const mask = Object.keys(data).map(k => `updateMask.fieldPaths=${encodeURIComponent(k)}`).join('&');
  await fetch(`${BASE}/${path}?${mask}`, { method: 'PATCH', headers: H(), body: JSON.stringify({ fields }) });
}
async function delDoc(path: string) { await fetch(`${BASE}/${path}`, { method: 'DELETE', headers: H() }); }

function riyadhToday(): string {
  return new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);
}
function addDays(iso: string, n: number) { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
const fmt = (n: number) => Math.round(n).toLocaleString('en-US');

async function vapid(): Promise<{ publicKey: string; privateKey: string }> {
  const v = await getDoc('_ops/vapid');
  if (v?.publicKey && v?.privateKey) return v;
  const k = webpush.generateVAPIDKeys();
  await setDoc('_ops/vapid', { publicKey: k.publicKey, privateKey: k.privateKey });
  console.log('VAPID generated');
  return k;
}

async function main() {
  AT = await token();
  const keys = await vapid();
  webpush.setVapidDetails('mailto:noreply@dtg-rentals.web.app', keys.publicKey, keys.privateKey);

  const orgs = (await list('', 'orgs')).map(o => o.id);
  const today = riyadhToday();
  let sent = 0, removed = 0;

  for (const org of orgs.length ? orgs : ['main']) {
    // المفتاح العام للتطبيق (يقرأه عشان يشترك)
    const cur = await getDoc(`orgs/${org}/settings/push`);
    if (cur?.vapidPublic !== keys.publicKey) await setDoc(`orgs/${org}/settings/push`, { vapidPublic: keys.publicKey });

    const subs = await list(`orgs/${org}`, 'pushSubs');
    if (!subs.length) continue;

    // ── رسائل المدير (من صفحة "رسالة لكل المستخدمين"): تنرسل لكل المشتركين، كل 5 دقائق ──
    if (SLOT === 'outbox') {
      const pending = (await list(`orgs/${org}`, 'pushOutbox')).filter(m => !m.sent && m.body);
      for (const m of pending) {
        // نعلّمها مرسلة أول — عشان لو تكرر التشغيل ما تنرسل مرتين
        await setDoc(`orgs/${org}/pushOutbox/${m.id}`, { sent: true, sentAt: new Date().toISOString() });
        let n = 0;
        for (const s of subs) {
          if (!s.sub?.endpoint) continue;
          try {
            await webpush.sendNotification(s.sub, JSON.stringify({ title: m.title || 'DTG Rentals', body: m.body, url: m.url || '/', tag: `dtg-msg-${m.id}` }), { TTL: 24 * 3600, urgency: 'high' });
            n++; sent++;
          } catch (e: any) {
            if (e?.statusCode === 404 || e?.statusCode === 410) { await delDoc(`orgs/${org}/pushSubs/${s.id}`); removed++; }
          }
        }
        await setDoc(`orgs/${org}/pushOutbox/${m.id}`, { delivered: n });
      }
      continue;
    }
    const [allPayments, allContracts, tenants, units, properties] = await Promise.all(
      ['payments', 'contracts', 'tenants', 'units', 'properties'].map(c => list(`orgs/${org}`, c)));
    // العقارات المؤرشفة ما تطلع في التنبيهات (نفس التطبيق)
    const archProps = new Set(properties.filter((p: any) => p.archived).map((p: any) => p.id));
    const archUnits = new Set(units.filter((u: any) => archProps.has(u.propertyId)).map((u: any) => u.id));
    const contracts = allContracts.filter((c: any) => !archUnits.has(c.unitId));
    const liveContractIds = new Set(contracts.map((c: any) => c.id));
    const payments = allPayments.filter((p: any) => liveContractIds.has(p.contractId) || !allContracts.some((c: any) => c.id === p.contractId));
    const tenantName = (id: string) => tenants.find(t => t.id === id)?.name || 'مستأجر';

    for (const s of subs) {
      if (!s.sub?.endpoint) continue;
      const owner = s.role === 'owner' || s.role === 'مالك' ? s.ownerId : null;
      if ((s.role === 'owner' || s.role === 'مالك') && !owner) continue;
      const P = owner ? payments.filter(p => p.ownerId === owner) : payments;
      const C = owner ? contracts.filter(c => c.ownerId === owner) : contracts;

      const rows = ChequeService.buildRows({ payments: P, contracts: C, tenants, units, properties } as any, today) as any[];
      const deposit = rows.filter(r => r.depositDue);
      const depositUrgent = deposit.filter(r => r.daysToDate <= 0);
      const bounced = rows.filter(r => r.cheque?.status === 'bounced');
      const overdue = P.filter(p => p.status !== 'paid' && (p.dueDate ?? '') && (p.dueDate ?? '') < today && !(p.cheque && p.cheque.status === 'held'));
      const handover = C.filter(c => HandoverService.needsAttention(c.handover, today));
      const handoverLast = handover.filter(c => (c.handover?.formDeadline ?? '') <= today);
      const ending = C.filter(c => c.status === 'active' && !c.closedAt && (c.endDate ?? '') >= today && (c.endDate ?? '') <= addDays(today, 30));

      // اختيارات المستخدم في الإعدادات ← "نبّهني عن"
      const prefs = { contracts: true, payments: true, documents: true, maintenance: true, ...((await getDoc(`users/${s.userId}`))?.notificationPrefs || {}) };
      const lines: string[] = [];
      let url = '/';
      if (SLOT === 'test') {
        lines.push('هذا إشعار تجريبي ✅ اضغطه ويفتح لك صفحة الشيكات.'); url = '/cheques';
        lines.push('بيوصلك ملخص الصبح 9 وتذكير العصر 4.');
      } else if (SLOT === 'morning') {
        if (prefs.payments && deposit.length) { lines.push(`${deposit.length} شيك لازم يتودع (${deposit[0].tenantName}${deposit.length > 1 ? '…' : ''})`); url = '/cheques'; }
        if (prefs.payments && bounced.length) { lines.push(`${bounced.length} شيك مرتد`); url = '/cheques'; }
        if (prefs.payments && overdue.length) {
          const byCur: Record<string, number> = {};
          for (const p of overdue) byCur[p.currency || 'SAR'] = (byCur[p.currency || 'SAR'] || 0) + Number(p.amount || 0);
          lines.push(`${overdue.length} دفعة متأخرة: ${Object.entries(byCur).map(([c, v]) => `${fmt(v)} ${c === 'SAR' ? 'ر.س' : c === 'AED' ? 'د.إ' : c}`).join(' + ')}`);
          if (url === '/') url = '/payments';
        }
        if (prefs.contracts && handover.length) lines.push(`${handover.length} نموذج استلام في إيجار قرّبت مهلته`);
        if (prefs.contracts && ending.length) lines.push(`${ending.length} عقد ينتهي خلال 30 يوم (${tenantName(ending[0].tenantId)}${ending.length > 1 ? '…' : ''})`);
      } else {
        if (prefs.payments && depositUrgent.length) { lines.push(`${depositUrgent.map(r => r.tenantName).slice(0, 2).join('، ')}: شيك ${depositUrgent.length > 1 ? 'شيكات موعدها' : 'موعده'} اليوم أو فات وما انودع`); url = '/cheques'; }
        if (prefs.contracts && handoverLast.length) lines.push(`نموذج استلام ${tenantName(handoverLast[0].tenantId)} في إيجار آخر يوم له`);
      }
      if (!lines.length) continue;

      const payload = JSON.stringify({
        title: SLOT === 'test' ? 'DTG Rentals' : SLOT === 'morning' ? 'DTG Rentals — مهام اليوم' : 'DTG Rentals — تذكير',
        body: lines.join('\n'),
        url,
        tag: `dtg-${SLOT}-${today}${SLOT === 'test' ? '-' + Date.now() : ''}`,
      });
      if (DRY) { console.log('DRY', s.id.slice(-6), lines.length); continue; }
      try {
        await webpush.sendNotification(s.sub, payload, { TTL: 6 * 3600, urgency: 'normal' });
        sent++;
      } catch (e: any) {
        if (e?.statusCode === 404 || e?.statusCode === 410) { await delDoc(`orgs/${org}/pushSubs/${s.id}`); removed++; }
        else console.log('send failed', e?.statusCode ?? '');
      }
    }
  }
  console.log(`slot=${SLOT} sent=${sent} removed=${removed}`);
}

main().catch(e => { console.error('push-daily failed:', e?.message || e); process.exit(1); });
