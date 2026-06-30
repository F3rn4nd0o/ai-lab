import { FastifyReply, FastifyRequest } from 'fastify'

type UserRole = 'BACKOFFICE' | 'COMPLIANCE' | 'OPERATOR' | 'MEMBER'

function headerValue(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return String(value[0] ?? '').trim()
  return String(value ?? '').trim()
}

/** Domínios BFF-only: identidade de cliente vem apenas do contexto assinado pelo BFF. */
export async function verifyJWT(request: FastifyRequest, reply: FastifyReply) {
  const forwardedBy = headerValue(request.headers['x-forwarded-by']).toLowerCase()
  if (forwardedBy !== 'bff') {
    request.log.warn(
      { reason: 'missing_scope', path: request.url, method: request.method },
      '[owner-tenant] origem sem trusted edge (BFF)',
    )
    return reply.status(401).send({ message: 'Nao autorizado. Chamada de cliente deve passar pelo BFF.' })
  }

  const userId = headerValue(request.headers['x-user-id'])
  const role = headerValue(request.headers['x-user-role']) as UserRole
  const tenantId = headerValue(request.headers['x-tenant-id'])
  const companyId = headerValue(request.headers['x-company-id'])
  const contextId = headerValue(request.headers['x-context-id'])

  if (!userId || !role) {
    request.log.warn(
      { reason: 'missing_scope', path: request.url, method: request.method },
      '[owner-tenant] contexto de identidade ausente',
    )
    return reply.status(401).send({ message: 'Contexto de identidade confiavel ausente.' })
  }
  if (role === 'MEMBER' && !tenantId) {
    request.log.warn(
      {
        reason: 'missing_scope',
        user_id: userId,
        role,
        path: request.url,
        method: request.method,
      },
      '[owner-tenant] MEMBER sem tenant bloqueado',
    )
    return reply.status(403).send({ message: 'Contexto de tenant obrigatório para MEMBER.' })
  }

  request.user = {
    sub: userId,
    user_id: userId,
    role,
    tenant_id: tenantId || null,
    company_id: companyId || null,
    context_id: contextId || null,
  }
}
