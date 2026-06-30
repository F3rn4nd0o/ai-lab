import type { FastifyRequest, FastifyReply } from 'fastify'
import { makeAgentRespondUseCase } from '@/use-cases/@Agent/factories/make-agent-respond-use-case'
import { buildScope } from '@/lib/scope'
import { z } from 'zod'

const bodySchema = z.object({
  history: z.array(
    z.object({
      role: z.enum(['user', 'assistant', 'system']),
      content: z.string(),
    })
  ),
  metadata: z.record(z.unknown()).optional(),
})

export async function agentRespond(request: FastifyRequest, reply: FastifyReply) {
  const user = request.user
  if (!user?.tenant_id) {
    return reply.status(403).send({ message: 'Ambiente (tenant) não informado.' })
  }
  const { id: agentId } = request.params as { id: string }
  const parse = bodySchema.safeParse(request.body)
  if (!parse.success) {
    return reply.status(400).send({ message: 'Dados inválidos.', issues: parse.error.flatten() })
  }
  const scope = buildScope(user)
  request.log.info({
    event: 'ai.agent.respond.request',
    agent_id: agentId,
    tenant_id: scope.tenant_id,
    history_count: parse.data.history.length,
    metadata_keys: parse.data.metadata ? Object.keys(parse.data.metadata) : [],
  })
  try {
    const result = await makeAgentRespondUseCase().execute({
      scope,
      agent_id: agentId,
      history: parse.data.history,
      metadata: parse.data.metadata,
    })
    request.log.info({
      event: 'ai.agent.respond.success',
      agent_id: agentId,
      tenant_id: scope.tenant_id,
      has_message: Boolean(result?.message),
    })
    return reply.send(result)
  } catch (error) {
    request.log.error({
      event: 'ai.agent.respond.error',
      agent_id: agentId,
      tenant_id: scope.tenant_id,
      error_message: error instanceof Error ? error.message : 'unknown_error',
    })
    throw error
  }
}
