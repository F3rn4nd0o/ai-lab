import type { RequestScope, UserRole } from '@/@types/request-user'

const ADMIN_ROLES: UserRole[] = ['BACKOFFICE', 'OPERATOR']

export function shouldScopeTenant(scope: RequestScope): boolean {
  return ADMIN_ROLES.includes(scope.role)
}

export function isAdminRole(scope: RequestScope): boolean {
  return ADMIN_ROLES.includes(scope.role)
}

export function buildScope(user: {
  tenant_id?: string | null
  company_id?: string | null
  user_id: string
  role: UserRole
}): RequestScope {
  const tenant_id = user.tenant_id ?? ''
  return {
    tenant_id,
    company_id: user.company_id ?? null,
    user_id: user.user_id,
    role: user.role,
  }
}

export function resourceVisibilityWhere(
  scope: RequestScope,
  scopeTenant?: boolean
): { tenant_id: string; company_id?: string | null; created_by_user_id?: string | null } {
  if (scopeTenant && ADMIN_ROLES.includes(scope.role)) {
    return { tenant_id: scope.tenant_id }
  }
  if (scope.company_id != null) {
    return { tenant_id: scope.tenant_id, company_id: scope.company_id }
  }
  return {
    tenant_id: scope.tenant_id,
    company_id: null,
    created_by_user_id: scope.user_id,
  }
}

export function isResourceInScope(
  resource: { tenant_id: string; company_id: string | null; created_by_user_id: string | null },
  scope: RequestScope,
  scopeTenant?: boolean
): boolean {
  if (resource.tenant_id !== scope.tenant_id) return false
  if (scopeTenant && ADMIN_ROLES.includes(scope.role)) return true
  if (scope.company_id != null) return resource.company_id === scope.company_id
  return resource.company_id === null && resource.created_by_user_id === scope.user_id
}
