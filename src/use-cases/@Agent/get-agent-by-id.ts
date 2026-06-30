import type { AgentsRepository } from '@/repositories/agents-repository'
import type { RequestScope } from '@/@types/request-user'
import { shouldScopeTenant } from '@/lib/scope'

interface GetAgentByIdRequest {
  scope: RequestScope
  id: string
}

export class GetAgentByIdUseCase {
  constructor(private agentsRepository: AgentsRepository) {}

  async execute(input: GetAgentByIdRequest) {
    const scopeTenant = shouldScopeTenant(input.scope)
    return this.agentsRepository.findByIdAndScope(input.id, input.scope, scopeTenant)
  }
}
