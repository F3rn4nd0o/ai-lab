import type { FastifyReply, FastifyRequest } from 'fastify'
import { prisma } from '@/lib/prisma'
import { buildScope } from '@/lib/scope'
import { buildTenantCompanyWhere } from '@/lib/scope-where'
import { invalidScope } from './lib/controller-scope'

export async function listIngestionJobs(
  request: FastifyRequest,
  reply: FastifyReply,
) {
  if (!request.user?.tenant_id) return invalidScope(reply)
  const scope = buildScope(request.user)
  const where = buildTenantCompanyWhere(scope)
  const { id: agentId } = request.params as { id: string }
  const jobs = await prisma.ingestionJob.findMany({
    where: { ...where, OR: [{ agent_id: agentId }, { agent_id: null }] },
    orderBy: { created_at: 'desc' },
    take: 100,
  })
  return reply.send({ jobs })
}
