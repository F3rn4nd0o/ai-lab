CREATE EXTENSION IF NOT EXISTS vector;

CREATE TYPE "knowledge_source_type" AS ENUM ('FILE', 'WEBSITE', 'QA');
CREATE TYPE "ingestion_job_status" AS ENUM ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED');
CREATE TYPE "agent_channel_type" AS ENUM ('WHATSAPP_UNOFFICIAL', 'WHATSAPP_OFFICIAL', 'WEB_WIDGET');

ALTER TABLE "agents" ADD COLUMN "deleted_at" TIMESTAMP(3);
CREATE INDEX "agents_tenant_id_deleted_at_idx" ON "agents"("tenant_id", "deleted_at");

CREATE TABLE "knowledge_bases" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "company_id" TEXT,
  "created_by_user_id" TEXT,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "knowledge_bases_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "knowledge_bases_tenant_id_idx" ON "knowledge_bases"("tenant_id");
CREATE INDEX "knowledge_bases_tenant_id_company_id_idx" ON "knowledge_bases"("tenant_id", "company_id");
CREATE INDEX "knowledge_bases_tenant_id_deleted_at_idx" ON "knowledge_bases"("tenant_id", "deleted_at");

CREATE TABLE "knowledge_sources" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "company_id" TEXT,
  "created_by_user_id" TEXT,
  "knowledge_base_id" TEXT NOT NULL,
  "source_type" "knowledge_source_type" NOT NULL,
  "display_name" TEXT NOT NULL,
  "source_url" TEXT,
  "source_storage_url" TEXT,
  "source_checksum" TEXT,
  "source_size_bytes" INTEGER,
  "source_content_type" TEXT,
  "discovered_url_count" INTEGER,
  "processed_url_count" INTEGER,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "knowledge_sources_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "knowledge_sources_tenant_id_idx" ON "knowledge_sources"("tenant_id");
CREATE INDEX "knowledge_sources_knowledge_base_id_idx" ON "knowledge_sources"("knowledge_base_id");
CREATE INDEX "knowledge_sources_tenant_id_company_id_idx" ON "knowledge_sources"("tenant_id", "company_id");
CREATE INDEX "knowledge_sources_tenant_id_deleted_at_idx" ON "knowledge_sources"("tenant_id", "deleted_at");

CREATE TABLE "knowledge_chunks" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "company_id" TEXT,
  "created_by_user_id" TEXT,
  "knowledge_base_id" TEXT NOT NULL,
  "knowledge_source_id" TEXT,
  "source_type" "knowledge_source_type" NOT NULL,
  "source_reference_id" TEXT,
  "chunk_content" TEXT NOT NULL,
  "chunk_token_count" INTEGER NOT NULL,
  "chunk_sequence" INTEGER NOT NULL,
  "metadata" JSONB,
  "embedding_vector" vector(1536),
  "embedding_model" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "knowledge_chunks_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "knowledge_chunks_tenant_id_idx" ON "knowledge_chunks"("tenant_id");
CREATE INDEX "knowledge_chunks_knowledge_base_id_idx" ON "knowledge_chunks"("knowledge_base_id");
CREATE INDEX "knowledge_chunks_knowledge_source_id_idx" ON "knowledge_chunks"("knowledge_source_id");
CREATE INDEX "knowledge_chunks_tenant_id_company_id_idx" ON "knowledge_chunks"("tenant_id", "company_id");
CREATE INDEX "knowledge_chunks_tenant_id_deleted_at_idx" ON "knowledge_chunks"("tenant_id", "deleted_at");
CREATE INDEX "knowledge_chunks_embedding_vector_idx" ON "knowledge_chunks" USING hnsw ("embedding_vector" vector_cosine_ops);

CREATE TABLE "agent_knowledge_bases" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "company_id" TEXT,
  "created_by_user_id" TEXT,
  "agent_id" TEXT NOT NULL,
  "knowledge_base_id" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "agent_knowledge_bases_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "agent_knowledge_bases_agent_id_knowledge_base_id_key" ON "agent_knowledge_bases"("agent_id", "knowledge_base_id");
CREATE INDEX "agent_knowledge_bases_tenant_id_idx" ON "agent_knowledge_bases"("tenant_id");
CREATE INDEX "agent_knowledge_bases_tenant_id_company_id_idx" ON "agent_knowledge_bases"("tenant_id", "company_id");

CREATE TABLE "agent_qas" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "company_id" TEXT,
  "created_by_user_id" TEXT,
  "agent_id" TEXT NOT NULL,
  "question" TEXT NOT NULL,
  "answer" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "agent_qas_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "agent_qas_tenant_id_idx" ON "agent_qas"("tenant_id");
CREATE INDEX "agent_qas_agent_id_idx" ON "agent_qas"("agent_id");
CREATE INDEX "agent_qas_tenant_id_company_id_idx" ON "agent_qas"("tenant_id", "company_id");
CREATE INDEX "agent_qas_tenant_id_deleted_at_idx" ON "agent_qas"("tenant_id", "deleted_at");

CREATE TABLE "ingestion_jobs" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "company_id" TEXT,
  "created_by_user_id" TEXT,
  "agent_id" TEXT,
  "knowledge_base_id" TEXT NOT NULL,
  "knowledge_source_id" TEXT,
  "source_type" "knowledge_source_type" NOT NULL,
  "status" "ingestion_job_status" NOT NULL DEFAULT 'PENDING',
  "total_items" INTEGER NOT NULL DEFAULT 0,
  "processed_items" INTEGER NOT NULL DEFAULT 0,
  "failed_items" INTEGER NOT NULL DEFAULT 0,
  "status_message" TEXT,
  "error_message" TEXT,
  "started_at" TIMESTAMP(3),
  "finished_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ingestion_jobs_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ingestion_jobs_tenant_id_idx" ON "ingestion_jobs"("tenant_id");
CREATE INDEX "ingestion_jobs_knowledge_base_id_idx" ON "ingestion_jobs"("knowledge_base_id");
CREATE INDEX "ingestion_jobs_agent_id_idx" ON "ingestion_jobs"("agent_id");
CREATE INDEX "ingestion_jobs_status_idx" ON "ingestion_jobs"("status");
CREATE INDEX "ingestion_jobs_tenant_id_company_id_idx" ON "ingestion_jobs"("tenant_id", "company_id");

CREATE TABLE "agent_channel_bindings" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "company_id" TEXT,
  "created_by_user_id" TEXT,
  "agent_id" TEXT NOT NULL,
  "channel_type" "agent_channel_type" NOT NULL,
  "channel_label" TEXT,
  "channel_reference_id" TEXT,
  "is_enabled" BOOLEAN NOT NULL DEFAULT true,
  "priority_order" INTEGER NOT NULL DEFAULT 1,
  "channel_config" JSONB,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "agent_channel_bindings_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "agent_channel_bindings_tenant_id_idx" ON "agent_channel_bindings"("tenant_id");
CREATE INDEX "agent_channel_bindings_agent_id_idx" ON "agent_channel_bindings"("agent_id");
CREATE INDEX "agent_channel_bindings_tenant_id_company_id_idx" ON "agent_channel_bindings"("tenant_id", "company_id");
CREATE INDEX "agent_channel_bindings_channel_type_is_enabled_idx" ON "agent_channel_bindings"("channel_type", "is_enabled");

CREATE TABLE "agent_model_policies" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "company_id" TEXT,
  "created_by_user_id" TEXT,
  "agent_id" TEXT NOT NULL,
  "chat_model" TEXT NOT NULL,
  "fallback_chat_model" TEXT,
  "temperature" DOUBLE PRECISION NOT NULL DEFAULT 0.7,
  "max_output_tokens" INTEGER NOT NULL DEFAULT 1024,
  "max_retrieval_context_tokens" INTEGER NOT NULL DEFAULT 1800,
  "retrieval_top_k" INTEGER NOT NULL DEFAULT 12,
  "model_policy_config" JSONB,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "agent_model_policies_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "agent_model_policies_agent_id_key" ON "agent_model_policies"("agent_id");
CREATE INDEX "agent_model_policies_tenant_id_idx" ON "agent_model_policies"("tenant_id");
CREATE INDEX "agent_model_policies_agent_id_idx" ON "agent_model_policies"("agent_id");
CREATE INDEX "agent_model_policies_tenant_id_company_id_idx" ON "agent_model_policies"("tenant_id", "company_id");

CREATE TABLE "agent_conversation_tests" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "company_id" TEXT,
  "created_by_user_id" TEXT,
  "agent_id" TEXT NOT NULL,
  "input_message" TEXT NOT NULL,
  "output_message" TEXT NOT NULL,
  "used_context_sources" JSONB,
  "used_context_token_count" INTEGER NOT NULL DEFAULT 0,
  "used_history_token_count" INTEGER NOT NULL DEFAULT 0,
  "used_output_token_count" INTEGER NOT NULL DEFAULT 0,
  "used_model" TEXT,
  "response_latency_ms" INTEGER,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "agent_conversation_tests_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "agent_conversation_tests_tenant_id_idx" ON "agent_conversation_tests"("tenant_id");
CREATE INDEX "agent_conversation_tests_agent_id_idx" ON "agent_conversation_tests"("agent_id");
CREATE INDEX "agent_conversation_tests_tenant_id_company_id_idx" ON "agent_conversation_tests"("tenant_id", "company_id");

ALTER TABLE "knowledge_sources" ADD CONSTRAINT "knowledge_sources_knowledge_base_id_fkey"
  FOREIGN KEY ("knowledge_base_id") REFERENCES "knowledge_bases"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "knowledge_chunks" ADD CONSTRAINT "knowledge_chunks_knowledge_base_id_fkey"
  FOREIGN KEY ("knowledge_base_id") REFERENCES "knowledge_bases"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "knowledge_chunks" ADD CONSTRAINT "knowledge_chunks_knowledge_source_id_fkey"
  FOREIGN KEY ("knowledge_source_id") REFERENCES "knowledge_sources"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "agent_knowledge_bases" ADD CONSTRAINT "agent_knowledge_bases_agent_id_fkey"
  FOREIGN KEY ("agent_id") REFERENCES "agents"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "agent_knowledge_bases" ADD CONSTRAINT "agent_knowledge_bases_knowledge_base_id_fkey"
  FOREIGN KEY ("knowledge_base_id") REFERENCES "knowledge_bases"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "agent_qas" ADD CONSTRAINT "agent_qas_agent_id_fkey"
  FOREIGN KEY ("agent_id") REFERENCES "agents"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ingestion_jobs" ADD CONSTRAINT "ingestion_jobs_agent_id_fkey"
  FOREIGN KEY ("agent_id") REFERENCES "agents"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ingestion_jobs" ADD CONSTRAINT "ingestion_jobs_knowledge_base_id_fkey"
  FOREIGN KEY ("knowledge_base_id") REFERENCES "knowledge_bases"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ingestion_jobs" ADD CONSTRAINT "ingestion_jobs_knowledge_source_id_fkey"
  FOREIGN KEY ("knowledge_source_id") REFERENCES "knowledge_sources"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "agent_channel_bindings" ADD CONSTRAINT "agent_channel_bindings_agent_id_fkey"
  FOREIGN KEY ("agent_id") REFERENCES "agents"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "agent_model_policies" ADD CONSTRAINT "agent_model_policies_agent_id_fkey"
  FOREIGN KEY ("agent_id") REFERENCES "agents"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "agent_conversation_tests" ADD CONSTRAINT "agent_conversation_tests_agent_id_fkey"
  FOREIGN KEY ("agent_id") REFERENCES "agents"("id") ON DELETE CASCADE ON UPDATE CASCADE;
