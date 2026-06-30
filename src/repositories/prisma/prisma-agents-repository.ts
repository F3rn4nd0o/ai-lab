import { prisma } from '@/lib/prisma'
import { resourceVisibilityWhere, isResourceInScope } from '@/lib/scope'
import type { RequestScope } from '@/@types/request-user'
import { Prisma } from '@prisma/client'
import type {
  AgentsRepository,
  CreateAgentData,
  UpdateAgentData,
  ListAgentsParams,
} from '../agents-repository'

export class PrismaAgentsRepository implements AgentsRepository {
  private mapModelConfigToJson(
    modelConfig: Record<string, unknown> | null | undefined
  ): Prisma.InputJsonValue | Prisma.NullableJsonNullValueInput | undefined {
    if (modelConfig === undefined) return undefined
    if (modelConfig === null) return Prisma.JsonNull
    return modelConfig as Prisma.InputJsonValue
  }

  async create(data: CreateAgentData) {
    return prisma.agent.create({
      data: {
        tenant_id: data.tenant_id,
        company_id: data.company_id ?? null,
        created_by_user_id: data.created_by_user_id ?? null,
        name: data.name.trim(),
        status: (data.status as 'ACTIVE' | 'INACTIVE') ?? 'ACTIVE',
        system_prompt: data.system_prompt,
        model_config: this.mapModelConfigToJson(data.model_config),
      },
    })
  }

  async update(id: string, data: UpdateAgentData) {
    return prisma.agent.update({
      where: { id },
      data: {
        ...(data.name !== undefined && { name: data.name.trim() }),
        ...(data.status !== undefined && { status: data.status }),
        ...(data.system_prompt !== undefined && { system_prompt: data.system_prompt }),
        ...(data.model_config !== undefined && { model_config: this.mapModelConfigToJson(data.model_config) }),
      },
    })
  }

  async findById(id: string) {
    return prisma.agent.findUnique({ where: { id } })
  }

  async findByIdAndScope(id: string, scope: RequestScope, scopeTenant?: boolean) {
    const agent = await prisma.agent.findUnique({ where: { id } })
    if (!agent) return null
    return isResourceInScope(agent, scope, scopeTenant) ? agent : null
  }

  async findManyByScope(params: ListAgentsParams) {
    const { scope, scopeTenant, page = 1, pageSize = 10 } = params
    const where = resourceVisibilityWhere(scope, scopeTenant)
    return prisma.agent.findMany({
      where,
      orderBy: { updated_at: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    })
  }

  async countByScope(scope: RequestScope, scopeTenant?: boolean) {
    const where = resourceVisibilityWhere(scope, scopeTenant)
    return prisma.agent.count({ where })
  }

  async delete(id: string) {
    await prisma.agent.delete({ where: { id } })
  }
}
