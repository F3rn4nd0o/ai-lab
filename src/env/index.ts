import 'dotenv/config'
import { z } from 'zod'

const envSchema = z.object({
  NODE_ENV: z.enum(['dev', 'production']).default('dev'),
  PORT: z.coerce.number().default(3340),
  HOST: z.string().default('0.0.0.0'),
  DATABASE_URL: z.string(),
  JWKS_URI: z.string().url().optional(),
  OPENAI_API_KEY: z.string().optional(),
  OPENAI_EMBEDDING_MODEL: z.string().default('text-embedding-3-small'),
  WIDGET_SCRIPT_URL: z.string().url().default('https://cdn.belture.com/widget.js'),
  WIDGET_EMBED_JWT_SECRET: z.string().optional(),
  WIDGET_EMBED_JWT_KEYS_JSON: z.string().optional(),
  WIDGET_EMBED_ACTIVE_KID: z.string().optional(),
  WIDGET_EMBED_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(86400).default(900),
  WIDGET_RESPOND_URL: z.string().url().default('https://api.belture.com/api/v2/ai/widget/respond'),
  WIDGET_RETENTION_DAYS_DEFAULT: z.coerce.number().int().min(1).max(3650).default(90),
  WIDGET_RETENTION_DAYS_MIN: z.coerce.number().int().min(1).max(3650).default(7),
  WIDGET_RETENTION_DAYS_MAX: z.coerce.number().int().min(1).max(3650).default(365),
  WIDGET_HISTORY_WINDOW_MESSAGES: z.coerce.number().int().min(2).max(60).default(12),
  WIDGET_MEMORY_SUMMARY_CHAR_LIMIT: z.coerce.number().int().min(200).max(8000).default(1200),
  WIDGET_CLEANUP_INTERVAL_MINUTES: z.coerce.number().int().min(1).max(1440).default(30),
  /** Máximo de mensagens de histórico (user+assistant+system) enviadas à LLM; evita estouro de contexto. Default 20. */
  MAX_HISTORY_MESSAGES_FOR_LLM: z.coerce.number().int().min(2).max(100).optional(),
  MAX_RETRIEVAL_CONTEXT_TOKENS: z.coerce.number().int().min(200).max(12000).optional(),
  MAX_RETRIEVAL_TOP_K: z.coerce.number().int().min(1).max(40).optional(),
  MAX_OUTPUT_TOKENS_FOR_LLM: z.coerce.number().int().min(128).max(8192).optional(),
  MAX_INGESTION_FILE_SIZE_BYTES: z.coerce.number().int().min(1024).optional(),
  MAX_INGESTION_WEBSITE_URLS: z.coerce.number().int().min(1).max(500).optional(),
  MAX_INGESTION_WEBSITE_DEPTH: z.coerce.number().int().min(0).max(5).optional(),
  MAX_INGESTION_CONCURRENCY: z.coerce.number().int().min(1).max(20).optional(),
  ENABLE_AI_GUARDRAILS: z.string().optional(),
  /** KYC: buscar contexto para injetar no prompt (opcional). */
  AUTH_SERVICE_URL: z.string().url().optional(),
  INTERNAL_CLIENT_ID: z.string().optional(),
  INTERNAL_CLIENT_SECRET: z.string().optional(),
  KYC_SERVICE_URL: z.string().url().optional(),
  /** Segredo HMAC para validar contexto assinado pelo BFF. */
  TRUSTED_CONTEXT_SECRET: z.string().optional(),
})

const _env = envSchema.safeParse(process.env)

if (_env.success === false) {
  console.error('❌ Invalid environment variables', _env.error.format())
  throw new Error('Invalid environment variables.')
}

export const env = _env.data
