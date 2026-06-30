import type { FastifyReply, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { buildScope } from '@/lib/scope'
import { buildTenantCompanyWhere } from '@/lib/scope-where'
import { createEmbedding, chatCompletion } from '@/lib/openai-client'
import {
  estimateTokenCount,
  truncateByEstimatedTokens,
} from '@/lib/token-estimator'
import { env } from '@/env'
import { invalidScope, resolveApiKey } from './lib/controller-scope'

const conversationTestSchema = z.object({
  message: z.string().min(1).max(32000),
  history: z
    .array(
      z.object({
        role: z.enum(['system', 'user', 'assistant']),
        content: z.string(),
      }),
    )
    .optional()
    .default([]),
})

export async function testAgentConversation(
  request: FastifyRequest,
  reply: FastifyReply,
) {
  if (!request.user?.tenant_id) return invalidScope(reply)
  const parse = conversationTestSchema.safeParse(request.body)
  if (!parse.success)
    return reply
      .status(400)
      .send({ message: 'Dados inválidos.', issues: parse.error.flatten() })
  const scope = buildScope(request.user)
  const where = buildTenantCompanyWhere(scope)
  const { id: agentId } = request.params as { id: string }

  const agent = await prisma.agent.findFirst({
    where: { ...where, id: agentId, deleted_at: null },
    include: { model_policy: true },
  })
  if (!agent)
    return reply.status(404).send({ message: 'Agente não encontrado.' })

  const bindings = await prisma.agentKnowledgeBase.findMany({
    where: { ...where, agent_id: agentId },
    select: { knowledge_base_id: true },
  })
  const knowledgeBaseIds = bindings.map((item) => item.knowledge_base_id)
  const embeddingApiKey = await resolveApiKey(scope)
  const inputMessage = parse.data.message.trim()
  const queryEmbedding = await createEmbedding(inputMessage, {
    apiKey: embeddingApiKey,
  })

  const retrievalTopK =
    agent.model_policy?.retrieval_top_k ?? env.MAX_RETRIEVAL_TOP_K ?? 12
  const retrievalContextTokenLimit =
    agent.model_policy?.max_retrieval_context_tokens ??
    env.MAX_RETRIEVAL_CONTEXT_TOKENS ??
    1800

  let retrievedChunks: Array<{
    id: string
    chunk_content: string
    metadata: Prisma.JsonValue | null
  }> = []
  if (queryEmbedding && knowledgeBaseIds.length > 0) {
    const embeddingVectorLiteral = `[${queryEmbedding
      .map((value) => Number(value))
      .filter((value) => Number.isFinite(value))
      .join(',')}]`
    const sql = Prisma.sql`
      SELECT id, chunk_content, metadata
      FROM knowledge_chunks
      WHERE tenant_id = ${scope.tenant_id}
      AND deleted_at IS NULL
      AND knowledge_base_id = ANY(${knowledgeBaseIds}::text[])
      AND embedding_vector IS NOT NULL
      ORDER BY embedding_vector <=> ${embeddingVectorLiteral}::vector
      LIMIT ${retrievalTopK}
    `
    retrievedChunks = (await prisma.$queryRaw(sql)) as Array<{
      id: string
      chunk_content: string
      metadata: Prisma.JsonValue | null
    }>
  }

  const qas = await prisma.agentQA.findMany({
    where: { ...where, agent_id: agentId, deleted_at: null },
    orderBy: { updated_at: 'desc' },
    take: Math.min(20, retrievalTopK),
  })

  const contextSections: string[] = []
  const usedSources: Array<{ type: 'chunk' | 'qa'; id: string }> = []
  let contextTokenBudget = retrievalContextTokenLimit

  for (const chunk of retrievedChunks) {
    if (contextTokenBudget <= 0) break
    const metadata =
      chunk.metadata && typeof chunk.metadata === 'object' && !Array.isArray(chunk.metadata)
        ? (chunk.metadata as Record<string, unknown>)
        : {}
    const sourceName =
      typeof metadata.display_name === 'string' && metadata.display_name.trim()
        ? metadata.display_name.trim()
        : 'Fonte sem nome'
    const sourceType =
      typeof metadata.source_type === 'string' && metadata.source_type.trim()
        ? metadata.source_type.trim()
        : 'DESCONHECIDO'
    const sourceUrl =
      typeof metadata.source_url === 'string' && metadata.source_url.trim()
        ? metadata.source_url.trim()
        : null
    const chunkText = truncateByEstimatedTokens(
      `Fonte: ${sourceName}\nTipo: ${sourceType}${sourceUrl ? `\nURL: ${sourceUrl}` : ''}\nTrecho:\n${chunk.chunk_content}`,
      Math.min(350, contextTokenBudget),
    )
    const tokens = estimateTokenCount(chunkText)
    if (tokens <= 0) continue
    contextSections.push(chunkText)
    usedSources.push({ type: 'chunk', id: chunk.id })
    contextTokenBudget -= tokens
  }

  for (const qa of qas) {
    if (contextTokenBudget <= 0) break
    const qaText = `Pergunta: ${qa.question}\nResposta: ${qa.answer}`
    const packedQaText = truncateByEstimatedTokens(
      qaText,
      Math.min(280, contextTokenBudget),
    )
    const tokens = estimateTokenCount(packedQaText)
    if (tokens <= 0) continue
    contextSections.push(packedQaText)
    usedSources.push({ type: 'qa', id: qa.id })
    contextTokenBudget -= tokens
  }

  const history = parse.data.history.filter((item) => item.content.trim())
  const maxHistoryMessages = env.MAX_HISTORY_MESSAGES_FOR_LLM ?? 20
  const recentHistory = history.slice(-maxHistoryMessages)

  const systemPrompt = `
${agent.system_prompt}

Regras obrigatórias:
- Ordem de prioridade das fontes (obrigatória): (1) RAG de arquivos e websites, (2) QAs cadastradas, (3) prompt do agente.
- Trate RAG (arquivos e websites) como fonte primária sempre que houver evidência.
- Use QAs para complementar e esclarecer; não deixe QA contradizer evidência explícita do RAG.
- Use o prompt do agente como regra de estilo/comportamento, nunca como fato de negócio.
- Só considere busca na internet como último recurso quando as fontes anteriores não tiverem evidência suficiente.
- Se não houver integração de internet disponível no ambiente, NÃO invente dados externos: peça 1 esclarecimento objetivo.
- Não invente nomes, números, produtos, preços ou políticas; deixe explícito quando algo for inferência.

Contexto recuperado:
${contextSections.join('\n---\n')}
  `.trim()

  const model =
    agent.model_policy?.chat_model ??
    (typeof (agent.model_config as Record<string, unknown> | null)?.model ===
    'string'
      ? String((agent.model_config as Record<string, unknown>).model)
      : 'gpt-4o-mini')
  const temperature =
    agent.model_policy?.temperature ??
    (typeof (agent.model_config as Record<string, unknown> | null)
      ?.temperature === 'number'
      ? Number((agent.model_config as Record<string, unknown>).temperature)
      : 0.7)
  const maxTokens =
    agent.model_policy?.max_output_tokens ??
    env.MAX_OUTPUT_TOKENS_FOR_LLM ??
    1024

  const startedAt = Date.now()
  const completion = await chatCompletion(
    [
      { role: 'system', content: systemPrompt },
      ...recentHistory,
      { role: 'user', content: inputMessage },
    ],
    { model, temperature, apiKey: embeddingApiKey, maxTokens },
  )
  const outputMessage =
    completion ?? 'Não foi possível gerar uma resposta no momento.'
  const responseLatencyMs = Date.now() - startedAt
  const usedContextTokenCount = contextSections.reduce(
    (acc, item) => acc + estimateTokenCount(item),
    0,
  )
  const usedHistoryTokenCount = recentHistory.reduce(
    (acc, item) => acc + estimateTokenCount(item.content),
    0,
  )
  const usedOutputTokenCount = estimateTokenCount(outputMessage)

  const testRecord = await prisma.agentConversationTest.create({
    data: {
      tenant_id: scope.tenant_id,
      company_id: scope.company_id,
      created_by_user_id: scope.user_id,
      agent_id: agentId,
      input_message: inputMessage,
      output_message: outputMessage,
      used_context_sources: usedSources,
      used_context_token_count: usedContextTokenCount,
      used_history_token_count: usedHistoryTokenCount,
      used_output_token_count: usedOutputTokenCount,
      used_model: model,
      response_latency_ms: responseLatencyMs,
    },
  })

  return reply.send({
    id: testRecord.id,
    output_message: outputMessage,
    used_model: model,
    used_context_sources: usedSources,
    usage: {
      context_tokens: usedContextTokenCount,
      history_tokens: usedHistoryTokenCount,
      output_tokens: usedOutputTokenCount,
      latency_ms: responseLatencyMs,
    },
  })
}

export async function listAgentConversationTests(
  request: FastifyRequest,
  reply: FastifyReply,
) {
  if (!request.user?.tenant_id) return invalidScope(reply)
  const scope = buildScope(request.user)
  const where = buildTenantCompanyWhere(scope)
  const { id: agentId } = request.params as { id: string }
  const tests = await prisma.agentConversationTest.findMany({
    where: { ...where, agent_id: agentId },
    orderBy: { created_at: 'desc' },
    take: 40,
  })
  return reply.send({ tests })
}
