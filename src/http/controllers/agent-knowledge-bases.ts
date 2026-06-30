import type { FastifyReply, FastifyRequest } from 'fastify'
import { prisma } from '@/lib/prisma'
import { buildScope } from '@/lib/scope'
import { buildTenantCompanyWhere } from '@/lib/scope-where'
import { invalidScope } from './lib/controller-scope'

export async function listAgentKnowledgeBases(
  request: FastifyRequest,
  reply: FastifyReply,
) {
  if (!request.user?.tenant_id) return invalidScope(reply)
  const scope = buildScope(request.user)
  const where = buildTenantCompanyWhere(scope)
  const { id: agentId } = request.params as { id: string }
  const bindings = await prisma.agentKnowledgeBase.findMany({
    where: { ...where, agent_id: agentId },
    include: { knowledge_base: true },
    orderBy: { created_at: 'desc' },
  })
  return reply.send({
    knowledge_bases: bindings.map((binding) => binding.knowledge_base),
  })
}

export async function attachKnowledgeBaseToAgent(
  request: FastifyRequest,
  reply: FastifyReply,
) {
  if (!request.user?.tenant_id) return invalidScope(reply)
  const scope = buildScope(request.user)
  const where = buildTenantCompanyWhere(scope)
  const { id: agentId, knowledgeBaseId } = request.params as {
    id: string
    knowledgeBaseId: string
  }
  const agent = await prisma.agent.findFirst({
    where: { id: agentId, ...where, deleted_at: null },
  })
  if (!agent)
    return reply.status(404).send({ message: 'Agente não encontrado.' })
  const knowledgeBase = await prisma.knowledgeBase.findFirst({
    where: { id: knowledgeBaseId, ...where, deleted_at: null },
  })
  if (!knowledgeBase)
    return reply
      .status(404)
      .send({ message: 'Base de conhecimento não encontrada.' })
  const binding = await prisma.agentKnowledgeBase.upsert({
    where: {
      agent_id_knowledge_base_id: {
        agent_id: agentId,
        knowledge_base_id: knowledgeBaseId,
      },
    },
    update: {},
    create: {
      tenant_id: scope.tenant_id,
      company_id: scope.company_id,
      created_by_user_id: scope.user_id,
      agent_id: agentId,
      knowledge_base_id: knowledgeBaseId,
    },
  })
  return reply.status(201).send(binding)
}

export async function detachKnowledgeBaseFromAgent(
  request: FastifyRequest,
  reply: FastifyReply,
) {
  if (!request.user?.tenant_id) return invalidScope(reply)
  const scope = buildScope(request.user)
  const where = buildTenantCompanyWhere(scope)
  const { id: agentId, knowledgeBaseId } = request.params as {
    id: string
    knowledgeBaseId: string
  }
  const binding = await prisma.agentKnowledgeBase.findFirst({
    where: { ...where, agent_id: agentId, knowledge_base_id: knowledgeBaseId },
  })
  if (!binding)
    return reply.status(404).send({ message: 'Vínculo não encontrado.' })
  await prisma.agentKnowledgeBase.delete({ where: { id: binding.id } })
  return reply.status(204).send()
}
