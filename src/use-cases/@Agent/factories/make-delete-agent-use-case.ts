import { DeleteAgentUseCase } from '../delete-agent'
import { PrismaAgentsRepository } from '@/repositories/prisma/prisma-agents-repository'

export function makeDeleteAgentUseCase() {
  return new DeleteAgentUseCase(new PrismaAgentsRepository())
}
