import { FastifyReply, FastifyRequest } from 'fastify'
import { createRemoteJWKSet, jwtVerify } from 'jose'
import { env } from '@/env'

const JWKS = env.JWKS_URI ? createRemoteJWKSet(new URL(env.JWKS_URI)) : null

export async function verifyInternalJWT(request: FastifyRequest, reply: FastifyReply) {
  if (!JWKS) {
    return reply.status(503).send({ message: 'JWKS não configurado.' })
  }
  const auth = request.headers.authorization
  const token = auth?.startsWith('Bearer ') ? auth.slice(7) : null
  if (!token) {
    return reply.status(401).send({ message: 'Não autorizado. Use Authorization: Bearer <token>.' })
  }
  try {
    const { payload } = await jwtVerify(token, JWKS, { algorithms: ['RS256'] })
    const aud = payload.aud
    const audience = Array.isArray(aud) ? aud : aud ? [aud] : []
    if (!audience.includes('internal')) {
      return reply.status(403).send({ message: 'Token sem aud=internal.' })
    }
    (request as FastifyRequest & { internalClientId?: string }).internalClientId = payload.sub as string
  } catch {
    return reply.status(401).send({ message: 'Não autorizado.' })
  }
}
