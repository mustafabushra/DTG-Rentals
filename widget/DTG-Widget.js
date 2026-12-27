// DTG Rentals — ويدجت للآيفون والآيباد (تطبيق Scriptable)
// شغّله مرة من داخل Scriptable عشان تسجّل دخول، وبعدها أضفه كويدجت.
// كلمة المرور ما تنحفظ: ينحفظ بس رمز دخول في سلسلة مفاتيح الجهاز (Keychain).

const API_KEY = 'AIzaSyBxvM8zwsGFnKsKjRSko5sLNnYA8XqFLqU';
const PROJECT = 'dtg-rentals';
const APP_URL = 'https://dtg-rentals.web.app/';
const KC = 'dtg_widget_refresh';
const NAVY = new Color('#0F2A47'), NAVY2 = new Color('#1A3A5C'), GOLD = new Color('#D4BC8A');
const WHITE = Color.white(), MUTED = new Color('#FFFFFF', 0.62), RED = new Color('#F97066'), GREEN = new Color('#47CD89');
const CUR = { SAR: 'ر.س', AED: 'د.إ', EGP: 'ج.م', USD: '$', KWD: 'د.ك', QAR: 'ر.ق', BHD: 'د.ب', OMR: 'ر.ع' };
const MONTHS = ['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر'];

// ───────────────────────── الدخول ─────────────────────────
async function post(url, body) {
  const r = new Request(url); r.method = 'POST';
  r.headers = { 'Content-Type': 'application/json' }; r.body = JSON.stringify(body);
  const j = await r.loadJSON();
  if (j.error) throw new Error(j.error.message || 'خطأ');
  return j;
}
async function login() {
  const a = new Alert();
  a.title = 'تسجيل الدخول — DTG Rentals';
  a.message = 'نفس إيميل وكلمة مرور التطبيق. كلمة المرور ما تنحفظ.';
  a.addTextField('الإيميل'); a.addSecureTextField('كلمة المرور');
  a.addAction('دخول'); a.addCancelAction('إلغاء');
  if (await a.presentAlert() === -1) throw new Error('ألغيت الدخول');
  const j = await post(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${API_KEY}`,
    { email: a.textFieldValue(0).trim(), password: a.textFieldValue(1), returnSecureToken: true });
  Keychain.set(KC, j.refreshToken);
}
async function token() {
  if (!Keychain.contains(KC)) {
    if (!config.runsInApp) throw new Error('افتح السكربت داخل Scriptable وسجّل دخول');
    await login();
  }
  const r = new Request(`https://securetoken.googleapis.com/v1/token?key=${API_KEY}`);
  r.method = 'POST'; r.headers = { 'Content-Type': 'application/x-www-form-urlencoded' };
  r.body = `grant_type=refresh_token&refresh_token=${encodeURIComponent(Keychain.get(KC))}`;
  const j = await r.loadJSON();
  if (!j.id_token) { Keychain.remove(KC); throw new Error('انتهى الدخول، افتح السكربت وسجّل من جديد'); }
  return { idToken: j.id_token, uid: j.user_id };
}

// ───────────────────────── البيانات ─────────────────────────
const BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;
function val(v) {
  if (!v) return undefined;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('nullValue' in v) return null;
  if ('mapValue' in v) return obj(v.mapValue.fields || {});
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(val);
  if ('timestampValue' in v) return v.timestampValue;
  return undefined;
}
function obj(f) { const o = {}; for (const k in f) o[k] = val(f[k]); return o; }
async function getDoc(path, t) {
  const r = new Request(`${BASE}/${path}`); r.headers = { Authorization: `Bearer ${t}` };
  const j = await r.loadJSON(); return j.fields ? obj(j.fields) : null;
}
async function list(org, col, t, where) {
  const r = new Request(`${BASE}/orgs/${org}:runQuery`); r.method = 'POST';
  r.headers = { Authorization: `Bearer ${t}`, 'Content-Type': 'application/json' };
  const q = { from: [{ collectionId: col }] };
  if (where) q.where = { fieldFilter: { field: { fieldPath: where[0] }, op: where[1], value: { stringValue: where[2] } } };
  r.body = JSON.stringify({ structuredQuery: q });
  const j = await r.loadJSON();
  if (!Array.isArray(j)) throw new Error('ما قدرت أقرأ البيانات');
  return j.filter(x => x.document).map(x => ({ id: x.document.name.split('/').pop(), ...obj(x.document.fields || {}) }));
}

// ───────────────────────── الحساب ─────────────────────────
function compute(d, today) {
  // العقارات المؤرشفة ما تنحسب (نفس التطبيق)
  const archP = new Set(d.properties.filter(p => p.archived).map(p => p.id));
  const archU = new Set(d.units.filter(u => archP.has(u.propertyId)).map(u => u.id));
  const archC = new Set(d.contracts.filter(c => archU.has(c.unitId)).map(c => c.id));
  d = { ...d, payments: d.payments.filter(p => !archC.has(p.contractId)), contracts: d.contracts.filter(c => !archC.has(c.id)) };
  const con = new Map(d.contracts.map(c => [c.id, c]));
  const unit = new Map(d.units.map(u => [u.id, u]));
  const prop = new Map(d.properties.map(p => [p.id, p]));
  const ten = new Map(d.tenants.map(t => [t.id, t]));
  const curOf = p => { const c = con.get(p.contractId) || {}; const u = unit.get(c.unitId) || {}; const pr = prop.get(u.propertyId) || {};
    return p.currency || c.currency || u.currency || pr.currency || 'SAR'; };
  const who = p => { const c = con.get(p.contractId); return (c && ten.get(c.tenantId) || {}).name || 'مستأجر'; };
  const pays = d.payments.filter(p => p.status !== 'cancelled' && p.dueDate && (p.amount || 0) > 0);
  const add = (m, k, v) => { m[k] = (m[k] || 0) + v; };

  const overdue = pays.filter(p => p.status !== 'paid' && p.dueDate < today);
  const overdueBy = {}; overdue.forEach(p => add(overdueBy, curOf(p), p.amount));
  const top = overdue.sort((a, b) => a.dueDate.localeCompare(b.dueDate)).slice(0, 4)
    .map(p => ({ name: who(p), amount: p.amount, cur: curOf(p), days: Math.round((Date.parse(today) - Date.parse(p.dueDate)) / 864e5) }));

  const in2 = new Date(Date.parse(today) + 2 * 864e5).toISOString().slice(0, 10);
  const chq = pays.filter(p => p.cheque && p.cheque.status === 'held' && (p.cheque.date || '') <= in2);
  const bounced = pays.filter(p => p.cheque && p.cheque.status === 'bounced').length;

  const ym = today.slice(0, 7);
  const month = pays.filter(p => p.dueDate.slice(0, 7) === ym);
  const paidM = month.filter(p => p.status === 'paid').length;

  const next = pays.filter(p => p.status !== 'paid' && p.dueDate >= today).sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0];
  return {
    overdueCount: overdue.length, overdueBy, top,
    chequeCount: chq.length, chequeBy: chq.reduce((m, p) => (add(m, curOf(p), p.amount), m), {}), bounced,
    monthPaid: paidM, monthTotal: month.length,
    next: next ? { name: who(next), amount: next.amount, cur: curOf(next), date: next.dueDate } : null,
  };
}

// ───────────────────────── العرض ─────────────────────────
const money = (n, c) => `${Math.round(n).toLocaleString('en-US')} ${CUR[c] || c}`;
const moneyLines = m => Object.entries(m).sort((a, b) => b[1] - a[1]).map(([c, n]) => money(n, c));
const fmtDate = s => { const [y, m, dd] = (s || '').split('-'); return m ? `${Number(dd)} ${MONTHS[Number(m) - 1]}` : '—'; };

function txt(stack, s, size, color, weight) {
  const t = stack.addText(s); t.font = weight === 'b' ? Font.boldSystemFont(size) : weight === 'm' ? Font.mediumSystemFont(size) : Font.systemFont(size);
  t.textColor = color; t.rightAlignText(); t.lineLimit = 1; t.minimumScaleFactor = 0.6; return t;
}
function cell(row, label, value, sub, color) {
  const s = row.addStack(); s.layoutVertically(); s.backgroundColor = NAVY2; s.cornerRadius = 10; s.setPadding(8, 10, 8, 10);
  const top = s.addStack(); top.addSpacer(); txt(top, label, 10, MUTED);
  const mid = s.addStack(); mid.addSpacer(); txt(mid, value, 17, color || WHITE, 'b');
  if (sub) { const b = s.addStack(); b.addSpacer(); txt(b, sub, 10, MUTED); }
  return s;
}

function build(r, fam, today) {
  const w = new ListWidget();
  const g = new LinearGradient(); g.colors = [NAVY, new Color('#0A1E33')]; g.locations = [0, 1]; w.backgroundGradient = g;
  w.setPadding(14, 14, 14, 14); w.url = APP_URL;
  w.refreshAfterDate = new Date(Date.now() + 20 * 60 * 1000);

  const head = w.addStack(); head.centerAlignContent();
  txt(head, fmtDate(today), 11, MUTED); head.addSpacer(); txt(head, 'DTG Rentals', 13, GOLD, 'b');
  w.addSpacer(8);

  const od = r.overdueCount ? `${r.overdueCount} ${r.overdueCount === 1 ? 'دفعة' : 'دفعات'}` : 'ما فيه';
  if (fam === 'small') {
    const a = w.addStack(); a.addSpacer(); txt(a, 'متأخرات', 11, MUTED);
    const b = w.addStack(); b.addSpacer(); txt(b, od, 20, r.overdueCount ? RED : GREEN, 'b');
    moneyLines(r.overdueBy).slice(0, 2).forEach(l => { const s = w.addStack(); s.addSpacer(); txt(s, l, 11, WHITE, 'm'); });
    w.addSpacer();
    const c = w.addStack(); c.addSpacer();
    txt(c, r.chequeCount ? `🏦 ${r.chequeCount} شيك للإيداع` : `تحصيل الشهر ${r.monthPaid}/${r.monthTotal}`, 11, r.chequeCount ? GOLD : MUTED, 'm');
    return w;
  }

  const row = w.addStack(); row.spacing = 6;
  cell(row, 'متأخرات', od, moneyLines(r.overdueBy)[0] || '', r.overdueCount ? RED : GREEN);
  cell(row, 'شيكات للإيداع', String(r.chequeCount + (r.bounced ? ` +${r.bounced} مرتد` : '')), moneyLines(r.chequeBy)[0] || 'خلال يومين', r.chequeCount || r.bounced ? GOLD : WHITE);
  cell(row, `تحصيل ${MONTHS[Number(today.slice(5, 7)) - 1]}`, r.monthTotal ? `${Math.round(r.monthPaid / r.monthTotal * 100)}%` : '—', `${r.monthPaid} من ${r.monthTotal}`);
  w.addSpacer(8);

  if (r.next) {
    const n = w.addStack(); n.centerAlignContent();
    txt(n, money(r.next.amount, r.next.cur), 12, WHITE, 'b'); n.addSpacer();
    txt(n, `الجاية: ${r.next.name} · ${fmtDate(r.next.date)}`, 11, MUTED);
  }

  if (fam === 'large' && r.top.length) {
    w.addSpacer(10);
    const h = w.addStack(); h.addSpacer(); txt(h, 'أقدم المتأخرات', 12, GOLD, 'b');
    w.addSpacer(4);
    r.top.forEach(t => {
      const s = w.addStack(); s.centerAlignContent(); s.setPadding(5, 0, 5, 0);
      txt(s, money(t.amount, t.cur), 12, RED, 'b'); s.addSpacer();
      txt(s, `${t.name} · ${t.days} يوم`, 12, WHITE);
    });
  }
  w.addSpacer();
  return w;
}

function errorWidget(msg) {
  const w = new ListWidget(); w.backgroundColor = NAVY; w.url = APP_URL; w.setPadding(14, 14, 14, 14);
  const a = w.addStack(); a.addSpacer(); txt(a, 'DTG Rentals', 13, GOLD, 'b');
  w.addSpacer();
  const t = w.addText(msg); t.font = Font.systemFont(12); t.textColor = WHITE; t.rightAlignText();
  w.refreshAfterDate = new Date(Date.now() + 10 * 60 * 1000);
  return w;
}

// ───────────────────────── التشغيل ─────────────────────────
async function main() {
  const today = new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
  const fam = config.widgetFamily || 'medium';
  let w;
  try {
    const { idToken, uid } = await token();
    const user = await getDoc(`users/${uid}`, idToken);
    const org = (user && user.orgId) || 'main';
    // المالك يشوف بياناته بس (القواعد ترفض أي استعلام مو محصور فيه)
    const own = ['owner', 'مالك'].includes(user && user.role) && user.ownerId ? user.ownerId : null;
    const w1 = own ? ['ownerId', 'EQUAL', own] : null;
    const [payments, contracts, units, properties, tenants] = await Promise.all([
      list(org, 'payments', idToken, w1), list(org, 'contracts', idToken, w1), list(org, 'units', idToken, w1),
      list(org, 'properties', idToken, w1), list(org, 'tenants', idToken, own ? ['ownerIds', 'ARRAY_CONTAINS', own] : null),
    ]);
    w = build(compute({ payments, contracts, units, properties, tenants }, today), fam, today);
  } catch (e) {
    w = errorWidget(String(e.message || e));
  }
  if (config.runsInWidget) Script.setWidget(w);
  else await w.presentMedium();
  Script.complete();
}
await main();
