import OpenAI from 'openai'
import { env } from '@/env'

export type ChatMessage = { role: 'system' | 'user' | 'assistant'; content: string }

const DEFAULT_MODEL = 'gpt-4o-mini'

/** api_key pode vir do Auth (integração por escopo) ou de options; fallback env. */
function resolveApiKey(apiKeyFromContext?: string | null): string | null {
  if (apiKeyFromContext?.trim()) return apiKeyFromContext.trim()
  return env.OPENAI_API_KEY?.trim() ?? null
}

/**
 * Chama OpenAI Chat Completions. Retorna o conteúdo da resposta do assistant ou null se falhar.
 * options.apiKey: quando passado (ex.: resolvido do Auth por tenant/company/user), tem prioridade sobre env.
 */
export async function chatCompletion(
  messages: ChatMessage[],
  options?: { model?: string; temperature?: number; apiKey?: string | null; maxTokens?: number }
): Promise<string | null> {
  const apiKey = resolveApiKey(options?.apiKey)
  if (!apiKey) return null

  const client = new OpenAI({ apiKey })
  const model = (options?.model && typeof options.model === 'string') ? options.model : DEFAULT_MODEL
  const temperature = typeof options?.temperature === 'number' ? options.temperature : 0.7

  try {
    const completion = await client.chat.completions.create({
      model,
      messages: messages.map((m) => ({ role: m.role, content: m.content })),
      temperature,
      max_tokens: options?.maxTokens ?? 1024,
    })
    const content = completion.choices[0]?.message?.content?.trim()
    return content ?? null
  } catch (err) {
    console.error('[openai] chat completion error', err)
    return null
  }
}

export async function createEmbedding(
  text: string,
  options?: { apiKey?: string | null; model?: string }
): Promise<number[] | null> {
  const apiKey = resolveApiKey(options?.apiKey)
  if (!apiKey || !text.trim()) return null

  const client = new OpenAI({ apiKey })
  try {
    const embedding = await client.embeddings.create({
      model: options?.model ?? env.OPENAI_EMBEDDING_MODEL,
      input: text,
    })
    return embedding.data[0]?.embedding ?? null
  } catch (err) {
    console.error('[openai] embedding error', err)
    return null
  }
}
