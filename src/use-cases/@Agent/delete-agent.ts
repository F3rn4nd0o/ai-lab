import type { AgentsRepository } from '@/repositories/agents-repository'
import type { RequestScope } from '@/@types/request-user'
import { shouldScopeTenant } from '@/lib/scope'

interface DeleteAgentRequest {
  scope: RequestScope
  id: string
}

export class DeleteAgentUseCase {
  constructor(private agentsRepository: AgentsRepository) {}

  async execute(input: DeleteAgentRequest) {
    const scopeTenant = shouldScopeTenant(input.scope)
    const agent = await this.agentsRepository.findByIdAndScope(input.id, input.scope, scopeTenant)
    if (!agent) return false
    await this.agentsRepository.delete(input.id)
    return true
  }
}
