import type { FastifyRequest, FastifyReply } from 'fastify'
import { makeUpdateAgentUseCase } from '@/use-cases/@Agent/factories/make-update-agent-use-case'
import { buildScope } from '@/lib/scope'
import { z } from 'zod'

const bodySchema = z.object({
  name: z.string().min(1).max(255).optional(),
  status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
  system_prompt: z.string().min(1).max(32000).optional(),
  model_config: z.record(z.unknown()).optional().nullable(),
})

export async function updateAgent(request: FastifyRequest, reply: FastifyReply) {
  const user = request.user
  if (!user?.tenant_id) {
    return reply.status(403).send({ message: 'Ambiente (tenant) não informado.' })
  }
  const { id } = request.params as { id: string }
  const parse = bodySchema.safeParse(request.body)
  if (!parse.success) {
    return reply.status(400).send({ message: 'Dados inválidos.', issues: parse.error.flatten() })
  }
  const scope = buildScope(user)
  const agent = await makeUpdateAgentUseCase().execute({
    scope,
    id,
    name: parse.data.name,
    status: parse.data.status,
    system_prompt: parse.data.system_prompt,
    model_config: parse.data.model_config,
  })
  if (!agent) {
    return reply.status(404).send({ message: 'Agente não encontrado.' })
  }
  return reply.send(agent)
}
