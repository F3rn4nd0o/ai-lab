-- CreateEnum
CREATE TYPE "agent_status" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateTable
CREATE TABLE "agents" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "company_id" TEXT,
    "created_by_user_id" TEXT,
    "name" TEXT NOT NULL,
    "status" "agent_status" NOT NULL DEFAULT 'ACTIVE',
    "system_prompt" TEXT NOT NULL,
    "model_config" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "agents_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "agents_tenant_id_idx" ON "agents"("tenant_id");

-- CreateIndex
CREATE INDEX "agents_tenant_id_company_id_idx" ON "agents"("tenant_id", "company_id");
