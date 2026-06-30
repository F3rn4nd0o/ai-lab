import type { FastifyReply, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { buildScope } from '@/lib/scope'
import { buildTenantCompanyWhere } from '@/lib/scope-where'
import { invalidScope } from './lib/controller-scope'

const createQaSchema = z.object({
  question: z.string().min(3).max(32000),
  answer: z.string().min(1).max(32000),
})

const updateQaSchema = z.object({
  question: z.string().min(3).max(32000).optional(),
  answer: z.string().min(1).max(32000).optional(),
})

export async function listAgentQas(
  request: FastifyRequest,
  reply: FastifyReply,
) {
  if (!request.user?.tenant_id) return invalidScope(reply)
  const scope = buildScope(request.user)
  const where = buildTenantCompanyWhere(scope)
  const { id: agentId } = request.params as { id: string }
  const qas = await prisma.agentQA.findMany({
    where: { ...where, agent_id: agentId, deleted_at: null },
    orderBy: { updated_at: 'desc' },
  })
  return reply.send({ qas })
}

export async function createAgentQa(
  request: FastifyRequest,
  reply: FastifyReply,
) {
  if (!request.user?.tenant_id) return invalidScope(reply)
  const parse = createQaSchema.safeParse(request.body)
  if (!parse.success)
    return reply
      .status(400)
      .send({ message: 'Dados inválidos.', issues: parse.error.flatten() })
  const scope = buildScope(request.user)
  const where = buildTenantCompanyWhere(scope)
  const { id: agentId } = request.params as { id: string }
  const agent = await prisma.agent.findFirst({
    where: { id: agentId, ...where, deleted_at: null },
  })
  if (!agent)
    return reply.status(404).send({ message: 'Agente não encontrado.' })

  const qa = await prisma.agentQA.create({
    data: {
      tenant_id: scope.tenant_id,
      company_id: scope.company_id,
      created_by_user_id: scope.user_id,
      agent_id: agentId,
      question: parse.data.question.trim(),
      answer: parse.data.answer.trim(),
    },
  })
  return reply.status(201).send(qa)
}

export async function updateAgentQa(
  request: FastifyRequest,
  reply: FastifyReply,
) {
  if (!request.user?.tenant_id) return invalidScope(reply)
  const parse = updateQaSchema.safeParse(request.body)
  if (!parse.success)
    return reply
      .status(400)
      .send({ message: 'Dados inválidos.', issues: parse.error.flatten() })
  const scope = buildScope(request.user)
  const where = buildTenantCompanyWhere(scope)
  const { id: agentId, qaId } = request.params as { id: string; qaId: string }
  const qa = await prisma.agentQA.findFirst({
    where: { id: qaId, agent_id: agentId, ...where, deleted_at: null },
  })
  if (!qa) return reply.status(404).send({ message: 'QA não encontrado.' })
  const updated = await prisma.agentQA.update({
    where: { id: qaId },
    data: {
      ...(parse.data.question !== undefined && {
        question: parse.data.question.trim(),
      }),
      ...(parse.data.answer !== undefined && {
        answer: parse.data.answer.trim(),
      }),
    },
  })
  return reply.send(updated)
}

export async function deleteAgentQa(
  request: FastifyRequest,
  reply: FastifyReply,
) {
  if (!request.user?.tenant_id) return invalidScope(reply)
  const scope = buildScope(request.user)
  const where = buildTenantCompanyWhere(scope)
  const { id: agentId, qaId } = request.params as { id: string; qaId: string }
  const qa = await prisma.agentQA.findFirst({
    where: { id: qaId, agent_id: agentId, ...where, deleted_at: null },
  })
  if (!qa) return reply.status(404).send({ message: 'QA não encontrado.' })
  await prisma.agentQA.update({
    where: { id: qaId },
    data: { deleted_at: new Date() },
  })
  return reply.status(204).send()
}
