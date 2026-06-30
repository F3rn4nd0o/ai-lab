import type { RequestScope } from '@/@types/request-user'
import { isAdminRole } from '@/lib/scope'

export function buildTenantCompanyWhere(scope: RequestScope): { tenant_id: string; company_id?: string | null } {
  if (isAdminRole(scope)) {
    return { tenant_id: scope.tenant_id }
  }
  if (scope.company_id) {
    return { tenant_id: scope.tenant_id, company_id: scope.company_id }
  }
  return { tenant_id: scope.tenant_id, company_id: null }
}
