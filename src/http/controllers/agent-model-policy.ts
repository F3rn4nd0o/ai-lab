import type { FastifyReply, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { buildScope } from '@/lib/scope'
import { buildTenantCompanyWhere } from '@/lib/scope-where'
import { env } from '@/env'
import { invalidScope, toPrismaJsonInput } from './lib/controller-scope'

const modelPolicySchema = z.object({
  chat_model: z.string().min(1),
  fallback_chat_model: z.string().optional().nullable(),
  temperature: z.number().min(0).max(2).optional(),
  max_output_tokens: z.number().int().min(128).max(8192).optional(),
  max_retrieval_context_tokens: z.number().int().min(200).max(12000).optional(),
  retrieval_top_k: z.number().int().min(1).max(40).optional(),
  model_policy_config: z.record(z.unknown()).optional().nullable(),
})

const supportedModels = [
  'gpt-4o-mini',
  'gpt-4o',
  'gpt-4.1-mini',
  'gpt-4.1',
  'gpt-5-mini',
  'gpt-5',
]

export async function listSupportedModels(
  _request: FastifyRequest,
  reply: FastifyReply,
) {
  return reply.send({
    models: supportedModels.map((model) => ({
      id: model,
      label: model,
    })),
  })
}

export async function getAgentModelPolicy(
  request: FastifyRequest,
  reply: FastifyReply,
) {
  if (!request.user?.tenant_id) return invalidScope(reply)
  const scope = buildScope(request.user)
  const where = buildTenantCompanyWhere(scope)
  const { id: agentId } = request.params as { id: string }
  const policy = await prisma.agentModelPolicy.findFirst({
    where: { ...where, agent_id: agentId },
  })
  return reply.send(policy ?? null)
}

export async function upsertAgentModelPolicy(
  request: FastifyRequest,
  reply: FastifyReply,
) {
  if (!request.user?.tenant_id) return invalidScope(reply)
  const parse = modelPolicySchema.safeParse(request.body)
  if (!parse.success)
    return reply
      .status(400)
      .send({ message: 'Dados inválidos.', issues: parse.error.flatten() })
  if (!supportedModels.includes(parse.data.chat_model)) {
    return reply.status(400).send({ message: 'Modelo não suportado.' })
  }
  const scope = buildScope(request.user)
  const where = buildTenantCompanyWhere(scope)
  const { id: agentId } = request.params as { id: string }
  const agent = await prisma.agent.findFirst({
    where: { id: agentId, ...where, deleted_at: null },
  })
  if (!agent)
    return reply.status(404).send({ message: 'Agente não encontrado.' })
  const policy = await prisma.agentModelPolicy.upsert({
    where: { agent_id: agentId },
    update: {
      chat_model: parse.data.chat_model,
      fallback_chat_model: parse.data.fallback_chat_model ?? null,
      temperature: parse.data.temperature ?? 0.7,
      max_output_tokens:
        parse.data.max_output_tokens ?? env.MAX_OUTPUT_TOKENS_FOR_LLM ?? 1024,
      max_retrieval_context_tokens:
        parse.data.max_retrieval_context_tokens ??
        env.MAX_RETRIEVAL_CONTEXT_TOKENS ??
        1800,
      retrieval_top_k:
        parse.data.retrieval_top_k ?? env.MAX_RETRIEVAL_TOP_K ?? 12,
      model_policy_config: toPrismaJsonInput(
        parse.data.model_policy_config ?? null,
      ),
    },
    create: {
      tenant_id: scope.tenant_id,
      company_id: scope.company_id,
      created_by_user_id: scope.user_id,
      agent_id: agentId,
      chat_model: parse.data.chat_model,
      fallback_chat_model: parse.data.fallback_chat_model ?? null,
      temperature: parse.data.temperature ?? 0.7,
      max_output_tokens:
        parse.data.max_output_tokens ?? env.MAX_OUTPUT_TOKENS_FOR_LLM ?? 1024,
      max_retrieval_context_tokens:
        parse.data.max_retrieval_context_tokens ??
        env.MAX_RETRIEVAL_CONTEXT_TOKENS ??
        1800,
      retrieval_top_k:
        parse.data.retrieval_top_k ?? env.MAX_RETRIEVAL_TOP_K ?? 12,
      model_policy_config: toPrismaJsonInput(
        parse.data.model_policy_config ?? null,
      ),
    },
  })
  return reply.send(policy)
}
