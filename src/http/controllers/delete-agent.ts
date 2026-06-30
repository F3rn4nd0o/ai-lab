import type { FastifyRequest, FastifyReply } from 'fastify'
import { makeDeleteAgentUseCase } from '@/use-cases/@Agent/factories/make-delete-agent-use-case'
import { buildScope } from '@/lib/scope'

export async function deleteAgent(request: FastifyRequest, reply: FastifyReply) {
  const user = request.user
  if (!user?.tenant_id) {
    return reply.status(403).send({ message: 'Ambiente (tenant) não informado.' })
  }
  const { id } = request.params as { id: string }
  const scope = buildScope(user)
  const deleted = await makeDeleteAgentUseCase().execute({ scope, id })
  if (!deleted) {
    return reply.status(404).send({ message: 'Agente não encontrado.' })
  }
  return reply.status(204).send()
}
