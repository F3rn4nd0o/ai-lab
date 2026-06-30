import type { AgentsRepository, CreateAgentData } from '@/repositories/agents-repository'
import type { RequestScope } from '@/@types/request-user'
import { isAdminRole } from '@/lib/scope'

interface CreateAgentRequest {
  scope: RequestScope
  name: string
  status?: 'ACTIVE' | 'INACTIVE'
  system_prompt: string
  model_config?: Record<string, unknown> | null
  company_id?: string | null
}

export class CreateAgentUseCase {
  constructor(private agentsRepository: AgentsRepository) {}

  async execute(input: CreateAgentRequest) {
    const canSetCompany = input.company_id != null && isAdminRole(input.scope)
    const company_id = canSetCompany ? input.company_id : (input.scope.company_id ?? null)

    const data: CreateAgentData = {
      tenant_id: input.scope.tenant_id,
      company_id,
      created_by_user_id: input.scope.user_id,
      name: input.name.trim(),
      status: input.status ?? 'ACTIVE',
      system_prompt: input.system_prompt,
      model_config: input.model_config ?? null,
    }
    return this.agentsRepository.create(data)
  }
}
