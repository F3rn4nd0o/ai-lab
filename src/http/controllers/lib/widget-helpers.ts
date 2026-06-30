import type { FastifyRequest } from 'fastify'
import { prisma } from '@/lib/prisma'
import { env } from '@/env'
import type { WidgetThemeConfigTokenPayload } from '@/lib/widget-embed-token'

const widgetRateLimitStore = new Map<string, number[]>()
const WIDGET_RATE_LIMIT_WINDOW_MS = 60_000
const WIDGET_RATE_LIMIT_MAX_REQUESTS = 40
const widgetMetrics = {
  total: 0,
  success: 0,
  error4xx: new Map<string, number>(),
  error5xx: 0,
  blockedByOrigin: 0,
  blockedByReplay: 0,
  blockedByRateLimit: 0,
  latencies: [] as number[],
}

export function normalizeOriginHeader(
  origin: string | string[] | undefined,
): string | null {
  if (!origin) return null
  const value = Array.isArray(origin) ? origin[0] : origin
  const normalized = value?.trim()
  return normalized ? normalized : null
}

export function normalizeAllowedOrigins(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.map((item) => String(item).trim()).filter(Boolean)
}

export function isLoopbackOrigin(origin: string): boolean {
  try {
    const parsed = new URL(origin)
    const hostname = parsed.hostname.toLowerCase()
    return (
      hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1'
    )
  } catch {
    return false
  }
}

export function isOriginAllowedForWidget(
  origin: string | null,
  allowedOrigins: string[],
): boolean {
  if (!origin) return true
  if (allowedOrigins.length === 0) return true
  if (allowedOrigins.includes(origin)) return true
  if (env.NODE_ENV === 'dev' && isLoopbackOrigin(origin)) return true
  return false
}

export function pickWidgetThemeConfig(
  channelConfig: Record<string, unknown> | null | undefined,
): WidgetThemeConfigTokenPayload {
  if (!channelConfig) return {}
  const raw = channelConfig as Record<string, unknown>
  const primaryColor =
    typeof raw.primary_color === 'string' ? raw.primary_color.trim() : null
  const position =
    raw.position === 'left' || raw.position === 'right' ? raw.position : null
  const theme =
    raw.theme === 'dark' || raw.theme === 'light' ? raw.theme : null
  const chatTitle =
    typeof raw.chat_title === 'string' ? raw.chat_title.trim() : null
  const welcomeMessage =
    typeof raw.welcome_message === 'string' ? raw.welcome_message.trim() : null
  return {
    primary_color: primaryColor || null,
    position,
    theme,
    chat_title: chatTitle || null,
    welcome_message: welcomeMessage || null,
  }
}

export function enforceWidgetRateLimit(key: string): boolean {
  const now = Date.now()
  const entries = widgetRateLimitStore.get(key) ?? []
  const active = entries.filter(
    (timestamp) => now - timestamp <= WIDGET_RATE_LIMIT_WINDOW_MS,
  )
  if (active.length >= WIDGET_RATE_LIMIT_MAX_REQUESTS) {
    widgetRateLimitStore.set(key, active)
    return false
  }
  active.push(now)
  widgetRateLimitStore.set(key, active)
  return true
}

export function readTenantRetentionDays(
  tenantConfig: Record<string, unknown> | null | undefined,
): number {
  const value =
    typeof tenantConfig?.retention_days === 'number'
      ? tenantConfig.retention_days
      : env.WIDGET_RETENTION_DAYS_DEFAULT
  const min = env.WIDGET_RETENTION_DAYS_MIN
  const max = env.WIDGET_RETENTION_DAYS_MAX
  return Math.min(max, Math.max(min, Math.trunc(value)))
}

export function expireAtFromNow(days: number): Date {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000)
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const index = Math.min(
    sorted.length - 1,
    Math.floor((p / 100) * sorted.length),
  )
  return sorted[index] ?? 0
}

function pushWidgetMetricLatency(latencyMs: number): void {
  widgetMetrics.latencies.push(latencyMs)
  if (widgetMetrics.latencies.length > 1000) {
    widgetMetrics.latencies.splice(0, widgetMetrics.latencies.length - 1000)
  }
}

export function increment4xxMetric(errorCode: string): void {
  const current = widgetMetrics.error4xx.get(errorCode) ?? 0
  widgetMetrics.error4xx.set(errorCode, current + 1)
}

export function logWidgetRequest(params: {
  request: FastifyRequest
  agent_id: string | null
  tenant_id: string | null
  origin: string | null
  status_code: number
  error_code?: string | null
  latency_ms: number
  session_id?: string | null
}) {
  const payload = {
    event: 'widget.respond',
    agent_id: params.agent_id,
    tenant_id: params.tenant_id,
    origin: params.origin,
    status_code: params.status_code,
    error_code: params.error_code ?? null,
    latency_ms: params.latency_ms,
    session_id: params.session_id ?? null,
    metrics: {
      total: widgetMetrics.total,
      success: widgetMetrics.success,
      error4xx: Object.fromEntries(widgetMetrics.error4xx),
      error5xx: widgetMetrics.error5xx,
      blockedByOrigin: widgetMetrics.blockedByOrigin,
      blockedByReplay: widgetMetrics.blockedByReplay,
      blockedByRateLimit: widgetMetrics.blockedByRateLimit,
      p50_ms: percentile(widgetMetrics.latencies, 50),
      p95_ms: percentile(widgetMetrics.latencies, 95),
    },
  }
  params.request.log.info(payload)
}

export function buildMemorySummary(
  messages: Array<{ role: string; content: string }>,
): string {
  const maxChars = env.WIDGET_MEMORY_SUMMARY_CHAR_LIMIT
  const lines = messages.slice(-20).map((item) => {
    const label =
      item.role === 'user'
        ? 'Usuário'
        : item.role === 'assistant'
          ? 'Assistente'
          : 'Sistema'
    return `${label}: ${item.content.replace(/\s+/g, ' ').slice(0, 180)}`
  })
  return lines.join('\n').slice(0, maxChars)
}

export function recordWidgetRequestStart(): void {
  widgetMetrics.total += 1
}

export function recordWidgetSuccess(): void {
  widgetMetrics.success += 1
}

export function recordWidgetError5xx(): void {
  widgetMetrics.error5xx += 1
}

export function recordWidgetBlockedByOrigin(): void {
  widgetMetrics.blockedByOrigin += 1
}

export function recordWidgetBlockedByReplay(): void {
  widgetMetrics.blockedByReplay += 1
}

export function recordWidgetBlockedByRateLimit(): void {
  widgetMetrics.blockedByRateLimit += 1
}

export function recordWidgetLatency(latencyMs: number): void {
  pushWidgetMetricLatency(latencyMs)
}

async function cleanupExpiredWidgetData() {
  const now = new Date()
  await prisma.$transaction([
    prisma.widgetChatMessage.deleteMany({
      where: {
        session: {
          OR: [{ expires_at: { lt: now } }, { deleted_at: { not: null } }],
        },
      },
    }),
    prisma.widgetChatSession.deleteMany({
      where: {
        OR: [{ expires_at: { lt: now } }, { deleted_at: { not: null } }],
      },
    }),
    prisma.widgetReplayNonce.deleteMany({
      where: { expires_at: { lt: now } },
    }),
  ])
}

let cleanupTimer: NodeJS.Timeout | null = null

export function ensureWidgetCleanupScheduler() {
  if (cleanupTimer) return
  const intervalMs = env.WIDGET_CLEANUP_INTERVAL_MINUTES * 60 * 1000
  cleanupTimer = setInterval(() => {
    void cleanupExpiredWidgetData().catch(() => {
      // mantém scheduler resiliente
    })
  }, intervalMs)
}
