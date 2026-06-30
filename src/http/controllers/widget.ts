import type { FastifyReply, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { buildScope } from '@/lib/scope'
import { buildTenantCompanyWhere } from '@/lib/scope-where'
import { estimateTokenCount } from '@/lib/token-estimator'
import { env } from '@/env'
import {
  signWidgetEmbedToken,
  verifyWidgetEmbedToken,
} from '@/lib/widget-embed-token'
import { makeAgentRespondUseCase } from '@/use-cases/@Agent/factories/make-agent-respond-use-case'
import { invalidScope } from './lib/controller-scope'
import {
  buildMemorySummary,
  enforceWidgetRateLimit,
  expireAtFromNow,
  increment4xxMetric,
  isLoopbackOrigin,
  isOriginAllowedForWidget,
  logWidgetRequest,
  normalizeAllowedOrigins,
  normalizeOriginHeader,
  pickWidgetThemeConfig,
  readTenantRetentionDays,
  recordWidgetBlockedByOrigin,
  recordWidgetBlockedByRateLimit,
  recordWidgetBlockedByReplay,
  recordWidgetError5xx,
  recordWidgetLatency,
  recordWidgetRequestStart,
  recordWidgetSuccess,
} from './lib/widget-helpers'

const widgetRespondSchema = z.object({
  embed_token: z.string().min(10),
  message: z.string().min(1).max(32000),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant', 'system']),
        content: z.string().min(1).max(32000),
      }),
    )
    .optional()
    .default([]),
  session_id: z.string().max(120).optional().nullable(),
  metadata: z.record(z.unknown()).optional(),
})

const widgetSessionsListQuerySchema = z.object({
  embed_token: z.string().min(10),
  page: z.coerce.number().int().min(1).default(1),
  page_size: z.coerce.number().int().min(1).max(20).default(10),
})

const widgetSessionMessagesQuerySchema = z.object({
  embed_token: z.string().min(10),
  page_size: z.coerce.number().int().min(1).max(200).default(120),
})

export { ensureWidgetCleanupScheduler } from './lib/widget-helpers'

export async function getAgentWidgetConfig(
  request: FastifyRequest,
  reply: FastifyReply,
) {
  if (!request.user?.tenant_id) return invalidScope(reply)
  const scope = buildScope(request.user)
  const where = buildTenantCompanyWhere(scope)
  const { id: agentId } = request.params as { id: string }
  const agent = await prisma.agent.findFirst({
    where: { ...where, id: agentId, deleted_at: null },
  })
  if (!agent)
    return reply.status(404).send({ message: 'Agente não encontrado.' })
  const channel = await prisma.agentChannelBinding.findFirst({
    where: { ...where, agent_id: agentId, channel_type: 'WEB_WIDGET' },
  })
  const channelConfig = (channel?.channel_config ?? null) as Record<
    string,
    unknown
  > | null
  const allowedOrigins = normalizeAllowedOrigins(
    channelConfig?.allowed_origins,
  )
  const retentionDays = readTenantRetentionDays(channelConfig)
  const themeConfig = pickWidgetThemeConfig(channelConfig)
  const embedToken = await signWidgetEmbedToken({
    sub: agentId,
    tenant_id: scope.tenant_id,
    company_id: scope.company_id,
    allowed_origins: allowedOrigins,
    retention_days: retentionDays,
    theme_config: themeConfig,
  })
  const snippet = `<script src="${env.WIDGET_SCRIPT_URL}" data-embed-token="${embedToken}"></script>`
  return reply.send({
    channel,
    embed_token: embedToken,
    allowed_origins: allowedOrigins,
    retention_days: retentionDays,
    theme_config: themeConfig,
    respond_url: env.WIDGET_RESPOND_URL,
    snippet,
  })
}

export async function widgetRespond(
  request: FastifyRequest,
  reply: FastifyReply,
) {
  const startedAt = Date.now()
  recordWidgetRequestStart()
  const parse = widgetRespondSchema.safeParse(request.body)
  if (!parse.success) {
    increment4xxMetric('invalid_payload')
    const latency = Date.now() - startedAt
    recordWidgetLatency(latency)
    logWidgetRequest({
      request,
      agent_id: null,
      tenant_id: null,
      origin: normalizeOriginHeader(request.headers.origin),
      status_code: 400,
      error_code: 'invalid_payload',
      latency_ms: latency,
      session_id: null,
    })
    return reply
      .status(400)
      .send({ message: 'Dados inválidos.', issues: parse.error.flatten() })
  }

  let decoded: Awaited<ReturnType<typeof verifyWidgetEmbedToken>>
  try {
    decoded = await verifyWidgetEmbedToken(parse.data.embed_token)
  } catch {
    increment4xxMetric('invalid_token')
    const latency = Date.now() - startedAt
    recordWidgetLatency(latency)
    logWidgetRequest({
      request,
      agent_id: null,
      tenant_id: null,
      origin: normalizeOriginHeader(request.headers.origin),
      status_code: 401,
      error_code: 'invalid_token',
      latency_ms: latency,
      session_id: parse.data.session_id ?? null,
    })
    return reply
      .status(401)
      .send({ message: 'Embed token inválido ou expirado.' })
  }

  if (!decoded.agent_id || !decoded.tenant_id || !decoded.jti) {
    increment4xxMetric('invalid_token_claims')
    const latency = Date.now() - startedAt
    recordWidgetLatency(latency)
    logWidgetRequest({
      request,
      agent_id: decoded.agent_id || null,
      tenant_id: decoded.tenant_id || null,
      origin: normalizeOriginHeader(request.headers.origin),
      status_code: 401,
      error_code: 'invalid_token_claims',
      latency_ms: latency,
      session_id: parse.data.session_id ?? null,
    })
    return reply.status(401).send({ message: 'Embed token inválido.' })
  }

  const origin = normalizeOriginHeader(request.headers.origin)
  if (!isOriginAllowedForWidget(origin, decoded.allowed_origins)) {
    recordWidgetBlockedByOrigin()
    increment4xxMetric('origin_not_allowed')
    const latency = Date.now() - startedAt
    recordWidgetLatency(latency)
    logWidgetRequest({
      request,
      agent_id: decoded.agent_id,
      tenant_id: decoded.tenant_id,
      origin,
      status_code: 403,
      error_code: 'origin_not_allowed',
      latency_ms: latency,
      session_id: parse.data.session_id ?? null,
    })
    return reply
      .status(403)
      .send({ message: 'Origem não permitida para este widget.' })
  }

  const nonceExpiresAt = new Date(
    ((decoded.exp ?? Math.floor(Date.now() / 1000) + 900) + 60) * 1000,
  )
  const existingNonce = await prisma.widgetReplayNonce.findUnique({
    where: {
      jti_tenant_id_agent_id: {
        jti: decoded.jti,
        tenant_id: decoded.tenant_id,
        agent_id: decoded.agent_id,
      },
    },
  })
  if (!existingNonce) {
    await prisma.widgetReplayNonce.create({
      data: {
        jti: decoded.jti,
        tenant_id: decoded.tenant_id,
        company_id: decoded.company_id,
        agent_id: decoded.agent_id,
        origin,
        first_ip: request.ip || null,
        expires_at: nonceExpiresAt,
      },
    })
  } else {
    const nonceExpired = existingNonce.expires_at.getTime() < Date.now()
    const replayByOrigin =
      existingNonce.origin &&
      origin &&
      existingNonce.origin !== origin &&
      !(
        env.NODE_ENV === 'dev' &&
        isLoopbackOrigin(existingNonce.origin) &&
        isLoopbackOrigin(origin)
      )
    if (nonceExpired || replayByOrigin) {
      recordWidgetBlockedByReplay()
      increment4xxMetric('replay_detected')
      const latency = Date.now() - startedAt
      recordWidgetLatency(latency)
      logWidgetRequest({
        request,
        agent_id: decoded.agent_id,
        tenant_id: decoded.tenant_id,
        origin,
        status_code: 409,
        error_code: 'replay_detected',
        latency_ms: latency,
        session_id: parse.data.session_id ?? null,
      })
      return reply
        .status(409)
        .send({ message: 'Token em situação de replay.' })
    }
    await prisma.widgetReplayNonce.update({
      where: { id: existingNonce.id },
      data: {
        hit_count: { increment: 1 },
        last_seen_at: new Date(),
        expires_at: nonceExpiresAt,
      },
    })
  }

  const ip = request.ip || 'unknown'
  const rateKey = `${decoded.jti}:${ip}`
  if (!enforceWidgetRateLimit(rateKey)) {
    recordWidgetBlockedByRateLimit()
    increment4xxMetric('rate_limited')
    const latency = Date.now() - startedAt
    recordWidgetLatency(latency)
    logWidgetRequest({
      request,
      agent_id: decoded.agent_id,
      tenant_id: decoded.tenant_id,
      origin,
      status_code: 429,
      error_code: 'rate_limited',
      latency_ms: latency,
      session_id: parse.data.session_id ?? null,
    })
    return reply
      .status(429)
      .send({ message: 'Muitas requisições. Tente novamente em instantes.' })
  }

  const scope = buildScope({
    tenant_id: decoded.tenant_id,
    company_id: decoded.company_id,
    user_id: '',
    role: 'OPERATOR',
  })

  const incomingHistory = parse.data.history
    .map((item) => ({ role: item.role, content: item.content.trim() }))
    .filter((item) => item.content.length > 0)
  const message = parse.data.message.trim()
  const retentionDays = Math.min(
    env.WIDGET_RETENTION_DAYS_MAX,
    Math.max(
      env.WIDGET_RETENTION_DAYS_MIN,
      Math.trunc(decoded.retention_days ?? env.WIDGET_RETENTION_DAYS_DEFAULT),
    ),
  )
  let sessionId = parse.data.session_id?.trim() || null
  let session = sessionId
    ? await prisma.widgetChatSession.findFirst({
        where: {
          id: sessionId,
          tenant_id: decoded.tenant_id,
          agent_id: decoded.agent_id,
          deleted_at: null,
        },
      })
    : null
  if (!session) {
    session = await prisma.widgetChatSession.create({
      data: {
        tenant_id: decoded.tenant_id,
        company_id: decoded.company_id,
        agent_id: decoded.agent_id,
        origin,
        expires_at: expireAtFromNow(retentionDays),
        metadata: {
          source: 'widget_embed_token',
          kid: decoded.kid,
        },
      },
    })
  }
  sessionId = session.id

  await prisma.widgetChatMessage.create({
    data: {
      tenant_id: decoded.tenant_id,
      company_id: decoded.company_id,
      agent_id: decoded.agent_id,
      session_id: sessionId,
      role: 'USER',
      content: message,
      estimated_tokens: estimateTokenCount(message),
      metadata: {
        source: 'widget_input',
      },
    },
  })

  const dbMessages = await prisma.widgetChatMessage.findMany({
    where: { session_id: sessionId },
    orderBy: { created_at: 'asc' },
  })
  const allMessages = dbMessages.map((item) => ({
    role:
      item.role === 'ASSISTANT'
        ? ('assistant' as const)
        : item.role === 'SYSTEM'
          ? ('system' as const)
          : ('user' as const),
    content: item.content,
  }))
  const mergedHistory = [...incomingHistory, ...allMessages].filter(
    (item) => item.content.trim().length > 0,
  )
  const windowSize = env.WIDGET_HISTORY_WINDOW_MESSAGES
  const recentHistory = mergedHistory.slice(-windowSize)
  const olderHistory = mergedHistory.slice(
    0,
    Math.max(0, mergedHistory.length - windowSize),
  )
  const memorySummary =
    olderHistory.length > 0 ? buildMemorySummary(olderHistory) : null

  const historyForAgent = [
    ...(memorySummary
      ? [
          {
            role: 'system' as const,
            content:
              'Resumo de memória da conversa anterior (para contexto, não repetir literalmente):\n' +
              memorySummary,
          },
        ]
      : []),
    ...recentHistory,
  ]

  try {
    const result = await makeAgentRespondUseCase().execute({
      scope,
      agent_id: decoded.agent_id,
      history: historyForAgent,
      metadata: {
        ...(parse.data.metadata ?? {}),
        source: 'widget_embed_token',
        session_id: sessionId,
      },
    })

    await prisma.$transaction([
      prisma.widgetChatMessage.create({
        data: {
          tenant_id: decoded.tenant_id,
          company_id: decoded.company_id,
          agent_id: decoded.agent_id,
          session_id: sessionId,
          role: 'ASSISTANT',
          content: result.message,
          estimated_tokens: estimateTokenCount(result.message),
          metadata: {
            source: 'widget_output',
          },
        },
      }),
      prisma.widgetChatSession.update({
        where: { id: sessionId },
        data: {
          last_activity_at: new Date(),
          expires_at: expireAtFromNow(retentionDays),
          memory_summary: memorySummary,
        },
      }),
    ])

    recordWidgetSuccess()
    const latency = Date.now() - startedAt
    recordWidgetLatency(latency)
    logWidgetRequest({
      request,
      agent_id: decoded.agent_id,
      tenant_id: decoded.tenant_id,
      origin,
      status_code: 200,
      latency_ms: latency,
      session_id: sessionId,
    })
    return reply.send({
      message: result.message,
      session_id: sessionId,
    })
  } catch (error) {
    recordWidgetError5xx()
    request.log.error({
      event: 'widget.respond.error',
      agent_id: decoded.agent_id,
      tenant_id: decoded.tenant_id,
      session_id: sessionId,
      origin,
      error_message: error instanceof Error ? error.message : 'unknown_error',
      error_stack: error instanceof Error ? error.stack : undefined,
    })
    const latency = Date.now() - startedAt
    recordWidgetLatency(latency)
    logWidgetRequest({
      request,
      agent_id: decoded.agent_id,
      tenant_id: decoded.tenant_id,
      origin,
      status_code: 500,
      error_code: 'respond_failed',
      latency_ms: latency,
      session_id: sessionId,
    })
    throw error
  }
}

export async function listWidgetSessions(
  request: FastifyRequest,
  reply: FastifyReply,
) {
  const parse = widgetSessionsListQuerySchema.safeParse(request.query)
  if (!parse.success) {
    return reply
      .status(400)
      .send({ message: 'Query inválida.', issues: parse.error.flatten() })
  }
  let decoded: Awaited<ReturnType<typeof verifyWidgetEmbedToken>>
  try {
    decoded = await verifyWidgetEmbedToken(parse.data.embed_token)
  } catch {
    return reply
      .status(401)
      .send({ message: 'Embed token inválido ou expirado.' })
  }
  const origin = normalizeOriginHeader(request.headers.origin)
  if (!isOriginAllowedForWidget(origin, decoded.allowed_origins)) {
    return reply
      .status(403)
      .send({ message: 'Origem não permitida para este widget.' })
  }
  const skip = (parse.data.page - 1) * parse.data.page_size
  const [total, sessions] = await Promise.all([
    prisma.widgetChatSession.count({
      where: {
        tenant_id: decoded.tenant_id,
        agent_id: decoded.agent_id,
        deleted_at: null,
      },
    }),
    prisma.widgetChatSession.findMany({
      where: {
        tenant_id: decoded.tenant_id,
        agent_id: decoded.agent_id,
        deleted_at: null,
      },
      orderBy: { last_activity_at: 'desc' },
      skip,
      take: parse.data.page_size,
      select: {
        id: true,
        last_activity_at: true,
        created_at: true,
        memory_summary: true,
      },
    }),
  ])
  return reply.send({
    sessions: sessions.map((item) => ({
      id: item.id,
      created_at: item.created_at,
      last_activity_at: item.last_activity_at,
      preview: item.memory_summary?.slice(0, 180) ?? '',
    })),
    page: parse.data.page,
    page_size: parse.data.page_size,
    total,
  })
}

export async function getWidgetSessionMessages(
  request: FastifyRequest,
  reply: FastifyReply,
) {
  const parse = widgetSessionMessagesQuerySchema.safeParse(request.query)
  if (!parse.success) {
    return reply
      .status(400)
      .send({ message: 'Query inválida.', issues: parse.error.flatten() })
  }
  const { sessionId } = request.params as { sessionId: string }
  let decoded: Awaited<ReturnType<typeof verifyWidgetEmbedToken>>
  try {
    decoded = await verifyWidgetEmbedToken(parse.data.embed_token)
  } catch {
    return reply
      .status(401)
      .send({ message: 'Embed token inválido ou expirado.' })
  }
  const origin = normalizeOriginHeader(request.headers.origin)
  if (!isOriginAllowedForWidget(origin, decoded.allowed_origins)) {
    return reply
      .status(403)
      .send({ message: 'Origem não permitida para este widget.' })
  }
  const session = await prisma.widgetChatSession.findFirst({
    where: {
      id: sessionId,
      tenant_id: decoded.tenant_id,
      agent_id: decoded.agent_id,
      deleted_at: null,
    },
  })
  if (!session) {
    return reply.status(404).send({ message: 'Sessão não encontrada.' })
  }
  const messages = await prisma.widgetChatMessage.findMany({
    where: { session_id: sessionId },
    orderBy: { created_at: 'asc' },
    take: parse.data.page_size,
  })
  return reply.send({
    session: {
      id: session.id,
      created_at: session.created_at,
      last_activity_at: session.last_activity_at,
    },
    messages: messages.map((item) => ({
      id: item.id,
      role:
        item.role === 'ASSISTANT'
          ? 'assistant'
          : item.role === 'SYSTEM'
            ? 'system'
            : 'user',
      content: item.content,
      created_at: item.created_at,
    })),
  })
}
