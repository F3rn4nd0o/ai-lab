import { UpdateAgentUseCase } from '../update-agent'
import { PrismaAgentsRepository } from '@/repositories/prisma/prisma-agents-repository'

export function makeUpdateAgentUseCase() {
  return new UpdateAgentUseCase(new PrismaAgentsRepository())
}
