import type { FastifyReply, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { buildScope } from '@/lib/scope'
import { buildTenantCompanyWhere } from '@/lib/scope-where'
import { invalidScope } from './lib/controller-scope'

const createKnowledgeBaseSchema = z.object({
  name: z.string().min(3).max(120),
  description: z.string().max(500).optional().nullable(),
})

const updateKnowledgeBaseSchema = z.object({
  name: z.string().min(3).max(120).optional(),
  description: z.string().max(500).optional().nullable(),
})

export async function listKnowledgeBases(
  request: FastifyRequest,
  reply: FastifyReply,
) {
  if (!request.user?.tenant_id) return invalidScope(reply)
  const scope = buildScope(request.user)
  const where = buildTenantCompanyWhere(scope)
  const knowledgeBases = await prisma.knowledgeBase.findMany({
    where: { ...where, deleted_at: null },
    orderBy: { updated_at: 'desc' },
  })
  return reply.send({ knowledge_bases: knowledgeBases })
}

export async function createKnowledgeBase(
  request: FastifyRequest,
  reply: FastifyReply,
) {
  if (!request.user?.tenant_id) return invalidScope(reply)
  const parse = createKnowledgeBaseSchema.safeParse(request.body)
  if (!parse.success)
    return reply
      .status(400)
      .send({ message: 'Dados inválidos.', issues: parse.error.flatten() })
  const scope = buildScope(request.user)
  const knowledgeBase = await prisma.knowledgeBase.create({
    data: {
      tenant_id: scope.tenant_id,
      company_id: scope.company_id,
      created_by_user_id: scope.user_id,
      name: parse.data.name.trim(),
      description: parse.data.description?.trim() ?? null,
    },
  })
  return reply.status(201).send(knowledgeBase)
}

export async function updateKnowledgeBase(
  request: FastifyRequest,
  reply: FastifyReply,
) {
  if (!request.user?.tenant_id) return invalidScope(reply)
  const parse = updateKnowledgeBaseSchema.safeParse(request.body)
  if (!parse.success)
    return reply
      .status(400)
      .send({ message: 'Dados inválidos.', issues: parse.error.flatten() })
  const scope = buildScope(request.user)
  const where = buildTenantCompanyWhere(scope)
  const { id } = request.params as { id: string }
  const existing = await prisma.knowledgeBase.findFirst({
    where: { id, ...where, deleted_at: null },
  })
  if (!existing)
    return reply
      .status(404)
      .send({ message: 'Base de conhecimento não encontrada.' })
  const updated = await prisma.knowledgeBase.update({
    where: { id },
    data: {
      ...(parse.data.name !== undefined && { name: parse.data.name.trim() }),
      ...(parse.data.description !== undefined && {
        description: parse.data.description?.trim() ?? null,
      }),
    },
  })
  return reply.send(updated)
}

export async function deleteKnowledgeBase(
  request: FastifyRequest,
  reply: FastifyReply,
) {
  if (!request.user?.tenant_id) return invalidScope(reply)
  const scope = buildScope(request.user)
  const where = buildTenantCompanyWhere(scope)
  const { id } = request.params as { id: string }
  const existing = await prisma.knowledgeBase.findFirst({
    where: { id, ...where, deleted_at: null },
  })
  if (!existing)
    return reply
      .status(404)
      .send({ message: 'Base de conhecimento não encontrada.' })
  await prisma.knowledgeBase.update({
    where: { id },
    data: { deleted_at: new Date() },
  })
  return reply.status(204).send()
}
