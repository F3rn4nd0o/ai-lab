import 'fastify'

export type UserRole = 'BACKOFFICE' | 'COMPLIANCE' | 'OPERATOR' | 'MEMBER'

export interface RequestScope {
  tenant_id: string
  company_id: string | null
  user_id: string
  role: UserRole
}

declare module 'fastify' {
  interface FastifyRequest {
    user: {
      sub: string
      user_id: string
      role: UserRole
      tenant_id?: string | null
      company_id?: string | null
      context_id?: string | null
    }
  }
}
