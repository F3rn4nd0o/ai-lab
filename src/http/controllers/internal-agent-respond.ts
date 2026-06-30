import type { FastifyRequest, FastifyReply } from 'fastify'
import { z } from 'zod'
import { makeAgentRespondUseCase } from '@/use-cases/@Agent/factories/make-agent-respond-use-case'
import { buildScope } from '@/lib/scope'
import { getKycContext } from '@/lib/kyc-context-client'

const bodySchema = z.object({
  tenant_id: z.string().min(1),
  company_id: z.string().min(1).optional().nullable(),
  history: z.array(
    z.object({
      role: z.enum(['user', 'assistant', 'system']),
      content: z.string(),
    })
  ),
  metadata: z.record(z.unknown()).optional(),
})

/**
 * Rota interna: respond do agente com tenant_id/company_id no body (chamado por Conversations).
 * Se metadata tiver kyc_config_id ou kyc_customer_id (+ contact_phone quando aplicável), chama GET /kyc/context e injeta snippet no histórico.
 */
export async function internalAgentRespond(request: FastifyRequest, reply: FastifyReply) {
  const { id: agentId } = request.params as { id: string }
  const parsed = bodySchema.safeParse(request.body)
  if (!parsed.success) {
    return reply.status(400).send({ message: 'Dados inválidos.', issues: parsed.error.flatten() })
  }
  // Escopo tenant: chamada interna (Conversations) não tem user; agente foi resolvido por instance/KYC no mesmo tenant.
  const scope = buildScope({
    tenant_id: parsed.data.tenant_id,
    company_id: parsed.data.company_id ?? null,
    user_id: '',
    role: 'OPERATOR',
  })
  let history = parsed.data.history
  const meta = parsed.data.metadata ?? {}
  const kycConfigId = (meta.kyc_config_id ?? meta.kyc_campaign_id) as string | undefined
  const kycCustomerId = meta.kyc_customer_id as string | undefined
  const contactPhone = (meta.contact_phone ?? meta.from ?? meta.contact) as string | undefined
  const hasKycTrigger = kycConfigId || kycCustomerId
  const hasContact = contactPhone && typeof contactPhone === 'string'
  if (hasKycTrigger && (kycCustomerId || hasContact)) {
    const kycContext = await getKycContext({
      tenant_id: parsed.data.tenant_id,
      contact_phone: contactPhone ?? '',
      kyc_config_id: kycConfigId ?? null,
      kyc_customer_id: kycCustomerId ?? null,
    })
    if (kycContext?.kyc_prompt_snippet) {
      const snippet = kycContext.kyc_prompt_snippet.slice(0, 400)
      const systemContent =
        '[Contexto KYC deste contato. Use-o para responder quando pedirem o link de KYC ou o status; informe o link/status que consta abaixo. Envie o link apenas uma vez, como URL pura (ex.: https://...), sem usar markdown tipo [texto](url). Não use nem invente dados de outros contatos.] ' +
        snippet
      history = [
        { role: 'system' as const, content: systemContent.slice(0, 650) },
        ...history,
      ]
    }
  }
  const result = await makeAgentRespondUseCase().execute({
    scope,
    agent_id: agentId,
    history,
    metadata: parsed.data.metadata,
  })
  return reply.send(result)
}
