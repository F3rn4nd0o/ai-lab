import { createHmac, timingSafeEqual } from 'node:crypto'
import { FastifyReply, FastifyRequest } from 'fastify'
import { env } from '@/env'

const MAX_DRIFT_MS = 60_000

function normalize(value: unknown): string {
  return String(value ?? '').trim()
}

function hasIdentityContext(request: FastifyRequest): boolean {
  return Boolean(
    request.headers['x-user-id'] ||
      request.headers['x-tenant-id'] ||
      request.headers['x-company-id'] ||
      request.headers['x-context-id'] ||
      request.headers['x-user-role'] ||
      request.headers['x-support-session-id'] ||
      request.headers['x-support-mode'],
  )
}

function buildPayload(request: FastifyRequest, trustedTs: string): string {
  return [
    trustedTs,
    normalize(request.headers['x-user-id']),
    normalize(request.headers['x-tenant-id']),
    normalize(request.headers['x-company-id']),
    normalize(request.headers['x-context-id']),
    normalize(request.headers['x-user-role']),
    normalize(request.headers['x-support-session-id']),
    normalize(request.headers['x-support-mode']),
    normalize(request.headers['x-support-viewer-user-id']),
    normalize(request.headers['x-support-target-user-id']),
    normalize(request.headers['x-support-target-role']),
    normalize(request.headers['x-forwarded-by']),
  ].join('|')
}

function compareHex(expected: string, received: string): boolean {
  const a = Buffer.from(expected, 'hex')
  const b = Buffer.from(received, 'hex')
  if (a.length !== b.length) return false
  return timingSafeEqual(a, b)
}

export async function requireTrustedContextSignature(
  request: FastifyRequest,
  reply: FastifyReply,
) {
  if (!hasIdentityContext(request)) return
  const secret = env.TRUSTED_CONTEXT_SECRET?.trim()
  if (!secret) {
    return reply.status(503).send({ message: 'TRUSTED_CONTEXT_SECRET nao configurado.' })
  }
  const forwardedBy = normalize(request.headers['x-forwarded-by']).toLowerCase()
  if (forwardedBy !== 'bff') {
    return reply.status(403).send({ message: 'Contexto de identidade aceito apenas via BFF.' })
  }
  const trustedTs = normalize(request.headers['x-trusted-ts'])
  const trustedSignature = normalize(request.headers['x-trusted-signature'])
  if (!trustedTs || !trustedSignature) {
    return reply.status(403).send({ message: 'Assinatura de contexto ausente.' })
  }
  const tsNumber = Number(trustedTs)
  if (!Number.isFinite(tsNumber) || Math.abs(Date.now() - tsNumber) > MAX_DRIFT_MS) {
    return reply.status(403).send({ message: 'Assinatura de contexto expirada.' })
  }
  const payload = buildPayload(request, trustedTs)
  const expected = createHmac('sha256', secret).update(payload).digest('hex')
  if (!compareHex(expected, trustedSignature)) {
    return reply.status(403).send({ message: 'Assinatura de contexto invalida.' })
  }
}

