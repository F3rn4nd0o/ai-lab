import { FastifyInstance } from 'fastify'
import { env } from '@/env'
import { verifyJWT } from './middlewares/verify-jwt'
import { verifyInternalJWT } from './middlewares/verify-internal-jwt'
import { requireTenantId } from './middlewares/resolve-tenant'
import { listAgents } from './controllers/list-agents'
import { createAgent } from './controllers/create-agent'
import { getAgentById } from './controllers/get-agent-by-id'
import { updateAgent } from './controllers/update-agent'
import { deleteAgent } from './controllers/delete-agent'
import { agentRespond } from './controllers/agent-respond'
import { internalAgentRespond } from './controllers/internal-agent-respond'
import {
  listKnowledgeBases,
  createKnowledgeBase,
  updateKnowledgeBase,
  deleteKnowledgeBase,
} from './controllers/knowledge-bases'
import {
  listKnowledgeSources,
  createKnowledgeSource,
  createKnowledgeSourceFromFile,
  deleteKnowledgeSource,
} from './controllers/knowledge-sources'
import {
  listAgentKnowledgeBases,
  attachKnowledgeBaseToAgent,
  detachKnowledgeBaseFromAgent,
} from './controllers/agent-knowledge-bases'
import {
  listAgentQas,
  createAgentQa,
  updateAgentQa,
  deleteAgentQa,
} from './controllers/agent-qas'
import {
  listAgentChannels,
  resolveAgentByChannelInstanceInternal,
  upsertAgentChannel,
  deleteAgentChannel,
} from './controllers/agent-channels'
import {
  listSupportedModels,
  getAgentModelPolicy,
  upsertAgentModelPolicy,
} from './controllers/agent-model-policy'
import { listIngestionJobs } from './controllers/ingestion-jobs'
import {
  testAgentConversation,
  listAgentConversationTests,
} from './controllers/agent-conversation-tests'
import {
  getAgentWidgetConfig,
  widgetRespond,
  listWidgetSessions,
  getWidgetSessionMessages,
  ensureWidgetCleanupScheduler,
} from './controllers/widget'

export async function aiRoutes(app: FastifyInstance) {
  if (!env.JWKS_URI) {
    app.log?.warn?.(
      'AI: JWKS_URI não configurado; rotas /ai/* não registradas.',
    )
    return
  }

  app.post(
    '/ai/internal/agents/:id/respond',
    { onRequest: verifyInternalJWT },
    internalAgentRespond,
  )
  app.get(
    '/ai/internal/channels/resolve',
    { onRequest: verifyInternalJWT },
    resolveAgentByChannelInstanceInternal,
  )

  const guard = [verifyJWT, requireTenantId]

  app.get('/ai/agents', { onRequest: guard }, listAgents)
  app.post('/ai/agents', { onRequest: guard }, createAgent)
  app.get('/ai/agents/:id', { onRequest: guard }, getAgentById)
  app.patch('/ai/agents/:id', { onRequest: guard }, updateAgent)
  app.delete('/ai/agents/:id', { onRequest: guard }, deleteAgent)
  app.post('/ai/agents/:id/respond', { onRequest: guard }, agentRespond)

  app.get('/ai/knowledge-bases', { onRequest: guard }, listKnowledgeBases)
  app.post('/ai/knowledge-bases', { onRequest: guard }, createKnowledgeBase)
  app.patch(
    '/ai/knowledge-bases/:id',
    { onRequest: guard },
    updateKnowledgeBase,
  )
  app.delete(
    '/ai/knowledge-bases/:id',
    { onRequest: guard },
    deleteKnowledgeBase,
  )
  app.get(
    '/ai/knowledge-bases/:id/sources',
    { onRequest: guard },
    listKnowledgeSources,
  )
  app.post(
    '/ai/knowledge-bases/:id/sources',
    { onRequest: guard },
    createKnowledgeSource,
  )
  app.post(
    '/ai/knowledge-bases/:id/sources/file',
    { onRequest: guard },
    createKnowledgeSourceFromFile,
  )
  app.delete(
    '/ai/knowledge-bases/:id/sources/:sourceId',
    { onRequest: guard },
    deleteKnowledgeSource,
  )

  app.get(
    '/ai/agents/:id/knowledge-bases',
    { onRequest: guard },
    listAgentKnowledgeBases,
  )
  app.post(
    '/ai/agents/:id/knowledge-bases/:knowledgeBaseId',
    { onRequest: guard },
    attachKnowledgeBaseToAgent,
  )
  app.delete(
    '/ai/agents/:id/knowledge-bases/:knowledgeBaseId',
    { onRequest: guard },
    detachKnowledgeBaseFromAgent,
  )

  app.get('/ai/agents/:id/qas', { onRequest: guard }, listAgentQas)
  app.post('/ai/agents/:id/qas', { onRequest: guard }, createAgentQa)
  app.patch('/ai/agents/:id/qas/:qaId', { onRequest: guard }, updateAgentQa)
  app.delete('/ai/agents/:id/qas/:qaId', { onRequest: guard }, deleteAgentQa)

  app.get('/ai/agents/:id/channels', { onRequest: guard }, listAgentChannels)
  app.put('/ai/agents/:id/channels', { onRequest: guard }, upsertAgentChannel)
  app.delete(
    '/ai/agents/:id/channels/:channelId',
    { onRequest: guard },
    deleteAgentChannel,
  )

  app.get('/ai/models', { onRequest: guard }, listSupportedModels)
  app.get(
    '/ai/agents/:id/model-policy',
    { onRequest: guard },
    getAgentModelPolicy,
  )
  app.put(
    '/ai/agents/:id/model-policy',
    { onRequest: guard },
    upsertAgentModelPolicy,
  )

  app.get(
    '/ai/agents/:id/ingestion-jobs',
    { onRequest: guard },
    listIngestionJobs,
  )
  app.post(
    '/ai/agents/:id/test-conversations',
    { onRequest: guard },
    testAgentConversation,
  )
  app.get(
    '/ai/agents/:id/test-conversations',
    { onRequest: guard },
    listAgentConversationTests,
  )
  app.get(
    '/ai/widget/agents/:id/config',
    { onRequest: guard },
    getAgentWidgetConfig,
  )
  app.post('/ai/widget/respond', widgetRespond)
  app.get('/ai/widget/sessions', listWidgetSessions)
  app.get('/ai/widget/sessions/:sessionId/messages', getWidgetSessionMessages)
  ensureWidgetCleanupScheduler()
}
