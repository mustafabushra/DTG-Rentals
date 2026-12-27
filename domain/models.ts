/**
 * domain/models.ts — Canonical type definitions for DTG Rentals.
 * All feature modules import from here.
 */

// ─── Status Types ─────────────────────────────────────────────────────────────

export type ContractStatus    = 'active' | 'expired' | 'cancelled' | 'terminated' | 'pending';
export type PaymentStatus     = 'paid' | 'pending' | 'overdue';
export type MaintenanceStatus = 'new' | 'in_progress' | 'completed' | 'cancelled';
export type UnitStatus        = 'rented' | 'vacant' | 'maintenance' | 'reserved';
export type FilterStatus      = 'all' | ContractStatus | PaymentStatus | MaintenanceStatus | UnitStatus;

export type PropertyType      = 'apartment' | 'villa' | 'office' | 'shop' | 'building' | 'tower' | 'land';
export type UnitType          = 'studio' | 'apartment' | 'villa' | 'office' | 'shop' | 'floor' | string;
export type UnitStructure     = 'single' | 'multi';
export type PaymentMethod     = 'bank_transfer' | 'cash' | 'check' | 'transfer';
export type MaintenancePriority = 'urgent' | 'high' | 'medium' | 'low';
export type FileCategory      = 'contract' | 'id' | 'invoice' | 'permit' | 'property' | 'payment' | 'maintenance' | 'other'
  | 'ejari' | 'insurance' | 'civil_defense' | 'deed' | 'handover';
export type AuditAction       = 'create' | 'update' | 'delete' | 'payment' | 'add' | 'edit';

// ─── Core Entities ────────────────────────────────────────────────────────────

export interface Owner {
  id:           string;
  name:         string;
  phone:        string;
  email:        string;
  nationalId:   string;
  iban?:        string;
  bankAccount?: string;
  propertyIds?: string[];
  avatar?:      string;
  createdAt:    string;
  updatedAt?:   string;
}

export interface Tenant {
  id:           string;
  name:         string;
  phone:        string;
  email:        string;
  nationalId?:  string;
  nationality?: string;
  contractIds?: string[];
  createdAt:    string;
  updatedAt?:   string;
}

export interface City {
  id:          string;
  name:        string;        // الاسم الموحد (للبحث والمقارنة)
  displayName: string;        // الاسم الأصلي الأكثر شيوعاً (للعرض)
  region?:     string;        // المنطقة (الرياض، مكة، إلخ)
  createdAt:   string;
  updatedAt?:  string;
}

export interface Property {
  id:          string;
  name:        string;
  type:        PropertyType;
  address?:    string;
  location?:   string;
  cityId?:     string;        // مرجع إلى City
  city?:       string;        // legacy — للتوافق مع البيانات القديمة
  floors?:     number;
  totalUnits:  number;
  ownerId:     string;
  status?:     'active' | 'inactive';
  description?: string;
  buildYear?:  number;
  image?:      string;
  photos?:     EntityPhoto[];
  currency?:   string;        // عملة العقار
  area?:       number;        // المساحة بالمتر المربع
  unitStructure?: UnitStructure; // single = وحدة رئيسية تلقائية، multi = وحدات يضيفها المستخدم
  archived?:   boolean;       // مؤرشف: مخفي هو وكل ما يتبعه
  archivedAt?: string;
  createdAt:   string;
  updatedAt?:  string;
}

export interface Unit {
  id:               string;
  propertyId:       string;
  ownerId?:         string;
  unitNumber?:      string;
  number?:          string;        // legacy alias
  type:             UnitType;
  floor?:           number;
  area?:            number;
  bedrooms?:        number;
  bathrooms?:       number;
  baseRent?:        number;
  monthlyRent?:     number;
  annualRent?:      number;
  status:           UnitStatus;
  description?:     string;
  features?:        string[];
  currentTenantId?: string;
  currentContractId?: string;
  photos?:          EntityPhoto[];
  createdAt:        string;
  updatedAt?:       string;
}

export interface Contract {
  id:                   string;
  contractNumber?:      string;
  propertyId?:          string;
  unitId:               string;
  tenantId:             string;
  startDate:            string;
  endDate:              string;
  annualValue:          number;
  installmentsCount?:   number;
  status:               ContractStatus;
  notes?:               string;
  cancelledAt?:         string;
  cancelledBy?:         string;
  cancellationReason?:  string;
  terminationReason?:   string;
  terminatedAt?:        string;
  createdAt:            string;
  updatedAt?:           string;
}

export interface PaymentInstallment {
  id:                 string;
  contractId:         string;
  installmentNumber:  number;
  dueDate:            string;
  amount:             number;
  status:             PaymentStatus;
  paidDate?:          string;
  paymentMethod?:     PaymentMethod;
  referenceNumber?:   string;
  receiptNumber?:     string;
  notes?:             string;
  createdAt:          string;
  updatedAt?:         string;
}

// Legacy alias used by AppProvider
export type Payment = PaymentInstallment & {
  method?:            PaymentMethod;
  receiptNumber?:     string;
};

export interface MaintenanceRequest {
  id:             string;
  propertyId:     string;
  unitId?:        string;
  title:          string;
  description?:   string;
  category?:      string;
  priority:       MaintenancePriority;
  status:         MaintenanceStatus;
  reportedBy?:    string;
  assignedTo?:    string;
  technicianName?: string;
  cost?:          number;
  scheduledDate?: string;
  completedDate?: string;
  openedAt?:      string;
  assignedAt?:    string;
  closedAt?:      string;
  createdAt:      string;
  updatedAt?:     string;
}

export type AttachmentFileType = 'image' | 'pdf' | 'doc' | 'other';
export type AttachmentExpiryStatus = 'active' | 'expiring_soon' | 'expired';

export interface Attachment {
  id:             string;
  entityType:     string;
  entityId:       string;
  name:           string;
  uri:            string;
  mimeType?:      string;
  type:           AttachmentFileType;
  size?:          number;
  category?:      FileCategory;
  expiryDate?:    string;
  expiryStatus?:  AttachmentExpiryStatus;
  notes?:         string;
  uploadedAt:     string;
  uploadedBy?:    string;
  storagePath?:   string;   // مسار الملف في Firebase Storage (للحذف لاحقاً)
  /** الملف الكبير محفوظ على أجزاء في fileChunks؛ uri يكون فاضي ويُحمَّل عند الفتح */
  chunks?:        number;
  ownerContext?:  string;   // ownerId المالك (لعزل المرفقات داخل الشركة)
}

export interface EntityPhoto {
  id:        string;
  uri:       string;
  caption?:  string;
  isMain?:   boolean;
  createdAt: string;
}

export interface AuditLog {
  id:          string;
  userId:      string;
  userName:    string;
  action:      AuditAction;
  entityType:  string;
  entityId:    string;
  entityLabel?: string;
  entityName?:  string;
  details?:    string;
  timestamp:   string;
}

export interface Notification {
  id:           string;
  type:         string;
  title:        string;
  body:         string;
  entityType?:  string;
  entityId?:    string;
  isRead:       boolean;
  createdAt:    string;
}

export interface CalendarEvent {
  id:           string;
  title:        string;
  date:         string;
  type:         string;
  notes?:       string;
  entityId?:    string;
  entityType?:  string;
  description?: string;
  relatedId?:   string;
  priority?:    'high' | 'medium' | 'low';
}

// ─── User & Preferences ───────────────────────────────────────────────────────

export interface UserPreferences {
  theme?:    'light' | 'dark' | 'system';
  language?: string;
  notifications?: {
    contracts?:   boolean;
    payments?:    boolean;
    attachments?: boolean;
    maintenance?: boolean;
  };
}

export interface User {
  id:           string;
  name:         string;
  email:        string;
  phone?:       string;
  role?:        string;
  avatar?:      string;
  preferences?: UserPreferences;
  createdAt?:   string;
  updatedAt?:   string;
}

// ─── Dashboard KPIs ───────────────────────────────────────────────────────────

export interface DashboardKPIs {
  totalProperties:    number;
  totalUnits:         number;
  rentedUnits:        number;
  vacantUnits:        number;
  activeContracts:    number;
  expiringContracts:  number;
  overduePayments:    number;
  monthlyRevenue:     number;
  collectionRate:     number;
  totalRevenue?:      number;
  pendingAmount?:     number;
  /** عدد العقارات المؤجرة (التي لها عقد نشط) مقسمة حسب المدينة */
  rentedByCity?:      Record<string, number>;
  /** إجمالي الوحدات المؤجرة حسب المدينة */
  rentedUnitsByCity?: Record<string, number>;
  /** إجمالي الوحدات (المؤجرة + الشاغرة) حسب المدينة */
  totalUnitsByCity?:  Record<string, number>;
}

// ─── Filter State ─────────────────────────────────────────────────────────────

export interface FilterState {
  status:   string;
  search:   string;
  sortBy:   string;
  sortDir:  'asc' | 'desc';
  dateFrom?: string;
  dateTo?:   string;
}

export const defaultFilter: FilterState = {
  status:  'all',
  search:  '',
  sortBy:  'createdAt',
  sortDir: 'desc',
};

// ─── Receipt (for ReceiptModal) ───────────────────────────────────────────────

export interface Receipt {
  receiptNumber:     string;
  tenantName:        string;
  tenantPhone:       string;
  propertyName:      string;
  unitNumber:        string;
  installmentNumber: number;
  amount:            number;
  paymentMethod:     PaymentMethod;
  referenceNumber?:  string;
  issuedDate:        string;
  issuedBy:          string;
  currency?:         string;
}

// ─── المصاريف والسندات ───────────────────────────────────────────────────────

/** مصروف عقار (مربوط بعقار وقد يكون بوحدة) أو مصروف مكتب (غير مربوط بعقار). */
export type ExpenseScope  = 'property' | 'office';
export type ExpenseStatus = 'active' | 'cancelled';

export interface Expense {
  id:               string;
  scope:            ExpenseScope;
  propertyId?:      string;
  unitId?:          string;
  /** مالك العقار — يُختم للعزل كبقية المجموعات الحساسة */
  ownerId?:         string;
  category:         string;
  amount:           number;
  currency:         string;
  date:             string;          // YYYY-MM-DD
  vendor?:          string;          // المورد / الجهة المستفيدة
  paymentMethod?:   'cash' | 'transfer' | 'check';
  referenceNumber?: string;
  notes?:           string;
  /** طلب الصيانة الذي نشأ منه المصروف (إن وجد) */
  maintenanceId?:   string;
  /** سند الصرف الساري لهذا المصروف */
  voucherId?:       string;
  status:           ExpenseStatus;
  cancelledAt?:     string;
  cancelledBy?:     string;
  cancelReason?:    string;
  createdBy?:       string;
  createdAt:        string;
  updatedAt?:       string;
}

/** طلب صرف: الموظف يطلب، والمدير يعتمد (فيصير مصروف بسند صرف) أو يرفض */
export type PaymentRequestStatus = 'pending' | 'approved' | 'rejected' | 'withdrawn';
export interface PaymentRequest {
  id: string;
  scope: ExpenseScope;
  propertyId?: string;
  unitId?: string;
  ownerId?: string;
  category: string;
  amount: number;
  currency: string;
  vendor?: string;
  notes?: string;
  /** متى يحتاج المبلغ (اختياري) */
  neededBy?: string;
  status: PaymentRequestStatus;
  requestedBy: string;
  requestedById?: string;
  requestedAt: string;
  decidedBy?: string;
  decidedAt?: string;
  rejectReason?: string;
  expenseId?: string;
}

/** receipt = سند قبض (دفعة إيجار)، payment = سند صرف (مصروف) */
export type VoucherType   = 'receipt' | 'payment';
export type VoucherStatus = 'issued' | 'cancelled';

export interface Voucher {
  id:               string;
  type:             VoucherType;
  /** الرقم المعروض: ق-00001 أو ص-00001 — تسلسلي لكل نوع، لا يتكرر ولا يُعاد استخدامه */
  number:           string;
  seq:              number;
  date:             string;          // YYYY-MM-DD
  amount:           number;
  currency:         string;
  amountInWords:    string;
  /** استلمنا من (القبض) / صُرف إلى (الصرف) */
  partyName:        string;
  description:      string;
  paymentMethod?:   'cash' | 'transfer' | 'check';
  referenceNumber?: string;
  propertyId?:      string;
  unitId?:          string;
  ownerId?:         string;
  contractId?:      string;
  paymentId?:       string;
  expenseId?:       string;
  status:           VoucherStatus;
  cancelledAt?:     string;
  cancelledBy?:     string;
  cancelReason?:    string;
  issuedBy:         string;
  createdAt:        string;
}

/** إعدادات المالية القابلة للتعديل (تصنيفات يضيفها المستخدم) — settings/finance */
export interface FinanceSettings {
  propertyCategories?: string[];
  officeCategories?:   string[];
}

// ─── سند الملكية (صك / Title Deed) ──────────────────────────────────────────

/** مالك مسجَّل في السند بحصته. ownerId يربطه بسجل مالك في النظام إن وُجد. */
export interface DeedOwner {
  name:         string;
  ownerNumber?: string | null;   // رقم المالك لدى الجهة المصدرة
  shareArea?:   number | null;   // الحصة بالمتر المربع كما في السند
  sharePercent: number;          // الحصة كنسبة مئوية (محسوبة من المساحة إن لم تُذكر)
  ownerId?:     string | null;
}

export interface TitleDeed {
  issuer?:          string | null;   // دائرة الأراضي والأملاك - دبي / وزارة العدل ...
  certificateNo?:   string | null;   // رقم الشهادة / الصك
  issueDate?:       string | null;   // YYYY-MM-DD
  mortgaged?:       boolean | null;
  mortgageNote?:    string | null;
  propertyType?:    string | null;
  community?:       string | null;   // المنطقة / الحي
  plotNo?:          string | null;
  municipalityNo?:  string | null;
  buildingNo?:      string | null;
  buildingName?:    string | null;
  propertyNo?:      string | null;
  floorNo?:         string | null;
  parking?:         string | null;
  suiteArea?:       number | null;   // م²
  balconyArea?:     number | null;
  commonArea?:      number | null;
  totalArea?:       number | null;
  totalAreaSqFt?:   number | null;
  transferNote?:    string | null;   // سبب انتقال الملكية (إرث، شراء، حكم...)
  owners:           DeedOwner[];
  updatedAt?:       string;
  updatedBy?:       string;
}
