import type { AgentsRepository, UpdateAgentData } from '@/repositories/agents-repository'
import type { RequestScope } from '@/@types/request-user'
import { shouldScopeTenant } from '@/lib/scope'

interface UpdateAgentRequest {
  scope: RequestScope
  id: string
  name?: string
  status?: 'ACTIVE' | 'INACTIVE'
  system_prompt?: string
  model_config?: Record<string, unknown> | null
}

export class UpdateAgentUseCase {
  constructor(private agentsRepository: AgentsRepository) {}

  async execute(input: UpdateAgentRequest) {
    const scopeTenant = shouldScopeTenant(input.scope)
    const agent = await this.agentsRepository.findByIdAndScope(input.id, input.scope, scopeTenant)
    if (!agent) return null

    const data: UpdateAgentData = {
      ...(input.name !== undefined && { name: input.name }),
      ...(input.status !== undefined && { status: input.status }),
      ...(input.system_prompt !== undefined && { system_prompt: input.system_prompt }),
      ...(input.model_config !== undefined && { model_config: input.model_config }),
    }
    return this.agentsRepository.update(input.id, data)
  }
}
