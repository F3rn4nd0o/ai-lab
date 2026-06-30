import { AgentRespondUseCase } from '../agent-respond'
import { PrismaAgentsRepository } from '@/repositories/prisma/prisma-agents-repository'

export function makeAgentRespondUseCase() {
  return new AgentRespondUseCase(new PrismaAgentsRepository())
}
