import { env } from '@/env'

let cachedToken: { token: string; expiresAt: number } | null = null
const SKEW_SEC = 60

async function getInternalToken(): Promise<string> {
  const authUrl = env.AUTH_SERVICE_URL?.replace(/\/$/, '')
  const clientId = env.INTERNAL_CLIENT_ID
  const clientSecret = env.INTERNAL_CLIENT_SECRET
  if (!authUrl || !clientId || !clientSecret) {
    throw new Error('AI: AUTH_SERVICE_URL, INTERNAL_CLIENT_ID e INTERNAL_CLIENT_SECRET são obrigatórios para token interno.')
  }
  const now = Math.floor(Date.now() / 1000)
  if (cachedToken && cachedToken.expiresAt > now + SKEW_SEC) {
    return cachedToken.token
  }
  const res = await fetch(`${authUrl}/api/v2/auth/internal/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: clientId, client_secret: clientSecret }),
  })
  if (!res.ok) {
    const text = await res.text()
    throw new Error(`Auth internal token: ${res.status} ${text}`)
  }
  const data = (await res.json()) as { access_token: string; expires_in: number }
  cachedToken = { token: data.access_token, expiresAt: now + data.expires_in }
  return data.access_token
}

/**
 * Obtém credenciais de integração do Auth (escopo: user > company > tenant).
 * Retorna null se Auth não configurado, 404 ou sem credenciais para o escopo.
 */
export async function getIntegrationCredentials(
  provider_key: 'LEGITIMUZ' | 'OPENAI',
  tenant_id: string,
  company_id: string | null,
  user_id: string | null
): Promise<Record<string, unknown> | null> {
  if (!env.AUTH_SERVICE_URL || !env.INTERNAL_CLIENT_ID || !env.INTERNAL_CLIENT_SECRET) {
    return null
  }
  try {
    const token = await getInternalToken()
    const authUrl = env.AUTH_SERVICE_URL.replace(/\/$/, '')
    const params = new URLSearchParams({
      provider_key,
      tenant_id,
      ...(company_id && { company_id }),
      ...(user_id && { user_id }),
    })
    const res = await fetch(
      `${authUrl}/api/v2/auth/internal/integration-credentials?${params}`,
      { headers: { Authorization: `Bearer ${token}` } }
    )
    if (res.status === 404 || !res.ok) return null
    const data = (await res.json()) as Record<string, unknown>
    return data
  } catch {
    return null
  }
}
