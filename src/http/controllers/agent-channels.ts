import type { FastifyReply, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { buildScope } from '@/lib/scope'
import { buildTenantCompanyWhere } from '@/lib/scope-where'
import { invalidScope, toPrismaJsonInput } from './lib/controller-scope'

const upsertChannelSchema = z.object({
  channel_type: z.enum([
    'WHATSAPP_UNOFFICIAL',
    'WHATSAPP_OFFICIAL',
    'WEB_WIDGET',
  ]),
  channel_label: z.string().max(120).optional().nullable(),
  channel_reference_id: z.string().max(255).optional().nullable(),
  is_enabled: z.boolean().optional(),
  priority_order: z.number().int().min(1).max(99).optional(),
  channel_config: z.record(z.unknown()).optional().nullable(),
})

const resolveAgentByChannelInstanceQuerySchema = z.object({
  tenant_id: z.string().uuid(),
  channel: z.enum(['WHATSAPP_UNOFFICIAL', 'WHATSAPP_OFFICIAL', 'WEB_WIDGET']),
  instance_id: z.string().min(1),
})

export async function listAgentChannels(
  request: FastifyRequest,
  reply: FastifyReply,
) {
  if (!request.user?.tenant_id) return invalidScope(reply)
  const scope = buildScope(request.user)
  const where = buildTenantCompanyWhere(scope)
  const { id: agentId } = request.params as { id: string }
  const channels = await prisma.agentChannelBinding.findMany({
    where: { ...where, agent_id: agentId },
    orderBy: [{ priority_order: 'asc' }, { created_at: 'asc' }],
  })
  return reply.send({ channels })
}

export async function resolveAgentByChannelInstanceInternal(
  request: FastifyRequest,
  reply: FastifyReply,
) {
  const parse = resolveAgentByChannelInstanceQuerySchema.safeParse(
    request.query,
  )
  if (!parse.success) {
    return reply
      .status(400)
      .send({ message: 'Query inválida.', issues: parse.error.flatten() })
  }

  const { tenant_id, channel, instance_id } = parse.data
  request.log.info({
    event: 'ai.internal.channels.resolve.request',
    tenant_id,
    channel,
    instance_id,
  })

  const bindings = await prisma.agentChannelBinding.findMany({
    where: {
      tenant_id,
      channel_type: channel,
      is_enabled: true,
    },
    orderBy: [{ priority_order: 'asc' }, { updated_at: 'desc' }],
    select: {
      id: true,
      agent_id: true,
      company_id: true,
      channel_type: true,
      channel_config: true,
      priority_order: true,
      updated_at: true,
    },
  })

  const matched = bindings.filter((binding) => {
    const config = binding.channel_config as
      | { instance_ids?: unknown }
      | null
      | undefined
    const instanceIds = Array.isArray(config?.instance_ids)
      ? config.instance_ids.map((entry) => String(entry))
      : []
    return instanceIds.includes(instance_id)
  })

  if (matched.length > 1) {
    request.log.warn({
      event: 'ai.internal.channels.resolve.ambiguous',
      tenant_id,
      channel,
      instance_id,
      matched_count: matched.length,
      matched_binding_ids: matched.map((item) => item.id),
      matched_agent_ids: matched.map((item) => item.agent_id),
    })
  }

  const winner = matched[0] ?? null
  const response = winner
    ? {
        agent_id: winner.agent_id,
        company_id: winner.company_id ?? null,
        channel: winner.channel_type,
        source: 'ai_channel_binding' as const,
      }
    : {
        agent_id: null,
        company_id: null,
        channel: null,
        source: null,
      }

  request.log.info({
    event: 'ai.internal.channels.resolve.result',
    tenant_id,
    channel,
    instance_id,
    agent_id: response.agent_id,
    source: response.source,
  })
  return reply.send(response)
}

export async function upsertAgentChannel(
  request: FastifyRequest,
  reply: FastifyReply,
) {
  if (!request.user?.tenant_id) return invalidScope(reply)
  const parse = upsertChannelSchema.safeParse(request.body)
  if (!parse.success)
    return reply
      .status(400)
      .send({ message: 'Dados inválidos.', issues: parse.error.flatten() })
  const scope = buildScope(request.user)
  const where = buildTenantCompanyWhere(scope)
  const { id: agentId } = request.params as { id: string }
  request.log.info({
    event: 'ai.agent.channel.upsert.request',
    agent_id: agentId,
    tenant_id: scope.tenant_id,
    channel_type: parse.data.channel_type,
    is_enabled: parse.data.is_enabled ?? true,
    has_reference_id: Boolean(parse.data.channel_reference_id),
    channel_config_keys: parse.data.channel_config
      ? Object.keys(parse.data.channel_config)
      : [],
  })
  const agent = await prisma.agent.findFirst({
    where: { id: agentId, ...where, deleted_at: null },
  })
  if (!agent)
    return reply.status(404).send({ message: 'Agente não encontrado.' })

  const existing = await prisma.agentChannelBinding.findFirst({
    where: {
      ...where,
      agent_id: agentId,
      channel_type: parse.data.channel_type,
    },
  })

  const channel = existing
    ? await prisma.agentChannelBinding.update({
        where: { id: existing.id },
        data: {
          channel_label: parse.data.channel_label ?? null,
          channel_reference_id: parse.data.channel_reference_id ?? null,
          is_enabled: parse.data.is_enabled ?? true,
          priority_order: parse.data.priority_order ?? existing.priority_order,
          channel_config: toPrismaJsonInput(parse.data.channel_config ?? null),
        },
      })
    : await prisma.agentChannelBinding.create({
        data: {
          tenant_id: scope.tenant_id,
          company_id: scope.company_id,
          created_by_user_id: scope.user_id,
          agent_id: agentId,
          channel_type: parse.data.channel_type,
          channel_label: parse.data.channel_label ?? null,
          channel_reference_id: parse.data.channel_reference_id ?? null,
          is_enabled: parse.data.is_enabled ?? true,
          priority_order: parse.data.priority_order ?? 1,
          channel_config: toPrismaJsonInput(parse.data.channel_config ?? null),
        },
      })

  request.log.info({
    event: 'ai.agent.channel.upsert.success',
    agent_id: agentId,
    tenant_id: scope.tenant_id,
    channel_type: channel.channel_type,
    channel_id: channel.id,
    is_enabled: channel.is_enabled,
  })
  return reply.send(channel)
}

export async function deleteAgentChannel(
  request: FastifyRequest,
  reply: FastifyReply,
) {
  if (!request.user?.tenant_id) return invalidScope(reply)
  const scope = buildScope(request.user)
  const where = buildTenantCompanyWhere(scope)
  const { id: agentId, channelId } = request.params as {
    id: string
    channelId: string
  }
  const channel = await prisma.agentChannelBinding.findFirst({
    where: { id: channelId, agent_id: agentId, ...where },
  })
  if (!channel)
    return reply.status(404).send({ message: 'Canal não encontrado.' })
  await prisma.agentChannelBinding.delete({ where: { id: channelId } })
  return reply.status(204).send()
}
