import type { AgentsRepository } from "@/repositories/agents-repository";
import type { RequestScope } from "@/@types/request-user";
import { shouldScopeTenant } from "@/lib/scope";
import {
  chatCompletion,
  createEmbedding,
  type ChatMessage,
} from "@/lib/openai-client";
import { getIntegrationCredentials } from "@/lib/integration-credentials-client";
import { env } from "@/env";
import { prisma } from "@/lib/prisma";
import {
  estimateTokenCount,
  truncateByEstimatedTokens,
} from "@/lib/token-estimator";
import { Prisma } from "@prisma/client";

export interface HistoryMessage {
  role: "user" | "assistant" | "system";
  content: string;
}

interface AgentRespondRequest {
  scope: RequestScope;
  agent_id: string;
  history: HistoryMessage[];
  metadata?: Record<string, unknown>;
}

/** Responde usando system_prompt do agente e histórico; chama OpenAI. Fallback se API key ausente ou erro. */
export class AgentRespondUseCase {
  constructor(private agentsRepository: AgentsRepository) {}

  async execute(input: AgentRespondRequest): Promise<{ message: string }> {
    const scopeTenant = shouldScopeTenant(input.scope);
    const agent = await this.agentsRepository.findByIdAndScope(
      input.agent_id,
      input.scope,
      scopeTenant,
    );
    if (!agent || agent.status !== "ACTIVE") {
      return { message: "Agente não encontrado ou inativo." };
    }

    const modelConfig = agent.model_config as
      | Record<string, unknown>
      | null
      | undefined;
    const model =
      typeof modelConfig?.model === "string" ? modelConfig.model : undefined;
    const temperature =
      typeof modelConfig?.temperature === "number"
        ? modelConfig.temperature
        : undefined;

    const maxHistory = env.MAX_HISTORY_MESSAGES_FOR_LLM ?? 20;
    const filtered = input.history
      .filter((m) => m.content?.trim())
      .map((m) => ({
        role: m.role as "system" | "user" | "assistant",
        content: m.content.trim(),
      }));
    const recent =
      filtered.length > maxHistory ? filtered.slice(-maxHistory) : filtered;
    const openaiCreds = await getIntegrationCredentials(
      "OPENAI",
      input.scope.tenant_id,
      input.scope.company_id,
      input.scope.user_id,
    );
    const apiKey =
      openaiCreds && typeof openaiCreds.api_key === "string"
        ? openaiCreds.api_key
        : undefined;

    const modelPolicy = await prisma.agentModelPolicy.findUnique({
      where: { agent_id: agent.id },
    });
    const selectedModel = modelPolicy?.chat_model ?? model;
    const selectedTemperature = modelPolicy?.temperature ?? temperature;
    const selectedMaxOutputTokens =
      modelPolicy?.max_output_tokens ?? env.MAX_OUTPUT_TOKENS_FOR_LLM ?? 1024;
    const retrievalTopK =
      modelPolicy?.retrieval_top_k ?? env.MAX_RETRIEVAL_TOP_K ?? 12;
    const retrievalContextTokenLimit =
      modelPolicy?.max_retrieval_context_tokens ??
      env.MAX_RETRIEVAL_CONTEXT_TOKENS ??
      1800;

    const bindings = await prisma.agentKnowledgeBase.findMany({
      where: { tenant_id: input.scope.tenant_id, agent_id: agent.id },
      select: { knowledge_base_id: true },
    });
    const knowledgeBaseIds = bindings.map((item) => item.knowledge_base_id);
    const lastUserMessage =
      [...input.history]
        .reverse()
        .find((item) => item.role === "user")
        ?.content?.trim() ?? "";
    const queryEmbedding = lastUserMessage
      ? await createEmbedding(lastUserMessage, { apiKey })
      : null;
    let contextSections: string[] = [];
    if (queryEmbedding && knowledgeBaseIds.length > 0) {
      const embeddingVectorLiteral = `[${queryEmbedding
        .map((value) => Number(value))
        .filter((value) => Number.isFinite(value))
        .join(",")}]`;
      const retrievedChunks = await prisma.$queryRaw<
        Array<{
          id: string;
          chunk_content: string;
          metadata: Prisma.JsonValue | null;
        }>
      >(Prisma.sql`
        SELECT id, chunk_content, metadata
        FROM knowledge_chunks
        WHERE tenant_id = ${input.scope.tenant_id}
          AND deleted_at IS NULL
          AND knowledge_base_id = ANY(${knowledgeBaseIds}::text[])
          AND embedding_vector IS NOT NULL
        ORDER BY embedding_vector <=> ${embeddingVectorLiteral}::vector
        LIMIT ${retrievalTopK}
      `);
      let tokenBudget = retrievalContextTokenLimit;
      contextSections = retrievedChunks.flatMap((chunk) => {
        if (tokenBudget <= 0 || !chunk.chunk_content) return [];
        const metadata =
          chunk.metadata &&
          typeof chunk.metadata === "object" &&
          !Array.isArray(chunk.metadata)
            ? (chunk.metadata as Record<string, unknown>)
            : {};
        const sourceName =
          typeof metadata.display_name === "string" &&
          metadata.display_name.trim()
            ? metadata.display_name.trim()
            : "Fonte sem nome";
        const sourceType =
          typeof metadata.source_type === "string" &&
          metadata.source_type.trim()
            ? metadata.source_type.trim()
            : "DESCONHECIDO";
        const sourceUrl =
          typeof metadata.source_url === "string" && metadata.source_url.trim()
            ? metadata.source_url.trim()
            : null;
        const packed = truncateByEstimatedTokens(
          `Fonte: ${sourceName}\nTipo: ${sourceType}${sourceUrl ? `\nURL: ${sourceUrl}` : ""}\nTrecho:\n${chunk.chunk_content}`,
          Math.min(320, tokenBudget),
        );
        tokenBudget -= estimateTokenCount(packed);
        return packed ? [packed] : [];
      });
    }

    const qas = await prisma.agentQA.findMany({
      where: {
        tenant_id: input.scope.tenant_id,
        agent_id: agent.id,
        deleted_at: null,
      },
      orderBy: { updated_at: "desc" },
      take: 20,
    });
    const qaContext = qas.map(
      (qa) => `Pergunta: ${qa.question}\nResposta: ${qa.answer}`,
    );
    const systemPromptWithContext = `
${agent.system_prompt}

Regras obrigatórias:
- Use somente informações do contexto abaixo.
- Ordem de prioridade das fontes (obrigatória): (1) RAG de arquivos e websites, (2) QAs cadastradas, (3) prompt do agente.
- Trate RAG (arquivos e websites) como fonte primária sempre que houver evidência.
- Use QAs para complementar e esclarecer; não deixe QA contradizer evidência explícita do RAG.
- Use o prompt do agente como regra de estilo/comportamento, nunca como fato de negócio.
- Só considere busca na internet como último recurso quando as fontes anteriores não tiverem evidência suficiente.
- Se não houver integração de internet disponível no ambiente, NÃO invente dados externos: peça 1 esclarecimento objetivo.
- Quando faltar contexto para responder com confiança, faça 1 pergunta de esclarecimento para coletar o dado que falta.
- Nunca invente informações; sinalize claramente quando for inferência baseada no contexto.
- Responda em tom natural, humano e conversacional.
- Priorize respostas curtas (1-3 frases).
- Evite jargão corporativo e frases como "com base nas informações disponíveis", "depende das necessidades específicas" e "pode ser uma boa escolha".
- Quando faltar contexto, faça 1 pergunta curta e direta.
- Não invente fatos; se não souber, diga de forma simples.

Contexto RAG:
${[...contextSections, ...qaContext].join("\n---\n")}
    `.trim();

    const messagesWithContext: ChatMessage[] = [
      { role: "system", content: systemPromptWithContext },
      ...recent,
    ];

    const reply = await chatCompletion(messagesWithContext, {
      model: selectedModel,
      temperature: selectedTemperature,
      apiKey,
      maxTokens: selectedMaxOutputTokens,
    });
    if (reply) return { message: reply };

    const lastUser = [...input.history]
      .reverse()
      .find((m) => m.role === "user");
    if (lastUser?.content?.trim()) {
      return {
        message: `Recebi sua mensagem: "${lastUser.content.slice(0, 150)}". Em breve retorno.`,
      };
    }
    return { message: "Olá! Como posso ajudar?" };
  }
}
