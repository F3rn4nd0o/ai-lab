import type { AgentsRepository, ListAgentsParams } from '@/repositories/agents-repository'
import type { RequestScope } from '@/@types/request-user'
import { shouldScopeTenant } from '@/lib/scope'

interface ListAgentsRequest {
  scope: RequestScope
  page?: number
  pageSize?: number
}

export class ListAgentsUseCase {
  constructor(private agentsRepository: AgentsRepository) {}

  async execute(input: ListAgentsRequest) {
    const scopeTenant = shouldScopeTenant(input.scope)
    const page = input.page ?? 1
    const pageSize = Math.min(input.pageSize ?? 10, 100)

    const [agents, total] = await Promise.all([
      this.agentsRepository.findManyByScope({
        scope: input.scope,
        scopeTenant,
        page,
        pageSize,
      }),
      this.agentsRepository.countByScope(input.scope, scopeTenant),
    ])

    return { agents, total, page, pageSize }
  }
}
