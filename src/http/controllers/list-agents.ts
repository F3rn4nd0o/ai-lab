import type { FastifyRequest, FastifyReply } from 'fastify'
import { makeListAgentsUseCase } from '@/use-cases/@Agent/factories/make-list-agents-use-case'
import { buildScope } from '@/lib/scope'
import { z } from 'zod'

const querySchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  pageSize: z.coerce.number().int().min(1).max(100).optional(),
})

export async function listAgents(request: FastifyRequest, reply: FastifyReply) {
  const user = request.user
  if (!user?.tenant_id) {
    return reply.status(403).send({ message: 'Ambiente (tenant) não informado.' })
  }
  const parse = querySchema.safeParse(request.query)
  if (!parse.success) {
    return reply.status(400).send({ message: 'Query inválida.', issues: parse.error.flatten() })
  }
  const scope = buildScope(user)
  const result = await makeListAgentsUseCase().execute({
    scope,
    page: parse.data.page,
    pageSize: parse.data.pageSize,
  })
  return reply.send(result)
}
