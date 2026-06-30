import type { FastifyRequest, FastifyReply } from 'fastify'
import { makeCreateAgentUseCase } from '@/use-cases/@Agent/factories/make-create-agent-use-case'
import { buildScope } from '@/lib/scope'
import { z } from 'zod'

const bodySchema = z.object({
  name: z.string().min(1).max(255),
  status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
  system_prompt: z.string().min(1).max(32000),
  model_config: z.record(z.unknown()).optional().nullable(),
  company_id: z.string().uuid().optional().nullable(),
})

export async function createAgent(request: FastifyRequest, reply: FastifyReply) {
  const user = request.user
  if (!user?.tenant_id) {
    return reply.status(403).send({ message: 'Ambiente (tenant) não informado.' })
  }
  const parse = bodySchema.safeParse(request.body)
  if (!parse.success) {
    return reply.status(400).send({ message: 'Dados inválidos.', issues: parse.error.flatten() })
  }
  const scope = buildScope(user)
  const agent = await makeCreateAgentUseCase().execute({
    scope,
    name: parse.data.name,
    status: parse.data.status,
    system_prompt: parse.data.system_prompt,
    model_config: parse.data.model_config ?? null,
    company_id: parse.data.company_id,
  })
  return reply.status(201).send(agent)
}
