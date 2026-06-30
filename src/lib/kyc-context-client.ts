import { env } from '@/env'
import { getInternalToken } from '@/lib/internal-token'

export interface KycContextResult {
  legimituz_url: string | null
  customer_status: string | null
  kyc_prompt_snippet: string
  kyc_customer_id: string | null
}

/**
 * Chama KYC GET /kyc/internal/context para obter contexto (link, status, snippet).
 * Retorna null se KYC não configurado ou sem token.
 */
export async function getKycContext(params: {
  tenant_id: string
  contact_phone: string
  kyc_config_id?: string | null
  kyc_customer_id?: string | null
}): Promise<KycContextResult | null> {
  const baseUrl = env.KYC_SERVICE_URL?.replace(/\/$/, '')
  if (!baseUrl) return null
  const token = await getInternalToken()
  if (!token) return null
  const q = new URLSearchParams({ tenant_id: params.tenant_id })
  if (params.contact_phone) q.set('contact_phone', params.contact_phone)
  if (params.kyc_config_id) q.set('kyc_config_id', params.kyc_config_id)
  if (params.kyc_customer_id) q.set('kyc_customer_id', params.kyc_customer_id)
  const res = await fetch(`${baseUrl}/api/v2/kyc/internal/context?${q.toString()}`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  if (!res.ok) return null
  return res.json() as Promise<KycContextResult>
}
