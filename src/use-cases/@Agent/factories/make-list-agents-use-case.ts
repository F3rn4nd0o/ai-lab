import { ListAgentsUseCase } from '../list-agents'
import { PrismaAgentsRepository } from '@/repositories/prisma/prisma-agents-repository'

export function makeListAgentsUseCase() {
  return new ListAgentsUseCase(new PrismaAgentsRepository())
}
