import { FastifyReply, FastifyRequest } from 'fastify'

export async function requireTenantId(request: FastifyRequest, reply: FastifyReply) {
  const tenantId = request.user?.tenant_id ?? request.headers['x-tenant-id']
  if (!tenantId || typeof tenantId !== 'string') {
    request.log.warn(
      {
        reason: 'missing_scope',
        user_id: request.user?.user_id ?? null,
        company_id: request.user?.company_id ?? null,
        path: request.url,
        method: request.method,
      },
      '[owner-tenant] tenant_id ausente no boundary AI',
    )
    return reply.status(403).send({
      message: 'Esta rota exige um ambiente (tenant). Faça login com domínio ou use o BFF.',
    })
  }
  const companyIdHeader = request.headers['x-company-id']
  const roleHeader = request.headers['x-user-role']
  const userIdHeader = request.headers['x-user-id']
  request.user = request.user ?? {
    sub: (userIdHeader as string) ?? '',
    user_id: (userIdHeader as string) ?? '',
    role: 'MEMBER',
    tenant_id: undefined,
    company_id: undefined,
  }
  request.user.tenant_id = tenantId
  if (companyIdHeader && typeof companyIdHeader === 'string') request.user.company_id = companyIdHeader
  if (userIdHeader && typeof userIdHeader === 'string') request.user.user_id = userIdHeader
  if (roleHeader && typeof roleHeader === 'string' && ['BACKOFFICE', 'COMPLIANCE', 'OPERATOR', 'MEMBER'].includes(roleHeader)) {
    request.user.role = roleHeader as 'BACKOFFICE' | 'COMPLIANCE' | 'OPERATOR' | 'MEMBER'
  }
}
