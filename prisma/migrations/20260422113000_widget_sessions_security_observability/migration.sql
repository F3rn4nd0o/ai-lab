CREATE TYPE "widget_chat_message_role" AS ENUM ('USER', 'ASSISTANT', 'SYSTEM');

CREATE TABLE "widget_chat_sessions" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "company_id" TEXT,
  "agent_id" TEXT NOT NULL,
  "origin" TEXT,
  "memory_summary" TEXT,
  "metadata" JSONB,
  "last_activity_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expires_at" TIMESTAMP(3) NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "widget_chat_sessions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "widget_chat_messages" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "company_id" TEXT,
  "agent_id" TEXT NOT NULL,
  "session_id" TEXT NOT NULL,
  "role" "widget_chat_message_role" NOT NULL,
  "content" TEXT NOT NULL,
  "metadata" JSONB,
  "estimated_tokens" INTEGER,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "widget_chat_messages_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "widget_replay_nonces" (
  "id" TEXT NOT NULL,
  "jti" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "company_id" TEXT,
  "agent_id" TEXT NOT NULL,
  "origin" TEXT,
  "first_ip" TEXT,
  "hit_count" INTEGER NOT NULL DEFAULT 1,
  "expires_at" TIMESTAMP(3) NOT NULL,
  "first_seen_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "last_seen_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "widget_replay_nonces_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "widget_replay_nonces_jti_tenant_id_agent_id_key"
  ON "widget_replay_nonces"("jti", "tenant_id", "agent_id");
CREATE INDEX "widget_replay_nonces_expires_at_idx" ON "widget_replay_nonces"("expires_at");
CREATE INDEX "widget_replay_nonces_tenant_id_idx" ON "widget_replay_nonces"("tenant_id");
CREATE INDEX "widget_replay_nonces_agent_id_idx" ON "widget_replay_nonces"("agent_id");

CREATE INDEX "widget_chat_sessions_tenant_id_idx" ON "widget_chat_sessions"("tenant_id");
CREATE INDEX "widget_chat_sessions_tenant_id_company_id_idx" ON "widget_chat_sessions"("tenant_id", "company_id");
CREATE INDEX "widget_chat_sessions_agent_id_created_at_idx" ON "widget_chat_sessions"("agent_id", "created_at");
CREATE INDEX "widget_chat_sessions_expires_at_idx" ON "widget_chat_sessions"("expires_at");
CREATE INDEX "widget_chat_sessions_deleted_at_idx" ON "widget_chat_sessions"("deleted_at");

CREATE INDEX "widget_chat_messages_tenant_id_idx" ON "widget_chat_messages"("tenant_id");
CREATE INDEX "widget_chat_messages_tenant_id_company_id_idx" ON "widget_chat_messages"("tenant_id", "company_id");
CREATE INDEX "widget_chat_messages_agent_id_created_at_idx" ON "widget_chat_messages"("agent_id", "created_at");
CREATE INDEX "widget_chat_messages_session_id_created_at_idx" ON "widget_chat_messages"("session_id", "created_at");

ALTER TABLE "widget_chat_sessions" ADD CONSTRAINT "widget_chat_sessions_agent_id_fkey"
  FOREIGN KEY ("agent_id") REFERENCES "agents"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "widget_chat_messages" ADD CONSTRAINT "widget_chat_messages_agent_id_fkey"
  FOREIGN KEY ("agent_id") REFERENCES "agents"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "widget_chat_messages" ADD CONSTRAINT "widget_chat_messages_session_id_fkey"
  FOREIGN KEY ("session_id") REFERENCES "widget_chat_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
