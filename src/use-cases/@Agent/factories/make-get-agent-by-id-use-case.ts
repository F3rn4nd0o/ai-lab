import { GetAgentByIdUseCase } from '../get-agent-by-id'
import { PrismaAgentsRepository } from '@/repositories/prisma/prisma-agents-repository'

export function makeGetAgentByIdUseCase() {
  return new GetAgentByIdUseCase(new PrismaAgentsRepository())
}
