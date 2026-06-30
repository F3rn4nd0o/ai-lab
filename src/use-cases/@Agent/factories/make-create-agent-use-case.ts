import { CreateAgentUseCase } from '../create-agent'
import { PrismaAgentsRepository } from '@/repositories/prisma/prisma-agents-repository'

export function makeCreateAgentUseCase() {
  return new CreateAgentUseCase(new PrismaAgentsRepository())
}
