import { env } from '@/env'

let cached: { token: string; expiresAt: number } | null = null
const SKEW_SEC = 60

export async function getInternalToken(): Promise<string | null> {
  const baseUrl = env.AUTH_SERVICE_URL?.replace(/\/$/, '')
  if (!baseUrl || !env.INTERNAL_CLIENT_ID || !env.INTERNAL_CLIENT_SECRET) {
    return null
  }
  const now = Math.floor(Date.now() / 1000)
  if (cached && cached.expiresAt > now + SKEW_SEC) {
    return cached.token
  }
  const res = await fetch(`${baseUrl}/api/v2/auth/internal/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_id: env.INTERNAL_CLIENT_ID,
      client_secret: env.INTERNAL_CLIENT_SECRET,
    }),
  })
  if (!res.ok) {
    const text = await res.text()
    throw new Error(`Auth internal token failed: ${res.status} ${text}`)
  }
  const data = (await res.json()) as { access_token: string; expires_in: number }
  cached = { token: data.access_token, expiresAt: now + data.expires_in }
  return data.access_token
}
