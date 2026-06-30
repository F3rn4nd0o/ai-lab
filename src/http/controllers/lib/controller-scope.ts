import type { FastifyReply } from 'fastify'
import { getIntegrationCredentials } from '@/lib/integration-credentials-client'
import { Prisma } from '@prisma/client'

export function invalidScope(reply: FastifyReply) {
  return reply
    .status(403)
    .send({ message: 'Ambiente (tenant) não informado.' })
}

export async function resolveApiKey(scope: {
  tenant_id: string
  company_id: string | null
  user_id: string
}) {
  const creds = await getIntegrationCredentials(
    'OPENAI',
    scope.tenant_id,
    scope.company_id,
    scope.user_id,
  )
  if (creds && typeof creds.api_key === 'string') return creds.api_key
  return undefined
}

export function toPrismaJsonInput(
  value: Record<string, unknown> | null | undefined,
): Prisma.InputJsonValue | Prisma.NullableJsonNullValueInput | undefined {
  if (value === undefined) return undefined
  if (value === null) return Prisma.JsonNull
  return value as Prisma.InputJsonValue
}
