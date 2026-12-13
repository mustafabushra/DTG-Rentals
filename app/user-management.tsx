/**
 * إدارة المستخدمين.
 *
 * مصدر الحقيقة: مستندات users (حساب الدخول الفعلي: الدور، الحالة، الربط بمالك).
 * قبل كانت الشاشة تقرأ سجل managedUsers الجانبي بس، فحسابات تقدر تدخل ما كانت تظهر،
 * والحالة "معلق" تطلع لحسابات نشطة، والحذف يشيلها من القائمة وحسابها يبقى شغال.
 * الحين: نقرأ users للمؤسسة + الدعوات، و"الإزالة" توقف الحساب فعلياً (القواعد ترفض الموقوف).
 */
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet,
  Alert, Platform, ActivityIndicator, Clipboard, Linking,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Theme } from '../constants/Theme';
import { AppHeader } from '../components/ui/AppHeader';
import { SearchBar } from '../components/ui/SearchBar';

const DEVICE: Record<string, string> = { iphone: 'آيفون', ipad: 'آيباد', android: 'أندرويد', computer: 'كمبيوتر' };
import { useLocalSearchParams } from 'expo-router';
import { FormInput } from '../components/forms/FormInput';
import { FormSelect } from '../components/forms/FormSelect';
import { ConfirmModal } from '../components/ui/Modal';
import {
  collection, getDocs, setDoc, deleteDoc, doc, serverTimestamp, Timestamp, query, where, deleteField,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { getActiveOrgId } from '../lib/firestoreService';
import { generateInviteCode, formatInviteCode, displayLogin } from '../lib/invites';
import { useApp } from '../context/AppProvider';
import { isAdminRole } from '../utils/roleUtils';
import { useAppTheme } from '../hooks/useAppTheme';

type Status = 'active' | 'suspended' | 'invite';
interface ManagedUser {
  id: string; name: string; email: string; role: string; phone?: string;
  status: Status; createdAt?: string; lastSeenAt?: string; ownerId?: string; via?: string; device?: string;
  code?: string; removed?: boolean;
}

const ROLE_OPTIONS = [
  { value: 'admin',   label: 'مدير النظام',  sub: 'كل شي، ومعه إدارة المستخدمين', color: '#365A80', bg: '#EEF2F7', icon: 'shield-checkmark-outline',
    perms: { view: true, add: true, edit: true, delete: true, users: true } },
  { value: 'manager', label: 'مدير',         sub: 'يضيف ويعدّل، بدون حذف أو مستخدمين', color: '#1570EF', bg: '#EFF8FF', icon: 'briefcase-outline',
    perms: { view: true, add: true, edit: true, delete: false, users: false } },
  { value: 'viewer',  label: 'يشوف كل شي',   sub: 'كل البيانات مثل المدير، بدون تعديل', color: '#079455', bg: '#ECFDF3', icon: 'eye-outline',
    perms: { view: true, add: false, edit: false, delete: false, users: false } },
  { value: 'owner',   label: 'مالك',         sub: 'عقاراته وحسابه بس',                  color: '#B54708', bg: '#FFFAEB', icon: 'home-outline',
    perms: { view: true, add: false, edit: false, delete: false, users: false } },
] as const;

const ROLE_ALIASES: Record<string, string> = { 'مدير عام': 'admin', 'مدير النظام': 'admin', 'مدير': 'manager', 'مشاهد': 'viewer', 'مالك': 'owner' };
const normRole = (r: string) => ROLE_ALIASES[r] ?? r;
const roleCfg = (role: string) => ROLE_OPTIONS.find(r => r.value === normRole(role))
  ?? { value: role, label: role, sub: '', color: '#6C737F', bg: '#F3F4F6', icon: 'person-outline', perms: { view: true, add: false, edit: false, delete: false, users: false } };

const STATUS_CFG: Record<Status, { label: string; color: string }> = {
  active:    { label: 'نشط',          color: '#079455' },
  invite:    { label: 'دعوة ما استُخدمت', color: '#B54708' },
  suspended: { label: 'موقوف',        color: '#D92D20' },
};

const FILTER_TABS: { key: 'all' | Status | 'removed'; label: string }[] = [
  { key: 'all', label: 'الكل' }, { key: 'active', label: 'نشط' }, { key: 'invite', label: 'دعوات' }, { key: 'suspended', label: 'موقوف' }, { key: 'removed', label: 'محذوف' },
];

const PERM_ROWS = [
  { key: 'view', label: 'مشاهدة البيانات' }, { key: 'add', label: 'إضافة سجلات' }, { key: 'edit', label: 'تعديل السجلات' },
  { key: 'delete', label: 'حذف السجلات' }, { key: 'users', label: 'إدارة المستخدمين' },
];

const initials = (name: string) => (name ?? '؟').split(' ').filter(Boolean).slice(0, 2).map(n => n[0] ?? '').join('') || '؟';
function ts(val: any): string | undefined {
  if (!val) return undefined;
  if (val instanceof Timestamp || typeof val?.toDate === 'function') return val.toDate().toISOString();
  return String(val);
}
function ago(iso?: string): string {
  if (!iso) return 'ما دخل للحين';
  const d = Math.floor((Date.now() - Date.parse(iso)) / 86400000);
  if (d <= 0) return 'آخر دخول: اليوم';
  if (d === 1) return 'آخر دخول: أمس';
  if (d < 30) return `آخر دخول: قبل ${d} يوم`;
  return `آخر دخول: قبل ${Math.floor(d / 30)} شهر`;
}

type Screen = 'list' | 'form' | 'permissions';

export default function UserManagementScreen() {
  const { colors } = useAppTheme();
  const { currentUser, owners } = useApp();
  const isAdmin = isAdminRole(currentUser.role);

  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filterTab, setFilterTab] = useState<'all' | Status | 'removed'>('all');
  const [screen, setScreen] = useState<Screen>('list');
  const [editing, setEditing] = useState<ManagedUser | null>(null);
  const [confirm, setConfirm] = useState<{ kind: 'remove' | 'cancelInvite'; user: ManagedUser } | null>(null);
  const [saving, setSaving] = useState(false);

  const [fName, setFName] = useState('');
  const [fPhone, setFPhone] = useState('');
  const [fRole, setFRole] = useState<string>('viewer');
  const [fOwnerId, setFOwnerId] = useState<string>('');
  const [fErrors, setFErrors] = useState<Record<string, string>>({});

  const toast = (msg: string) => (Platform.OS === 'web' ? window.alert(msg) : Alert.alert('تنبيه', msg));

  const fetchUsers = useCallback(async () => {
    if (!currentUser.id || !isAdminRole(currentUser.role)) return;
    setLoading(true);
    const org = getActiveOrgId();
    try {
      const [usersSnap, managedSnap, invitesSnap] = await Promise.all([
        getDocs(query(collection(db, 'users'), where('orgId', '==', org))),
        getDocs(collection(db, 'orgs', org, 'managedUsers')).catch(() => null),
        getDocs(query(collection(db, 'inviteCodes'), where('orgId', '==', org), where('status', '==', 'pending'))).catch(() => null),
      ]);
      const managed = new Map((managedSnap?.docs ?? []).map(d => [d.id, d.data() as any]));
      const list: ManagedUser[] = usersSnap.docs.map(d => {
        const u = d.data() as any; const m = managed.get(d.id) ?? {};
        return {
          id: d.id,
          name: u.name || m.name || 'بدون اسم',
          email: u.email || m.email || '',
          role: normRole(u.role ?? m.role ?? 'viewer'),
          phone: u.phone || m.phone || '',
          // حالة الحساب الفعلية من users: القواعد تسمح بالدخول لـ active/pending
          status: u.status === 'suspended' ? 'suspended' : 'active',
          createdAt: ts(u.createdAt ?? m.createdAt),
          lastSeenAt: ts(u.lastSeenAt),
          via: u.lastSeenVia ?? undefined,
          device: u.lastSeenDevice ?? undefined,
          ownerId: u.ownerId ?? undefined,
          removed: !!u.removed,
        };
      });
      const invites: ManagedUser[] = (invitesSnap?.docs ?? []).map(d => {
        const x = d.data() as any;
        return { id: d.id, name: x.name ?? '', email: '', role: normRole(x.role ?? 'viewer'), status: 'invite' as const,
          createdAt: ts(x.createdAt), ownerId: x.ownerId ?? undefined, code: x.code ?? d.id };
      });
      setUsers([...list, ...invites]);
    } catch (e) {
      console.error('[users] load failed', e);
      toast('تعذّر تحميل المستخدمين. تأكد من الاتصال وجرّب مرة ثانية.');
    } finally {
      setLoading(false);
    }
  }, [currentUser.id, currentUser.role]);

  useEffect(() => { fetchUsers(); }, [fetchUsers]);

  // دعوة جاهزة من صفحة المالك: الاسم والصلاحية والربط يتعبّون لحالهم
  const { inviteOwner } = useLocalSearchParams<{ inviteOwner?: string }>();
  useEffect(() => {
    if (!inviteOwner) return;
    const o = owners.find(x => x.id === inviteOwner);
    if (!o) return;
    setEditing(null); setFName(o.name); setFPhone(''); setFRole('owner'); setFOwnerId(o.id); setFErrors({}); setScreen('form');
  }, [inviteOwner, owners.length]);

  // ربط تلقائي: لو الاسم المكتوب يطابق مالك في القائمة، يختاره لحاله (وتقدر تغيّره)
  const norm = (t: string) => t.replace(/[\u064B-\u0652]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/\s+/g, ' ').trim();
  const autoOwnerFor = (name: string) => {
    const n = norm(name);
    if (n.length < 3) return '';
    const hits = owners.filter(o => { const on = norm(o.name ?? ''); return on === n || on.startsWith(n + ' ') || n.startsWith(on + ' ') || on.split(' ').slice(0, 2).join(' ') === n.split(' ').slice(0, 2).join(' '); });
    return hits.length === 1 ? hits[0].id : '';
  };

  const ownerName = useCallback((id?: string) => (owners as any[]).find(o => o.id === id)?.name, [owners]);

  // مشاكل تستاهل التنبيه على كل حساب
  const issuesOf = useCallback((u: ManagedUser): string[] => {
    const out: string[] = [];
    if (u.status === 'invite') return out;
    if (u.role === 'owner' && !u.ownerId) out.push('مالك بدون ربط بمالك — ما يشوف أي شي');
    if (u.role === 'owner' && u.ownerId && !ownerName(u.ownerId)) out.push('مربوط بمالك محذوف');
    const sameName = users.filter(x => x.status !== 'invite' && !x.removed && x.name.trim() === u.name.trim()).length;
    if (sameName > 1) out.push('فيه أكثر من حساب بنفس الاسم');
    return out;
  }, [users, ownerName]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    const order: Record<Status, number> = { active: 0, invite: 1, suspended: 2 };
    return users
      .filter(u => {
        // المحذوف يختفي من كل القوائم، ويظهر بس في تبويب "محذوف" (لو احتجت ترجّعه)
        if (filterTab === 'removed') return !!u.removed;
        if (u.removed) return false;
        return filterTab === 'all' || u.status === filterTab;
      })
      .filter(u => !q || u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q) || (u.phone ?? '').includes(q))
      .sort((a, b) => Number(b.id === currentUser.id) - Number(a.id === currentUser.id)
        || order[a.status] - order[b.status]
        || Number(isAdminRole(b.role)) - Number(isAdminRole(a.role))
        || a.name.localeCompare(b.name, 'ar'));
  }, [users, filterTab, search, currentUser.id]);

  const counts = useMemo(() => ({
    all: users.filter(u => !u.removed).length,
    active: users.filter(u => !u.removed && u.status === 'active').length,
    invite: users.filter(u => u.status === 'invite').length,
    suspended: users.filter(u => !u.removed && u.status === 'suspended').length,
    removed: users.filter(u => u.removed).length,
  }), [users]);

  // ── النموذج ──
  const openAdd = () => { setEditing(null); setFName(''); setFPhone(''); setFRole('owner'); setFOwnerId(''); setFErrors({}); setScreen('form'); };
  const openEdit = (u: ManagedUser) => { setEditing(u); setFName(u.name); setFPhone(u.phone ?? ''); setFRole(u.role); setFOwnerId(u.ownerId ?? ''); setFErrors({}); setScreen('form'); };

  const validate = () => {
    const e: Record<string, string> = {};
    if (!fName.trim()) e.name = 'الاسم مطلوب';
    if (fRole === 'owner' && !fOwnerId) e.ownerId = 'اختر المالك اللي يخص هذا الحساب';
    if (editing?.id === currentUser.id && fRole !== 'admin') e.role = 'ما تقدر تشيل صلاحية المدير عن حسابك أنت';
    setFErrors(e);
    return Object.keys(e).length === 0;
  };

  const shareInvite = (name: string, code: string) => {
    const pretty = formatInviteCode(code);
    const msg = `السلام عليكم ${name}،\nهذي دعوتك لتطبيق DTG Rentals.\nاضغط الرابط وادخل مباشرة:\nhttps://dtg-rentals.web.app/register-code?code=${code}\n\nكود الدخول: ${pretty}\n(احفظه، تدخل فيه كل مرة)`;
    Linking.openURL(`https://wa.me/?text=${encodeURIComponent(msg)}`);
  };

  const handleSave = async () => {
    if (!validate() || saving) return;
    setSaving(true);
    const org = getActiveOrgId();
    // الربط بمالك: إجباري للمالك، اختياري لـ "يشوف كل شي" (كشف حسابه)، ويتشال لباقي الأدوار
    const keepOwner = (fRole === 'owner' || fRole === 'viewer') && !!fOwnerId;
    try {
      if (editing && editing.status !== 'invite') {
        const patch = {
          name: fName.trim(), phone: fPhone.trim(), role: fRole,
          ownerId: keepOwner ? fOwnerId : deleteField(),
        };
        await setDoc(doc(db, 'users', editing.id), patch, { merge: true });
        await setDoc(doc(db, 'orgs', org, 'managedUsers', editing.id),
          { ...patch, email: editing.email, status: editing.status === 'suspended' ? 'suspended' : 'active' }, { merge: true }).catch(() => {});
        setUsers(prev => prev.map(u => u.id === editing.id ? { ...u, name: patch.name, phone: patch.phone, role: fRole, ownerId: keepOwner ? fOwnerId : undefined } : u));
        setScreen('list');
      } else if (editing && editing.status === 'invite') {
        await setDoc(doc(db, 'inviteCodes', editing.code ?? editing.id), {
          name: fName.trim(), role: fRole, ownerId: keepOwner ? fOwnerId : deleteField(),
        }, { merge: true });
        setUsers(prev => prev.map(u => u.id === editing.id ? { ...u, name: fName.trim(), role: fRole, ownerId: keepOwner ? fOwnerId : undefined } : u));
        setScreen('list');
      } else {
        const code = generateInviteCode();
        await setDoc(doc(db, 'inviteCodes', code), {
          code, name: fName.trim(), role: fRole, ...(keepOwner ? { ownerId: fOwnerId } : {}),
          orgId: org, status: 'pending', createdBy: currentUser.id, createdAt: serverTimestamp(),
          expiresAt: new Date(Date.now() + 30 * 86400000).toISOString(),
        });
        setUsers(prev => [...prev, { id: code, code, name: fName.trim(), email: '', role: fRole, status: 'invite',
          createdAt: new Date().toISOString(), ownerId: keepOwner ? fOwnerId : undefined }]);
        setScreen('list');
        try { (Clipboard as any).setString(formatInviteCode(code)); } catch {}
        const go = Platform.OS === 'web'
          ? window.confirm(`تم إنشاء الدعوة ✓\nالكود: ${formatInviteCode(code)} (انسخ)\n\nترسلها له بالواتساب الحين؟`)
          : true;
        if (go) shareInvite(fName.trim(), code);
      }
    } catch (e: any) {
      console.error('[users] save failed', e);
      toast(`تعذّر الحفظ: ${e?.code === 'permission-denied' ? 'ما عندك صلاحية' : e?.message ?? ''}`);
    } finally {
      setSaving(false);
    }
  };

  const setStatus = async (u: ManagedUser, next: 'active' | 'suspended', removed = false) => {
    const org = getActiveOrgId();
    try {
      await setDoc(doc(db, 'users', u.id), { status: next, removed: removed ? true : deleteField() }, { merge: true });
      await setDoc(doc(db, 'orgs', org, 'managedUsers', u.id), { status: next }, { merge: true }).catch(() => {});
      setUsers(prev => prev.map(x => x.id === u.id ? { ...x, status: next, removed } : x));
    } catch { toast('تعذّر تغيير الحالة'); }
  };

  const runConfirm = async () => {
    if (!confirm) return;
    const { kind, user } = confirm;
    setConfirm(null);
    if (kind === 'cancelInvite') {
      try { await deleteDoc(doc(db, 'inviteCodes', user.code ?? user.id)); setUsers(p => p.filter(x => x.id !== user.id)); }
      catch { toast('تعذّر إلغاء الدعوة'); }
    } else {
      // الإزالة = إيقاف الحساب فعلياً (يمنع الدخول وقراءة أي بيانات) + إخفاؤه من القائمة
      await setStatus(user, 'suspended', true);
      if (screen === 'form') setScreen('list');
    }
  };

  // ─── PERMISSIONS SCREEN ────────────────────────────────────────────────────
  if (screen === 'permissions') {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <AppHeader title="جدول الصلاحيات" showBack={false}
          rightText={{ label: 'رجوع', onPress: () => setScreen(editing ? 'form' : 'list') }} />
        <ScrollView contentContainerStyle={{ padding: Theme.spacing.base, paddingBottom: 40 }}>
          <View style={[styles.permCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            {/* Header row */}
            <View style={[styles.permRow, { borderBottomColor: colors.border, borderBottomWidth: 1 }]}>
              <Text style={[styles.permCell, styles.permHeader, { color: colors.text, flex: 2 }]}>الصلاحية</Text>
              {ROLE_OPTIONS.map(r => (
                <View key={r.value} style={[styles.permCell, styles.permColHeader, { backgroundColor: r.bg }]}>
                  <Ionicons name={r.icon as any} size={14} color={r.color} />
                  <Text style={[styles.permColHeaderText, { color: r.color }]}>{r.label}</Text>
                </View>
              ))}
            </View>
            {/* Data rows */}
            {PERM_ROWS.map((row, i) => (
              <View key={row.key} style={[
                styles.permRow,
                i < PERM_ROWS.length - 1 && { borderBottomColor: colors.border, borderBottomWidth: 1 },
              ]}>
                <Text style={[styles.permCell, { color: colors.text, flex: 2, fontSize: Theme.fontSize.sm }]}>
                  {row.label}
                </Text>
                {ROLE_OPTIONS.map(r => (
                  <View key={r.value} style={[styles.permCell, { alignItems: 'center' }]}>
                    <Ionicons
                      name={(r.perms as any)[row.key] ? 'checkmark-circle' : 'close-circle'}
                      size={20}
                      color={(r.perms as any)[row.key] ? colors.success : colors.danger + '60'}
                    />
                  </View>
                ))}
              </View>
            ))}
          </View>

          {/* Role descriptions */}
          {ROLE_OPTIONS.map(r => (
            <View key={r.value} style={[styles.roleDescRow, { backgroundColor: r.bg, borderColor: r.color + '40' }]}>
              <View style={[styles.roleDescIcon, { backgroundColor: r.color + '20' }]}>
                <Ionicons name={r.icon as any} size={20} color={r.color} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.roleDescTitle, { color: r.color }]}>{r.label}</Text>
                <Text style={[styles.roleDescText, { color: colors.textSecondary }]}>
                  {r.value === 'admin'   ? 'صلاحية كاملة: إضافة، تعديل، حذف، وإدارة المستخدمين.'
                  : r.value === 'manager' ? 'يمكنه إضافة وتعديل البيانات دون حذف أو إدارة المستخدمين.'
                  : r.value === 'owner'   ? 'يشوف عقاراته ووحداته وحسابه بس.'
                  :                        'يشوف كل البيانات مثل المدير بالضبط (كل العقارات والملاك والمالية)، بدون ما يقدر يعدّل أو يحذف. مناسب للملاك الشركاء.'}
                </Text>
              </View>
            </View>
          ))}
        </ScrollView>
      </View>
    );
  }

  // ─── FORM SCREEN ──────────────────────────────────────────────────────────
  if (screen === 'form') {
    const isInvite = editing?.status === 'invite';
    const isMe = editing?.id === currentUser.id;
    const ownerOptions = (owners as any[]).map(o => ({ label: o.name, value: o.id }));
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <AppHeader title={!editing ? 'دعوة مستخدم' : isInvite ? 'تعديل الدعوة' : 'تعديل المستخدم'} showBack={false}
          rightText={{ label: 'إلغاء', onPress: () => setScreen('list') }} />
        <ScrollView contentContainerStyle={styles.formContent} keyboardShouldPersistTaps="handled">
          {editing && !isInvite && (
            <View style={[styles.accountBox, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Text style={[styles.accountLbl, { color: colors.textMuted }]}>الدخول</Text>
              <Text style={[styles.accountEmail, { color: colors.text }]} selectable numberOfLines={1}>{displayLogin(editing.email) || '—'}</Text>
              <Text style={[styles.accountLbl, { color: colors.textMuted }]}>{ago(editing.lastSeenAt)}{editing.via ? ` — ${editing.via === 'app' ? 'من التطبيق المثبّت' : 'من المتصفح'}${editing.device ? ` (${DEVICE[editing.device] ?? ''})` : ''}` : ''}</Text>
            </View>
          )}
          {!editing && (
            <View style={[styles.infoNote, { backgroundColor: colors.primarySubtle, borderColor: colors.primary + '30' }]}>
              <Ionicons name="key-outline" size={16} color={colors.primary} />
              <Text style={[styles.infoNoteText, { color: colors.primary }]}>
                يتولّد كود ترسله له بالواتساب. يضغط الرابط ويدخل مباشرة بالكود — بدون إيميل. وبعدها نقترح عليه كلمة مرور (اختياري).
              </Text>
            </View>
          )}

          <FormInput label="الاسم" required value={fName} onChangeText={v => {
              setFName(v); setFErrors(e => ({ ...e, name: '' }));
              if (!editing && (fRole === 'owner' || fRole === 'viewer')) { const a = autoOwnerFor(v); if (a) setFOwnerId(a); }
            }}
            placeholder="مثال: نايف أحمد ظهران" icon="person-outline" error={fErrors.name} />
          {editing && !isInvite && (
            <FormInput label="رقم الجوال (اختياري)" value={fPhone} onChangeText={setFPhone} placeholder="05xxxxxxxx" icon="call-outline" keyboardType="phone-pad" />
          )}

          <Text style={[styles.sectionLabel, { color: colors.text }]}>الصلاحية</Text>
          <View style={[styles.roleList, { borderColor: colors.border, backgroundColor: colors.card }]}>
            {ROLE_OPTIONS.map((r, i) => {
              const selected = fRole === r.value;
              const locked = isMe && r.value !== 'admin';
              return (
                <TouchableOpacity key={r.value} disabled={locked} activeOpacity={0.7}
                  onPress={() => {
                    setFRole(r.value); setFErrors(e => ({ ...e, role: '', ownerId: '' }));
                    if (r.value === 'owner' && !fOwnerId) { const a = autoOwnerFor(fName); if (a) setFOwnerId(a); }
                  }}
                  style={[styles.roleRow, i > 0 && { borderTopWidth: 1, borderTopColor: colors.border }, selected && { backgroundColor: r.bg }, locked && { opacity: 0.4 }]}>
                  <Ionicons name={r.icon as any} size={20} color={r.color} />
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.roleTitle, { color: selected ? r.color : colors.text }]}>{r.label}</Text>
                    <Text style={[styles.roleSub, { color: colors.textMuted }]}>{r.sub}</Text>
                  </View>
                  <View style={[styles.radioOuter, { borderColor: selected ? r.color : colors.border }]}>
                    {selected && <View style={[styles.radioInner, { backgroundColor: r.color }]} />}
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
          {!!fErrors.role && <Text style={[styles.err, { color: colors.danger }]}>{fErrors.role}</Text>}

          {(fRole === 'owner' || fRole === 'viewer') && (
            <View style={{ marginTop: 12 }}>
              {ownerOptions.length === 0 ? (
                <Text style={[styles.err, { color: colors.textMuted }]}>ما فيه ملاك. أضف المالك أول من قائمة الملاك.</Text>
              ) : (
                <FormSelect
                  label={fRole === 'owner' ? 'المالك اللي يخص هذا الحساب' : 'مربوط بمالك (اختياري — عشان يشوف كشف حسابه)'}
                  value={fOwnerId} options={fRole === 'viewer' ? [{ label: 'بدون', value: '' }, ...ownerOptions] : ownerOptions}
                  onSelect={v => { setFOwnerId(v); setFErrors(e => ({ ...e, ownerId: '' })); }}
                  placeholder="اختر المالك..." required={fRole === 'owner'} error={fErrors.ownerId} />
              )}
            </View>
          )}

          <TouchableOpacity style={styles.permLink} onPress={() => setScreen('permissions')}>
            <Ionicons name="information-circle-outline" size={16} color={colors.secondary} />
            <Text style={[styles.permLinkText, { color: colors.secondary }]}>وش يقدر يسوي كل دور؟</Text>
          </TouchableOpacity>

          <TouchableOpacity style={[styles.saveBtn, { backgroundColor: saving ? colors.border : colors.primary }]} onPress={handleSave} disabled={saving}>
            {saving ? <ActivityIndicator color="#FFF" size="small" /> : <Ionicons name={editing ? 'checkmark' : 'paper-plane-outline'} size={20} color="#FFF" />}
            <Text style={styles.saveBtnText}>{saving ? 'جارٍ الحفظ…' : editing ? 'حفظ' : 'إنشاء الدعوة'}</Text>
          </TouchableOpacity>

          {editing && !isMe && (
            <View style={[styles.dangerZone, { borderColor: colors.border }]}>
              {isInvite ? (
                <>
                  <TouchableOpacity style={styles.dangerRow} onPress={() => shareInvite(editing.name, editing.code ?? editing.id)}>
                    <Ionicons name="logo-whatsapp" size={18} color="#1DA851" />
                    <Text style={[styles.dangerText, { color: colors.text }]}>إرسال الدعوة بالواتساب ({formatInviteCode(editing.code ?? editing.id)})</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.dangerRow} onPress={() => setConfirm({ kind: 'cancelInvite', user: editing })}>
                    <Ionicons name="close-circle-outline" size={18} color={colors.danger} />
                    <Text style={[styles.dangerText, { color: colors.danger }]}>إلغاء الدعوة</Text>
                  </TouchableOpacity>
                </>
              ) : (
                <>
                  <TouchableOpacity style={styles.dangerRow} onPress={() => { setStatus(editing, editing.status === 'suspended' ? 'active' : 'suspended'); setScreen('list'); }}>
                    <Ionicons name={editing.status === 'suspended' ? 'play-circle-outline' : 'pause-circle-outline'} size={18} color={colors.warning} />
                    <Text style={[styles.dangerText, { color: colors.text }]}>{editing.status === 'suspended' ? 'تفعيل الحساب' : 'إيقاف مؤقت (ما يقدر يدخل)'}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.dangerRow} onPress={() => setConfirm({ kind: 'remove', user: editing })}>
                    <Ionicons name="person-remove-outline" size={18} color={colors.danger} />
                    <Text style={[styles.dangerText, { color: colors.danger }]}>إزالة من الفريق</Text>
                  </TouchableOpacity>
                </>
              )}
            </View>
          )}
        </ScrollView>
        <ConfirmModal visible={!!confirm} onClose={() => setConfirm(null)} onConfirm={runConfirm}
          title={confirm?.kind === 'cancelInvite' ? 'إلغاء الدعوة' : 'إزالة من الفريق'}
          message={confirm?.kind === 'cancelInvite'
            ? `الكود يبطل فوراً، و"${confirm?.user.name}" ما يقدر يسجّل فيه.`
            : `حساب "${confirm?.user.name}" يتوقف فوراً وما يقدر يدخل أو يشوف أي بيانات. تقدر ترجّعه من تبويب "محذوف".`}
          confirmLabel={confirm?.kind === 'cancelInvite' ? 'إلغاء الدعوة' : 'إزالة'} variant="danger" />
      </View>
    );
  }

  // ─── LIST SCREEN ──────────────────────────────────────────────────────────
  if (!currentUser.id) return null;
  if (!isAdmin) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <AppHeader title="المستخدمين" />
        <Text style={[styles.hint, { color: colors.textMuted }]}>إدارة المستخدمين لمدير النظام بس.</Text>
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <AppHeader title="المستخدمين" rightAction={{ icon: 'person-add-outline', onPress: openAdd }} />

      <View style={styles.topArea}>
        <SearchBar value={search} onChangeText={setSearch} placeholder="ابحث بالاسم أو الإيميل" />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.tabsScroll} contentContainerStyle={styles.tabsRow}>
          {FILTER_TABS.map(t => {
            const active = filterTab === t.key;
            const n = counts[t.key];
            return (
              <TouchableOpacity key={t.key} onPress={() => setFilterTab(t.key)}
                style={[styles.tab, { backgroundColor: active ? colors.primary : colors.card, borderColor: active ? colors.primary : colors.border }]}>
                <Text style={[styles.tabText, { color: active ? '#FFF' : colors.textSecondary }]}>{t.label}</Text>
                {!loading && <Text style={[styles.tabCount, { color: active ? 'rgba(255,255,255,0.8)' : colors.textMuted }]}>{n}</Text>}
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.listContent}>
        {loading ? (
          <View style={styles.loadingBox}><ActivityIndicator color={colors.primary} /></View>
        ) : visible.length === 0 ? (
          <View style={styles.loadingBox}>
            <Ionicons name="people-outline" size={40} color={colors.textMuted} />
            <Text style={[styles.hint, { color: colors.textMuted }]}>{search ? 'ما فيه نتائج' : 'ما فيه أحد هنا'}</Text>
          </View>
        ) : (
          <View style={[styles.listCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            {visible.map((u, i) => {
              const cfg = roleCfg(u.role);
              const st = STATUS_CFG[u.status];
              const isMe = u.id === currentUser.id;
              const issues = issuesOf(u);
              const linked = u.ownerId ? ownerName(u.ownerId) : undefined;
              return (
                <TouchableOpacity key={u.id} activeOpacity={0.7} onPress={() => (isMe ? openEdit(u) : openEdit(u))}
                  style={[styles.row, i > 0 && { borderTopWidth: 1, borderTopColor: colors.border }, u.status === 'suspended' && { opacity: 0.6 }]}>
                  <View style={[styles.avatar, { backgroundColor: u.status === 'invite' ? colors.surface : cfg.color }]}>
                    {u.status === 'invite'
                      ? <Ionicons name="mail-unread-outline" size={18} color={cfg.color} />
                      : <Text style={styles.avatarText}>{initials(u.name)}</Text>}
                  </View>
                  <View style={styles.info}>
                    <View style={styles.nameRow}>
                      <Text style={[styles.name, { color: colors.text }]} numberOfLines={1}>{u.name}</Text>
                      {isMe && <Text style={[styles.me, { color: colors.primary, backgroundColor: colors.primarySubtle }]}>أنت</Text>}
                    </View>
                    <Text style={[styles.email, { color: colors.textMuted }]} numberOfLines={1}>
                      {u.status === 'invite' ? `كود ${formatInviteCode(u.code ?? u.id)}` : (displayLogin(u.email) || '—')}
                    </Text>
                    <View style={styles.metaRow}>
                      <View style={[styles.roleChip, { backgroundColor: cfg.bg }]}>
                        <Ionicons name={cfg.icon as any} size={11} color={cfg.color} />
                        <Text style={[styles.roleChipText, { color: cfg.color }]}>{cfg.label}{linked ? ` · ${linked.split(' ')[0]}` : ''}</Text>
                      </View>
                      <Text style={[styles.meta, { color: u.status === 'active' ? colors.textMuted : st.color }]}>
                        {u.status === 'active' ? ago(u.lastSeenAt) : st.label}
                      </Text>
                      {u.status === 'active' && !!u.via && (
                        <View style={[styles.roleChip, { backgroundColor: u.via === 'app' ? colors.successSubtle : colors.surface }]}>
                          <Ionicons name={u.via === 'app' ? 'phone-portrait-outline' : 'globe-outline'} size={11} color={u.via === 'app' ? colors.success : colors.textMuted} />
                          <Text style={[styles.roleChipText, { color: u.via === 'app' ? colors.success : colors.textMuted }]}>
                            {u.via === 'app' ? 'مثبّت التطبيق' : 'من المتصفح'}{u.device ? ` · ${DEVICE[u.device] ?? ''}` : ''}
                          </Text>
                        </View>
                      )}
                    </View>
                    {issues.map(m => (
                      <View key={m} style={styles.issue}>
                        <Ionicons name="warning-outline" size={12} color={colors.warning} />
                        <Text style={[styles.issueText, { color: colors.warning }]}>{m}</Text>
                      </View>
                    ))}
                  </View>
                  <Ionicons name="chevron-back" size={16} color={colors.textMuted} />
                </TouchableOpacity>
              );
            })}
          </View>
        )}

        {!loading && (
          <TouchableOpacity style={[styles.addCta, { borderColor: colors.primary }]} onPress={openAdd}>
            <Ionicons name="person-add-outline" size={18} color={colors.primary} />
            <Text style={[styles.addCtaText, { color: colors.primary }]}>دعوة مستخدم</Text>
          </TouchableOpacity>
        )}
        <TouchableOpacity style={styles.permLink} onPress={() => setScreen('permissions')}>
          <Ionicons name="shield-outline" size={15} color={colors.secondary} />
          <Text style={[styles.permLinkText, { color: colors.secondary }]}>وش يقدر يسوي كل دور؟</Text>
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  hint: { textAlign: 'center', fontSize: Theme.fontSize.base, marginTop: 12 },
  loadingBox: { alignItems: 'center', justifyContent: 'center', gap: 10, paddingTop: 60 },
  topArea: { width: '100%', maxWidth: 820, alignSelf: 'center' },
  tabsScroll: { flexGrow: 0 },
  tabsRow: { flexDirection: 'row', paddingHorizontal: Theme.spacing.base, gap: 8, paddingTop: 4, paddingBottom: 14, alignItems: 'center' },
  tab: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, height: 34, borderRadius: 17, borderWidth: 1 },
  tabText: { fontSize: 13, fontWeight: '600' },
  tabCount: { fontSize: 12, fontWeight: '600' },
  listContent: { paddingHorizontal: Theme.spacing.base, paddingBottom: 40, width: '100%', maxWidth: 820, alignSelf: 'center' },
  listCard: { borderWidth: 1, borderRadius: 14, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12 },
  avatar: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: '#FFF', fontSize: 15, fontWeight: '700' },
  info: { flex: 1, gap: 3, minWidth: 0 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  name: { fontSize: 15, fontWeight: '600', textAlign: 'right', flexShrink: 1 },
  me: { fontSize: 10, fontWeight: '700', paddingHorizontal: 6, paddingVertical: 1, borderRadius: 6, overflow: 'hidden' },
  email: { fontSize: 12, textAlign: 'right', writingDirection: 'ltr' },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 2 },
  roleChip: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 99 },
  roleChipText: { fontSize: 11, fontWeight: '700' },
  meta: { fontSize: 11 },
  issue: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 },
  issueText: { fontSize: 11, fontWeight: '600' },
  addCta: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 12, paddingVertical: 14, borderRadius: 14, borderWidth: 1.5, borderStyle: 'dashed' },
  addCtaText: { fontSize: 15, fontWeight: '600' },
  permLink: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 14 },
  permLinkText: { fontSize: 13, fontWeight: '600' },

  formContent: { padding: Theme.spacing.base, gap: 6, paddingBottom: 48, width: '100%', maxWidth: 640, alignSelf: 'center' },
  accountBox: { borderWidth: 1, borderRadius: 12, padding: 12, gap: 2, marginBottom: 6 },
  accountLbl: { fontSize: 12, textAlign: 'right' },
  accountEmail: { fontSize: 15, fontWeight: '600', textAlign: 'right', writingDirection: 'ltr' },
  infoNote: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, borderRadius: 12, borderWidth: 1, marginBottom: 6 },
  infoNoteText: { flex: 1, fontSize: 12, textAlign: 'right', lineHeight: 19 },
  sectionLabel: { fontSize: 14, fontWeight: '600', textAlign: 'right', marginTop: 10, marginBottom: 6 },
  roleList: { borderWidth: 1, borderRadius: 12, overflow: 'hidden' },
  roleRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12 },
  roleTitle: { fontSize: 14, fontWeight: '700', textAlign: 'right' },
  roleSub: { fontSize: 12, textAlign: 'right' },
  radioOuter: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  radioInner: { width: 10, height: 10, borderRadius: 5 },
  err: { fontSize: 12, textAlign: 'right', marginTop: 4 },
  saveBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 50, borderRadius: 12, marginTop: 4 },
  saveBtnText: { color: '#FFF', fontSize: 16, fontWeight: '700' },
  dangerZone: { marginTop: 18, borderTopWidth: 1, paddingTop: 6 },
  dangerRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12 },
  dangerText: { fontSize: 14, fontWeight: '600', textAlign: 'right', flex: 1 },

  permCard: { borderRadius: Theme.radius.lg, borderWidth: 1, overflow: 'hidden', marginBottom: 16 },
  permRow: { flexDirection: 'row', alignItems: 'center' },
  permCell: { flex: 1, padding: 12, justifyContent: 'center' },
  permHeader: { fontWeight: Theme.fontWeight.bold, fontSize: Theme.fontSize.sm },
  permColHeader: { alignItems: 'center', gap: 4, padding: 8, flexDirection: 'column' },
  permColHeaderText: { fontSize: 10, fontWeight: '700', textAlign: 'center' },
  roleDescRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: Theme.radius.lg, borderWidth: 1, marginBottom: 8 },
  roleDescIcon: { width: 44, height: 44, borderRadius: 22, justifyContent: 'center', alignItems: 'center' },
  roleDescTitle: { fontSize: Theme.fontSize.base, fontWeight: Theme.fontWeight.bold, marginBottom: 2, textAlign: 'right' },
  roleDescText: { fontSize: Theme.fontSize.sm, textAlign: 'right', lineHeight: 20 },
});
