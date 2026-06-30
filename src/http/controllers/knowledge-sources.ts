import type { FastifyReply, FastifyRequest } from 'fastify'
import { z } from 'zod'
import crypto from 'node:crypto'
import { PDFParse } from 'pdf-parse'
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { buildScope } from '@/lib/scope'
import { buildTenantCompanyWhere } from '@/lib/scope-where'
import { createEmbedding } from '@/lib/openai-client'
import { estimateTokenCount } from '@/lib/token-estimator'
import { env } from '@/env'
import { invalidScope, resolveApiKey } from './lib/controller-scope'

const createKnowledgeSourceSchema = z.object({
  source_type: z.enum(['FILE', 'WEBSITE']),
  display_name: z.string().min(1).max(255),
  source_url: z.string().url().optional(),
  raw_content: z.string().min(1).max(200000).optional(),
  discovered_urls: z.array(z.string().url()).optional(),
  agent_id: z.string().uuid().optional(),
})

function splitContentIntoChunks(
  content: string,
  maxChunkChars = 1800,
): string[] {
  const normalized = sanitizeTextForStorage(content)
  if (!normalized) return []
  const paragraphs = normalized
    .split('\n\n')
    .map((item) => item.trim())
    .filter((item) => Boolean(item) && item !== '---')
  const chunks: string[] = []
  let currentChunk = ''
  for (const paragraph of paragraphs) {
    if ((currentChunk + '\n\n' + paragraph).length > maxChunkChars) {
      if (currentChunk.trim()) chunks.push(currentChunk.trim())
      currentChunk = paragraph
      continue
    }
    currentChunk = currentChunk ? `${currentChunk}\n\n${paragraph}` : paragraph
  }
  if (currentChunk.trim()) chunks.push(currentChunk.trim())
  return chunks
}

function sanitizeTextForStorage(content: string): string {
  return content
    .replace(/\u0000/g, ' ')
    .replace(/\r\n/g, '\n')
    .replace(/[^\S\n]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function stripHtmlTags(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function extractSameDomainLinks(html: string, baseUrl: URL): string[] {
  const links = new Set<string>()
  const hrefRegex = /href\s*=\s*["']([^"'#]+)["']/gi
  let match: RegExpExecArray | null = hrefRegex.exec(html)
  while (match) {
    try {
      const parsed = new URL(match[1], baseUrl)
      if (
        (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
        parsed.hostname === baseUrl.hostname
      ) {
        parsed.hash = ''
        links.add(parsed.toString())
      }
    } catch {
      // Ignora hrefs invalidos
    }
    match = hrefRegex.exec(html)
  }
  return Array.from(links)
}

async function crawlWebsite(
  sourceUrl: string,
  options?: { maxPages?: number; maxCharsPerPage?: number },
): Promise<{ discoveredUrls: string[]; combinedContent: string }> {
  const maxPages = options?.maxPages ?? 20
  const maxCharsPerPage = options?.maxCharsPerPage ?? 20000
  const rootUrl = new URL(sourceUrl)
  const queue = [rootUrl.toString()]
  const visited = new Set<string>()
  const discoveredUrls: string[] = []
  const pageBlocks: string[] = []

  while (queue.length > 0 && visited.size < maxPages) {
    const url = queue.shift()
    if (!url || visited.has(url)) continue
    visited.add(url)
    discoveredUrls.push(url)

    try {
      const response = await fetch(url)
      if (!response.ok) continue
      const contentType = response.headers.get('content-type') ?? ''
      if (!contentType.includes('text/html')) continue
      const html = await response.text()
      const plainText = stripHtmlTags(html).slice(0, maxCharsPerPage)
      if (plainText) {
        pageBlocks.push(`URL: ${url}\n${plainText}`)
      }
      const links = extractSameDomainLinks(html, rootUrl)
      for (const link of links) {
        if (
          !visited.has(link) &&
          !queue.includes(link) &&
          queue.length < maxPages * 2
        ) {
          queue.push(link)
        }
      }
    } catch {
      // Ignora paginas com erro para manter ingestao resiliente
    }
  }

  return {
    discoveredUrls,
    combinedContent: pageBlocks.join('\n\n---\n\n'),
  }
}

export async function listKnowledgeSources(
  request: FastifyRequest,
  reply: FastifyReply,
) {
  if (!request.user?.tenant_id) return invalidScope(reply)
  const scope = buildScope(request.user)
  const where = buildTenantCompanyWhere(scope)
  const { id } = request.params as { id: string }
  const knowledgeBase = await prisma.knowledgeBase.findFirst({
    where: { id, ...where, deleted_at: null },
  })
  if (!knowledgeBase)
    return reply
      .status(404)
      .send({ message: 'Base de conhecimento não encontrada.' })
  const sources = await prisma.knowledgeSource.findMany({
    where: { ...where, knowledge_base_id: id, deleted_at: null },
    orderBy: { created_at: 'desc' },
  })
  return reply.send({ sources })
}

export async function createKnowledgeSource(
  request: FastifyRequest,
  reply: FastifyReply,
) {
  if (!request.user?.tenant_id) return invalidScope(reply)
  const parse = createKnowledgeSourceSchema.safeParse(request.body)
  if (!parse.success)
    return reply
      .status(400)
      .send({ message: 'Dados inválidos.', issues: parse.error.flatten() })
  return createKnowledgeSourceInternal({
    request,
    reply,
    source_type: parse.data.source_type,
    display_name: parse.data.display_name,
    source_url: parse.data.source_url,
    raw_content: parse.data.raw_content,
    discovered_urls: parse.data.discovered_urls,
    agent_id: parse.data.agent_id,
  })
}

async function createKnowledgeSourceInternal(params: {
  request: FastifyRequest
  reply: FastifyReply
  source_type: 'FILE' | 'WEBSITE'
  display_name: string
  source_url?: string
  raw_content?: string
  discovered_urls?: string[]
  source_content_type?: string | null
  agent_id?: string
}) {
  const { request, reply } = params
  const scope = buildScope(request.user)
  const embeddingApiKey = await resolveApiKey(scope)
  const where = buildTenantCompanyWhere(scope)
  const { id } = request.params as { id: string }
  const knowledgeBase = await prisma.knowledgeBase.findFirst({
    where: { id, ...where, deleted_at: null },
  })
  if (!knowledgeBase)
    return reply
      .status(404)
      .send({ message: 'Base de conhecimento não encontrada.' })
  let discoveredUrls = params.discovered_urls ?? []
  let rawContent = params.raw_content
  if (params.source_type === 'WEBSITE' && params.source_url) {
    const crawled = await crawlWebsite(params.source_url, { maxPages: 30 })
    if (!rawContent?.trim()) rawContent = crawled.combinedContent
    if (discoveredUrls.length === 0) discoveredUrls = crawled.discoveredUrls
  }
  const source = await prisma.knowledgeSource.create({
    data: {
      tenant_id: scope.tenant_id,
      company_id: scope.company_id,
      created_by_user_id: scope.user_id,
      knowledge_base_id: id,
      source_type: params.source_type,
      display_name: params.display_name.trim(),
      source_url: params.source_url ?? null,
      discovered_url_count: discoveredUrls.length,
      processed_url_count:
        params.source_type === 'WEBSITE' ? discoveredUrls.length : null,
      source_content_type:
        params.source_content_type ??
        (params.source_type === 'FILE' ? 'text/plain' : 'text/html'),
    },
  })
  const ingestionJob = await prisma.ingestionJob.create({
    data: {
      tenant_id: scope.tenant_id,
      company_id: scope.company_id,
      created_by_user_id: scope.user_id,
      knowledge_base_id: id,
      knowledge_source_id: source.id,
      source_type: source.source_type,
      agent_id: params.agent_id ?? null,
      status: 'PROCESSING',
      total_items: 1,
      started_at: new Date(),
      status_message: 'Processando conteúdo para vetorização.',
    },
  })

  const contentSegments = rawContent
    ? splitContentIntoChunks(rawContent)
    : params.source_type === 'WEBSITE'
      ? splitContentIntoChunks(
          `URL principal: ${params.source_url ?? ''}\nURLs descobertas:\n${discoveredUrls.join('\n')}`,
        )
      : []
  const rows: Prisma.KnowledgeChunkCreateManyInput[] = []

  for (let index = 0; index < contentSegments.length; index += 1) {
    const segment = contentSegments[index]
    rows.push({
      id: crypto.randomUUID(),
      tenant_id: scope.tenant_id,
      company_id: scope.company_id,
      created_by_user_id: scope.user_id,
      knowledge_base_id: id,
      knowledge_source_id: source.id,
      source_type: source.source_type,
      source_reference_id: source.id,
      chunk_content: segment,
      chunk_token_count: estimateTokenCount(segment),
      chunk_sequence: index,
      metadata: {
        source_url: source.source_url,
        source_type: source.source_type,
        display_name: source.display_name,
      },
      embedding_model: env.OPENAI_EMBEDDING_MODEL,
    })
  }

  if (rows.length > 0) {
    await prisma.knowledgeChunk.createMany({
      data: rows,
    })

    for (const row of rows) {
      const embedding = await createEmbedding(row.chunk_content, {
        apiKey: embeddingApiKey,
      })
      if (!embedding || embedding.length === 0) continue
      const embeddingVectorLiteral = `[${embedding
        .map((value) => Number(value))
        .filter((value) => Number.isFinite(value))
        .join(',')}]`
      if (embeddingVectorLiteral === '[]') continue
      await prisma.$executeRaw(
        Prisma.sql`
          UPDATE knowledge_chunks
          SET embedding_vector = ${embeddingVectorLiteral}::vector
          WHERE id = ${row.id}
        `,
      )
    }
  }

  await prisma.ingestionJob.update({
    where: { id: ingestionJob.id },
    data: {
      status: 'COMPLETED',
      processed_items: rows.length,
      finished_at: new Date(),
      status_message:
        rows.length > 0
          ? 'Conteúdo indexado com sucesso.'
          : 'Fonte registrada sem conteúdo indexado.',
    },
  })
  return reply.status(201).send({
    source,
    ingestion_job_id: ingestionJob.id,
    indexed_chunks: rows.length,
  })
}

export async function createKnowledgeSourceFromFile(
  request: FastifyRequest,
  reply: FastifyReply,
) {
  if (!request.user?.tenant_id) return invalidScope(reply)
  const filePart = await request.file()
  if (!filePart) {
    return reply.status(400).send({ message: 'Arquivo obrigatório.' })
  }

  const readFieldValue = (field: unknown): string | undefined => {
    if (!field) return undefined
    if (Array.isArray(field)) {
      return readFieldValue(field[0])
    }
    if (typeof field === 'object' && field !== null && 'value' in field) {
      const maybeValue = (field as { value?: unknown }).value
      return typeof maybeValue === 'string' ? maybeValue : undefined
    }
    return undefined
  }
  const displayNameValue = readFieldValue(filePart.fields?.display_name)
  const agentIdValue = readFieldValue(filePart.fields?.agent_id)
  const displayName =
    typeof displayNameValue === 'string' && displayNameValue.trim().length > 0
      ? displayNameValue.trim()
      : filePart.filename
  const agentId = typeof agentIdValue === 'string' ? agentIdValue : undefined

  const fileBuffer = await filePart.toBuffer()
  const sourceContentType = filePart.mimetype ?? 'application/octet-stream'
  let rawContent = ''

  if (sourceContentType.includes('application/pdf')) {
    try {
      const parser = new PDFParse({ data: fileBuffer })
      const parsed = await parser.getText()
      rawContent = sanitizeTextForStorage(parsed.text ?? '')
      await parser.destroy()
    } catch {
      rawContent = ''
    }
  } else {
    rawContent = sanitizeTextForStorage(fileBuffer.toString('utf-8'))
  }

  if (!rawContent) {
    return reply.status(400).send({
      message: sourceContentType.includes('application/pdf')
        ? 'PDF sem texto legível para indexação. Se for PDF escaneado, use OCR antes do upload.'
        : 'Arquivo sem conteúdo legível para indexação.',
    })
  }
  if (rawContent.length > 200000) {
    rawContent = rawContent.slice(0, 200000)
  }

  return createKnowledgeSourceInternal({
    request,
    reply,
    source_type: 'FILE',
    display_name: displayName,
    raw_content: rawContent,
    source_content_type: sourceContentType,
    agent_id: agentId,
  })
}

export async function deleteKnowledgeSource(
  request: FastifyRequest,
  reply: FastifyReply,
) {
  if (!request.user?.tenant_id) return invalidScope(reply)
  const scope = buildScope(request.user)
  const where = buildTenantCompanyWhere(scope)
  const { id: knowledgeBaseId, sourceId } = request.params as {
    id: string
    sourceId: string
  }

  const source = await prisma.knowledgeSource.findFirst({
    where: {
      id: sourceId,
      knowledge_base_id: knowledgeBaseId,
      ...where,
      deleted_at: null,
    },
  })
  if (!source)
    return reply
      .status(404)
      .send({ message: 'Fonte de conhecimento não encontrada.' })

  const deletedAt = new Date()
  await prisma.$transaction([
    prisma.knowledgeChunk.updateMany({
      where: {
        knowledge_base_id: knowledgeBaseId,
        knowledge_source_id: sourceId,
        deleted_at: null,
      },
      data: { deleted_at: deletedAt },
    }),
    prisma.ingestionJob.deleteMany({
      where: {
        knowledge_base_id: knowledgeBaseId,
        knowledge_source_id: sourceId,
      },
    }),
    prisma.knowledgeSource.update({
      where: { id: sourceId },
      data: { deleted_at: deletedAt },
    }),
  ])

  return reply.status(204).send()
}
