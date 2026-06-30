import { Agent } from '@prisma/client'
import type { RequestScope } from '@/@types/request-user'

export type AgentStatus = 'ACTIVE' | 'INACTIVE'

export interface CreateAgentData {
  tenant_id: string
  company_id?: string | null
  created_by_user_id?: string | null
  name: string
  status?: AgentStatus
  system_prompt: string
  model_config?: Record<string, unknown> | null
}

export interface UpdateAgentData {
  name?: string
  status?: AgentStatus
  system_prompt?: string
  model_config?: Record<string, unknown> | null
}

export interface ListAgentsParams {
  scope: RequestScope
  scopeTenant?: boolean
  page?: number
  pageSize?: number
}

export interface AgentsRepository {
  create(data: CreateAgentData): Promise<Agent>
  update(id: string, data: UpdateAgentData): Promise<Agent>
  findById(id: string): Promise<Agent | null>
  findByIdAndScope(id: string, scope: RequestScope, scopeTenant?: boolean): Promise<Agent | null>
  findManyByScope(params: ListAgentsParams): Promise<Agent[]>
  countByScope(scope: RequestScope, scopeTenant?: boolean): Promise<number>
  delete(id: string): Promise<void>
}
