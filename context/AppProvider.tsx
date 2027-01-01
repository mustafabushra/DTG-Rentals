import { sumByCurrency, type MoneyTotal } from '../utils/currency';
import React, { createContext, useContext, useMemo, useState, useCallback, useEffect, useRef } from 'react';
import { setSanadContext } from '../lib/sanadInsights';
import { Appearance, Alert, Platform, useColorScheme } from 'react-native';
import {
  Owner, Tenant, Unit, Contract, Payment, Maintenance, AuditLog, CalendarEvent,
  ContractStatus, UnitStatus, PropertyType, Booking,
} from '../data/mockData';
import { BookingService } from '../domain/services/BookingService';
import { RenewalService } from '../domain/services/RenewalService';
import { ContractScheduleService } from '../domain/services/ContractScheduleService';
import { derivePreview, canWriteDuringPreview } from '../domain/services/ownerPreview';
import { TransferService, type TransferContract } from '../domain/services/TransferService';
import { City, Property, Attachment, UnitStructure } from '../domain/models';
import { planRestore, wipesEverything } from '../domain/services/RestorePlanner';
import { defaultUnitStructure } from '../data/mockData';
import { onAuthChange, getUserProfile } from '../lib/auth';
import { getAll, getOne, getWhere, where, setOne, updateOne, deleteOne, deleteAll, getActiveOrgId, setActiveOrgId, runContractTransaction, withFieldDeletes, updateIfFieldEquals, runContractRescheduleTransaction, runRenewalTransaction, runTransferTransaction, TxError } from '../lib/firestoreService';
import { reconcileSnapshot, writeKey, pruneWrites, isLocallyNewer } from '../domain/services/SnapshotReconciler';
import {
  SystemSettings, DEFAULT_SYSTEM_SETTINGS, resolvePermissions,
} from '../constants/SystemDefaults';
import { saveCache, loadCache, cacheHasData, clearCache, unlockCache } from '../lib/localCache';
import { lock as lockSecureCache } from '../lib/secureCache';
import { FileService } from '../domain/services/FileService';
import type { FileCategory } from '../domain/models';
import { toPersistentUri, DOCUMENT_IMAGE } from '../lib/imageUtils';
import { applyFxOverrides } from '../utils/currency';
import { readCachedFx, refreshFx, type LiveFx } from '../lib/liveFx';
import { restoreExtras } from '../lib/backupBuilder';
import { reportError, setErrorContext } from '../lib/errorReporter';
import { canWriteRole } from '../utils/roleUtils';
import { ownerOfEntity, planStamps } from '../domain/services/OwnerStamps';
import { saveChunks, deleteChunks, MAX_FILE_CHARS } from '../lib/fileChunks';
import { makeThumb } from '../lib/imageThumb';
import { orderBy, limit, doc as fsDoc, setDoc as fsSetDoc, serverTimestamp as fsNow } from 'firebase/firestore';
import { db as fsDb } from '../lib/firebase';
import { uploadFile, attachmentStoragePath, uploadPhoto, photoStoragePath, deleteFile } from '../lib/storageService';

export interface PropertyPhoto {
  id: string;
  uri: string;
  isMain: boolean;
  caption?: string;
  uploadedAt: string;
  storagePath?: string;
}

export type ThemeMode = 'light' | 'dark' | 'system';
export interface NotificationPrefs { contracts: boolean; payments: boolean; documents: boolean; maintenance: boolean; }
const RECEIPT_PREFIX = 'RCP';
/** سجل الإجراءات يكبر بلا حد: نحمّل الأحدث بس عند فتح التطبيق، والباقي من صفحة السجل */
const AUDIT_INITIAL = 300;

interface AppState {
  owners: Owner[];
  properties: Property[];
  tenants: Tenant[];
  units: Unit[];
  contracts: Contract[];
  payments: Payment[];
  maintenance: Maintenance[];
  bookings: Booking[];
  auditLogs: AuditLog[];
  /** يجيب سجل الإجراءات كامل (صفحة السجل) — عند الفتح ينحمّل الأحدث بس */
  loadAllAuditLogs: () => Promise<number>;
  calendarEvents: CalendarEvent[];
  attachments: Attachment[];
  cities: City[];
  isAuthenticated: boolean;
  dataLoading: boolean;
  secondaryLoading: boolean;
  refreshData: () => void;
  currentUser: { id: string; name: string; email: string; phone: string; role: string; ownerId?: string; orgId?: string; loginCode?: string; pwChosen?: boolean; photo?: string };
  theme: ThemeMode;
  notificationPrefs: NotificationPrefs;
  propertyPhotos: Record<string, PropertyPhoto[]>;
  unitPhotos:     Record<string, PropertyPhoto[]>;
}

interface AppContextType extends AppState {
  addOwner: (owner: Owner) => void;
  updateOwner: (id: string, data: Partial<Owner>) => void;
  deleteOwner: (id: string) => void;
  addProperty: (property: Property) => void;
  updateProperty: (id: string, data: Partial<Property>) => void;
  /** العقارات المؤرشفة (مخفية من باقي التطبيق) مع عدد وحداتها */
  archivedProperties: (Property & { unitsCount: number })[];
  setPropertyArchived: (id: string, archived: boolean) => void;
  /** أسعار السوق اليومية للريال (null = ما وصلت، نستخدم المحفوظة) */
  liveFx: LiveFx | null;
  deleteProperty: (id: string) => void;
  addTenant: (tenant: Tenant) => void;
  updateTenant: (id: string, data: Partial<Tenant>) => void;
  deleteTenant: (id: string) => void;
  addUnit: (unit: Unit) => void;
  updateUnit: (id: string, data: Partial<Unit>) => void;
  deleteUnit: (id: string) => void;
  /** يرجع نتيجة صريحة: النجاح بعد تأكيد المعاملة لا قبلها. */
  addContract: (contract: Contract) => Promise<{ ok: boolean; error?: string }>;
  /** يرجع نتيجة صريحة: الرفض يقع قبل أي كتابة، والنجاح بعد تأكيد الحفظ. */
  updateContract: (id: string, data: Partial<Contract>) => Promise<{ ok: boolean; error?: string }>;
  deleteContract: (id: string) => void;
  terminateContract: (id: string, reason: string) => { tenantName: string; tenantPhone: string; tenantEmail: string; terminationDate: string };
  addPayment: (payment: Payment) => void;
  updatePayment: (id: string, data: Partial<Payment>) => void;
  confirmPayment: (id: string) => void;
  /** يجدّد العقد لفترة جديدة مع حفظ كل سجل الفترة السابقة. */
  renewContract: (id: string) => Promise<{ ok: boolean; error?: string; term?: { startDate: string; endDate: string } }>;
  /** ينقل مستأجر عقدٍ إلى وحدة أخرى، مرحِّلاً رصيده. يرفض قبل أي كتابة عند الغموض. */
  transferTenant: (input: {
    contractId: string;
    transferDate: string;
    newUnitId: string;
    newAnnualValue: number;
    newInstallmentsCount: number;
    newStartDate: string;
    newEndDate: string;
    creditOverride?: number | null;
    creditNote?: string;
  }) => Promise<{ ok: boolean; error?: string; newContractId?: string; netDue?: number }>;
  /** يسجّل إرسال تذكير تجديد لهذه العقود. */
  markContractsReminded: (ids: string[]) => void;
  /** يسجّل أن تذكيراً أُرسل للمستأجر بهذه الدفعات (لتتبّع من ذُكِّر ومتى). */
  markPaymentsReminded: (ids: string[]) => void;
  // ── معاينة "بعين المالك" (قراءة فقط، للمدير) ──────────────────────────────
  /** معرّف المالك المُعايَن حالياً، أو null. */
  previewOwnerId: string | null;
  /** هل نحن في وضع المعاينة الآن؟ (يجعل canWrite/canDelete = false) */
  previewing: boolean;
  startOwnerPreview: (ownerId: string) => void;
  stopOwnerPreview: () => void;
  cancelPayment: (id: string) => void;
  deletePayment: (id: string) => void;
  addMaintenance: (item: Maintenance) => void;
  updateMaintenance: (id: string, data: Partial<Maintenance>) => void;
  deleteMaintenance: (id: string) => void;
  addBooking: (booking: Booking) => void;
  updateBooking: (id: string, data: Partial<Booking>) => void;
  cancelBooking: (id: string, reason?: string) => void;
  deleteBooking: (id: string) => void;
  cancelContract: (id: string, reason: string) => void;
  /** إغلاق عقد انتهت مدته وخرج المستأجر: حالة "منتهي" + تفريغ الوحدة. الدفعات تبقى كما هي. */
  closeEndedContract: (id: string) => void;
  addCalendarEvent: (event: Omit<CalendarEvent, 'id'>) => void;
  deleteCalendarEvent: (id: string) => void;
  addAttachment: (data: { entityType: string; entityId: string; name: string; uri: string; mimeType: string; size?: number; category: FileCategory; expiryDate?: string; notes?: string; uploadedBy?: string }) => Promise<Attachment>;
  deleteAttachment: (id: string) => void;
  /** تعديل بيانات المستند (التصنيف، تاريخ الانتهاء، الملاحظات، الاسم) */
  updateAttachment: (id: string, data: { name?: string; category?: FileCategory; expiryDate?: string | null; notes?: string }) => void;
  addPropertyPhoto: (propertyId: string, uri: string) => Promise<void>;
  removePropertyPhoto: (propertyId: string, photoId: string) => void;
  setPropertyMainPhoto: (propertyId: string, photoId: string) => void;
  unitPhotos: Record<string, PropertyPhoto[]>;
  addUnitPhoto: (unitId: string, uri: string) => Promise<void>;
  removeUnitPhoto: (unitId: string, photoId: string) => void;
  setUnitMainPhoto: (unitId: string, photoId: string) => void;
  systemSettings: SystemSettings;
  updateSystemSettings: (patch: Partial<SystemSettings>) => Promise<void>;
  setTheme: (t: ThemeMode) => void;
  setNotificationPref: (key: keyof NotificationPrefs, value: boolean) => void;
  resetSystem: () => Promise<void>;
  importBackup: (payload: import('../lib/backupValidator').BackupPayload) => Promise<void>;
  login: (email: string, password: string) => boolean;
  logout: () => void;
  updateProfile: (data: Partial<AppState['currentUser']>) => void;
  kpis: {
    totalProperties: number;
    rentedUnits: number;
    vacantUnits: number;
    monthlyRevenue: number;
    leaseMonthlyRevenue: number;
    holidayMonthlyRevenue: number;
    revenueByCurrency: MoneyTotal[];
    leaseRevenueByCurrency: MoneyTotal[];
    /** عدد العقود اللي يتكوّن منها الإيراد (amount = العدد) */
    leaseCountByCurrency: MoneyTotal[];
    holidayRevenueByCurrency: MoneyTotal[];
    holidayOccupancyRate: number;
    holidayUnitsCount: number;
    openMaintenanceRequests: number;
    overduePayments: number;
    activeContracts: number;
    pendingPayments: number;
    collectionRate: number;
    rentedByCity?: Record<string, number>;
    rentedUnitsByCity?: Record<string, number>;
    totalUnitsByCity?: Record<string, number>;
    cityDisplayNames?: Record<string, string>;
  };
  canWrite: boolean;
  canDelete: boolean;
  isAdmin: boolean;
  /** هل المستخدم مالك — يرى عقاراته فقط */
  isOwner: boolean;
  /** وحدات يملكها المالك الحالي داخل عقارات مملوكة لأشخاص آخرين (مع اسم العقار الأب) */
  externalOwnedUnits: (Unit & { parentPropertyName?: string })[];
  /** IDs الوحدات التي يملك فيها المالك عقوداً ومدفوعات (لفلترة dropdowns) */
  financialUnitIds: Set<string>;
  /** المظهر المحلول الفعلي بعد تطبيق الإعداد (يستخدم بدل useColorScheme) */
  resolvedScheme: 'light' | 'dark';
  /** إدارة المدن */
  addCity: (city: City) => void;
  updateCity: (id: string, data: Partial<City>) => void;
  deleteCity: (id: string) => void;
  /** إحصائيات المدينة */
  cityStats: Array<{
    cityId: string;
    cityName: string;
    region?: string;
    totalProperties: number;
    rentedProperties: number;
    totalUnits: number;
    rentedUnits: number;
    vacantUnits: number;
    monthlyRevenue: number;
  }>;
  /** تحديث جميع العقارات بإضافة cityId */
  updateAllPropertiesWithCities: () => Promise<{ updated: number; skipped: number }>;
  /** ختم ownerId على البيانات القديمة (مرة واحدة، للمدير) — لتفعيل عزل المالك */
  backfillOwnerIds: () => Promise<{ updated: number }>;
  /** تسجيل إجراء في سجل التدقيق — تستخدمه وحدات أخرى (المالية) */
  logAudit: (action: AuditLog['action'], entityType: string, entityName: string, details: string) => void;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [owners, setOwners]               = useState<Owner[]>([]);
  const [properties, setProperties]       = useState<Property[]>([]);
  const [tenants, setTenants]             = useState<Tenant[]>([]);
  const [units, setUnits]                 = useState<Unit[]>([]);
  const [contracts, setContracts]         = useState<Contract[]>([]);
  const [payments, setPayments]           = useState<Payment[]>([]);
  const [maintenance, setMaintenance]     = useState<Maintenance[]>([]);
  const [bookings, setBookings]           = useState<Booking[]>([]);
  // معاينة "بعين المالك": المدير يرى ما يراه مالك معيّن بلا الدخول بحسابه.
  // قراءة فقط — لا تُحفظ عبر الجلسات حتى لا يعلق المستخدم فيها بعد إعادة التحميل.
  const [previewOwnerId, setPreviewOwnerId] = useState<string | null>(null);
  const [auditLogs, setAuditLogs]         = useState<AuditLog[]>([]);
  const [calendarEvents, setCalendarEvents] = useState<CalendarEvent[]>([]);
  const [attachments, setAttachments]       = useState<Attachment[]>([]);
  const [propertyPhotos, setPropertyPhotos] = useState<Record<string, PropertyPhoto[]>>({});
  const [unitPhotos,     setUnitPhotos]     = useState<Record<string, PropertyPhoto[]>>({});
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [dataLoading, setDataLoading]     = useState(true);
  const [secondaryLoading, setSecondaryLoading] = useState(true);
  // فتح فوري: لو عندنا نسخة محلية من بيانات هالمستخدم، نعرضها على طول بدل شاشات التحميل،
  // والتحديث من السيرفر يصير في الخلفية بدون ما يحس فيه.
  const [hydratedUid, setHydratedUid] = useState<string | null>(null);
  const deviceHydratedRef = useRef<string | null>(null);
  /** يعرض ملف المستخدم وبياناته المحفوظة على الجهاز فوراً. يرجع true لو فيه بيانات. */
  const hydrateFromDevice = async (uid: string): Promise<boolean> => {
    if (deviceHydratedRef.current === uid) return true;
    try {
      const early: any = JSON.parse(localStorage.getItem(`dtg-profile-${uid}`) || 'null');
      if (!early?.role) return false;
      setCurrentUser(prev => ({
        ...prev,
        id: uid,
        name: early.name || prev.name,
        email: early.email ?? prev.email,
        phone: early.phone ?? prev.phone,
        role: early.role,
        loginCode: early.loginCode ?? undefined,
        pwChosen: early.pwChosen ?? undefined,
        photo: early.photo ?? undefined,
        ownerId: early.ownerId ?? undefined,
        orgId: early.orgId || 'main',
      }));
      if (early.theme) { try { setThemeState(early.theme as ThemeMode); } catch {} }
      await unlockCache(uid);
      if (!cacheHasData(uid)) return false;
      const c0 = loadCache(uid);
      if (c0.owners?.length)      setOwners(c0.owners as Owner[]);
      if (c0.properties?.length)  setProperties(c0.properties as Property[]);
      if (c0.units?.length)       setUnits(c0.units as Unit[]);
      if (c0.contracts?.length)   setContracts(c0.contracts as Contract[]);
      if (c0.tenants?.length)     setTenants(c0.tenants as Tenant[]);
      if (c0.payments?.length)    setPayments(c0.payments as Payment[]);
      if (c0.maintenance?.length) setMaintenance(c0.maintenance as Maintenance[]);
      if ((c0 as any).attachments?.length) setAttachments((c0 as any).attachments as Attachment[]);
      if ((c0 as any).cities?.length) setCities((c0 as any).cities);
      deviceHydratedRef.current = uid;
      setHydratedUid(uid);
      return true;
    } catch { return false; }
  };
  // أول فتحة: ما ننتظر Firebase يتأكد من الدخول (يأخذ ثواني في الآيفون) — نعرض آخر مستخدم فتح التطبيق
  useEffect(() => {
    let last: string | null = null;
    try { last = localStorage.getItem('dtg-last-uid'); } catch {}
    if (last) hydrateFromDevice(last);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [userId, setUserId]               = useState<string | null>(null);
  // Tracks whether initial hydration is complete — prevents overwriting cache with empty state
  const hydrated = useRef(false);

  // ─── سجل الكتابات المحلية (col/id → توقيت آخر تعديل محلي) ──────────────────
  // كل تحميل يقرأ المجموعة كاملة ثم يستبدل الحالة المحلية بها. إذا عدّل المستخدم
  // سجلاً بعد بدء الجلب (مثل تأكيد استلام دفعة) فاللقطة أقدم منه، ويجب ألّا تُرجعه.
  // هذا السجل يُخبر مُوفِّق اللقطات أي السجلات تفوز نسختها المحلية.
  const localWritesRef = useRef<Map<string, number>>(new Map());
  const noteLocalWrite = useCallback((col: string, id: string) => {
    pruneWrites(localWritesRef.current);
    localWritesRef.current.set(writeKey(col, id), Date.now());
  }, []);
  // مرآة للحالة الحالية للدفعات — يحتاجها التحميل غير المتزامن للتوفيق دون إغلاق قديم
  const paymentsRef = useRef<Payment[]>([]);

  /**
   * وسم دفعات كمتأخرة في قاعدة البيانات — **كتابة مشروطة ذرّية**.
   * القرار مبني على لقطة قد تكون قديمة، لذا نشترط أن تكون الحالة المخزَّنة ما زالت
   * 'pending'. بدون هذا الشرط تكتب اللقطة القديمة "متأخرة" فوق "مدفوعة" التي أكّدها
   * المستخدم للتو — وهذا هو السبب الجذري لعودة الدفعات المؤكَّدة إلى قائمة المتأخرات.
   */
  const markOverdueInDb = useCallback((items: { id: string }[]) => {
    // أول فتحة: البيانات تجي من نسخة الجهاز قبل ما يكتمل الدخول وتنضبط المؤسسة.
    // getActiveOrgId يرمي خطأ متزامن هنا فيطيح التطبيق كله ("حدث خطأ غير متوقع") — فنتخطى الكتابة،
    // والوسم في قاعدة البيانات يصير لما توصل بيانات Firestore (applyPaymentsSnapshot).
    let org: string;
    try { org = getActiveOrgId(); } catch { return; }
    items.forEach(p => {
      updateIfFieldEquals(org, 'payments', p.id, 'status', 'pending', { status: 'overdue' })
        .then(r => { if (r !== 'updated') console.log(`[PAYMENTS] overdue not written for ${p.id}: ${r}`); })
        .catch(e => console.error(`[PAYMENTS] overdue write failed for ${p.id}`, e));
    });
  }, []);

  /**
   * مطبِّق لقطة عام: يوفّق الوارد من Firestore مع الحالة المحلية بدل استبدالها.
   * أي سجل عدّله المستخدم بعد بدء الجلب يبقى بنسخته المحلية — اللقطة، بحكم توقيت
   * إصدار القراءة، لا يمكن أن تحتوي ذلك التعديل.
   */
  const applySnapshot = useCallback(<T extends { id: string }>(
    col: string,
    fetched: T[],
    setter: React.Dispatch<React.SetStateAction<T[]>>,
    fetchStartedAt: number,
  ) => {
    setter(prev => reconcileSnapshot(col, fetched, prev, fetchStartedAt, localWritesRef.current));
  }, []);

  /**
   * طبّق لقطة دفعات قادمة من Firestore على الحالة المحلية:
   *  1) وفّقها مع أي تعديل محلي حدث بعد بدء الجلب (فلا تُرجع دفعة أُكِّد استلامها).
   *  2) وسم المتأخرات محلياً + كتابة مشروطة في قاعدة البيانات.
   */
  const applyPaymentsSnapshot = useCallback((fetched: Payment[], fetchStartedAt: number): Payment[] => {
    const today  = new Date().toISOString().split('T')[0];
    const merged = reconcileSnapshot('payments', fetched, paymentsRef.current, fetchStartedAt, localWritesRef.current);
    const toMark: Payment[] = [];
    const next = merged.map(p => {
      if (p.status === 'pending' && p.dueDate < today
          && !isLocallyNewer(localWritesRef.current, 'payments', p.id, fetchStartedAt)) {
        toMark.push(p);
        return { ...p, status: 'overdue' as const };
      }
      return p;
    });
    paymentsRef.current = next;
    setPayments(next);
    if (toMark.length > 0) markOverdueInDb(toMark);
    return next;
  }, [markOverdueInDb]);
  // Guards against concurrent data loads when auth fires multiple times quickly
  const loadingRef = useRef(false);
  // Cancellation token — incremented on every auth change, old async flows check before setState
  const loadGenRef = useRef(0);
  // Tracks pending secondary-load timer so it can be cancelled on re-auth
  const secondaryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [cities, setCities] = useState<City[]>([]);
  const [systemSettings, setSystemSettings] = useState<SystemSettings>(DEFAULT_SYSTEM_SETTINGS);
  // سعر السوق اليومي. يتطبّق أثناء الرسم (مو في effect) عشان المجاميع تحت تنحسب بالسعر الجديد من أول مرة
  const [liveFx, setLiveFx] = useState<LiveFx | null>(readCachedFx);
  useEffect(() => { refreshFx().then(fx => { if (fx) setLiveFx(fx); }); }, []);
  useMemo(() => applyFxOverrides(systemSettings.fxRates, liveFx?.rates), [systemSettings.fxRates, liveFx]);
  // الفاتح هو الأساسي للكل؛ اختيار المستخدم يتحفظ في ملفه (ويتخزن محلياً عشان يطبّق من أول لحظة)
  /** يعيد قراءة ملف المستخدم في الخلفية لما تفشل القراءة الأولى؛ لو تغيّرت المؤسسة أو المالك يعيد التحميل */
  const retryProfileLater = (uid: string, cacheKey: string, used: any) => {
    let n = 0;
    const tick = async () => {
      n++;
      try {
        const { getUserProfile } = await import('../lib/auth');
        const p: any = await getUserProfile(uid);
        if (p) {
          try { localStorage.setItem(cacheKey, JSON.stringify({ name: p.name, email: p.email, phone: p.phone, role: p.role, ownerId: p.ownerId ?? null, orgId: p.orgId ?? null, loginCode: p.loginCode ?? null, pwChosen: p.pwChosen ?? null, theme: p.theme ?? null })); } catch {}
          // المؤسسة أو المالك المربوط تغيّر عن اللي حمّلنا عليه ⇒ البيانات المحمّلة غلط، نعيد التحميل
          const dataScopeChanged = (p.orgId || 'main') !== (used?.orgId || 'main') || (p.ownerId ?? null) !== (used?.ownerId ?? null);
          if (dataScopeChanged && typeof window !== 'undefined') { window.location.reload(); return; }
          setCurrentUser(prev => prev.id !== uid ? prev : ({ ...prev, name: p.name || prev.name, email: p.email ?? prev.email, phone: p.phone ?? prev.phone, role: p.role ?? prev.role, ownerId: p.ownerId ?? undefined, loginCode: p.loginCode ?? undefined, pwChosen: p.pwChosen ?? undefined }));
          return;
        }
      } catch {}
      if (n < 40) setTimeout(tick, Math.min(15000, 2000 * n));
    };
    setTimeout(tick, 2000);
  };

  const [theme, setThemeState]            = useState<ThemeMode>(() => {
    try {
      const t = typeof localStorage !== 'undefined' ? localStorage.getItem('dtg-theme') : null;
      if (t === 'light' || t === 'dark' || t === 'system') return t;
    } catch {}
    return 'light';
  });
  const systemScheme = useColorScheme();
  const resolvedScheme: 'light' | 'dark' = theme === 'system' ? (systemScheme ?? 'light') : theme;
  const [notificationPrefs, setNotificationPrefs] = useState<NotificationPrefs>({
    contracts: true, payments: true, documents: true, maintenance: true,
  });
  const [currentUser, setCurrentUser] = useState<{
    id: string; name: string; email: string; phone: string; role: string; ownerId?: string; orgId?: string; loginCode?: string; pwChosen?: boolean; photo?: string;
  }>({
    id: '', name: 'مدير النظام', email: '', phone: '', role: 'مدير عام',
  });

  // ─── تحميل البيانات من Firestore عند تسجيل الدخول ─────────────────────────
  useEffect(() => {
    console.log('[FIREBASE_INIT] AppProvider mounted — registering auth listener');

    const unsub = onAuthChange(async (firebaseUser) => {
      // Cancel any in-flight secondary timer from a previous auth event
      if (secondaryTimerRef.current) {
        clearTimeout(secondaryTimerRef.current);
        secondaryTimerRef.current = null;
      }

      // Bump generation — any async flow from a prior auth event will bail when it checks gen
      const gen = ++loadGenRef.current;

      console.log('[AUTH_STATE_CHANGED]', firebaseUser ? `uid=${firebaseUser.uid}` : 'signed-out');

      if (!firebaseUser) {
        lockSecureCache();
        hydrated.current = false;
        deviceHydratedRef.current = null;
        setHydratedUid(null);
        try { localStorage.removeItem('dtg-last-uid'); } catch {}
        loadingRef.current = false;
        setActiveOrgId(null);
        setIsAuthenticated(false);
        setUserId(null);
        setDataLoading(false);
        setOwners([]); setProperties([]); setTenants([]); setUnits([]);
        setContracts([]); setPayments([]); setMaintenance([]); setBookings([]);
        setAuditLogs([]); setCalendarEvents([]); setAttachments([]);
        return;
      }

      // Prevent concurrent loads for the same user (e.g. rapid token refreshes)
      if (loadingRef.current) {
        console.log('[AUTH_STATE_CHANGED] load already in progress — skipping duplicate');
        return;
      }
      loadingRef.current = true;

      setUserId(firebaseUser.uid);
      setIsAuthenticated(true);

      // ── فتح فوري: الملف والبيانات المحفوظة على الجهاز (غالباً انعرضت من أول فتحة قبل ما يرد Firebase) ──
      try { localStorage.setItem('dtg-last-uid', firebaseUser.uid); } catch {}
      const hydratedEarly = await hydrateFromDevice(firebaseUser.uid);
      if (gen !== loadGenRef.current) return;

      // تحميل بيانات الملف الشخصي من Firestore
      // المؤسسة الافتراضية = uid (للحسابات الجديدة)، وتُستبدل بقيمة البروفايل إن وُجدت
      let resolvedOrgId = firebaseUser.uid;
      // مالك تابع لشركة (role=owner + ownerId) → نحصر استعلاماته على سجلاته فقط
      let scopeOwnerId: string | null = null;
      try {
        // أول دخول بعد إنشاء الحساب: قراءة الملف أحياناً تفشل لأن الدخول ما اكتمل للحين ⇒ نعيد المحاولة
        let profile: any = null;
        // لو عندنا ملف ناجح محفوظ على الجهاز، محاولة وحدة تكفي (والباقي في الخلفية) — ما نعطّل التحميل
        let hasCached = false;
        try { hasCached = !!JSON.parse(localStorage.getItem(`dtg-profile-${firebaseUser.uid}`) || 'null')?.role; } catch {}
        const maxAttempts = hasCached ? 1 : 4;
        for (let attempt = 0; attempt < maxAttempts; attempt++) {
          try { profile = await getUserProfile(firebaseUser.uid); } catch (e) { if (attempt === maxAttempts - 1 && !hasCached) throw e; }
          if (profile || gen !== loadGenRef.current || attempt === maxAttempts - 1) break;
          await new Promise(r => setTimeout(r, 600 * (attempt + 1)));
        }
        if (gen !== loadGenRef.current) return; // stale — newer auth event took over
        // القراءة أحياناً تفشل أو ترجع فاضية أول ما يفتح التطبيق (الآيفون، نت ضعيف) — كان يطلع
        // "viewer" مرة و"admin" مرة. الحين: آخر ملف ناجح محفوظ على الجهاز يُستخدم مؤقتاً، ونعيد
        // المحاولة في الخلفية. (الصلاحية الفعلية تفرضها قواعد Firestore، فهذا عرض فقط.)
        const cacheKey = `dtg-profile-${firebaseUser.uid}`;
        if (profile?.role) {
          // تشخيص: لو الصلاحية من السيرفر غير المحفوظة على الجهاز، نسجّلها في سجل الأخطاء
          try {
            const prevCached = JSON.parse(localStorage.getItem(cacheKey) || 'null');
            if (prevCached?.role && prevCached.role !== profile.role) {
              reportError(new Error(`تغيّرت الصلاحية من ${prevCached.role} إلى ${profile.role} (من السيرفر، حساب …${firebaseUser.uid.slice(-4)})`), 'الصلاحيات');
            }
          } catch {}
          try { localStorage.setItem(cacheKey, JSON.stringify({ name: profile.name, email: profile.email, phone: profile.phone, role: profile.role, ownerId: profile.ownerId ?? null, orgId: profile.orgId ?? null, loginCode: profile.loginCode ?? null, pwChosen: profile.pwChosen ?? null, theme: profile.theme ?? null, photo: profile.photo ?? null })); } catch {}
        } else {
          let cached: any = null;
          try { cached = JSON.parse(localStorage.getItem(cacheKey) || 'null'); } catch {}
          if (cached?.role) profile = cached;
          retryProfileLater(firebaseUser.uid, cacheKey, cached);
        }
        // المستخدمون الجدد دائماً لديهم orgId صريح (=uid). غيابه يعني حساباً قديماً
        // أُنشئ قبل تعدد المؤسسات → ينتمي للمؤسسة الأصلية 'main' (لا uid، وإلا استعلم مؤسسة فارغة).
        resolvedOrgId = (profile?.orgId as string) || 'main';
        scopeOwnerId = ((profile?.role === 'owner' || profile?.role === 'مالك') && profile?.ownerId)
          ? (profile.ownerId as string) : null;
        setCurrentUser(prev => ({
          ...prev,
          id:      firebaseUser.uid,
          name:    profile?.name    || firebaseUser.displayName || (firebaseUser.email ?? '').split('@')[0] || 'مستخدم',
          email:   profile?.email   ?? firebaseUser.email ?? '',
          phone:   profile?.phone   ?? '',
          // بدون ملف = أقل صلاحية (قبل كان يفترض "مدير عام" فتطلع واجهة مدير والنظام يرفض كل شي)
          role:    profile?.role    ?? 'viewer',
          loginCode: profile?.loginCode ?? undefined,
          pwChosen:  profile?.pwChosen ?? undefined,
          photo:     profile?.photo ?? undefined,
          ownerId: profile?.ownerId ?? undefined,
          orgId:   resolvedOrgId,
        }));
        if (profile?.theme) {
          setThemeState(profile.theme as ThemeMode);
          try { localStorage.setItem('dtg-theme', profile.theme); } catch {}
          try { Appearance.setColorScheme(profile.theme === 'system' ? null : profile.theme); } catch {}
        } else {
          // ما اختار شي: الفاتح (حتى لو الجهاز عليه اختيار مستخدم ثاني)
          setThemeState('light');
          try { localStorage.removeItem('dtg-theme'); } catch {}
        }
        if (profile?.notificationPrefs) {
          setNotificationPrefs(prev => ({ ...prev, ...profile.notificationPrefs }));
        }
      } catch {
        if (gen !== loadGenRef.current) return;
        const cacheKey = `dtg-profile-${firebaseUser.uid}`;
        let cached: any = null;
        try { cached = JSON.parse(localStorage.getItem(cacheKey) || 'null'); } catch {}
        if (cached?.orgId) resolvedOrgId = cached.orgId;
        else if (cached) resolvedOrgId = 'main';
        if (cached && (cached.role === 'owner' || cached.role === 'مالك') && cached.ownerId) scopeOwnerId = cached.ownerId;
        setCurrentUser(prev => ({
          ...prev,
          id:    firebaseUser.uid,
          name:  cached?.name || firebaseUser.displayName || (firebaseUser.email ?? '').split('@')[0] || 'مستخدم',
          email: cached?.email ?? firebaseUser.email ?? '',
          role:  cached?.role ?? 'viewer',
          ownerId: cached?.ownerId ?? undefined,
          orgId: resolvedOrgId,
        }));
        retryProfileLater(firebaseUser.uid, cacheKey, cached);
        reportError(new Error('تعذّر تحميل ملف المستخدم'), 'تحميل الملف الشخصي');
      }
      // ضبط المؤسسة النشطة قبل أي تحميل بيانات — حاسم: كل الاستعلامات تعتمد عليها
      setActiveOrgId(resolvedOrgId);

      // ── دوال جلب تراعي عزل المالك ───────────────────────────────────────────
      // المالك التابع: استعلامات محصورة بـ where('ownerId','==',scopeOwnerId) على المجموعات الحساسة.
      // المدير/المالك المستقل: جلب كامل لمؤسسته.
      const OWNER_SCOPED = new Set(['properties', 'units', 'contracts', 'payments', 'maintenance', 'bookings']);
      const fetchCol = (col: string) =>
        (scopeOwnerId && OWNER_SCOPED.has(col))
          ? getWhere(resolvedOrgId, col, [where('ownerId', '==', scopeOwnerId)])
          : getAll(resolvedOrgId, col);
      // المالك التابع: المستأجرين والمرفقات والصور مختومة بمالكها، فنجيب اللي له بس
      // (القواعد ترفض أي استعلام غير محصور). المستأجر: اللي ضافه أو اللي عنده عقد في وحداته.
      const fetchStamped = async (col: 'tenants' | 'attachments' | 'photos' | 'calendarEvents') => {
        if (!scopeOwnerId) return getAll(resolvedOrgId, col);
        const q = col === 'tenants'
          ? [[where('ownerId', '==', scopeOwnerId)], [where('ownerIds', 'array-contains', scopeOwnerId)]]
          : col === 'attachments'
            ? [[where('ownerId', '==', scopeOwnerId)], [where('ownerContext', '==', scopeOwnerId)]]
            : [[where('ownerId', '==', scopeOwnerId)]];
        const res = await Promise.all(q.map(c => getWhere(resolvedOrgId, col, c).catch(() => [] as any[])));
        const m = new Map<string, any>();
        res.flat().forEach((r: any) => m.set(r.id, r));
        return [...m.values()];
      };
      const fetchOwners = async () => {
        if (!scopeOwnerId) return getAll(resolvedOrgId, 'owners');
        const own = await getOne(resolvedOrgId, 'owners', scopeOwnerId);
        return own ? [own] : [];
      };

      // ── Hydrate from cache immediately so the UI never shows empty ──────────
      const uid = firebaseUser.uid;
      // النسخة المحلية مشفّرة على الجهاز — نفكها للذاكرة قبل القراءة
      if (!hydratedEarly) await unlockCache(uid);
      if (gen !== loadGenRef.current) return;
      if (!hydratedEarly && cacheHasData(uid)) {
        const cached = loadCache(uid);
        if (cached.owners?.length)      setOwners(cached.owners as Owner[]);
        if (cached.properties?.length)  setProperties(cached.properties as Property[]);
        if (cached.units?.length)       setUnits(cached.units as Unit[]);
        if (cached.contracts?.length)   setContracts(cached.contracts as Contract[]);
        if (cached.tenants?.length)     setTenants(cached.tenants as Tenant[]);
        if (cached.payments?.length)    setPayments(cached.payments as Payment[]);
        if (cached.maintenance?.length) setMaintenance(cached.maintenance as Maintenance[]);
      if ((cached as any).attachments?.length) setAttachments((cached as any).attachments as Attachment[]);
        setHydratedUid(uid);
        console.log('[DATA_LOADED] cache hydrated');
      }

      // ── المرحلة 1: البيانات الأساسية ────────────────────────────────────────
      const loadCritical = async (attempt = 1): Promise<void> => {
        try {
          setDataLoading(true);
          const [
            ownersData, propertiesData, unitsData, contractsData, citiesRaw,
          ] = await Promise.all([
            fetchOwners(),
            fetchCol('properties'),
            fetchCol('units'),
            fetchCol('contracts'),
            getAll(resolvedOrgId, 'cities'),
          ]);

          // Bail if a newer auth event superseded this one
          if (gen !== loadGenRef.current) return;

          // ── معالجة المدن (بما في ذلك البذر التلقائي إن كانت فارغة) ──────────
          let citiesData = citiesRaw;
          if (!citiesData || citiesData.length === 0) {
            console.log('[CITIES] No cities found in critical load, seeding defaults...');
            const defaultCities: City[] = [
              { id: 'city_1', name: 'الرياض', displayName: 'الرياض', region: 'الرياض', createdAt: new Date().toISOString() },
              { id: 'city_2', name: 'جدة', displayName: 'جدة', region: 'مكة المكرمة', createdAt: new Date().toISOString() },
              { id: 'city_3', name: 'الدمام', displayName: 'الدمام', region: 'الشرقية', createdAt: new Date().toISOString() },
              { id: 'city_4', name: 'المدينة المنورة', displayName: 'المدينة المنورة', region: 'المدينة المنورة', createdAt: new Date().toISOString() },
            ];
            for (const city of defaultCities) { await setOne(getActiveOrgId(), 'cities', city.id, city); }
            citiesData = defaultCities;
          }
          const resolvedCities = citiesData as City[];
          setCities(resolvedCities);

          const firestoreHasData = ownersData.length > 0 || propertiesData.length > 0 ||
                                   unitsData.length > 0  || contractsData.length > 0;
          const cached = loadCache(uid);
          const useCache = !firestoreHasData && cacheHasData(uid);

          const resolvedOwners     = useCache ? (cached.owners     as Owner[]    ?? []) : ownersData     as Owner[];
          const resolvedProperties = useCache ? (cached.properties as Property[] ?? []) : propertiesData as Property[];

          setOwners(resolvedOwners);

          const today = new Date().toISOString().split('T')[0];
          const rawContracts = (useCache ? (cached.contracts as Contract[] ?? []) : contractsData as Contract[]);
          const rawUnits     = (useCache ? (cached.units     as Unit[]     ?? []) : unitsData     as Unit[]);

          // ترقية العقارات القديمة — تضيف unitStructure وتنشئ وحدات رئيسية إن لزم
          const { properties: migratedProps, units: migratedUnits } =
            migrateProperties(resolvedProperties, rawUnits);
          const currencyMigratedProps = migratePropertyCurrencies(migratedProps, migratedUnits, rawContracts);
          setProperties(currencyMigratedProps);
          const unitUpdatesMap: Record<string, Partial<Unit>> = {};

          const updatedContracts = rawContracts.map(c => {
            if (c.status === 'active' && c.endDate < today) {
              unitUpdatesMap[c.unitId] = { status: 'vacant', currentTenantId: undefined, currentContractId: undefined };
              updateOne(getActiveOrgId(), 'contracts', c.id, { status: 'expired' })
                .catch(e => console.error('[SYNC_FAILED] contract→expired', c.id, e));
              return { ...c, status: 'expired' as ContractStatus };
            }
            return c;
          });

          // خريطة عقد نشط لكل وحدة — لمزامنة حالة الوحدات بشكل كامل
          const activeContractByUnit = new Map(
            updatedContracts
              .filter(c => c.status === 'active')
              .map(c => [c.unitId, c])
          );

          const finalUnits = migratedUnits.map(u => {
            // أولوية: تحديث الوحدات التي انتهت عقودها (من updatedContracts أعلاه)
            if (unitUpdatesMap[u.id]) {
              console.log(`[UNIT_SYNC] ${u.id} → vacant (expired contract)`);
              return { ...u, ...unitUpdatesMap[u.id] };
            }
            const activeContract = activeContractByUnit.get(u.id);
            if (activeContract) {
              // الوحدة لها عقد نشط → يجب أن تكون مؤجرة
              if (u.status !== 'rented' || u.currentContractId !== activeContract.id) {
                const fix = { status: 'rented' as UnitStatus, currentContractId: activeContract.id, currentTenantId: activeContract.tenantId };
                console.log(`[UNIT_SYNC] ${u.id} → rented (active contract ${activeContract.id})`);
                updateOne(getActiveOrgId(), 'units', u.id, fix)
                  .catch(e => console.error('[SYNC_FAILED] unit→rented', u.id, e));
                return { ...u, ...fix };
              }
            } else if (u.status === 'rented') {
              // الوحدة مؤجرة لكن لا يوجد عقد نشط → شاغرة
              console.log(`[UNIT_SYNC] ${u.id} → vacant (no active contract)`);
              updateOne(getActiveOrgId(), 'units', u.id, { status: 'vacant', currentTenantId: null, currentContractId: null })
                .catch(e => console.error('[SYNC_FAILED] unit→vacant', u.id, e));
              return { ...u, status: 'vacant' as const, currentTenantId: undefined, currentContractId: undefined };
            }
            return u;
          });

          console.log('[UNIT_SYNC] summary', {
            total:  finalUnits.length,
            rented: finalUnits.filter(u => u.status === 'rented').length,
            vacant: finalUnits.filter(u => u.status === 'vacant').length,
          });

          const currencyMigratedUnits = migrateUnitCurrencies(finalUnits, currencyMigratedProps, updatedContracts);
          setContracts(updatedContracts);
          setUnits(currencyMigratedUnits);

          saveCache(uid, {
            owners:     resolvedOwners,
            properties: currencyMigratedProps,
            units:      currencyMigratedUnits,
            contracts:  updatedContracts,
            cities:     resolvedCities,
            attachments: [],
          });
          hydrated.current = true;
          console.log('[DATA_LOADED] critical Firestore data ready', {
            owners: resolvedOwners.length,
            properties: resolvedProperties.length,
            units: finalUnits.length,
            contracts: updatedContracts.length,
            cities: resolvedCities.length,
            fromCache: useCache,
          });
        } catch (e: any) {
          console.error('Firestore load error:', e);
          if (gen !== loadGenRef.current) return;
          if (attempt === 1 && e?.code === 'permission-denied') {
            try { await firebaseUser.getIdToken(true); } catch {}
            await new Promise(r => setTimeout(r, 1000));
            return loadCritical(2);
          }
          if (attempt > 1 || e?.code !== 'permission-denied') {
            const msg = e?.code === 'permission-denied'
              ? 'ليس لديك صلاحية قراءة البيانات. تواصل مع مدير النظام.'
              : e?.code === 'unavailable' || e?.message?.includes('network')
                ? 'تعذّر الاتصال بالخادم. تحقق من الإنترنت وأعد تحميل الصفحة.'
                : 'حدث خطأ أثناء تحميل البيانات. أعد تحميل الصفحة.';
            if (Platform.OS === 'web') window.alert(msg);
            else Alert.alert('خطأ في التحميل', msg);
          }
        } finally {
          if (gen === loadGenRef.current) {
            setDataLoading(false);
            loadingRef.current = false;
            console.log('[UI_READY] dataLoading cleared');
          }
        }
      };

      await loadCritical();

      // ── المرحلة 2: البيانات الثانوية — في الخلفية بعد عرض الواجهة ──────────
      // Store timer ref so it can be cancelled if auth fires again before it runs
      secondaryTimerRef.current = setTimeout(async () => {
        secondaryTimerRef.current = null;
        if (gen !== loadGenRef.current) return; // stale — skip
        try {
          // لحظة إصدار القراءة: أي تعديل محلي بعدها لا يمكن أن يكون في هذه اللقطة
          const fetchStartedAt = Date.now();
          const [tenantsData, paymentsData, maintenanceData, bookingsData, auditData, calendarData, attachmentsData, allPhotosData] = await Promise.all([
            fetchStamped('tenants'),
            fetchCol('payments'),
            fetchCol('maintenance'),
            fetchCol('bookings'),
            scopeOwnerId ? Promise.resolve([] as any[]) : getWhere(resolvedOrgId, 'auditLogs', [orderBy('timestamp', 'desc'), limit(AUDIT_INITIAL)]).catch(() => getAll(resolvedOrgId, 'auditLogs')),
            fetchStamped('calendarEvents'),
            fetchStamped('attachments'),
            fetchStamped('photos'),
          ]);
          if (gen !== loadGenRef.current) return;
          const resolvedTenants     = tenantsData     as Tenant[];
          const resolvedMaintenance = maintenanceData as Maintenance[];
          applySnapshot('tenants',     resolvedTenants,           setTenants,     fetchStartedAt);
          applySnapshot('maintenance', resolvedMaintenance,       setMaintenance, fetchStartedAt);
          applySnapshot('bookings',    bookingsData as Booking[], setBookings,    fetchStartedAt);
          const rawPayments = paymentsData as Payment[];
          const resolvedPayments = applyPaymentsSnapshot(rawPayments, fetchStartedAt);
          console.log('[DATA_LOADED] secondary Firestore data ready', {
            tenants: resolvedTenants.length,
            payments: rawPayments.length,
            maintenance: resolvedMaintenance.length,
          });

          // Load system settings (feature flags + role permissions)
          getOne(getActiveOrgId(), 'settings', 'system').then(doc => {
            if (doc && gen === loadGenRef.current) {
              setSystemSettings(prev => ({
                ...prev,
                ...(doc as any),
                modules:            { ...DEFAULT_SYSTEM_SETTINGS.modules, ...(doc.modules ?? {}) },
                permissions:        { ...DEFAULT_SYSTEM_SETTINGS.permissions, ...(doc.permissions ?? {}) },
                currency:           doc.currency ?? 'SAR',
                ownerDataIsolation: doc.ownerDataIsolation ?? true,
              }));
            }
          }).catch(e => console.error('[SYNC_FAILED] settings/system load', e));

      // ── تحميل المدن ────────────────────────────────────────────────────────
      let citiesData = await getAll(getActiveOrgId(), 'cities');
      if (gen !== loadGenRef.current) return;
      
      // إذا لم تكن هناك مدن، أنشئ المدن الافتراضية تلقائياً
      if (!citiesData || citiesData.length === 0) {
        console.log('[CITIES] No cities found, seeding default cities...');
        const defaultCities: City[] = [
          { id: 'city_1', name: 'الرياض', displayName: 'الرياض', region: 'الرياض', createdAt: new Date().toISOString() },
          { id: 'city_2', name: 'جدة', displayName: 'جدة', region: 'مكة المكرمة', createdAt: new Date().toISOString() },
          { id: 'city_3', name: 'الدمام', displayName: 'الدمام', region: 'الشرقية', createdAt: new Date().toISOString() },
          { id: 'city_4', name: 'المدينة المنورة', displayName: 'المدينة المنورة', region: 'المدينة المنورة', createdAt: new Date().toISOString() },
        ];
        
        // حفظ المدن الافتراضية في Firestore
        for (const city of defaultCities) {
          await setOne(getActiveOrgId(), 'cities', city.id, city);
        }
        citiesData = defaultCities;
        console.log('[CITIES] Seeded', defaultCities.length, 'default cities');
      }
      
      const resolvedCities = citiesData as City[];
      setCities(resolvedCities);
      console.log('[DATA_LOADED] cities ready', { count: resolvedCities.length });

      const resolvedAttachments = FileService.syncExpiryStatuses(attachmentsData as Attachment[]);
      setAuditLogs(prev => reconcileSnapshot('auditLogs', auditData as AuditLog[], prev, fetchStartedAt, localWritesRef.current)
            .sort((a, b) => b.timestamp.localeCompare(a.timestamp)));
          applySnapshot('calendarEvents', calendarData as CalendarEvent[], setCalendarEvents, fetchStartedAt);
          applySnapshot('attachments',    resolvedAttachments,             setAttachments,    fetchStartedAt);

          // Group individual photo docs by entityId
          const propPhotosMap: Record<string, PropertyPhoto[]> = {};
          const unitPhotosMap: Record<string, PropertyPhoto[]> = {};
          (allPhotosData as any[]).forEach(d => {
            if (!d.id || !d.entityId || !d.uri) return;
            const photo: PropertyPhoto = {
              id: d.id, uri: d.uri, isMain: d.isMain ?? false,
              uploadedAt: d.uploadedAt ?? '',
              ...(d.caption ? { caption: d.caption } : {}),
            };
            if (d.entityType === 'unit') {
              unitPhotosMap[d.entityId] = [...(unitPhotosMap[d.entityId] ?? []), photo];
            } else {
              propPhotosMap[d.entityId] = [...(propPhotosMap[d.entityId] ?? []), photo];
            }
          });
          setPropertyPhotos(propPhotosMap);
          setUnitPhotos(unitPhotosMap);

          // Save cache only AFTER all secondary state is fully populated
      saveCache(uid, {
        tenants:     resolvedTenants,
        payments:    resolvedPayments,
        maintenance: resolvedMaintenance,
        attachments: resolvedAttachments,
        cities:      resolvedCities,
      });
        } catch (e) {
          console.error('Secondary load error:', e);
        } finally {
          if (gen === loadGenRef.current) {
            setSecondaryLoading(false);
            console.log('[UI_READY] secondaryLoading cleared');
          }
        }
      }, 100);
    });

    return () => {
      console.log('[FIREBASE_INIT] AppProvider unmounting — unsubscribing auth listener');
      // Cancel any pending secondary load before unmount
      if (secondaryTimerRef.current) {
        clearTimeout(secondaryTimerRef.current);
        secondaryTimerRef.current = null;
      }
      loadGenRef.current++; // invalidate any in-flight async flows
      loadingRef.current = false;
      unsub();
    };
  }, []);

  // ─── Auto-mark overdue payments whenever the payments list changes ───────────
  // Runs after load and after any mutation (e.g. updateContract regenerating installments).
  // Uses a ref to avoid processing the same payment twice and prevent infinite loops.
  const markedOverdueRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!userId) return;
    try { getActiveOrgId(); } catch { return; } // المؤسسة لسه ما انضبطت (بيانات الجهاز قبل اكتمال الدخول)
    const today = new Date().toISOString().split('T')[0];
    const toMark = payments.filter(
      p => p.status === 'pending' && p.dueDate < today && !markedOverdueRef.current.has(p.id)
    );
    if (toMark.length === 0) return;
    toMark.forEach(p => markedOverdueRef.current.add(p.id));
    const ids = new Set(toMark.map(p => p.id));
    setPayments(prev => prev.map(p => ids.has(p.id) ? { ...p, status: 'overdue' as const } : p));
    // كتابة مشروطة: 'pending' → 'overdue' فقط. لا يمكنها المرور فوق دفعة صارت 'paid'.
    markOverdueInDb(toMark);
    console.log('[PAYMENTS] marked overdue:', toMark.map(p => p.id));
  }, [payments, userId, markOverdueInDb, dataLoading]);

  // مزامنة مرآة الدفعات — يقرأها التوفيق داخل التحميلات غير المتزامنة
  useEffect(() => { paymentsRef.current = payments; }, [payments]);

  // ─── Write-through cache: persist state to localStorage after every mutation ─
  // Guards against Firestore write failures (rules, network) causing data loss on re-login.
  // Runs only after initial hydration to avoid overwriting cache with empty state.
  useEffect(() => {
    if (!userId || !hydrated.current) return;
    saveCache(userId, { owners, properties, units, contracts, tenants, payments, maintenance, attachments });
  }, [userId, owners, properties, units, contracts, tenants, payments, maintenance, attachments]);

  // ─── عرض رسالة خطأ للمستخدم (مرة واحدة لكل نوع خطأ لتجنب التكرار) ──────
  const activeAlertRef = useRef(false);
  const showSaveError = useCallback((e: any, op: string) => {
    if (activeAlertRef.current) return;
    activeAlertRef.current = true;

    let title   = 'فشل حفظ البيانات';
    let message = 'تعذّر حفظ التغييرات. يُرجى المحاولة مجدداً.';

    if (e?.code === 'preview-readonly') {
      title   = 'وضع المعاينة';
      message = 'أنت تعاين بيانات مالك — العرض فقط. اخرج من المعاينة لتتمكن من التعديل.';
    } else if (e?.code === 'permission-denied' || e?.message?.includes('permission')) {
      title   = 'ليس لديك صلاحية';
      message = 'حسابك لا يملك صلاحية تنفيذ هذه العملية. تواصل مع مدير النظام.';
    } else if (e?.code === 'unavailable' || e?.message?.includes('network') || e?.message?.includes('offline')) {
      title   = 'لا يوجد اتصال';
      message = 'تعذّر الوصول إلى الخادم. تحقق من اتصالك بالإنترنت وأعد المحاولة.';
    } else if (e?.code === 'unauthenticated') {
      title   = 'انتهت جلستك';
      message = 'يُرجى تسجيل الخروج وإعادة الدخول.';
    }

    console.error(`[Firestore] ${op} failed:`, e);
    if (e?.code !== 'unavailable' && e?.code !== 'preview-readonly') reportError(e, `حفظ: ${op}`);

    if (Platform.OS === 'web') {
      window.alert(`${title}\n\n${message}`);
      activeAlertRef.current = false;
    } else {
      Alert.alert(title, message, [{ text: 'حسناً', onPress: () => { activeAlertRef.current = false; } }]);
    }
  }, []);

  // ─── Firestore sync helper (يكتب في مؤسسة المستخدم النشطة) ──────────
  // ─── صلاحيات المستخدم الحالي (مستمدة من إعدادات النظام الديناميكية) ────────
  const _perms  = resolvePermissions(currentUser.role, systemSettings);
  const isAdmin   = _perms.canManageUsers;
  const isOwner   = currentUser.role === 'owner' || currentUser.role === 'مالك';
  // كل ما يرجع المستخدم للتطبيق (من الخلفية): نعيد قراءة ملفه ونصحّح الصلاحية لو كانت غلط
  useEffect(() => {
    if (!userId || typeof document === 'undefined') return;
    const refresh = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const { getUserProfile } = await import('../lib/auth');
        const p: any = await getUserProfile(userId);
        if (!p?.role) return;
        try { localStorage.setItem(`dtg-profile-${userId}`, JSON.stringify({ name: p.name, email: p.email, phone: p.phone, role: p.role, ownerId: p.ownerId ?? null, orgId: p.orgId ?? null, loginCode: p.loginCode ?? null, pwChosen: p.pwChosen ?? null, theme: p.theme ?? null })); } catch {}
        setCurrentUser(prev => (prev.id !== userId || (prev.role === p.role && prev.name === (p.name || prev.name))) ? prev
          : ({ ...prev, role: p.role, name: p.name || prev.name, ownerId: p.ownerId ?? undefined }));
      } catch {}
    };
    refresh();
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('pageshow', refresh);
    return () => { document.removeEventListener('visibilitychange', refresh); window.removeEventListener('pageshow', refresh); };
  }, [userId]);

  useEffect(() => { const c = { uid: userId ?? undefined, name: currentUser.name, role: currentUser.role }; setErrorContext(c); setSanadContext(c); }, [userId, currentUser.name, currentUser.role]);
  // آخر دخول: يظهر للمدير في إدارة المستخدمين (مرة وحدة لكل فتح للتطبيق)
  useEffect(() => {
    if (!userId || previewing) return;
    // كيف دخل: من التطبيق المثبّت على الشاشة الرئيسية ولا من المتصفح، ومن أي جهاز (يظهر في صفحة المستخدمين)
    let via = 'browser', device = 'computer';
    try {
      const standalone = (typeof window !== 'undefined' && window.matchMedia?.('(display-mode: standalone)').matches) || (navigator as any).standalone === true;
      via = standalone ? 'app' : 'browser';
      const ua = navigator.userAgent || '';
      device = /iPhone|iPod/i.test(ua) ? 'iphone' : /iPad/i.test(ua) || ((navigator as any).maxTouchPoints > 1 && /Macintosh/.test(ua)) ? 'ipad' : /Android/i.test(ua) ? 'android' : 'computer';
    } catch {}
    fsSetDoc(fsDoc(fsDb, 'users', userId), { lastSeenAt: fsNow(), lastSeenVia: via, lastSeenDevice: device }, { merge: true }).catch(() => {});
  }, [userId]);

  // المعاينة متاحة لمن يملك إدارة المستخدمين فقط، وهي **قراءة فقط**:
  // الكتابة باسم المالك تُفسد سجل التدقيق في نظام مالي (من نفّذ فعلاً؟)،
  // والمدير يستطيع التعديل بصفته أصلاً — فوضع الكتابة خطر بلا قدرة جديدة.
  const { previewing, effectiveOwnerId, applyOwnerFilter } = derivePreview({
    isAdmin,
    previewOwnerId,
    isOwnerRole:        isOwner,
    ownerDataIsolation: systemSettings.ownerDataIsolation,
    currentUserOwnerId: currentUser.ownerId,
  });
  const canWrite  = canWriteDuringPreview(previewing, _perms.canAdd || _perms.canEdit);
  const canDelete = canWriteDuringPreview(previewing, _perms.canDelete);

  // ─── ختم المالك تلقائياً: المستأجرين (ownerIds) والمرفقات وأجزاءها والصور ─────
  // يشتغل عند المدير/الموظف بعد التحميل وبعد أي تغيير في العقود أو الوحدات، ويكتب الفروقات بس.
  // يغطي كل المسارات (عقد جديد، نقل مستأجر، تغيير المستفيد) والبيانات القديمة بنفس الوقت.
  const stampTimer = useRef<any>(null);
  useEffect(() => {
    if (!userId || isOwner || previewing || !canWriteRole(currentUser.role) || dataLoading || secondaryLoading) return;
    clearTimeout(stampTimer.current);
    stampTimer.current = setTimeout(async () => {
      const photos = [...Object.values(propertyPhotos).flat(), ...Object.values(unitPhotos).flat()] as any[];
      const plan = planStamps({ units, properties, contracts, payments, maintenance, tenants, attachments, photos } as any);
      const org = getActiveOrgId();
      if (!plan.tenants.length && !plan.attachments.length && !plan.photos.length) return;
      console.log('[STAMPS]', plan.tenants.length, plan.attachments.length, plan.photos.length);
      for (const t of plan.tenants) await updateOne(org, 'tenants', t.id, { ownerIds: t.ownerIds }).catch(e => reportError(e, 'ختم المستأجر'));
      for (const a of plan.attachments) {
        if (a.chunks) {
          await Promise.all(Array.from({ length: a.chunks }, (_, i) =>
            updateOne(org, 'fileChunks', `${a.id}_${i}`, { ownerId: a.ownerId }).catch(() => {})));
        }
        await updateOne(org, 'attachments', a.id, { ownerId: a.ownerId, ...(a.chunks ? { chunksOwnerId: a.ownerId } : {}) })
          .catch(e => reportError(e, 'ختم المرفق'));
      }
      for (const ph of plan.photos) {
        if (ph.chunks) {
          await Promise.all(Array.from({ length: ph.chunks }, (_, i) =>
            updateOne(org, 'fileChunks', `${ph.id}_${i}`, { ownerId: ph.ownerId }).catch(() => {})));
        }
        await updateOne(org, 'photos', ph.id, { ownerId: ph.ownerId, ...(ph.chunks ? { chunksOwnerId: ph.ownerId } : {}) }).catch(() => {});
      }
      const tMap = new Map(plan.tenants.map(t => [t.id, t.ownerIds]));
      const aMap = new Map(plan.attachments.map(a => [a.id, a]));
      if (tMap.size) setTenants(prev => prev.map(t => tMap.has(t.id) ? { ...t, ownerIds: tMap.get(t.id) } as any : t));
      if (aMap.size) setAttachments(prev => prev.map(x => aMap.has(x.id) ? { ...x, ownerId: aMap.get(x.id)!.ownerId, ...(x.chunks ? { chunksOwnerId: aMap.get(x.id)!.ownerId } : {}) } as any : x));
    }, 4000);
    return () => clearTimeout(stampTimer.current);
  }, [userId, isOwner, previewing, currentUser.role, dataLoading, secondaryLoading, units, properties, contracts, tenants.length, attachments.length]);


  // ─── تخفيف التحميل: الملفات القديمة كانت محفوظة داخل السجل نفسه ────────────
  // (المرفقات ~4.7MB والصور ~5MB تنحمّل كلها عند فتح التطبيق). ننقل المحتوى لأجزاء منفصلة
  // تنحمّل عند الفتح بس، ونخلي للصور نسخة مصغّرة. مرة وحدة، عند المدير/الموظف، بالتسلسل.
  const lightenRan = useRef(false);
  useEffect(() => {
    if (lightenRan.current || !userId || isOwner || previewing || !canWriteRole(currentUser.role) || dataLoading || secondaryLoading) return;
    const heavyAtt = attachments.filter(a => !a.chunks && typeof a.uri === 'string' && a.uri.startsWith('data:'));
    const allPhotos = [...Object.values(propertyPhotos).flat(), ...Object.values(unitPhotos).flat()] as any[];
    const heavyPh = allPhotos.filter(p => !p.fullChunks && typeof p.uri === 'string' && p.uri.startsWith('data:image') && p.uri.length > 80_000);
    if (!heavyAtt.length && !heavyPh.length) return;
    const t = setTimeout(async () => {
      if (lightenRan.current) return;
      lightenRan.current = true;
      const org = getActiveOrgId();
      for (const a of heavyAtt as any[]) {
        try {
          const chunks = await saveChunks(org, a.id, a.uri, a.ownerContext, a.ownerId);
          await updateOne(org, 'attachments', a.id, { uri: '', chunks, ...(a.ownerId ? { chunksOwnerId: a.ownerId } : {}) });
          setAttachments(prev => prev.map(x => x.id === a.id ? { ...x, uri: '', chunks, ...(a.ownerId ? { chunksOwnerId: a.ownerId } : {}) } as any : x));
        } catch (e) { reportError(e, 'تخفيف المرفقات'); }
      }
      const patchPhoto = (id: string, patch: any) => {
        const upd = (prev: Record<string, PropertyPhoto[]>) => {
          let hit = false;
          const next: Record<string, PropertyPhoto[]> = {};
          for (const [k, list] of Object.entries(prev)) next[k] = list.map(p => p.id === id ? (hit = true, { ...p, ...patch }) : p);
          return hit ? next : prev;
        };
        setPropertyPhotos(upd); setUnitPhotos(upd);
      };
      for (const p of heavyPh) {
        try {
          const thumb = await makeThumb(p.uri);
          if (thumb === p.uri) continue;
          const fullChunks = await saveChunks(org, p.id, p.uri, undefined, p.ownerId);
          await updateOne(org, 'photos', p.id, { uri: thumb, fullChunks });
          patchPhoto(p.id, { uri: thumb, fullChunks });
        } catch (e) { reportError(e, 'تخفيف الصور'); }
      }
      console.log('[LIGHTEN] done', heavyAtt.length, heavyPh.length);
    }, 6000);
    return () => clearTimeout(t);
  }, [userId, isOwner, previewing, currentUser.role, dataLoading, secondaryLoading, attachments.length, propertyPhotos, unitPhotos]);

  // كل مسارات الفشل هنا كانت صامتة: الحالة المحلية تتغيّر والمستخدم يظن أن الحفظ تم،
  // بينما لم تصل الكتابة إلى قاعدة البيانات (فتعود البيانات القديمة عند إعادة التحميل).
  // الآن كل إسقاط أو استثناء يظهر للمستخدم بدل أن يُبتلع.
  const fs = useCallback((col: string, id: string, data: any, op: 'set' | 'update' | 'delete') => {
    if (!userId) {
      showSaveError({ code: 'unauthenticated' }, `${op} ${col}/${id}`);
      return;
    }
    const _p = resolvePermissions(currentUser.role, systemSettings);
    const writeAllowed  = _p.canAdd || _p.canEdit;
    const deleteAllowed = _p.canDelete;
    if (previewing) {
      // حاجز خلفي: المعاينة قراءة فقط. لو تسرّب زر كتابة إلى الواجهة، تُمنع هنا.
      showSaveError({ code: 'preview-readonly' }, `${op} ${col}/${id}`);
      return;
    }
    if (op === 'delete' && !deleteAllowed) { showSaveError({ code: 'permission-denied' }, `delete ${col}/${id}`); return; }
    if ((op === 'set' || op === 'update') && !writeAllowed) { showSaveError({ code: 'permission-denied' }, `write ${col}/${id}`); return; }
    // نقطة الاختناق الوحيدة لكل تعديلات المستخدم ⇒ أنسب مكان لتسجيل الكتابة المحلية،
    // فلا يستطيع أي تحميل لاحق أن يُرجع هذا السجل بلقطة أقدم منه.
    noteLocalWrite(col, id);
    try {
      // getActiveOrgId يرمي استثناءً متزامناً إن لم تُضبط المؤسسة النشطة —
      // فكان يتجاوز .catch أدناه ويقتل المُعالِج بعد تحديث الواجهة مباشرةً.
      const org = getActiveOrgId();
      if (op === 'set')    setOne(org, col, id, data).catch(e => showSaveError(e, `set ${col}/${id}`));
      if (op === 'update') updateOne(org, col, id, data).catch(e => showSaveError(e, `update ${col}/${id}`));
      if (op === 'delete') deleteOne(org, col, id).catch(e => showSaveError(e, `delete ${col}/${id}`));
    } catch (e) {
      showSaveError(e, `${op} ${col}/${id}`);
    }
  }, [userId, currentUser.role, systemSettings, showSaveError, noteLocalWrite, previewing]);


  // ─── فلترة البيانات للمالك (مشروطة بإعداد ownerDataIsolation) ──────────────

  // الوحدات الخارجية المملوكة للمالك — تُحسب كعقارات مستقلة في لوحة التحكم
  // id مسبوق بـ "uasprop_" يميّزها عن العقارات الحقيقية
  const externalOwnedUnits = useMemo(() => {
    if (!applyOwnerFilter) return [] as (Unit & { parentPropertyName?: string })[];
    const oid = effectiveOwnerId;
    if (!oid) return [] as (Unit & { parentPropertyName?: string })[];
    return units
      .filter(u => {
        if (u.ownerId !== oid) return false;
        const prop = properties.find(p => p.id === u.propertyId);
        // عقار الأب ليس ضمن عقارات المالك (مملوك لغيره أو غير مُحمّل) → وحدة خارجية
        return !prop || prop.ownerId !== oid;
      })
      .map(u => ({
        ...u,
        parentPropertyName: properties.find(p => p.id === u.propertyId)?.name,
      }));
  }, [applyOwnerFilter, effectiveOwnerId, units, properties]);

  // ─── العقارات المؤرشفة: تختفي هي وكل ما يتبعها من القوائم والأرقام وسند ───
  const archivedPropIds = useMemo(() =>
    new Set(properties.filter(p => (p as any).archived).map(p => p.id)),
  [properties]);
  const archivedUnitIds = useMemo(() =>
    new Set(units.filter(u => archivedPropIds.has(u.propertyId)).map(u => u.id)),
  [units, archivedPropIds]);
  const archivedContractIds = useMemo(() =>
    new Set(contracts.filter(c => archivedUnitIds.has(c.unitId)).map(c => c.id)),
  [contracts, archivedUnitIds]);

  const ownerVisibleProperties = useMemo(() => {
    if (!applyOwnerFilter) return properties;
    const ownedProps = properties.filter(p => p.ownerId === effectiveOwnerId);
    // كل وحدة خارجية تظهر كعقار مستقل في القائمة والإحصائيات
    const synthProps = externalOwnedUnits.map(u => ({
      id: `uasprop_${u.id}`,
      name: `وحدة ${u.number}`,
      location: u.parentPropertyName ?? '',
      type: 'apartment' as PropertyType,
      totalUnits: 1,
      ownerId: effectiveOwnerId!,
      unitStructure: 'single' as const,
      createdAt: new Date().toISOString(),
      _unitId: u.id,
    } as Property & { _unitId: string }));
    return [...ownedProps, ...synthProps];
  }, [applyOwnerFilter, effectiveOwnerId, properties, externalOwnedUnits]);

  const visibleProperties = useMemo(() =>
    archivedPropIds.size === 0 ? ownerVisibleProperties
      : ownerVisibleProperties.filter(p => !archivedPropIds.has(p.id) && !archivedUnitIds.has((p as any)._unitId)),
  [ownerVisibleProperties, archivedPropIds, archivedUnitIds]);

  const visiblePropertyIds = useMemo(() =>
    new Set(visibleProperties.map(p => p.id)),
  [visibleProperties]);

  const visibleUnits = useMemo(() => {
    const base = archivedUnitIds.size ? units.filter(u => !archivedUnitIds.has(u.id)) : units;
    if (!applyOwnerFilter) return base;
    const oid = effectiveOwnerId;
    if (!oid) return [];
    return base.filter(u => {
      // وحدة مملوكة له مباشرة (في عقاره أو عقار آخر)
      if (u.ownerId === oid) return true;
      // وحدة في عقار مملوك له — تظهر حتى لو كانت لمالك آخر (للعرض فقط)
      const prop = properties.find(p => p.id === u.propertyId);
      return prop?.ownerId === oid;
    });
  }, [applyOwnerFilter, units, effectiveOwnerId, properties, archivedUnitIds]);

  // الوحدات التي يملكها ملياً (للعقود والمدفوعات فقط — تستثني وحدات الآخرين في عقاراته)
  const financialUnitIds = useMemo(() => {
    if (!applyOwnerFilter) return new Set(units.map(u => u.id));
    const oid = effectiveOwnerId;
    if (!oid) return new Set<string>();
    return new Set(
      units.filter(u => {
        if (u.ownerId === oid) return true;
        if (u.ownerId) return false; // وحدة لمالك آخر → لا عقود له عليها
        const prop = properties.find(p => p.id === u.propertyId);
        return prop?.ownerId === oid;
      }).map(u => u.id)
    );
  }, [applyOwnerFilter, units, effectiveOwnerId, properties]);

  const visibleUnitIds = useMemo(() =>
    new Set(visibleUnits.map(u => u.id)),
  [visibleUnits]);

  const visibleContracts = useMemo(() => {
    const base = archivedContractIds.size ? contracts.filter(c => !archivedContractIds.has(c.id)) : contracts;
    return applyOwnerFilter ? base.filter(c => financialUnitIds.has(c.unitId)) : base;
  }, [applyOwnerFilter, contracts, financialUnitIds, archivedContractIds]);

  const visibleContractIds = useMemo(() =>
    new Set(visibleContracts.map(c => c.id)),
  [visibleContracts]);

  const visiblePayments = useMemo(() =>
    applyOwnerFilter ? payments.filter(p => visibleContractIds.has(p.contractId))
      : archivedContractIds.size ? payments.filter(p => !archivedContractIds.has(p.contractId)) : payments,
  [applyOwnerFilter, payments, visibleContractIds, archivedContractIds]);

  const visibleMaintenance = useMemo(() =>
    applyOwnerFilter
      ? maintenance.filter(m =>
          visiblePropertyIds.has(m.propertyId) ||
          (m.unitId ? visibleUnitIds.has(m.unitId) : false)
        )
      : archivedPropIds.size ? maintenance.filter(m => !archivedPropIds.has(m.propertyId) && !(m.unitId && archivedUnitIds.has(m.unitId)))
      : maintenance,
  [applyOwnerFilter, maintenance, visiblePropertyIds, visibleUnitIds, archivedPropIds, archivedUnitIds]);

  // الحجوزات (بيوت المصيف): تتبع الوحدات المملوكة مالياً للمالك (مثل العقود/الدفعات)
  const visibleBookings = useMemo(() => {
    const base = archivedUnitIds.size ? bookings.filter(b => !archivedUnitIds.has(b.unitId)) : bookings;
    return applyOwnerFilter ? base.filter(b => financialUnitIds.has(b.unitId)) : base;
  }, [applyOwnerFilter, bookings, financialUnitIds, archivedUnitIds]);

  const visibleOwners = useMemo(() =>
    applyOwnerFilter ? owners.filter(o => o.id === effectiveOwnerId) : owners,
  [applyOwnerFilter, owners, effectiveOwnerId]);

  const loadAllAuditLogs = useCallback(async () => {
    const all = await getAll(getActiveOrgId(), 'auditLogs') as AuditLog[];
    setAuditLogs(all.sort((a, b) => (b.timestamp ?? '').localeCompare(a.timestamp ?? '')));
    return all.length;
  }, []);

  const visibleAuditLogs = useMemo(() =>
    applyOwnerFilter ? [] as AuditLog[] : auditLogs,
  [applyOwnerFilter, auditLogs]);

  const visibleTenants = useMemo(() => {
    if (!applyOwnerFilter) {
      if (!archivedContractIds.size) return tenants;
      // مستأجر كل عقوده في عقارات مؤرشفة → يختفي معها
      return tenants.filter(t => {
        const cs = contracts.filter(c => c.tenantId === t.id);
        return cs.length === 0 || cs.some(c => !archivedContractIds.has(c.id));
      });
    }
    const oid = effectiveOwnerId;
    return tenants.filter(t =>
      // مستأجر مرتبط بعقد للمالك
      visibleContracts.some(c => c.tenantId === t.id) ||
      // أو أضافه المالك مباشرة (بدون عقد بعد)
      (t as any).ownerId === oid
    );
  }, [applyOwnerFilter, tenants, visibleContracts, effectiveOwnerId, contracts, archivedContractIds]);

  const visibleAttachments = useMemo(() => {
    if (!applyOwnerFilter) return attachments;
    const visibleMaintenanceIds = new Set(visibleMaintenance.map(m => m.id));
    const visiblePaymentIds     = new Set(visiblePayments.map(p => p.id));
    return attachments.filter(a => {
      if (a.entityType === 'property')    return visiblePropertyIds.has(a.entityId);
      if (a.entityType === 'unit')        return visibleUnitIds.has(a.entityId);
      if (a.entityType === 'contract')    return visibleContractIds.has(a.entityId);
      if (a.entityType === 'payment')     return visiblePaymentIds.has(a.entityId);
      if (a.entityType === 'maintenance') return visibleMaintenanceIds.has(a.entityId);
      if (a.entityType === 'owner')       return a.entityId === effectiveOwnerId;
      return false;
    });
  }, [applyOwnerFilter, attachments, visiblePropertyIds, visibleUnitIds, visibleContractIds,
      visiblePayments, visibleMaintenance, effectiveOwnerId]);

  // ─── إحصائيات المدن ────────────────────────────────────────────────────────
  const cityStats = useMemo(() => {
    const normCity = (raw: string): string => {
      let s = raw.trim();
      s = s.replace(/ة$/g, 'ه');
      s = s.replace(/[أإآ]/g, 'ا');
      s = s.replace(/\s+/g, ' ');
      return s;
    };

    // خريطة: cityId → إحصائيات
    const statsMap = new Map<string, {
      cityId: string;
      cityName: string;
      region?: string;
      totalProperties: number;
      rentedProperties: number;
      totalUnits: number;
      rentedUnits: number;
      vacantUnits: number;
      monthlyRevenue: number;
    }>();

    // Initialize stats for all known cities
    cities.forEach(city => {
      statsMap.set(city.id, {
        cityId: city.id,
        cityName: city.displayName || city.name,
        region: city.region,
        totalProperties: 0,
        rentedProperties: 0,
        totalUnits: 0,
        rentedUnits: 0,
        vacantUnits: 0,
        monthlyRevenue: 0,
      });
    });

    // Track properties per city (for rentedProperties count)
    const propCityMap = new Map<string, string>(); // propertyId → cityId

    // Count units per city
    visibleUnits.forEach(u => {
      const prop = visibleProperties.find(p => p.id === u.propertyId);
      if (!prop) return;

      let cityId = prop.cityId;
      // Fallback: derive cityId from legacy city text
      if (!cityId && prop.city) {
        const normalized = normCity(prop.city);
        const matchingCity = cities.find(c => normCity(c.name) === normalized || normCity(c.displayName) === normalized);
        if (matchingCity) cityId = matchingCity.id;
      }
      if (!cityId) return;

      propCityMap.set(prop.id, cityId);
      const stats = statsMap.get(cityId);
      if (!stats) return;

      stats.totalUnits += 1;
      if (u.status === 'rented') stats.rentedUnits += 1;
      else if (u.status === 'vacant') stats.vacantUnits += 1;
    });

    // Count properties and revenue per city from active contracts
    const activeContracts = visibleContracts.filter(c => c.status === 'active');
    activeContracts.forEach(c => {
      const unit = visibleUnits.find(u => u.id === c.unitId);
      if (!unit) return;
      const prop = visibleProperties.find(p => p.id === unit.propertyId);
      if (!prop) return;

      let cityId = prop.cityId;
      if (!cityId && prop.city) {
        const normalized = normCity(prop.city);
        const matchingCity = cities.find(c => normCity(c.name) === normalized || normCity(c.displayName) === normalized);
        if (matchingCity) cityId = matchingCity.id;
      }
      if (!cityId) return;

      const stats = statsMap.get(cityId);
      if (!stats) return;

      stats.rentedProperties += 1;
      stats.monthlyRevenue += Math.round(c.annualValue / 12);
    });

    // Count total properties per city
    visibleProperties.forEach(prop => {
      let cityId = prop.cityId;
      if (!cityId && prop.city) {
        const normalized = normCity(prop.city);
        const matchingCity = cities.find(c => normCity(c.name) === normalized || normCity(c.displayName) === normalized);
        if (matchingCity) cityId = matchingCity.id;
      }
      if (!cityId) return;

      const stats = statsMap.get(cityId);
      if (!stats) return;
      stats.totalProperties += 1;
    });

    return Array.from(statsMap.values()).sort((a, b) => b.monthlyRevenue - a.monthlyRevenue);
  }, [cities, visibleProperties, visibleUnits, visibleContracts]);

  const kpis = useMemo(() => {
    const activeContracts = visibleContracts.filter(c => c.status === 'active');

    // ── نموذج التأجير: كل وحدة تُوجَّه إلى حاسبة إيراد واحدة فقط (منع الاحتساب المزدوج) ──
    const nightlyUnitIds = new Set(visibleUnits.filter(u => u.rentalModel === 'nightly').map(u => u.id));

    // حدود الشهر الحالي (YYYY-MM-DD؛ نهاية حصرية = أول الشهر التالي)
    const _now = new Date();
    const _y = _now.getFullYear(), _m = _now.getMonth();
    const _pad = (n: number) => String(n).padStart(2, '0');
    const monthStart = `${_y}-${_pad(_m + 1)}-01`;
    const monthEndExcl = _m === 11 ? `${_y + 1}-01-01` : `${_y}-${_pad(_m + 2)}-01`;
    const today = `${_y}-${_pad(_m + 1)}-${_pad(_now.getDate())}`;

    // بيوت المصيف المشغولة اليوم (حجز مؤكّد يغطّي اليوم؛ checkOut حصري)
    const occupiedNightlyUnitIds = new Set(
      visibleBookings
        .filter(b => b.status === 'confirmed' && b.checkIn <= today && today < b.checkOut)
        .map(b => b.unitId),
    );

    // Derive rented/vacant from active contracts + occupied holiday-home units (not stale unit.status)
    const rentedUnitIds = new Set<string>([...activeContracts.map(c => c.unitId), ...occupiedNightlyUnitIds]);
    const rentedUnits = visibleUnits.filter(u => rentedUnitIds.has(u.id)).length;
    const vacantUnits = visibleUnits.length - rentedUnits;

    // ── الإيراد الشهري: إيجار (تراكمي) + مصيف (إشغال) — منفصلان ومجموعان ──
    // إيراد الإيجار يستثني وحدات المصيف (كي لا تُحتسب وحدة مرّتين إن بقي لها عقد).
    const leaseMonthlyRevenue = activeContracts
      .filter(c => !nightlyUnitIds.has(c.unitId))
      .reduce((sum, c) => sum + Math.round(c.annualValue / 12), 0);
    const holidayMonthlyRevenue = BookingService.revenueForPeriod(visibleBookings, monthStart, monthEndExcl);
    const holidayOccupancyRate  = BookingService.occupancyRate(visibleBookings, nightlyUnitIds, monthStart, monthEndExcl);
    const monthlyRevenue = leaseMonthlyRevenue + holidayMonthlyRevenue;
    // نفس الأرقام مفصولة بالعملة — هي اللي تنعرض (الدرهم ما ينجمع على الريال)
    const unitCurrency = (unitId: string) => {
      const u = visibleUnits.find(x => x.id === unitId);
      return u?.currency ?? (visibleProperties.find(p => p.id === u?.propertyId) as any)?.currency ?? 'SAR';
    };
    const leaseContracts = activeContracts.filter(c => !nightlyUnitIds.has(c.unitId));
    const contractCurrency = (c: Contract) => c.currency ?? unitCurrency(c.unitId);
    const leaseRevenueByCurrency = sumByCurrency(leaseContracts, c => Math.round(c.annualValue / 12), contractCurrency);
    const leaseCountByCurrency   = sumByCurrency(leaseContracts, () => 1, contractCurrency);
    const holidayRevenueByCurrency = [...new Set(visibleBookings.map(b => unitCurrency(b.unitId)))]
      .map(currency => ({ currency, amount: BookingService.revenueForPeriod(visibleBookings.filter(b => unitCurrency(b.unitId) === currency), monthStart, monthEndExcl) }))
      .filter(t => t.amount > 0);
    const revenueByCurrency = sumByCurrency([...leaseRevenueByCurrency, ...holidayRevenueByCurrency], t => t.amount, t => t.currency);
    const openMaintenanceRequests = visibleMaintenance.filter(m => m.status === 'new' || m.status === 'in_progress').length;
    const overduePayments = visiblePayments.filter(p => p.status === 'overdue').length;
    const pendingPayments = visiblePayments.filter(p => p.status === 'pending').length;
    const paidTotal = visiblePayments.filter(p => p.status === 'paid').reduce((sum, p) => sum + p.amount, 0);
    const totalDue = visiblePayments.reduce((sum, p) => sum + p.amount, 0);
    const collectionRate = totalDue > 0 ? Math.round((paidTotal / totalDue) * 100) : 0;

    // ── Rented properties & units by city ────────────────────────────────
    // دالة لتوحيد أسماء المدن (مكة المكرمة = مكة المكرمه، الشارقة = الشارقہ)
    const normCity = (raw: string): string => {
      let s = raw.trim();
      // توحيد التاء المربوطة (ة) والهاء (ه) في نهاية الكلمة
      s = s.replace(/ة$/g, 'ه');
      // توحيد الألف بأشكالها (أ, إ, آ) إلى (ا)
      s = s.replace(/[أإآ]/g, 'ا');
      // إزالة الـ "ال" التعريفية للتوحيد (اختياري - قد يكون دقيقاً جداً)
      // s = s.replace(/^ال/g, '');
      // إزالة المسافات المتعددة
      s = s.replace(/\s+/g, ' ');
      return s;
    };

    const rentedPropIds = new Set<string>();
    const rentedUnitIdsByCity = new Map<string, number>();
    const rentedPropIdsByCity = new Map<string, Set<string>>();
    const totalUnitsByCity = new Map<string, number>();
    // تخزين الاسم الأصلي (الأكثر شيوعاً) لكل مدينة موحدة
    const originalCityNames = new Map<string, string>();

    // First pass: count ALL units per city (for totalUnitsByCity)
    visibleUnits.forEach(u => {
      const prop = visibleProperties.find(p => p.id === u.propertyId);
      if (!prop) return;
      const rawCity = (prop as any).city || prop.location || 'أخرى';
      const normalized = normCity(rawCity);
      totalUnitsByCity.set(normalized, (totalUnitsByCity.get(normalized) ?? 0) + 1);
      // احتفظ بأول اسم أصلي نصادفه
      if (!originalCityNames.has(normalized)) originalCityNames.set(normalized, rawCity);
    });

    // Second pass: count rented units per city from active contracts
    activeContracts.forEach(c => {
      const unit = visibleUnits.find(u => u.id === c.unitId);
      if (!unit) return;
      const prop = visibleProperties.find(p => p.id === unit.propertyId);
      if (!prop) return;
      const rawCity = (prop as any).city || prop.location || 'أخرى';
      const normalized = normCity(rawCity);

      // Track units
      rentedUnitIdsByCity.set(normalized, (rentedUnitIdsByCity.get(normalized) ?? 0) + 1);

      // Track unique properties
      if (!rentedPropIdsByCity.has(normalized)) {
        rentedPropIdsByCity.set(normalized, new Set());
      }
      rentedPropIdsByCity.get(normalized)!.add(prop.id);
      rentedPropIds.add(prop.id);
      // احتفظ بأول اسم أصلي نصادفه
      if (!originalCityNames.has(normalized)) originalCityNames.set(normalized, rawCity);
    });

    // استخدم الاسم الأصلي الأكثر شيوعاً للعرض بدلاً من الاسم المُطبع
    const getDisplayName = (normalized: string): string => {
      return originalCityNames.get(normalized) ?? normalized;
    };

    const rentedByCity: Record<string, number> = {};
    const rentedUnitsByCity: Record<string, number> = {};
    const totalUnitsByCityObj: Record<string, number> = {};
    const cityDisplayNames: Record<string, string> = {};
    rentedPropIdsByCity.forEach((propSet, city) => {
      rentedByCity[city] = propSet.size;
    });
    rentedUnitIdsByCity.forEach((count, city) => {
      rentedUnitsByCity[city] = count;
    });
    totalUnitsByCity.forEach((count, city) => {
      totalUnitsByCityObj[city] = count;
    });
    originalCityNames.forEach((orig, norm) => {
      cityDisplayNames[norm] = orig;
    });

    return {
      totalProperties: visibleProperties.length,
      rentedUnits,
      vacantUnits,
      monthlyRevenue,
      leaseMonthlyRevenue,
      holidayMonthlyRevenue,
      revenueByCurrency,
      leaseRevenueByCurrency,
      leaseCountByCurrency,
      holidayRevenueByCurrency,
      holidayOccupancyRate,
      holidayUnitsCount: nightlyUnitIds.size,
      openMaintenanceRequests,
      overduePayments,
      activeContracts: activeContracts.length,
      pendingPayments,
      collectionRate,
      rentedByCity,
      rentedUnitsByCity,
      totalUnitsByCity: totalUnitsByCityObj,
      cityDisplayNames,
    };
  }, [visibleUnits, visibleContracts, visiblePayments, visibleMaintenance, visibleProperties, visibleBookings]);

  // ─── City Management ────────────────────────────────────────────────────────
  const addCity = (city: City) => {
    setCities(prev => [...prev, city]);
    fs('cities', city.id, city, 'set');

    // ✅ Auto-link existing properties that match this city by location name
    const cityName = (city.name || '').toLowerCase().trim();
    const matchingProps = properties.filter(p => {
      if (p.cityId) return false; // already linked
      const loc = (p.location || (p as any).city || '').toLowerCase();
      // Check if location starts with or contains the city name
      return loc.startsWith(cityName) || loc.includes(cityName);
    });
    matchingProps.forEach(p => {
      setProperties(prev => prev.map(pr => pr.id === p.id ? { ...pr, cityId: city.id } : pr));
      fs('properties', p.id, { cityId: city.id }, 'update');
    });
    if (matchingProps.length > 0) {
      console.log(`[CITY] Auto-linked ${matchingProps.length} properties to "${city.displayName || city.name}"`);
    }

    addAuditEntry('add', 'مدينة', city.displayName || city.name, `تم إضافة مدينة جديدة: ${city.displayName || city.name}${matchingProps.length > 0 ? ` (ربط ${matchingProps.length} عقار)` : ''}`);
  };

  const updateCity = (id: string, data: Partial<City>) => {
    setCities(prev => prev.map(c => c.id === id ? { ...c, ...data } : c));
    fs('cities', id, data, 'update');
    const city = cities.find(c => c.id === id);
    addAuditEntry('edit', 'مدينة', city?.displayName || id, `تم تعديل بيانات المدينة`);
  };

  const deleteCity = (id: string) => {
    const city = cities.find(c => c.id === id);
    // إزالة cityId من العقارات المرتبطة
    const affectedProps = properties.filter(p => p.cityId === id);
    affectedProps.forEach(p => {
      fs('properties', p.id, { cityId: null }, 'update');
    });
    setProperties(prev => prev.map(p => p.cityId === id ? { ...p, cityId: undefined } : p));
    setCities(prev => prev.filter(c => c.id !== id));
    fs('cities', id, {}, 'delete');
    addAuditEntry('delete', 'مدينة', city?.displayName || id, `تم حذف المدينة وتحرير ${affectedProps.length} عقار`);
  };

  // تحديث جميع العقارات بإضافة cityId بناءً على الموقع
  const updateAllPropertiesWithCities = useCallback(async () => {
    const normCity = (raw: string): string => {
      let s = raw.trim();
      s = s.replace(/ة$/g, 'ه');
      s = s.replace(/[أإآ]/g, 'ا');
      s = s.replace(/\s+/g, ' ');
      return s;
    };

    // خريطة: اسم موحد → cityId
    const cityMap = new Map<string, string>();
    cities.forEach(city => {
      const normalized = normCity(city.name);
      cityMap.set(normalized, city.id);
      if (city.displayName) {
        const displayNormalized = normCity(city.displayName);
        cityMap.set(displayNormalized, city.id);
      }
    });

    let updated = 0;
    let skipped = 0;

    properties.forEach(prop => {
      // تخطي العقارات التي لها cityId بالفعل
      if (prop.cityId) {
        skipped++;
        return;
      }

      // استخراج اسم المدينة من location
      const location = prop.location || (prop as any).city || '';
      if (!location) return;

      const cityName = location.split(' - ')[0].trim();
      const normalizedCity = normCity(cityName);
      const cityId = cityMap.get(normalizedCity);

      if (cityId) {
        // تحديث العقار
        fs('properties', prop.id, { cityId }, 'update');
        setProperties(prev => prev.map(p => p.id === prop.id ? { ...p, cityId } : p));
        updated++;
      }
    });

    return { updated, skipped };
  }, [cities, properties, fs]);

  const addAuditEntry = (action: AuditLog['action'], entityType: string, entityName: string, details: string) => {
    const entry: AuditLog = {
      id: `al${Date.now()}`,
      action,
      entityType,
      entityName,
      userId: userId ?? 'unknown',
      userName: currentUser.name,
      timestamp: new Date().toISOString(),
      details,
    };
    setAuditLogs(prev => [entry, ...prev]);
    fs('auditLogs', entry.id, entry, 'set');
  };

  // ─── Owner ────────────────────────────────────────────────────────────────
  const addOwner = (owner: Owner) => {
    setOwners(prev => [...prev, owner]);
    fs('owners', owner.id, owner, 'set');
    addAuditEntry('add', 'مالك', owner.name, `تم إضافة مالك جديد: ${owner.name}`);
  };
  const updateOwner = (id: string, data: Partial<Owner>) => {
    setOwners(prev => prev.map(o => o.id === id ? { ...o, ...data } : o));
    fs('owners', id, data, 'update');
    const owner = owners.find(o => o.id === id);
    addAuditEntry('edit', 'مالك', owner?.name || id, `تم تعديل بيانات المالك`);
  };
  const deleteOwner = (id: string) => {
    const owner = owners.find(o => o.id === id);
    setOwners(prev => prev.filter(o => o.id !== id));
    fs('owners', id, {}, 'delete');
    addAuditEntry('delete', 'مالك', owner?.name || id, `تم حذف المالك`);
  };

  // ─── Migration: currency للعقارات التي عملتها SAR أو فارغة ─────────────────
  // تستنتج العملة من العقود المرتبطة — لو كل عقوده AED مثلاً → العقار AED
  const migratePropertyCurrencies = useCallback((
    loadedProperties: Property[],
    loadedUnits: Unit[],
    loadedContracts: Contract[],
  ): Property[] => {
    // خريطة: propertyId → مجموعة عملات عقوده
    const propCurrencyMap = new Map<string, Map<string, number>>();
    loadedContracts.forEach(c => {
      if (!c.currency || c.currency === 'SAR') return;
      const unit = loadedUnits.find(u => u.id === c.unitId);
      if (!unit) return;
      const pid = unit.propertyId;
      if (!propCurrencyMap.has(pid)) propCurrencyMap.set(pid, new Map());
      const freq = propCurrencyMap.get(pid)!;
      freq.set(c.currency, (freq.get(c.currency) ?? 0) + 1);
    });

    return loadedProperties.map(p => {
      // لو العقار بالفعل عنده currency محددة → لا نتدخل
      if (p.currency && p.currency !== 'SAR') return p;

      const freq = propCurrencyMap.get(p.id);

      // اختر العملة الأكثر تكراراً في عقوده
      let topCurrency = 'SAR', topCount = 0;
      if (freq && freq.size > 0) {
        freq.forEach((count, cur) => { if (count > topCount) { topCount = count; topCurrency = cur; } });
      }

      // إذا لم تكن currency محددة أصلاً → اكتبها في Firestore (SAR أو ما استُنتج)
      if (!p.currency || p.currency !== topCurrency) {
        updateOne(getActiveOrgId(), 'properties', p.id, { currency: topCurrency })
          .catch(e => console.error('[SYNC_FAILED] property currency', p.id, e));
        return { ...p, currency: topCurrency };
      }
      return p;
    });
  }, []);

  // ─── Migration: currency للوحدات القديمة بدون عملة ───────────────────────
  // تورث العملة من العقد النشط → العقار → SAR
  const migrateUnitCurrencies = useCallback((
    loadedUnits: Unit[],
    loadedProperties: Property[],
    loadedContracts: Contract[],
  ): Unit[] => {
    return loadedUnits.map(u => {
      if (u.currency) return u;
      // استنتج من العقد النشط
      const activeContract = loadedContracts.find(c => c.id === u.currentContractId);
      const inherited = activeContract?.currency
        ?? loadedProperties.find(p => p.id === u.propertyId)?.currency
        ?? 'SAR';
      if (inherited && inherited !== u.currency) {
        updateOne(getActiveOrgId(), 'units', u.id, { currency: inherited })
          .catch(e => console.error('[SYNC_FAILED] unit currency', u.id, e));
        return { ...u, currency: inherited };
      }
      return u;
    });
  }, []);

  // ─── Migration: unitStructure للعقارات القديمة ────────────────────────────
  // تعمل مرة واحدة عند تحميل البيانات — تضيف unitStructure للعقارات التي تفتقر إليه
  // وتنشئ وحدة رئيسية للعقارات الفردية التي ليس لها وحدات بعد
  const migrateProperties = useCallback((
    loadedProperties: Property[],
    loadedUnits: Unit[],
  ): { properties: Property[]; units: Unit[] } => {
    const existingUnitsByProperty = new Map<string, Unit[]>();
    loadedUnits.forEach(u => {
      const list = existingUnitsByProperty.get(u.propertyId) ?? [];
      list.push(u);
      existingUnitsByProperty.set(u.propertyId, list);
    });

    const newUnits: Unit[] = [];
    const migratedProperties = loadedProperties.map(p => {
      // ① إضافة unitStructure إذا لم يكن موجوداً
      const structure: UnitStructure = (p.unitStructure as UnitStructure) ?? defaultUnitStructure(p.type);
      const needsStructureUpdate = !p.unitStructure;

      if (needsStructureUpdate) {
        updateOne(getActiveOrgId(), 'properties', p.id, { unitStructure: structure })
          .catch(e => console.error('[SYNC_FAILED] property unitStructure', p.id, e));
      }

      // ② إنشاء وحدة رئيسية للعقارات الفردية بدون وحدات
      if (structure === 'single') {
        const existingUnits = existingUnitsByProperty.get(p.id) ?? [];
        // لا ننشئ وحدة إذا كانت موجودة بالفعل (حتى لو كانت مضافة يدوياً قبل هذا التحديث)
        if (existingUnits.length === 0) {
          const autoUnit: Unit = {
            id:          `u_${p.id}`,
            propertyId:  p.id,
            ...(p.ownerId ? { ownerId: p.ownerId } : {}),
            number:      'رئيسية',
            type:        'apartment_1',
            floor:       1,
            area:        p.area ?? 0,
            monthlyRent: 0,
            annualRent:  0,
            status:      'vacant' as UnitStatus,
            description: '',
            features:    [],
          };
          // تحقق إضافي: لا تنشئ إذا كان ID موجوداً بالفعل في Firestore
          const alreadyExists = loadedUnits.some(u => u.id === autoUnit.id);
          if (!alreadyExists) {
            setOne(getActiveOrgId(), 'units', autoUnit.id, autoUnit)
          .catch(e => console.error('[SYNC_FAILED] auto main unit', autoUnit.id, e));
            newUnits.push(autoUnit);
          }
        }
      }

      return { ...p, unitStructure: structure };
    });

    return { properties: migratedProperties, units: [...loadedUnits, ...newUnits] };
  }, []);

  // ─── Property ─────────────────────────────────────────────────────────────
  const addProperty = (property: Property) => {
    const structure = property.unitStructure ?? defaultUnitStructure(property.type);
    // لو المستخدم مالك ولم يُحدد ownerId → نربطه بحساب المالك تلقائياً
    const autoOwnerId = isOwner && currentUser.ownerId && !property.ownerId
      ? currentUser.ownerId : property.ownerId;
    // إذا كان هناك cityId، نتحقق من وجوده في قائمة المدن
    let finalCityId = property.cityId;
    if (finalCityId && !cities.find(c => c.id === finalCityId)) {
      finalCityId = undefined;
    }
    const finalProperty = { ...property, unitStructure: structure, ownerId: autoOwnerId, cityId: finalCityId };

    setProperties(prev => [...prev, finalProperty]);
    fs('properties', finalProperty.id, finalProperty, 'set');

    // للعقارات الفردية → ننشئ وحدة رئيسية واحدة تلقائياً مخفية عن المستخدم
    if (structure === 'single') {
      const autoUnit: Unit = {
        id:           `u_${finalProperty.id}`,
        propertyId:   finalProperty.id,
        ...(finalProperty.ownerId ? { ownerId: finalProperty.ownerId } : {}),
        number:       'رئيسية',
        type:         'apartment_1',
        floor:        1,
        area:         finalProperty.area ?? 0,
        monthlyRent:  0,
        annualRent:   0,
        status:       'vacant' as UnitStatus,
        description:  '',
        features:     [],
      };
      setUnits(prev => [...prev, autoUnit]);
      fs('units', autoUnit.id, autoUnit, 'set');
    }

    addAuditEntry('add', 'عقار', finalProperty.name, `تم إضافة عقار جديد: ${finalProperty.name}`);
  };
  const archivedProperties = useMemo(() =>
    ownerVisibleProperties.filter(p => archivedPropIds.has(p.id))
      .map(p => ({ ...p, unitsCount: units.filter(u => u.propertyId === p.id).length })),
  [ownerVisibleProperties, archivedPropIds, units]);

  const setPropertyArchived = (id: string, archived: boolean) => {
    const prop = properties.find(p => p.id === id);
    const patch: any = archived ? { archived: true, archivedAt: new Date().toISOString() } : { archived: false };
    noteLocalWrite('properties', id);
    setProperties(prev => prev.map(p => p.id === id ? { ...p, ...patch } : p));
    fs('properties', id, patch, 'update');
    addAuditEntry('edit', 'عقار', prop?.name || id, archived ? 'نقل العقار للأرشيف' : 'استرجاع العقار من الأرشيف');
  };

  const updateProperty = (id: string, data: Partial<Property>) => {
    // إذا كان هناك cityId في البيانات، نتحقق من وجوده
    let finalData = { ...data };
    if (finalData.cityId && !cities.find(c => c.id === finalData.cityId)) {
      finalData.cityId = undefined;
    }
    setProperties(prev => prev.map(p => p.id === id ? { ...p, ...finalData } : p));
    fs('properties', id, finalData, 'update');
    const prop = properties.find(p => p.id === id);
    addAuditEntry('edit', 'عقار', prop?.name || id, `تم تعديل بيانات العقار`);
  };
  const deleteProperty = (id: string) => {
    const prop = properties.find(p => p.id === id);

    // cascade: وحدات → عقود → دفعات معلقة → صيانة
    const propUnits     = units.filter(u => u.propertyId === id);
    const propUnitIds   = new Set(propUnits.map(u => u.id));
    const propContracts = contracts.filter(c => propUnitIds.has(c.unitId));
    const propContractIds = new Set(propContracts.map(c => c.id));

    // حذف الدفعات المعلقة (المدفوعة تبقى للسجل التاريخي)
    payments
      .filter(p => propContractIds.has(p.contractId) && p.status !== 'paid')
      .forEach(p => fs('payments', p.id, {}, 'delete'));

    // إلغاء العقود
    propContracts.forEach(c => fs('contracts', c.id, { status: 'cancelled' }, 'update'));

    // حذف الوحدات والصيانة
    propUnits.forEach(u => fs('units', u.id, {}, 'delete'));
    maintenance.filter(m => m.propertyId === id).forEach(m => fs('maintenance', m.id, {}, 'delete'));

    // تحديث الـ state
    setPayments(prev => prev.filter(p => !propContractIds.has(p.contractId) || p.status === 'paid'));
    setContracts(prev => prev.map(c => propContractIds.has(c.id) ? { ...c, status: 'cancelled' as ContractStatus } : c));
    setUnits(prev => prev.filter(u => u.propertyId !== id));
    setMaintenance(prev => prev.filter(m => m.propertyId !== id));
    setProperties(prev => prev.filter(p => p.id !== id));
    fs('properties', id, {}, 'delete');
    addAuditEntry('delete', 'عقار', prop?.name || id,
      `تم حذف العقار و${propUnits.length} وحدة و${propContracts.length} عقد مرتبط`);
  };

  // ─── Tenant ───────────────────────────────────────────────────────────────
  const addTenant = (tenant: Tenant) => {
    const finalTenant = isOwner && currentUser.ownerId && !(tenant as any).ownerId
      ? { ...tenant, ownerId: currentUser.ownerId }
      : tenant;
    setTenants(prev => [...prev, finalTenant]);
    fs('tenants', finalTenant.id, finalTenant, 'set');
    addAuditEntry('add', 'مستأجر', tenant.name, `تم إضافة مستأجر جديد: ${tenant.name}`);
  };
  const updateTenant = (id: string, data: Partial<Tenant>) => {
    setTenants(prev => prev.map(t => t.id === id ? { ...t, ...data } : t));
    fs('tenants', id, data, 'update');
    const tenant = tenants.find(t => t.id === id);
    addAuditEntry('edit', 'مستأجر', tenant?.name || id, `تم تعديل بيانات المستأجر`);
  };
  const deleteTenant = (id: string) => {
    const tenant = tenants.find(t => t.id === id);

    // cascade: حذف عقوده + دفعاته المعلقة + تحرير وحداته
    const tenantContracts = contracts.filter(c => c.tenantId === id);
    tenantContracts.forEach(c => {
      // حذف الدفعات المعلقة فقط (المدفوعة تبقى كسجل تاريخي)
      payments.filter(p => p.contractId === c.id && p.status !== 'paid')
              .forEach(p => fs('payments', p.id, {}, 'delete'));
      // تحرير الوحدة
      fs('units', c.unitId, { status: 'vacant', currentTenantId: null, currentContractId: null }, 'update');
      // إلغاء العقد (لا حذف — للحفاظ على سجل المدفوعات)
      fs('contracts', c.id, { status: 'cancelled' }, 'update');
    });

    setPayments(prev => prev.filter(p =>
      !tenantContracts.some(c => c.id === p.contractId && p.status !== 'paid')
    ));
    setContracts(prev => prev.map(c =>
      c.tenantId === id ? { ...c, status: 'cancelled' as ContractStatus } : c
    ));
    setUnits(prev => prev.map(u =>
      tenantContracts.some(c => c.unitId === u.id)
        ? { ...u, status: 'vacant' as UnitStatus, currentTenantId: undefined, currentContractId: undefined }
        : u
    ));

    setTenants(prev => prev.filter(t => t.id !== id));
    fs('tenants', id, {}, 'delete');
    addAuditEntry('delete', 'مستأجر', tenant?.name || id, `تم حذف المستأجر وإلغاء ${tenantContracts.length} عقد مرتبط`);
  };

  // ─── Unit ─────────────────────────────────────────────────────────────────
  const addUnit = (unit: Unit) => {
    // نختم ownerId الفعلي دائماً (= مالك الوحدة الصريح أو مالك العقار الأب) ليعمل
    // العزل والاستعلامات المحصورة على السيرفر. الوحدات بلا مالك (عقار للشركة) تبقى بلا ownerId.
    const parentProp = properties.find(p => p.id === unit.propertyId);
    const effectiveOwnerId = unit.ownerId ?? parentProp?.ownerId;
    const finalUnit = effectiveOwnerId ? { ...unit, ownerId: effectiveOwnerId } : unit;
    setUnits(prev => [...prev, finalUnit]);
    fs('units', finalUnit.id, finalUnit, 'set');
    addAuditEntry('add', 'وحدة', `وحدة ${finalUnit.number}`, `تم إضافة وحدة جديدة رقم ${finalUnit.number}`);
  };
  const updateUnit = (id: string, data: Partial<Unit>) => {
    setUnits(prev => prev.map(u => u.id === id ? { ...u, ...data } : u));
    fs('units', id, data, 'update');
    const unit = units.find(u => u.id === id);

    // عند تغيير مالك الوحدة: مرّر المالك الفعّال (مالك الوحدة الصريح أو مالك العقار الأب)
    // إلى عقود/دفعات/صيانة هذه الوحدة — عزل الإيجار يتبع المستفيد على مستوى الوحدة.
    if (data.ownerId !== undefined) {
      const parentProp = properties.find(p => p.id === unit?.propertyId);
      const effOwner = (data.ownerId || parentProp?.ownerId) as string | undefined;
      const unitContractIds = contracts.filter(c => c.unitId === id).map(c => c.id);
      contracts.filter(c => c.unitId === id).forEach(c => fs('contracts', c.id, { ownerId: effOwner }, 'update'));
      setContracts(prev => prev.map(c => c.unitId === id ? { ...c, ownerId: effOwner } as Contract : c));
      payments.filter(p => unitContractIds.includes(p.contractId)).forEach(p => fs('payments', p.id, { ownerId: effOwner }, 'update'));
      setPayments(prev => prev.map(p => unitContractIds.includes(p.contractId) ? { ...p, ownerId: effOwner } as Payment : p));
      maintenance.filter(m => m.unitId === id).forEach(m => fs('maintenance', m.id, { ownerId: effOwner }, 'update'));
      setMaintenance(prev => prev.map(m => m.unitId === id ? { ...m, ownerId: effOwner } as Maintenance : m));
    }

    addAuditEntry('edit', 'وحدة', `وحدة ${unit?.number || id}`, `تم تعديل بيانات الوحدة`);
  };
  const deleteUnit = (id: string) => {
    const unit = units.find(u => u.id === id);
    setUnits(prev => prev.filter(u => u.id !== id));
    fs('units', id, {}, 'delete');
    addAuditEntry('delete', 'وحدة', `وحدة ${unit?.number || id}`, `تم حذف الوحدة`);
  };

  // ─── Contract ─────────────────────────────────────────────────────────────
  const addContract = async (contract: Contract): Promise<{ ok: boolean; error?: string }> => {
    if (!userId) return { ok: false, error: 'يجب تسجيل الدخول أولاً.' };

    // مالك الوحدة (للعزل والاستعلامات المحصورة) — من الوحدة أو من عقارها الأب
    const cUnit = units.find(u => u.id === contract.unitId);
    const contractOwnerId = cUnit?.ownerId ?? properties.find(p => p.id === cUnit?.propertyId)?.ownerId;
    const finalContract = contractOwnerId ? { ...contract, ownerId: contractOwnerId } : contract;

    // ① حساب الوحدة والمستأجر المحدّثين
    const unitPatch: Partial<Unit> = {
      status: 'rented' as UnitStatus,
      currentTenantId: contract.tenantId,
      currentContractId: contract.id,
    };
    const tenant = tenants.find(t => t.id === contract.tenantId);
    const newContractIds = [...(tenant?.contractIds ?? []), contract.id];
    const tenantPatch = { contractIds: newContractIds };

    // ② حساب الأقساط
    const count = contract.installmentsCount;
    const baseAmount = Math.floor(contract.annualValue / count);
    const remainder = contract.annualValue - baseAmount * count;
    const startMs = new Date(contract.startDate).getTime();
    const endMs   = new Date(contract.endDate).getTime();
    const spanMs  = endMs - startMs;
    const installments: Payment[] = Array.from({ length: count }, (_, i) => {
      const dueMs = startMs + Math.round((i / count) * spanMs);
      const amount = i === count - 1 ? baseAmount + remainder : baseAmount;
      return {
        id: `pay_${contract.id}_${i + 1}`,
        receiptNumber: `RCP-PENDING-${i + 1}`,
        contractId: contract.id,
        ...(contractOwnerId ? { ownerId: contractOwnerId } : {}),
        amount,
        dueDate: new Date(dueMs).toISOString().split('T')[0],
        status: 'pending' as const,
        installmentNumber: i + 1,
        ...(contract.currency ? { currency: contract.currency } : {}),
      };
    });

    // ③ الكتابة أولاً — الحالة المحلية بعد تأكيد الحفظ (أدناه)

    // ④ كتابة Firestore كلها في transaction واحدة ذرية
    try {
      await runContractTransaction({
        orgId:       getActiveOrgId(),
        contract:    finalContract,
        unitId:      contract.unitId,
        unitPatch,
        tenantId:    contract.tenantId,
        tenantPatch,
        payments:    installments.map(p => ({ id: p.id, data: p })),
      });
    } catch (e: any) {
      const msg = typeof e?.message === 'string' && e.message.includes('أُجِّرت')
        ? 'الوحدة مرتبطة بعقد آخر. اختر وحدة شاغرة أو أنهِ العقد القائم أولاً.'
        : e?.code === 'permission-denied'
          ? 'ليس لديك صلاحية إضافة عقد.'
          : 'تعذّر حفظ العقد. لم يتغيّر شيء — تحقّق من الاتصال وحاول مجدداً.';
      console.error('[ADD_CONTRACT] transaction failed', e);
      return { ok: false, error: msg };
    }

    // ⑤ نجح الحفظ ⇒ الآن تُحدَّث الحالة المحلية والكاش
    noteLocalWrite('contracts', finalContract.id);
    noteLocalWrite('units', contract.unitId);
    noteLocalWrite('tenants', contract.tenantId);
    installments.forEach(p => noteLocalWrite('payments', p.id));
    setContracts(prev => [...prev.filter(c => c.id !== finalContract.id), finalContract]);
    setUnits(prev => prev.map(u => u.id === contract.unitId ? { ...u, ...unitPatch } : u));
    setTenants(prev => prev.map(t => t.id === contract.tenantId ? { ...t, contractIds: newContractIds } : t));
    setPayments(prev => {
      const ids = new Set(installments.map(p => p.id));
      return [...prev.filter(p => !ids.has(p.id)), ...installments];
    });

    addAuditEntry('add', 'عقد', contract.contractNumber,
      `تم إضافة عقد جديد ${contract.contractNumber} بـ${installments.length} قسطاً`);
    return { ok: true };

  };

  /**
   * تجديد العقد لفترة جديدة — **مسار مستقل عن updateContract عمداً**.
   *
   * التجديد كان يُنفَّذ بتغيير التواريخ عبر updateContract، فيُفعّل إعادة توليد
   * الأقساط التي تحذف كل دفعة غير مسدَّدة (status !== 'paid') — أي أن **متأخرات
   * الفترة السابقة كانت تُمحى نهائياً عند التجديد**، ودَين المستأجر يختفي بلا أثر.
   * ولو كانت الفترة السابقة مسدَّدة بالكامل كان يُولَّد قسط واحد بقيمة صفر بدل
   * جدول السنة الجديدة، لأن الصيغة تطرح المدفوع من قيمة العقد.
   *
   * هنا: سجل الفترة السابقة يبقى كما هو (مدفوعاً كان أو متأخراً)، ويُضاف جدول
   * كامل للفترة الجديدة بترقيم يكمل من حيث انتهى الترقيم السابق.
   */
  // قفل التنفيذ: يمنع ازدواج الطلب عند الضغط المزدوج قبل إعادة الرسم
  const renewInFlightRef = useRef<Set<string>>(new Set());

  /**
   * تجديد العقد لفترة جديدة — **معاملة ذرّية تقرأ من الخادم**.
   *
   * التجديد كان يُنفَّذ سابقاً بتغيير التواريخ عبر updateContract فيُعيد توليد
   * الأقساط ويحذف كل دفعة غير مسدَّدة — أي أن متأخرات الفترة السابقة كانت تُمحى.
   * وهنا يُحفظ السجل كاملاً ويُضاف جدول الفترة الجديدة فقط.
   *
   * الحمايات: قفل محلي ضد الضغط المزدوج، حارس TERM_CHANGED على الخادم ضد فترة
   * تغيّرت، حارس UNIT_CONFLICT ضد وحدة ارتبطت بعقد آخر، ومعرّفات أقساط ثابتة
   * مشتقّة من الفترة فإعادة المحاولة تكتب المستندات نفسها بدل مضاعفتها.
   */
  const renewContract = async (id: string): Promise<{ ok: boolean; error?: string; term?: { startDate: string; endDate: string } }> => {
    if (renewInFlightRef.current.has(id)) {
      return { ok: false, error: 'طلب التجديد قيد التنفيذ بالفعل.' };
    }
    const contract = contracts.find(c => c.id === id);
    if (!contract) return { ok: false, error: 'العقد غير موجود.' };

    const term = RenewalService.nextTerm(contract.startDate, contract.endDate);
    if (term.startDate === contract.startDate) {
      return { ok: false, error: 'تواريخ العقد غير صالحة. صحّحها من صفحة العقد قبل التجديد.' };
    }

    const existing   = payments.filter(p => p.contractId === id);
    const lastNumber = existing.reduce((max, p) => Math.max(max, p.installmentNumber ?? 0), 0);
    const schedule   = RenewalService.generateSchedule({
      startDate:         term.startDate,
      endDate:           term.endDate,
      annualValue:       contract.annualValue,
      installmentsCount: contract.installmentsCount,
      startingNumber:    lastNumber + 1,
    });
    if (schedule.length === 0) {
      return { ok: false, error: 'تعذّر بناء جدول الفترة الجديدة. تحقّق من قيمة العقد وعدد الأقساط.' };
    }

    const stamp = new Date().toISOString();
    const contractPatch: Partial<Contract> = {
      startDate:       term.startDate,
      endDate:         term.endDate,
      status:          'active',
      renewedAt:       stamp,
      previousEndDate: contract.endDate,
    };
    // معرّف ثابت مشتقّ من الفترة ورقم القسط ⇒ إعادة المحاولة لا تضاعف الجدول
    const newPayments: Payment[] = schedule.map(inst => ({
      id: `pay_${id}_t${term.startDate}_n${inst.installmentNumber}`,
      receiptNumber: `RCP-PENDING-${inst.installmentNumber}`,
      contractId: id,
      ...(contract.ownerId ? { ownerId: contract.ownerId } : {}),
      amount: inst.amount,
      dueDate: inst.dueDate,
      status: 'pending' as const,
      installmentNumber: inst.installmentNumber,
      ...(contract.currency ? { currency: contract.currency } : {}),
    }));
    const unitPatch = {
      status: 'rented' as UnitStatus,
      currentTenantId: contract.tenantId,
      currentContractId: id,
    };

    renewInFlightRef.current.add(id);
    try {
      await runRenewalTransaction({
        orgId: getActiveOrgId(),
        contractId: id,
        unitId: contract.unitId,
        expectEndDate: contract.endDate,
        contractPatch,
        unitPatch,
        payments: newPayments.map(p => ({ id: p.id, data: p })),
      });
    } catch (e: any) {
      const code = e instanceof TxError ? e.code : e?.code;
      const msg =
        code === 'UNIT_CONFLICT'    ? 'الوحدة مرتبطة الآن بعقد آخر. أنهِ ذلك العقد أو اختر وحدة أخرى قبل التجديد.'
      : code === 'TERM_CHANGED'     ? 'تغيّرت مدة هذا العقد من جهاز آخر. أعد فتح الصفحة ثم حاول مجدداً.'
      : code === 'CONTRACT_MISSING' ? 'العقد لم يعد موجوداً في قاعدة البيانات.'
      : code === 'permission-denied'? 'ليس لديك صلاحية تجديد هذا العقد.'
      : 'تعذّر حفظ التجديد. لم يتغيّر شيء — تحقّق من الاتصال وحاول مجدداً.';
      console.error('[CONTRACT_RENEW] transaction failed', e);
      return { ok: false, error: msg };
    } finally {
      renewInFlightRef.current.delete(id);
    }

    // نجحت المعاملة ⇒ الآن فقط تُحدَّث الحالة المحلية والكاش
    noteLocalWrite('contracts', id);
    noteLocalWrite('units', contract.unitId);
    newPayments.forEach(p => noteLocalWrite('payments', p.id));
    setContracts(prev => prev.map(c => c.id === id ? { ...c, ...contractPatch } : c));
    setPayments(prev => {
      const ids = new Set(newPayments.map(p => p.id));
      return [...prev.filter(p => !ids.has(p.id)), ...newPayments];   // لا تكرار عند الإعادة
    });
    setUnits(prev => prev.map(u => u.id === contract.unitId ? { ...u, ...unitPatch } : u));

    addAuditEntry('edit', 'عقد', contract.contractNumber,
      `تجديد العقد حتى ${term.endDate} — ${schedule.length} أقساط جديدة (سجل الفترة السابقة محفوظ)`);
    return { ok: true, term };
  };

  const transferInFlightRef = useRef<Set<string>>(new Set());

  /**
   * نقل مستأجر من وحدته إلى أخرى مع ترحيل رصيده — **معاملة ذرّية**.
   *
   * بلا هذه الدالة كان الإجراء يدوياً ومكسوراً: إنهاء العقد يحوّل أقساطه غير
   * المستحقة إلى "متأخر" فيظهر المستأجر مطالَباً بمال لا يدين به، ورصيده
   * (ما دفعه عن مدة لن يشغلها) يختفي من الدفاتر لأن النظام لا يعرفه.
   *
   * هنا: القيمة التعاقدية للعقد الجديد تبقى كما هي، والرصيد يُسجَّل عليه
   * كـopeningCredit فيُخصم من جدول الأقساط وحده — فتظل التقارير صادقة.
   */
  const transferTenant = async (input: {
    contractId: string;
    transferDate: string;
    newUnitId: string;
    newAnnualValue: number;
    newInstallmentsCount: number;
    newStartDate: string;
    newEndDate: string;
    creditOverride?: number | null;
    creditNote?: string;
  }): Promise<{ ok: boolean; error?: string; newContractId?: string; netDue?: number }> => {
    const { contractId } = input;
    if (transferInFlightRef.current.has(contractId)) {
      return { ok: false, error: 'طلب النقل قيد التنفيذ بالفعل.' };
    }
    const old = contracts.find(c => c.id === contractId);
    if (!old) return { ok: false, error: 'العقد غير موجود.' };

    const asTransfer: TransferContract = {
      id: old.id, contractNumber: old.contractNumber, tenantId: old.tenantId,
      unitId: old.unitId, startDate: old.startDate, endDate: old.endDate,
      annualValue: old.annualValue, installmentsCount: old.installmentsCount,
      currency: old.currency, ownerId: old.ownerId,
    };

    // الخطوة الأولى: التخطيط — يرفض قبل أي كتابة
    const plan = TransferService.planTransfer({ contract: asTransfer, payments, ...input });
    if (!plan.ok) return { ok: false, error: plan.reason };

    const newUnit  = units.find(u => u.id === input.newUnitId);
    const newOwner = newUnit?.ownerId ?? properties.find(p => p.id === newUnit?.propertyId)?.ownerId;
    // معرّف ثابت مشتقّ من العقد والتاريخ: الضغط المزدوج لا يُنشئ عقدين
    const newId    = `ct_tr_${contractId}_${input.newStartDate}`;
    const currency = old.currency ?? newUnit?.currency
      ?? properties.find(p => p.id === newUnit?.propertyId)?.currency;

    // الجدول يُبنى على المستحق الصافي، والقيمة التعاقدية تبقى كما هي على العقد
    const schedule = RenewalService.generateSchedule({
      startDate:         input.newStartDate,
      endDate:           input.newEndDate,
      annualValue:       plan.netDue,
      installmentsCount: input.newInstallmentsCount,
      startingNumber:    1,
    });

    const newContract: Contract = {
      id: newId,
      contractNumber: `CNT-${new Date().getFullYear()}-${String(Date.now()).slice(-6)}`,
      unitId: input.newUnitId,
      tenantId: old.tenantId,
      ...(newOwner ? { ownerId: newOwner } : {}),
      startDate: input.newStartDate,
      endDate: input.newEndDate,
      annualValue: plan.newAnnualValue,
      installmentsCount: input.newInstallmentsCount,
      status: 'active',
      ...(currency ? { currency } : {}),
      createdAt: new Date().toISOString(),
      openingCredit: plan.credit,
      transferredFromContractId: contractId,
      transferredAt: new Date().toISOString(),
      ...(input.creditNote?.trim() ? { transferCreditNote: input.creditNote.trim() } : {}),
    };

    const newPayments: Payment[] = schedule.map(inst => ({
      id: `pay_${newId}_n${inst.installmentNumber}`,
      receiptNumber: `RCP-PENDING-${inst.installmentNumber}`,
      contractId: newId,
      ...(newOwner ? { ownerId: newOwner } : {}),
      amount: inst.amount,
      dueDate: inst.dueDate,
      status: 'pending' as const,
      installmentNumber: inst.installmentNumber,
      ...(currency ? { currency } : {}),
    }));

    const stamp = new Date().toISOString();
    const oldPatch: Partial<Contract> = {
      status: 'terminated',
      cancelledAt: stamp,
      cancelledBy: currentUser.name,
      cancellationReason: `نقل المستأجر إلى وحدة أخرى — رصيد مُرحَّل ${plan.credit}`,
      transferredToContractId: newId,
      transferredAt: stamp,
    };
    const newUnitPatch = {
      status: 'rented' as UnitStatus,
      currentTenantId: old.tenantId,
      currentContractId: newId,
    };
    const tenant = tenants.find(t => t.id === old.tenantId);
    const tenantContractIds = Array.from(new Set([...(tenant?.contractIds ?? []), newId]));

    transferInFlightRef.current.add(contractId);
    try {
      await runTransferTransaction({
        orgId: getActiveOrgId(),
        oldContractId: contractId,
        oldUnitId: old.unitId,
        expectOldStatus: old.status,
        oldContractPatch: oldPatch,
        cancelPaymentIds: plan.cancelIds,
        newContractId: newId,
        newContract,
        newUnitId: input.newUnitId,
        newUnitPatch,
        newPayments: newPayments.map(p => ({ id: p.id, data: p })),
        tenantId: old.tenantId,
        tenantContractIds,
      });
    } catch (e: any) {
      const code = e instanceof TxError ? e.code : e?.code;
      const msg =
        code === 'UNIT_CONFLICT'        ? 'الوحدة الجديدة مرتبطة بعقد آخر. أنهِ ذلك العقد أو اختر وحدة أخرى.'
      : code === 'NEW_CONTRACT_EXISTS'  ? 'سُجِّل هذا النقل بالفعل. أعد تحميل الصفحة للاطلاع عليه.'
      : code === 'OLD_CONTRACT_CHANGED' ? 'تغيّرت حالة العقد الحالي من جهاز آخر. أعد فتح الصفحة ثم حاول.'
      : code === 'OLD_CONTRACT_MISSING' ? 'العقد الحالي لم يعد موجوداً.'
      : code === 'permission-denied'    ? 'ليس لديك صلاحية تنفيذ النقل.'
      : 'تعذّر حفظ النقل. لم يتغيّر شيء — تحقّق من الاتصال وحاول مجدداً.';
      console.error('[TRANSFER] transaction failed', e);
      return { ok: false, error: msg };
    } finally {
      transferInFlightRef.current.delete(contractId);
    }

    // نجحت المعاملة، فالآن فقط تُحدَّث الحالة المحلية
    [contractId, newId].forEach(id => noteLocalWrite('contracts', id));
    [old.unitId, input.newUnitId].forEach(id => noteLocalWrite('units', id));
    noteLocalWrite('tenants', old.tenantId);
    [...plan.cancelIds, ...newPayments.map(p => p.id)].forEach(id => noteLocalWrite('payments', id));

    const cancelled  = new Set(plan.cancelIds);
    const createdIds = new Set(newPayments.map(p => p.id));
    setContracts(prev => [
      ...prev.map(c => c.id === contractId ? { ...c, ...oldPatch } : c).filter(c => c.id !== newId),
      newContract,
    ]);
    setPayments(prev => [
      ...prev.filter(p => !cancelled.has(p.id) && !createdIds.has(p.id)),
      ...newPayments,
    ]);
    setUnits(prev => prev.map(u =>
      u.id === old.unitId      ? { ...u, status: 'vacant' as UnitStatus, currentTenantId: undefined, currentContractId: undefined }
    : u.id === input.newUnitId  ? { ...u, ...newUnitPatch }
    : u));
    setTenants(prev => prev.map(t => t.id === old.tenantId ? { ...t, contractIds: tenantContractIds } : t));

    addAuditEntry('edit', 'عقد', old.contractNumber || contractId,
      `نقل المستأجر إلى وحدة أخرى — رصيد مُرحَّل ${plan.credit}، مستحق صافٍ ${plan.netDue}`
      + `${input.creditNote?.trim() ? ` — ${input.creditNote.trim()}` : ''}`);
    return { ok: true, newContractId: newId, netDue: plan.netDue };
  };

  /** تسجيل إرسال تذكير تجديد — بعد فتح المراسلة فعلاً. */
  const markContractsReminded = (ids: string[]) => {
    if (ids.length === 0) return;
    const now = new Date().toISOString();
    const idSet = new Set(ids);
    setContracts(prev => prev.map(c => idSet.has(c.id) ? { ...c, renewalRemindedAt: now } : c));
    ids.forEach(cid => fs('contracts', cid, { renewalRemindedAt: now }, 'update'));
    addAuditEntry('edit', 'عقد', 'تذكير',
      `إرسال تذكير تجديد بخصوص ${ids.length === 1 ? 'عقد واحد' : `${ids.length} عقود`}`);
  };

  /**
   * تعديل عقد قائم. المسار المالي (قيمة/عدد أقساط/تواريخ) يمرّ بثلاث مراحل:
   *  ① تخطيط نقي يرفض الغامض والمستحيل **قبل أي كتابة**،
   *  ② معاملة ذرّية تحفظ العقد وتستبدل الأقساط المعلّقة معاً،
   *  ③ تحديث الحالة المحلية بعد تأكيد الحفظ لا قبله.
   * السجل التاريخي (مسدَّد/متأخر/ملغى) لا يُحذف ولا يُعاد تأريخه في أي حال.
   */
  const updateContract = async (id: string, data: Partial<Contract>): Promise<{ ok: boolean; error?: string }> => {
    const contract = contracts.find(c => c.id === id);
    if (!contract) return { ok: false, error: 'العقد غير موجود.' };

    const today = new Date().toISOString().split('T')[0];

    // الحقول المالية التي تستوجب إعادة جدولة
    const financialChanged =
      (data as any)._forceRegenerate === true ||
      (data.annualValue       !== undefined && Number(data.annualValue)       !== Number(contract.annualValue))       ||
      (data.installmentsCount !== undefined && Number(data.installmentsCount) !== Number(contract.installmentsCount)) ||
      (data.startDate         !== undefined && data.startDate                 !== contract.startDate)                 ||
      (data.endDate           !== undefined && data.endDate                   !== contract.endDate);

    // ── حالة العقد وفق التواريخ الجديدة ──────────────────────────────────
    const finalData: Partial<Contract> = { ...data };
    delete (finalData as any)._forceRegenerate;
    if (data.endDate) {
      if (data.endDate < today && contract.status === 'active')        finalData.status = 'expired';
      else if (data.endDate >= today && contract.status === 'expired') finalData.status = 'active';
    }

    // ── عقد بدخل متغيّر: لا جدول أقساط. عند التفعيل تنحذف الدفعات غير المحصّلة ──
    const variableNow = finalData.variableIncome ?? contract.variableIncome;
    if (variableNow) {
      const removeIds = !contract.variableIncome
        ? payments.filter(p => p.contractId === id && p.status !== 'paid').map(p => p.id)
        : [];
      noteLocalWrite('contracts', id);
      removeIds.forEach(pid => noteLocalWrite('payments', pid));
      setContracts(prev => prev.map(c => c.id === id ? { ...c, ...finalData } : c));
      fs('contracts', id, finalData, 'update');
      if (removeIds.length) {
        const rm = new Set(removeIds);
        setPayments(prev => prev.filter(p => !rm.has(p.id)));
        removeIds.forEach(pid => fs('payments', pid, {}, 'delete'));
      }
      syncUnitForContractStatus(contract, finalData.status ?? contract.status, id);
      addAuditEntry('edit', 'عقد', contract.contractNumber || id,
        removeIds.length ? `تحويل العقد لدخل شهري متغيّر وحذف ${removeIds.length} دفعة غير محصّلة` : 'تم تعديل العقد (دخل متغيّر)');
      return { ok: true };
    }

    // ── المسار المالي: خطّط ثم احفظ ذرّياً ────────────────────────────────
    if (financialChanged) {
      const plan = ContractScheduleService.planReschedule({
        contract: {
          id: contract.id,
          startDate:         contract.startDate,
          endDate:           contract.endDate,
          annualValue:       contract.annualValue,
          installmentsCount: contract.installmentsCount,
          ownerId:           contract.ownerId,
          currency:          contract.currency,
        },
        payments,
        patch: {
          startDate:         data.startDate,
          endDate:           data.endDate,
          annualValue:       data.annualValue       !== undefined ? Number(data.annualValue)       : undefined,
          installmentsCount: data.installmentsCount !== undefined ? Number(data.installmentsCount) : undefined,
          currency:          data.currency,
        },
        today,
      });

      if (!plan.ok) return { ok: false, error: plan.reason };   // لم تُكتب حرف

      const nextTerms = { ...contract, ...finalData };
      const newPayments: Payment[] = plan.create.map(inst => ({
        id: inst.id,
        receiptNumber: `RCP-PENDING-${inst.installmentNumber}`,
        contractId: id,
        ...(nextTerms.ownerId ? { ownerId: nextTerms.ownerId } : {}),
        amount: inst.amount,
        dueDate: inst.dueDate,
        status: 'pending' as const,
        installmentNumber: inst.installmentNumber,
        ...(nextTerms.currency ? { currency: nextTerms.currency } : {}),
      }));

      try {
        await runContractRescheduleTransaction({
          orgId: getActiveOrgId(),
          contractId: id,
          contractPatch: finalData,
          removePaymentIds: plan.removeIds,
          createPayments: newPayments.map(p => ({ id: p.id, data: p })),
          expectEndDate: contract.endDate,
        });
      } catch (e: any) {
        const code = e instanceof TxError ? e.code : e?.code;
        const msg =
          code === 'TERM_CHANGED'    ? 'تغيّرت مدة هذا العقد من جهاز آخر. أعد فتح الصفحة ثم حاول مجدداً.'
        : code === 'CONTRACT_MISSING'? 'العقد لم يعد موجوداً في قاعدة البيانات.'
        : code === 'permission-denied' ? 'ليس لديك صلاحية تعديل هذا العقد.'
        : 'تعذّر حفظ التعديل. لم يتغيّر شيء — تحقّق من الاتصال وحاول مجدداً.';
        console.error('[CONTRACT_UPDATE] transaction failed', e);
        return { ok: false, error: msg };
      }

      // نجح الحفظ ⇒ الآن فقط تُحدَّث الحالة المحلية
      const removed = new Set(plan.removeIds);
      noteLocalWrite('contracts', id);
      newPayments.forEach(p => noteLocalWrite('payments', p.id));
      plan.removeIds.forEach(pid => noteLocalWrite('payments', pid));
      setContracts(prev => prev.map(c => c.id === id ? { ...c, ...finalData } : c));
      setPayments(prev => [...prev.filter(p => !removed.has(p.id)), ...newPayments]);
      syncUnitForContractStatus(contract, finalData.status ?? contract.status, id);
      addAuditEntry('edit', 'عقد', contract.contractNumber || id,
        `تعديل العقد وإعادة جدولة المتبقي (${plan.create.length} قسطاً) — `
        + `محفوظ لهذه الفترة ${plan.preservedInTerm}، ولفترات سابقة ${plan.preservedPrior}`);
      return { ok: true };
    }

    // ── المسار غير المالي ────────────────────────────────────────────────
    setContracts(prev => prev.map(c => c.id === id ? { ...c, ...finalData } : c));
    fs('contracts', id, finalData, 'update');
    syncUnitForContractStatus(contract, finalData.status ?? contract.status, id);

    // تغيير العملة وحده ينعكس على الأقساط غير المسدَّدة
    if (data.currency !== undefined && data.currency !== contract.currency) {
      const ids = payments.filter(p => p.contractId === id && p.status !== 'paid').map(p => p.id);
      setPayments(prev => prev.map(p =>
        p.contractId === id && p.status !== 'paid' ? { ...p, currency: data.currency } : p));
      ids.forEach(pid => fs('payments', pid, { currency: data.currency }, 'update'));
    }

    addAuditEntry('edit', 'عقد', contract.contractNumber || id, 'تم تعديل العقد');
    return { ok: true };
  };

  /** مزامنة حالة الوحدة مع حالة العقد — مستخرجة لأن مسارَي التعديل يستعملانها. */
  const syncUnitForContractStatus = (contract: Contract, newStatus: ContractStatus, id: string) => {
    if (['terminated', 'expired', 'cancelled'].includes(newStatus) && contract.status === 'active') {
      const patch: Partial<Unit> = { status: 'vacant' as UnitStatus, currentTenantId: undefined, currentContractId: undefined };
      setUnits(prev => prev.map(u => u.id === contract.unitId ? { ...u, ...patch } : u));
      fs('units', contract.unitId, { status: 'vacant', currentTenantId: null, currentContractId: null }, 'update');
    } else if (newStatus === 'active' && contract.status === 'expired') {
      setUnits(prev => prev.map(u => u.id === contract.unitId
        ? { ...u, status: 'rented' as UnitStatus, currentTenantId: contract.tenantId, currentContractId: id }
        : u));
      fs('units', contract.unitId, { status: 'rented', currentTenantId: contract.tenantId, currentContractId: id }, 'update');
    }
  };

  const deleteContract = (id: string) => {
    const contract = contracts.find(c => c.id === id);
    setContracts(prev => prev.filter(c => c.id !== id));
    // حذف جميع الدفعات (مدفوعة وغير مدفوعة)
    payments.filter(p => p.contractId === id).forEach(p => fs('payments', p.id, {}, 'delete'));
    setPayments(prev => prev.filter(p => p.contractId !== id));
    fs('contracts', id, {}, 'delete');
    // تحرير الوحدة
    if (contract) _releaseUnit(contract);
    // إزالة العقد من Tenant.contractIds
    if (contract?.tenantId) {
      setTenants(prev => prev.map(t =>
        t.id === contract.tenantId
          ? { ...t, contractIds: (t.contractIds ?? []).filter(cid => cid !== id) }
          : t
      ));
      const tenant = tenants.find(t => t.id === contract.tenantId);
      if (tenant) {
        const newIds = (tenant.contractIds ?? []).filter(cid => cid !== id);
        fs('tenants', contract.tenantId, { contractIds: newIds }, 'update');
      }
    }
    addAuditEntry('delete', 'عقد', contract?.contractNumber || id, `تم حذف العقد`);
  };

  // مساعد مشترك: تحرير الوحدة بعد انتهاء/إلغاء العقد
  const _releaseUnit = (contract: Contract) => {
    // الوحدة نفسها انحذفت (عقد قديم مربوط بوحدة ما عاد لها وجود) ⇒ ما فيه شي نحدّثه
    if (!contract.unitId || !units.some(u => u.id === contract.unitId)) return;
    // لو فيه عقد ثاني ساري على نفس الوحدة (ساكن جديد)، الوحدة ما تصير شاغرة — تنربط بالعقد الساري
    const other = contracts.find(o => o.id !== contract.id && o.unitId === contract.unitId && o.status === 'active');
    if (other) {
      setUnits(prev => prev.map(u => u.id === contract.unitId ? { ...u, status: 'rented' as UnitStatus, currentTenantId: other.tenantId, currentContractId: other.id } : u));
      fs('units', contract.unitId, { status: 'rented', currentTenantId: other.tenantId, currentContractId: other.id }, 'update');
      return;
    }
    const unitUpdate: Partial<Unit> = {
      status: 'vacant' as UnitStatus,
      currentTenantId: undefined,
      currentContractId: undefined,
    };
    setUnits(prev => prev.map(u =>
      u.id === contract.unitId ? { ...u, ...unitUpdate } : u,
    ));
    fs('units', contract.unitId, { status: 'vacant', currentTenantId: null, currentContractId: null }, 'update');
  };

  const terminateContract = (id: string, reason: string) => {
    const ts       = new Date().toISOString();
    const date     = ts.split('T')[0];
    const contract = contracts.find(c => c.id === id);
    const tenant   = contract ? tenants.find(t => t.id === contract.tenantId) : null;
    const update = { status: 'terminated' as ContractStatus, cancelledAt: ts, cancelledBy: 'admin', cancellationReason: reason };
    setContracts(prev => prev.map(c => c.id === id ? { ...c, ...update } : c));
    fs('contracts', id, update, 'update');
    if (contract) _releaseUnit(contract);
    // إلغاء الأقساط غير المدفوعة (إصلاح: كانت تبقى معلقة بعد إنهاء العقد)
    setPayments(prev => prev.map(p => {
      if (p.contractId === id && (p.status === 'pending' || p.status === 'overdue')) {
        const cancelled = { ...p, status: 'overdue' as const }; // نبقيها overdue كسجل تاريخي
        fs('payments', p.id, { status: 'overdue' }, 'update');
        return cancelled;
      }
      return p;
    }));
    addAuditEntry('delete', 'عقد', contract?.contractNumber || id,
      `إنهاء عقد: ${contract?.contractNumber || id} — السبب: ${reason}`);
    return {
      tenantName:      tenant?.name  ?? '—',
      tenantPhone:     tenant?.phone ?? '',
      tenantEmail:     tenant?.email ?? '',
      terminationDate: date,
    };
  };

  const closeEndedContract = (id: string) => {
    const contract = contracts.find(c => c.id === id);
    if (!contract) return;
    const update = { status: 'expired' as ContractStatus, closedAt: new Date().toISOString() };
    setContracts(prev => prev.map(c => c.id === id ? { ...c, ...update } : c));
    fs('contracts', id, update, 'update');
    _releaseUnit(contract);
    addAuditEntry('edit', 'عقد', contract.contractNumber || id,
      `إغلاق عقد منتهي بدون تجديد (انتهى ${contract.endDate})${contracts.some(o => o.id !== id && o.unitId === contract.unitId && o.status === 'active') ? ' — الوحدة فيها ساكن جديد' : ' — الوحدة صارت شاغرة'}`);
  };

  const cancelContract = (id: string, reason: string) => {
    const contract = contracts.find(c => c.id === id);
    const update = { status: 'cancelled' as ContractStatus };
    setContracts(prev => prev.map(c => c.id === id ? { ...c, ...update } : c));
    fs('contracts', id, update, 'update');
    if (contract) _releaseUnit(contract);
    // حذف الأقساط غير المدفوعة عند الإلغاء — لأن العقد ملغي ولا يوجد دين
    setPayments(prev => {
      const toDelete = prev.filter(p => p.contractId === id && (p.status === 'pending' || p.status === 'overdue'));
      toDelete.forEach(p => fs('payments', p.id, {}, 'delete'));
      return prev.filter(p => !(p.contractId === id && (p.status === 'pending' || p.status === 'overdue')));
    });
    addAuditEntry('edit', 'عقد', contract?.contractNumber || id, `تم إلغاء العقد — السبب: ${reason}`);
  };

  // ─── Payment ──────────────────────────────────────────────────────────────
  const addPayment = (payment: Payment) => {
    noteLocalWrite('payments', payment.id);
    setPayments(prev => [...prev, payment]);
    fs('payments', payment.id, payment, 'set');
    addAuditEntry('add', 'دفعة', payment.receiptNumber, `تم تسجيل دفعة جديدة ${payment.receiptNumber}`);
  };
  const updatePayment = (id: string, data: Partial<Payment>) => {
    noteLocalWrite('payments', id);
    setPayments(prev => prev.map(p => p.id === id ? { ...p, ...data } : p));
    fs('payments', id, withFieldDeletes(data), 'update');
  };
  /**
   * تأكيد استلام دفعة — **idempotent**: الضغط مرتين لا يولّد إيصالاً ثانياً
   * ولا يغيّر تاريخ السداد المسجَّل. حالة الدفعة في قاعدة البيانات هي مرجع الحقيقة.
   */
  const confirmPayment = (id: string) => {
    const existing = payments.find(p => p.id === id);
    if (!existing) { console.warn(`[PAYMENTS] confirm: الدفعة ${id} غير موجودة`); return; }
    if (existing.status === 'paid') {
      console.log(`[PAYMENTS] confirm: الدفعة ${id} مؤكَّدة مسبقاً — تجاهُل`);
      return;
    }
    const today = new Date().toISOString().split('T')[0];
    // RCP-PENDING-n رقم نائب يُولَّد مع جدول الأقساط، لا إيصال صادر.
    // إبقاؤه كما هو كان يُثبّته رقماً نهائياً على دفعة مسدَّدة.
    const issued = existing.receiptNumber?.trim();
    const receipt = issued && !issued.startsWith('RCP-PENDING')
      ? issued
      : `${RECEIPT_PREFIX}-${today.replace(/-/g, '')}-${Math.floor(Math.random() * 9000) + 1000}`;
    const update = { status: 'paid' as const, paidDate: today, receiptNumber: receipt };
    noteLocalWrite('payments', id);
    setPayments(prev => prev.map(p => p.id === id ? { ...p, ...update } : p));
    fs('payments', id, update, 'update');
    addAuditEntry('edit', 'دفعة', receipt, `تأكيد استلام الدفعة — المستخدم: ${currentUser.name}`);
  };
  /**
   * تسجيل إرسال تذكير — يُستدعى بعد فتح واتساب فعلاً لا قبله.
   * لا يغيّر حالة الدفعة إطلاقاً: التذكير ليس سداداً.
   */
  /**
   * ادخل وضع المعاينة بعين مالك. للمدير فقط، وقراءة فقط.
   * يُسجَّل في سجل التدقيق لأن الاطلاع على بيانات مالك بعينه إجراء يستحق أثراً.
   */
  const startOwnerPreview = (ownerId: string) => {
    if (!isAdmin) { console.warn('[PREVIEW] غير مصرَّح'); return; }
    if (!ownerId) return;
    const owner = owners.find(o => o.id === ownerId);
    setPreviewOwnerId(ownerId);
    addAuditEntry('edit', 'مالك', owner?.name || ownerId,
      `دخول وضع المعاينة بعين المالك — المستخدم: ${currentUser.name}`);
  };

  const stopOwnerPreview = () => setPreviewOwnerId(null);

  const markPaymentsReminded = (ids: string[]) => {
    if (ids.length === 0) return;
    const now = new Date().toISOString();
    const idSet = new Set(ids);
    setPayments(prev => prev.map(p => idSet.has(p.id)
      ? { ...p, remindedAt: now, remindersCount: (p.remindersCount ?? 0) + 1 }
      : p));
    ids.forEach(id => {
      const p = payments.find(x => x.id === id);
      fs('payments', id, { remindedAt: now, remindersCount: (p?.remindersCount ?? 0) + 1 }, 'update');
    });
    const names = ids.length === 1 ? 'دفعة واحدة' : `${ids.length} دفعات`;
    addAuditEntry('edit', 'دفعة', 'تذكير', `إرسال تذكير تحصيل بخصوص ${names}`);
  };

  const cancelPayment = (id: string) => {
    const update = { status: 'pending' as const, paidDate: undefined, receiptNumber: '' };
    noteLocalWrite('payments', id);
    // إعادة الدفعة إلى "معلقة" تعني أنها مرشّحة للوسم كمتأخرة من جديد
    markedOverdueRef.current.delete(id);
    setPayments(prev => prev.map(p => p.id === id ? { ...p, ...update } : p));
    fs('payments', id, { status: 'pending', paidDate: null, receiptNumber: '' }, 'update');
    addAuditEntry('edit', 'دفعة', id, `إلغاء تأكيد الدفعة — المستخدم: ${currentUser.name}`);
  };
  const deletePayment = (id: string) => {
    const p = payments.find(x => x.id === id);
    noteLocalWrite('payments', id);
    setPayments(prev => prev.filter(x => x.id !== id));
    fs('payments', id, {}, 'delete');
    addAuditEntry('delete', 'دفعة', p?.receiptNumber || id, `حذف الدفعة المعلقة`);
  };

  // ─── Maintenance ──────────────────────────────────────────────────────────
  const addMaintenance = (item: Maintenance) => {
    // ختم مالك العقار/الوحدة للعزل
    const mOwnerId = properties.find(p => p.id === item.propertyId)?.ownerId
      ?? units.find(u => u.id === item.unitId)?.ownerId;
    const finalItem = mOwnerId ? { ...item, ownerId: mOwnerId } : item;
    setMaintenance(prev => [...prev, finalItem]);
    fs('maintenance', finalItem.id, finalItem, 'set');
    addAuditEntry('add', 'طلب صيانة', finalItem.title, `تم فتح طلب صيانة جديد: ${finalItem.title}`);
  };
  const updateMaintenance = (id: string, data: Partial<Maintenance>) => {
    setMaintenance(prev => prev.map(m => m.id === id ? { ...m, ...data } : m));
    fs('maintenance', id, data, 'update');
    const item = maintenance.find(m => m.id === id);
    addAuditEntry('edit', 'طلب صيانة', item?.title || id, `تم تحديث طلب الصيانة`);
  };
  const deleteMaintenance = (id: string) => {
    const item = maintenance.find(m => m.id === id);
    setMaintenance(prev => prev.filter(m => m.id !== id));
    fs('maintenance', id, {}, 'delete');
    addAuditEntry('delete', 'طلب صيانة', item?.title || id, `تم حذف طلب الصيانة`);
  };

  // ─── Bookings (بيوت المصيف) ────────────────────────────────────────────────
  const addBooking = (booking: Booking) => {
    // ختم مالك الوحدة للعزل (unit.ownerId الصريح أو مالك العقار الأب)
    const unit = units.find(u => u.id === booking.unitId);
    const bOwnerId = booking.ownerId
      ?? unit?.ownerId
      ?? properties.find(p => p.id === booking.propertyId)?.ownerId;
    const finalBooking: Booking = bOwnerId ? { ...booking, ownerId: bOwnerId } : booking;
    setBookings(prev => [...prev, finalBooking]);
    fs('bookings', finalBooking.id, finalBooking, 'set');
    addAuditEntry('add', 'حجز', finalBooking.guestName, `حجز جديد للضيف ${finalBooking.guestName} (${finalBooking.nights} ليلة)`);
  };
  const updateBooking = (id: string, data: Partial<Booking>) => {
    setBookings(prev => prev.map(b => b.id === id ? { ...b, ...data } : b));
    // undefined هنا يعني "امسح الحقل" (هاتف الضيف، ملاحظات، cancelledAt عند إعادة التفعيل)
    fs('bookings', id, withFieldDeletes(data), 'update');
    const b = bookings.find(x => x.id === id);
    const detail = data.status === 'confirmed' && b?.status === 'cancelled'
      ? `تمت إعادة تفعيل الحجز (${b?.checkIn} ← ${b?.checkOut})`
      : 'تم تحديث الحجز';
    addAuditEntry('edit', 'حجز', b?.guestName || id, detail);
  };
  const cancelBooking = (id: string, reason?: string) => {
    const patch: Partial<Booking> = {
      status: 'cancelled',
      cancelledAt: new Date().toISOString(),
      ...(reason ? { cancellationReason: reason } : {}),
    };
    setBookings(prev => prev.map(b => b.id === id ? { ...b, ...patch } : b));
    fs('bookings', id, patch, 'update');
    const b = bookings.find(x => x.id === id);
    addAuditEntry('edit', 'حجز', b?.guestName || id, `تم إلغاء الحجز${reason ? `: ${reason}` : ''}`);
  };
  const deleteBooking = (id: string) => {
    const b = bookings.find(x => x.id === id);
    setBookings(prev => prev.filter(x => x.id !== id));
    fs('bookings', id, {}, 'delete');
    addAuditEntry('delete', 'حجز', b?.guestName || id, `تم حذف الحجز`);
  };

  // ─── Calendar ─────────────────────────────────────────────────────────────
  const addCalendarEvent = (event: Omit<CalendarEvent, 'id'>) => {
    const newEvent: CalendarEvent = { ...event, id: `ce_${Date.now()}`, ...(isOwner && currentUser.ownerId ? { ownerId: currentUser.ownerId } : {}) } as any;
    setCalendarEvents(prev => [...prev, newEvent]);
    fs('calendarEvents', newEvent.id, newEvent, 'set');
    addAuditEntry('add', 'حدث', newEvent.id, `تم إضافة حدث: ${newEvent.title}`);
  };

  const deleteCalendarEvent = (id: string) => {
    setCalendarEvents(prev => prev.filter(e => e.id !== id));
    fs('calendarEvents', id, {}, 'delete');
    addAuditEntry('delete', 'حدث', id, `تم حذف حدث التقويم`);
  };

  // ─── Photos — each photo stored as an independent Firestore document ──────────
  // Collection: orgs/main/photos/{photoId}
  // Document:   { id, entityType, entityId, uri (compressed data URI), isMain, uploadedAt }
  //
  // Why: storing all photos in one doc (propertyPhotos/{id}) hits Firestore's 1 MB
  // document limit with base64 images. Independent docs remove that constraint.

  const _writePhoto = useCallback((photo: PropertyPhoto & { entityType: string; entityId: string }) => {
    if (!userId) return;
    setOne(getActiveOrgId(), 'photos', photo.id, photo).catch(console.error);
  }, [userId]);

  const _deletePhotoDoc = useCallback((photoId: string, storagePath?: string, fullChunks?: number) => {
    if (!userId) return;
    if (storagePath) deleteFile(storagePath).catch(console.error);
    if (fullChunks) deleteChunks(getActiveOrgId(), photoId, fullChunks).catch(() => {});
    deleteOne(getActiveOrgId(), 'photos', photoId).catch(console.error);
  }, [userId]);

  // Update isMain flag in Firestore for each photo in a list
  const _syncMainFlags = useCallback((photos: (PropertyPhoto & { entityType: string; entityId: string })[]) => {
    if (!userId) return;
    photos.forEach(p => updateOne(getActiveOrgId(), 'photos', p.id, { isMain: p.isMain }).catch(console.error));
  }, [userId]);

  const _addPhoto = useCallback(async (
    entityType: 'property' | 'unit',
    entityId: string,
    rawUri: string,
    setPhotos: React.Dispatch<React.SetStateAction<Record<string, PropertyPhoto[]>>>,
  ): Promise<void> => {
    const photoId = `ph_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    // This converts the image to a permanent, compressed Base64 string (~50-150KB)
    // This string is saved directly in Firestore and NEVER expires.
    const full = await toPersistentUri(rawUri);

    const photoOwner = (isOwner && currentUser.ownerId) || ownerOfEntity({ units, properties, contracts, payments, maintenance } as any, entityType, entityId);
    // المصغّرة للبطاقات والقوائم، والكاملة على أجزاء تنحمّل لما تفتح الصورة
    const uri = await makeThumb(full);
    let fullChunks = 0;
    if (uri !== full) {
      fullChunks = await saveChunks(getActiveOrgId(), photoId, full, isOwner ? currentUser.ownerId : undefined, photoOwner || undefined).catch(() => 0);
    }
    const photo: PropertyPhoto & { entityType: string; entityId: string } = {
      id: photoId, uri: fullChunks ? uri : full, isMain: false,
      ...(fullChunks ? { fullChunks } : {}),
      uploadedAt: new Date().toISOString().split('T')[0],
      entityType, entityId,
      ...(photoOwner ? { ownerId: photoOwner } : {}),
    } as any;

    // Add to local state instantly (optimistic)
    let isFirstPhoto = false;
    setPhotos(prev => {
      const existing = prev[entityId] ?? [];
      isFirstPhoto = existing.length === 0;
      const entry = isFirstPhoto ? { ...photo, isMain: true } : photo;
      return { ...prev, [entityId]: [...existing, entry] };
    });

    // Persist to Firestore — each photo is its own document
    const docPhoto = isFirstPhoto ? { ...photo, isMain: true } : photo;
    _writePhoto(docPhoto);
  }, [userId, _writePhoto]);

  const addPropertyPhoto = useCallback((propertyId: string, uri: string): Promise<void> =>
    _addPhoto('property', propertyId, uri, setPropertyPhotos),
  [_addPhoto]);

  const removePropertyPhoto = useCallback((propertyId: string, photoId: string) => {
    setPropertyPhotos(prev => {
      const existing = prev[propertyId] ?? [];
      const photo = existing.find(p => p.id === photoId);
      const filtered = existing.filter(p => p.id !== photoId);
      const hadMain  = photo?.isMain;
      if (hadMain && filtered.length > 0) {
        filtered[0] = { ...filtered[0], isMain: true };
        updateOne(getActiveOrgId(), 'photos', filtered[0].id, { isMain: true }).catch(console.error);
      }
      _deletePhotoDoc(photoId, photo?.storagePath, (photo as any)?.fullChunks);
      return { ...prev, [propertyId]: filtered };
    });
  }, [_deletePhotoDoc]);

  const setPropertyMainPhoto = useCallback((propertyId: string, photoId: string) => {
    setPropertyPhotos(prev => {
      const updated = (prev[propertyId] ?? []).map(p => ({ ...p, isMain: p.id === photoId }));
      updated.forEach(p => updateOne(getActiveOrgId(), 'photos', p.id, { isMain: p.isMain }).catch(console.error));
      return { ...prev, [propertyId]: updated };
    });
  }, []);

  const addUnitPhoto = useCallback((unitId: string, uri: string): Promise<void> =>
    _addPhoto('unit', unitId, uri, setUnitPhotos),
  [_addPhoto]);

  const removeUnitPhoto = useCallback((unitId: string, photoId: string) => {
    setUnitPhotos(prev => {
      const existing = prev[unitId] ?? [];
      const photo = existing.find(p => p.id === photoId);
      const filtered = existing.filter(p => p.id !== photoId);
      const hadMain  = photo?.isMain;
      if (hadMain && filtered.length > 0) {
        filtered[0] = { ...filtered[0], isMain: true };
        updateOne(getActiveOrgId(), 'photos', filtered[0].id, { isMain: true }).catch(console.error);
      }
      _deletePhotoDoc(photoId, photo?.storagePath, (photo as any)?.fullChunks);
      return { ...prev, [unitId]: filtered };
    });
  }, [_deletePhotoDoc]);

  const setUnitMainPhoto = useCallback((unitId: string, photoId: string) => {
    setUnitPhotos(prev => {
      const updated = (prev[unitId] ?? []).map(p => ({ ...p, isMain: p.id === photoId }));
      updated.forEach(p => updateOne(getActiveOrgId(), 'photos', p.id, { isMain: p.isMain }).catch(console.error));
      return { ...prev, [unitId]: updated };
    });
  }, []);

  // ─── Attachments ─────────────────────────────────────────────────────────
  const addAttachment = useCallback(async (data: {
    entityType: string; entityId: string; name: string; uri: string;
    mimeType: string; size?: number; category: FileCategory;
    expiryDate?: string; notes?: string; uploadedBy?: string;
  }): Promise<Attachment> => {
    // المشروع على خطة Spark بلا Firebase Storage → نحفظ الملف داخل مستند Firestore.
    // حد المستند ~1MB كان يُفشل الكتابة بصمت فتختفي الملفات. الحل: نضغط الصور،
    // ونرفض الملف الكبير برسالة واضحة قبل الحفظ، وننتظر تأكيد الكتابة (لا سجل وهمي).
    const org   = getActiveOrgId();
    const isImg = (data.mimeType || '').startsWith('image/');

    // حد أعلى معقول (~15MB). الملفات الكبيرة تنحفظ على أجزاء، فما في حد 1MB
    if (data.size && data.size > 15 * 1024 * 1024) {
      throw new Error('الملف أكبر من 15 ميجا. صغّره أو قسّمه لملفين.');
    }

    // تحويل لبيانات دائمة base64. صور المستندات تنضغط بدقة عالية عشان يبقى النص مقروء
    let uri = await toPersistentUri(data.uri, DOCUMENT_IMAGE);
    if (uri.length > MAX_FILE_CHARS) {
      throw new Error('الملف أكبر من 15 ميجا. صغّره أو قسّمه لملفين.');
    }

    const ownerCtx = isOwner && currentUser.ownerId ? currentUser.ownerId : undefined;
    // ختم المالك: قواعد قاعدة البيانات تعطي كل مالك مرفقات وحداته بس
    const stampOwner = ownerCtx ?? ownerOfEntity({ units, properties, contracts, payments, maintenance } as any, data.entityType, data.entityId);
    const base = FileService.create({
      ...data,
      uri,
      uploadedBy: data.uploadedBy ?? currentUser.name,
      ...(ownerCtx ? { ownerContext: ownerCtx } : {}),
    });
    let att: Attachment = stampOwner ? ({ ...base, ownerId: stampOwner } as any) : base;
    // محتوى الملف دائماً على أجزاء منفصلة: قائمة المرفقات تبقى خفيفة، والملف ينحمّل لما تفتحه بس
    {
      const chunks = await saveChunks(org, base.id, uri, ownerCtx, stampOwner);
      att = { ...att, uri: '', chunks, ...(stampOwner ? { chunksOwnerId: stampOwner } : {}) } as any;
    }

    // حفظ مؤكَّد (await) قبل العرض — فشل الكتابة يُعرض، ولا يبقى سجل وهمي يختفي عند التحديث
    await setOne(org, 'attachments', att.id, att);

    setAttachments(prev => FileService.syncExpiryStatuses([...prev, att]));
    addAuditEntry('add', 'وثيقة', att.name,
      `رفع وثيقة "${att.name}" على ${data.entityType} — ${currentUser.name}`);
    return att;
  }, [userId, currentUser.name, currentUser.ownerId, isOwner, units, properties, contracts, payments, maintenance]);

  const updateAttachment = useCallback((id: string, data: { name?: string; category?: FileCategory; expiryDate?: string | null; notes?: string }) => {
    noteLocalWrite('attachments', id);
    setAttachments(prev => FileService.syncExpiryStatuses(prev.map(a => a.id === id ? { ...a, ...data, expiryDate: data.expiryDate === null ? undefined : (data.expiryDate ?? a.expiryDate) } as Attachment : a)));
    fs('attachments', id, { ...data, ...(data.expiryDate === null ? { expiryDate: '' } : {}) }, 'update');
    const a = attachments.find(x => x.id === id);
    addAuditEntry('edit', 'وثيقة', a?.name ?? id, `تعديل بيانات الوثيقة${data.expiryDate ? ` — تنتهي ${data.expiryDate}` : ''}`);
  }, [fs, attachments]);

  const deleteAttachment = useCallback((id: string) => {
    // ✅ FIX: Also delete the file from Firebase Storage
    const attachment = attachments.find(a => a.id === id);
    if ((attachment as any)?.storagePath) {
      deleteFile((attachment as any).storagePath).catch(err =>
        console.error('[deleteAttachment] Storage delete failed:', err)
      );
    }
    if (attachment?.chunks) deleteChunks(getActiveOrgId(), id, attachment.chunks).catch(() => {});
    setAttachments(prev => prev.filter(a => a.id !== id));
    fs('attachments', id, {}, 'delete');
  }, [fs, attachments]);

  // ─── Theme & Notifications ────────────────────────────────────────────────
  const setTheme = (t: ThemeMode) => {
    setThemeState(t);
    try { Appearance.setColorScheme(t === 'system' ? null : t); } catch {}
    try { localStorage.setItem('dtg-theme', t); } catch {}
    // حفظ في Firestore
    if (userId) {
      import('../lib/auth').then(({ updateUserProfile }) =>
        updateUserProfile(userId, { theme: t }).catch(console.error)
      );
    }
  };
  const setNotificationPref = (key: keyof NotificationPrefs, value: boolean) => {
    setNotificationPrefs(prev => {
      const updated = { ...prev, [key]: value };
      // حفظ في Firestore
      if (userId) {
        import('../lib/auth').then(({ updateUserProfile }) =>
          updateUserProfile(userId, { notificationPrefs: updated }).catch(console.error)
        );
      }
      return updated;
    });
  };

  // ─── System Reset ─────────────────────────────────────────────────────────
  const resetSystem = useCallback(async (): Promise<void> => {
    if (!userId) return;
    // حذف من Firestore (إصلاح: كان يحذف الحالة المحلية فقط والبيانات تعود عند إعادة التشغيل)
    const cols = ['owners','properties','tenants','units','contracts','payments','maintenance','calendarEvents','attachments','propertyPhotos'];
    await Promise.all(cols.map(col => deleteAll(getActiveOrgId(), col).catch(console.error)));
    // مسح الحالة المحلية والكاش
    clearCache(userId);
    setOwners([]); setProperties([]); setTenants([]); setUnits([]);
    setContracts([]); setPayments([]); setMaintenance([]); setCalendarEvents([]);
    setAttachments([]); setPropertyPhotos({});
    const ts = new Date().toISOString();
    const resetLog: AuditLog = {
      id: `al_reset_${Date.now()}`,
      action: 'delete' as AuditLog['action'],
      entityType: 'system',
      entityName: 'SYSTEM_RESET',
      userId: currentUser.email,
      userName: currentUser.name,
      timestamp: ts,
      details: `تصفير كامل للنظام — المستخدم: ${currentUser.name} — التوقيت: ${ts}`,
    };
    setAuditLogs([resetLog]);
    fs('auditLogs', resetLog.id, resetLog, 'set');
  }, [userId, currentUser.name, currentUser.email, fs]);

  // ─── Import Backup ────────────────────────────────────────────────────────
  const sanitizeImportRecord = (col: string, item: any): any => {
    if (!item) return item;
    const s = { ...item };
    if (col === 'contracts') {
      s.annualValue       = Number(s.annualValue)       || 0;
      s.installmentsCount = Number(s.installmentsCount) || 1;
    }
    if (col === 'payments') {
      s.amount            = Number(s.amount)            || 0;
      s.installmentNumber = Number(s.installmentNumber) || 1;
      if (s.status === 'cancelled') s.status = 'pending';
      if (!['paid','pending','overdue'].includes(s.status)) s.status = 'pending';
    }
    if (col === 'units') {
      s.floor    = Number(s.floor) || 0;
      if (!s.number)            s.number   = '—';
      if (!s.propertyId)        s.propertyId = '';
      if (!Array.isArray(s.features)) s.features = [];
    }
    if (col === 'properties') {
      if (!s.name)     s.name     = 'عقار';
      if (!s.location) s.location = s.name;
    }
    if (col === 'owners' || col === 'tenants') {
      if (!s.name)  s.name  = 'بدون اسم';
      if (!s.phone) s.phone = '—';
    }
    if (col === 'maintenance') {
      if (!s.priority) s.priority = 'medium';
      if (!s.title)    s.title    = 'طلب صيانة';
      if (!s.propertyId) s.propertyId = '';
    }
    return s;
  };

  const importBackup = useCallback(async (payload: import('../lib/backupValidator').BackupPayload): Promise<void> => {
    if (!userId) throw new Error('يجب تسجيل الدخول أولاً');
    const cols = ['owners','properties','tenants','units','contracts','payments','maintenance'] as const;
    const org = getActiveOrgId();

    // ── ① ما في القاعدة الآن: لازم لمعرفة ما يُقلَّم لاحقاً ─────────────────
    const existingIds: Record<string, string[]> = {};
    for (const col of cols) {
      const rows = await getAll(org, col);
      existingIds[col] = rows.map(r => String((r as { id?: unknown }).id ?? '')).filter(Boolean);
    }

    // ── ② الخطة: قرار «ما يُحذف» في دالة نقية مُختبَرة ─────────────────────
    const plan = planRestore({
      cols,
      incoming: Object.fromEntries(
        cols.map(col => [col, (payload.data[col as keyof typeof payload.data] ?? []) as { id?: unknown }[]]),
      ),
      existingIds,
    });

    // سجل بلا معرّف لا يُهمَل صامتاً: الملف معطوب فيُرفض قبل أي كتابة
    if (plan.counts.invalid > 0) {
      const detail = plan.invalid.map(i => `${i.col}: ${i.count}`).join('، ');
      throw new Error(
        `الملف يحمل ${plan.counts.invalid} سجلاً بلا معرّف (${detail}). ` +
        `لم يتغيّر شيء — أصلح الملف أو استخدم نسخة أخرى.`,
      );
    }

    // ملف فارغ المحتوى مع قاعدة عامرة = محوٌ كامل بثوب استعادة
    if (wipesEverything(plan)) {
      throw new Error(
        `هذه النسخة لا تحمل أي سجل، وتنفيذها يمحو ${plan.counts.prune} سجلاً موجوداً. ` +
        `لم يتغيّر شيء — تحقّق من الملف.`,
      );
    }

    // ── ③ الكتابة أولاً: غير مُدمِّرة ومُعادة بأمان ────────────────────────
    const writeErrors: string[] = [];
    await Promise.all(cols.flatMap(col =>
      (plan.write[col] ?? []).map((item: any) => {
        const sanitized = sanitizeImportRecord(col, item);
        return setOne(org, col, sanitized.id, sanitized).catch(e => {
          writeErrors.push(`كتابة ${col}/${sanitized.id}: ${e?.message ?? e}`);
        });
      })
    ));

    // فشلت كتابة ⇒ لا تقليم إطلاقاً. البيانات القديمة سليمة والجديدة جزئية،
    // وإعادة المحاولة تُصلح الحالة. هذا هو الفرق عن المحو المسبق.
    if (writeErrors.length > 0) {
      console.error('[RESTORE] write errors — nothing pruned:', writeErrors);
      throw new Error(
        `فشل استيراد بعض السجلات ولم يُحذف شيء — بياناتك السابقة سليمة:\n` +
        `${writeErrors.slice(0, 5).join('\n')}`,
      );
    }

    // ── ④ التقليم: بعد نجاح كل كتابة، ولما غاب عن النسخة وحده ─────────────
    const pruneErrors: string[] = [];
    await Promise.all(cols.flatMap(col =>
      (plan.prune[col] ?? []).map(id =>
        deleteOne(org, col, id).catch(e => { pruneErrors.push(`حذف ${col}/${id}: ${e?.message ?? e}`); })
      )
    ));

    // أعطال التقليم تُعرَض لا تُبتلَع: البيانات المستعادة صحيحة لكن بقيت
    // سجلات قديمة زائدة، وإعادة الاستعادة تُنظّفها.
    if (pruneErrors.length > 0) {
      console.error('[RESTORE] prune errors:', pruneErrors);
      throw new Error(
        `اكتملت الاستعادة، لكن تعذّر حذف ${pruneErrors.length} سجلاً قديماً. ` +
        `بياناتك المستعادة صحيحة؛ أعد الاستعادة لتنظيف الزائد.`,
      );
    }

    // Update local state and cache (use sanitized data for consistent types)
    const san = (col: string, arr: any[]) => arr.filter(i => i?.id).map(i => sanitizeImportRecord(col, i));
    // تُقرأ من plan.write: هي السجلات التي كُتبت فعلاً، لا ما في الملف
    const newData = {
      owners:      san('owners',      payload.data.owners      ?? []),
      properties:  san('properties',  payload.data.properties  ?? []),
      tenants:     san('tenants',     payload.data.tenants     ?? []),
      units:       san('units',       payload.data.units       ?? []),
      contracts:   san('contracts',   payload.data.contracts   ?? []),
      payments:    san('payments',    payload.data.payments    ?? []),
      maintenance: san('maintenance', payload.data.maintenance ?? []),
    };
    console.log('[Firestore] Backup imported into Firestore', {
      owners: newData.owners.length,
      properties: newData.properties.length,
      tenants: newData.tenants.length,
      units: newData.units.length,
      contracts: newData.contracts.length,
      payments: newData.payments.length,
      maintenance: newData.maintenance.length,
    });
    // ── ⑤ الباقي: المرفقات والملفات الكبيرة وطلبات الصرف والحجوزات والتقويم والمدن
    //    والصور (كتابة فوق)، والمصاريف والسندات (الناقص بس)، وعدّاد السندات والإعدادات.
    //    نسخ 1.0 القديمة ما فيها هذي فما يتغيّر شي.
    const extras = await restoreExtras(org, payload as any);
    if (extras.errors.length) {
      console.error('[RESTORE] extras errors:', extras.errors);
    }

    setOwners(newData.owners as Owner[]);
    setProperties(newData.properties as Property[]);
    setTenants(newData.tenants as Tenant[]);
    setUnits(newData.units as Unit[]);
    setContracts(newData.contracts as Contract[]);
    setPayments(newData.payments as Payment[]);
    setMaintenance(newData.maintenance as Maintenance[]);
    saveCache(userId, newData);

    // Audit entry
    const ts = new Date().toISOString();
    const log: AuditLog = {
      id: `al_import_${Date.now()}`,
      action: 'add',
      entityType: 'system',
      entityName: 'BACKUP_RESTORE',
      userId: currentUser.email,
      userName: currentUser.name,
      timestamp: ts,
      details: `استعادة نسخة احتياطية — التوقيت: ${ts} — المستخدم: ${currentUser.name}`,
    };
    setAuditLogs(prev => [log, ...prev]);
    setOne(getActiveOrgId(), 'auditLogs', log.id, log)
      .catch(e => console.error('[AUDIT_LOST] نقص في سجل التدقيق — لم يُحفظ', log.id, e));

    if (extras.errors.length) {
      throw new Error(
        `استُعيدت البيانات الأساسية كاملة، بس ${extras.errors.length} من الملفات أو الإعدادات ما انكتبت:\n` +
        `${extras.errors.slice(0, 5).join('\n')}\nأعد الاستعادة بنفس الملف عشان تكمل الناقص (ما يتكرر شي).`,
      );
    }
  }, [userId, currentUser.name, currentUser.email]);

  // ─── System Settings ──────────────────────────────────────────────────────
  const updateSystemSettings = useCallback(async (patch: Partial<SystemSettings>) => {
    const updated: SystemSettings = { ...systemSettings, ...patch, updatedAt: new Date().toISOString(), updatedBy: currentUser.id };
    setSystemSettings(updated);
    await setOne(getActiveOrgId(), 'settings', 'system', updated).catch(e => showSaveError(e, 'settings/system'));
    addAuditEntry('edit', 'system', 'إعدادات النظام', 'تم تحديث إعدادات النظام');
  }, [systemSettings, currentUser.id]);

  // ─── Auth ─────────────────────────────────────────────────────────────────
  const login = (_email: string, _password: string): boolean => true;
  const logout = () => {
    console.log('[Auth] Logout session cleared only (data preserved in Firestore and cache)');
    import('../lib/auth').then(m => m.logoutUser())
      .catch(e => console.error('[LOGOUT_FAILED] الجلسة قد تبقى مفتوحة', e));
    setIsAuthenticated(false);
  };
  const updateProfile = (data: Partial<AppState['currentUser']>) => {
    setCurrentUser(prev => ({ ...prev, ...data }));
    // نحدّث النسخة المحفوظة على الجهاز بعد (الفتح الفوري يقرأ منها) — مثلاً الصورة الشخصية
    if (userId) {
      try {
        const k = `dtg-profile-${userId}`;
        const cur = JSON.parse(localStorage.getItem(k) || 'null');
        if (cur?.role) {
          const { name, phone, photo } = data as any;
          localStorage.setItem(k, JSON.stringify({ ...cur, ...(name !== undefined ? { name } : {}), ...(phone !== undefined ? { phone } : {}), ...(photo !== undefined ? { photo: photo || null } : {}) }));
        }
      } catch { /* الجهاز ممتلئ */ }
    }
    // استمر في حفظ التغييرات إلى Firestore
    if (userId) {
      const { name, phone, role, photo } = data as any;
      const toSave: Record<string, string> = {};
      if (photo !== undefined) toSave.photo = photo;
      if (name  !== undefined) toSave.name  = name;
      if (phone !== undefined) toSave.phone = phone;
      if (role  !== undefined) toSave.role  = role;
      if (Object.keys(toSave).length > 0) {
        import('../lib/auth').then(({ updateUserProfile }) =>
          updateUserProfile(userId, toSave).catch(e => {
            console.error('[PROFILE_SAVE_FAILED]', e);
            if (toSave.photo !== undefined && typeof window !== 'undefined') window.alert('ما انحفظت الصورة. تأكد من النت وجرّب مرة ثانية.');
          })
        );
      }
    }
  };

  const refreshData = async () => {
    if (!userId) return;
    const org = getActiveOrgId();
    const sOwner = (currentUser.role === 'owner' || currentUser.role === 'مالك') && currentUser.ownerId ? currentUser.ownerId : null;
    const ownerScoped = new Set(['properties', 'units', 'contracts', 'payments', 'maintenance', 'bookings']);
    const fcol = (col: string) => (sOwner && ownerScoped.has(col)) ? getWhere(org, col, [where('ownerId', '==', sOwner)]) : getAll(org, col);
    const fOwners = async () => { if (!sOwner) return getAll(org, 'owners'); const o = await getOne(org, 'owners', sOwner); return o ? [o] : []; };
    const fStamped = async (col: string) => {
      if (!sOwner) return getAll(org, col);
      const q = col === 'tenants'
        ? [[where('ownerId', '==', sOwner)], [where('ownerIds', 'array-contains', sOwner)]]
        : col === 'attachments' ? [[where('ownerId', '==', sOwner)], [where('ownerContext', '==', sOwner)]]
        : [[where('ownerId', '==', sOwner)]];
      const res = await Promise.all(q.map(c => getWhere(org, col, c).catch(() => [] as any[])));
      const m = new Map<string, any>(); res.flat().forEach((r: any) => m.set(r.id, r)); return [...m.values()];
    };
    setDataLoading(true);
    try {
      const fetchStartedAt = Date.now();
      const [
        ownersData, propertiesData, unitsData, contractsData,
        tenantsData, paymentsData, maintenanceData, bookingsData,
      ] = await Promise.all([
        fOwners(),
        fcol('properties'),
        fcol('units'),
        fcol('contracts'),
        fStamped('tenants'),
        fcol('payments'),
        fcol('maintenance'),
        fcol('bookings'),
      ]);
      const { properties: migratedProps, units: migratedUnits } =
        migrateProperties(propertiesData as Property[], unitsData as Unit[]);
      const currencyMigratedProps = migratePropertyCurrencies(migratedProps, migratedUnits, contractsData as Contract[]);
      const currencyMigratedUnits = migrateUnitCurrencies(migratedUnits, currencyMigratedProps, contractsData as Contract[]);
      // توفيق بدل استبدال: تعديل يجريه المستخدم أثناء التحديث يجب ألّا يُرجعه الجلب
      applySnapshot('owners',      ownersData as Owner[],        setOwners,     fetchStartedAt);
      applySnapshot('properties',  currencyMigratedProps,        setProperties, fetchStartedAt);
      applySnapshot('units',       currencyMigratedUnits,        setUnits,      fetchStartedAt);
      applySnapshot('contracts',   contractsData as Contract[],  setContracts,  fetchStartedAt);
      applySnapshot('tenants',     tenantsData as Tenant[],      setTenants,    fetchStartedAt);
      applyPaymentsSnapshot(paymentsData as Payment[], fetchStartedAt);
      applySnapshot('maintenance', maintenanceData as Maintenance[], setMaintenance, fetchStartedAt);
      applySnapshot('bookings',    bookingsData as Booking[],        setBookings,    fetchStartedAt);

      const [auditData, calendarData, attachmentsData] = await Promise.all([
        sOwner ? Promise.resolve([] as any[]) : getWhere(org, 'auditLogs', [orderBy('timestamp', 'desc'), limit(AUDIT_INITIAL)]).catch(() => getAll(org, 'auditLogs')),
        fStamped('calendarEvents'),
        fStamped('attachments'),
      ]);
      setAuditLogs(prev => reconcileSnapshot('auditLogs', auditData as AuditLog[], prev, fetchStartedAt, localWritesRef.current)
        .sort((a, b) => b.timestamp.localeCompare(a.timestamp)));
      applySnapshot('calendarEvents', calendarData as CalendarEvent[], setCalendarEvents, fetchStartedAt);
      applySnapshot('attachments',    attachmentsData as Attachment[], setAttachments,    fetchStartedAt);
    } catch (e) {
      console.error('refreshData error:', e);
    }
    setDataLoading(false);
  };

  // ─── Backfill ownerId على البيانات القديمة (إجراء يدوي للمدير) ─────────────
  // يختم ownerId على الوحدات/العقود/الدفعات/الصيانة الموجودة مسبقاً اعتماداً على
  // سلسلة الملكية (وحدة → عقار). يجب تشغيله مرة واحدة قبل تفعيل عزل المالك الكامل.
  const backfillOwnerIds = useCallback(async (): Promise<{ updated: number }> => {
    if (!isAdmin) throw new Error('هذا الإجراء متاح للمدير فقط');
    const org = getActiveOrgId();
    let updated = 0;

    const propOwner = new Map<string, string | undefined>(properties.map(p => [p.id, p.ownerId || undefined]));
    const unitOwner = new Map<string, string | undefined>();

    // الوحدات: ownerId = مالك الوحدة الصريح أو مالك العقار الأب
    for (const u of units) {
      const eff = u.ownerId || propOwner.get(u.propertyId);
      unitOwner.set(u.id, eff);
      if (eff && u.ownerId !== eff) { await updateOne(org, 'units', u.id, { ownerId: eff }); updated++; }
    }
    // العقود: ownerId = مالك الوحدة
    const contractOwner = new Map<string, string | undefined>();
    for (const c of contracts) {
      const eff = unitOwner.get(c.unitId);
      contractOwner.set(c.id, eff);
      if (eff && (c as any).ownerId !== eff) { await updateOne(org, 'contracts', c.id, { ownerId: eff }); updated++; }
    }
    // الدفعات: ownerId = مالك العقد
    for (const p of payments) {
      const eff = contractOwner.get(p.contractId);
      if (eff && (p as any).ownerId !== eff) { await updateOne(org, 'payments', p.id, { ownerId: eff }); updated++; }
    }
    // الصيانة: ownerId = مالك العقار (أو الوحدة)
    for (const m of maintenance) {
      const eff = propOwner.get(m.propertyId) || (m.unitId ? unitOwner.get(m.unitId) : undefined);
      if (eff && (m as any).ownerId !== eff) { await updateOne(org, 'maintenance', m.id, { ownerId: eff }); updated++; }
    }
    console.log(`[BACKFILL] ownerId stamped on ${updated} documents`);
    return { updated };
  }, [isAdmin, properties, units, contracts, payments, maintenance]);

  return (
    <AppContext.Provider value={{
      owners:      visibleOwners,
      properties:  visibleProperties,
      archivedProperties, setPropertyArchived,
      liveFx,
      tenants:     visibleTenants,
      units:       visibleUnits,
      contracts:   visibleContracts,
      payments:    visiblePayments,
      maintenance: visibleMaintenance,
      bookings:    visibleBookings,
      auditLogs:   visibleAuditLogs,
      loadAllAuditLogs,
      calendarEvents, attachments: visibleAttachments, isAuthenticated,
      // مع وجود نسخة محلية ما نعرض هياكل التحميل — البيانات تظهر والتحديث بالخلفية
      dataLoading: dataLoading && !(hydratedUid && (!userId || hydratedUid === userId)),
      secondaryLoading: secondaryLoading && !(hydratedUid && (!userId || hydratedUid === userId)),
      currentUser, kpis,
      canWrite, canDelete, isAdmin, isOwner, resolvedScheme, externalOwnedUnits, financialUnitIds,
      theme, notificationPrefs, propertyPhotos, unitPhotos,
      systemSettings, updateSystemSettings,
      setTheme, setNotificationPref, resetSystem,
      addPropertyPhoto, removePropertyPhoto, setPropertyMainPhoto,
      addUnitPhoto, removeUnitPhoto, setUnitMainPhoto,
      addOwner, updateOwner, deleteOwner,
      addProperty, updateProperty, deleteProperty,
      addTenant, updateTenant, deleteTenant,
      addUnit, updateUnit, deleteUnit,
      addContract, updateContract, deleteContract, terminateContract,
      addPayment, updatePayment, confirmPayment, cancelPayment, deletePayment, markPaymentsReminded,
      previewOwnerId, previewing, startOwnerPreview, stopOwnerPreview,
      renewContract, markContractsReminded, transferTenant,
      addMaintenance, updateMaintenance, deleteMaintenance,
      addBooking, updateBooking, cancelBooking, deleteBooking,
      cancelContract, closeEndedContract, addCalendarEvent, deleteCalendarEvent,
      addAttachment, deleteAttachment, updateAttachment,
      login, logout, updateProfile, importBackup, refreshData,
      cities, cityStats,
      addCity, updateCity, deleteCity,
      updateAllPropertiesWithCities,
      backfillOwnerIds,
      logAudit: addAuditEntry,
    }}>
      {children}
    </AppContext.Provider>
  );
}

export function useApp(): AppContextType {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used within AppProvider');
  return ctx;
}
