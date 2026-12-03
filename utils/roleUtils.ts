export const ADMIN_ROLES   = ['admin', 'مدير عام', 'مدير النظام'];
export const MANAGER_ROLES = ['manager', 'مدير', ...ADMIN_ROLES];
export const VIEWER_ROLES  = ['viewer', 'مشاهد'];
export const OWNER_ROLES   = ['owner', 'مالك'];

export function isAdminRole(role: string): boolean   { return ADMIN_ROLES.includes(role); }
export function canWriteRole(role: string): boolean  { return MANAGER_ROLES.includes(role); }
export function isViewerRole(role: string): boolean  { return VIEWER_ROLES.includes(role) || !canWriteRole(role); }
export function isOwnerRole(role: string): boolean   { return OWNER_ROLES.includes(role); }

/** اسم الدور للعرض (الأدوار محفوظة أحياناً بالإنجليزي وأحياناً بالعربي) */
export function roleLabel(role: string): string {
  if (isAdminRole(role)) return 'مدير النظام';
  if (role === 'manager' || role === 'مدير') return 'مدير';
  if (isOwnerRole(role)) return 'مالك';
  if (role === 'viewer' || role === 'مشاهد') return 'يشوف كل شي';
  return role;
}
