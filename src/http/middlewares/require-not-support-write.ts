import { FastifyReply, FastifyRequest } from 'fastify'

const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

export async function requireNotSupportWrite(
  request: FastifyRequest,
  reply: FastifyReply,
) {
  const supportMode = request.headers['x-support-mode']
  if (supportMode !== 'read-only') return
  const forwardedBy = String(request.headers['x-forwarded-by'] ?? '').toLowerCase().trim()
  if (forwardedBy !== 'bff') {
    return reply.status(403).send({ message: 'Headers de suporte aceitos apenas via BFF.' })
  }
  if (!WRITE_METHODS.has(request.method.toUpperCase())) return
  return reply.status(405).send({
    message: 'Modo suporte permite apenas leitura.',
    supportMode: 'read-only',
  })
}

