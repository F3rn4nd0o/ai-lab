import type { FastifyRequest, FastifyReply } from 'fastify'
import { makeGetAgentByIdUseCase } from '@/use-cases/@Agent/factories/make-get-agent-by-id-use-case'
import { buildScope } from '@/lib/scope'

export async function getAgentById(request: FastifyRequest, reply: FastifyReply) {
  const user = request.user
  if (!user?.tenant_id) {
    return reply.status(403).send({ message: 'Ambiente (tenant) não informado.' })
  }
  const { id } = request.params as { id: string }
  const scope = buildScope(user)
  const agent = await makeGetAgentByIdUseCase().execute({ scope, id })
  if (!agent) {
    return reply.status(404).send({ message: 'Agente não encontrado.' })
  }
  return reply.send(agent)
}
