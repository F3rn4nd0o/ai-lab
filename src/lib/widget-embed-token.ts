import crypto from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import { env } from "@/env";

export interface WidgetThemeConfigTokenPayload {
  primary_color?: string | null;
  position?: "left" | "right" | null;
  theme?: "light" | "dark" | null;
  chat_title?: string | null;
  welcome_message?: string | null;
}

export interface WidgetEmbedTokenPayload {
  sub: string;
  tenant_id: string;
  company_id: string | null;
  allowed_origins: string[];
  retention_days?: number | null;
  theme_config?: WidgetThemeConfigTokenPayload | null;
  jti: string;
}

const encoder = new TextEncoder();

interface WidgetJwtKey {
  kid: string;
  secret: string;
  active?: boolean;
}

function getWidgetJwtSecret(): string {
  const explicitSecret = env.WIDGET_EMBED_JWT_SECRET?.trim();
  if (explicitSecret) return explicitSecret;
  if (env.NODE_ENV === "production") {
    throw new Error(
      "WIDGET_EMBED_JWT_SECRET é obrigatório em produção para assinar embed token.",
    );
  }
  return "dev-widget-embed-secret-change-me";
}

function parseWidgetJwtKeyring(): WidgetJwtKey[] {
  const raw = env.WIDGET_EMBED_JWT_KEYS_JSON?.trim();
  if (!raw) {
    return [{ kid: "legacy-hs256", secret: getWidgetJwtSecret(), active: true }];
  }
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) throw new Error("Formato inválido.");
    const keys = parsed
      .map((item) => {
        if (!item || typeof item !== "object") return null;
        const record = item as Record<string, unknown>;
        const kid =
          typeof record.kid === "string" ? record.kid.trim() : "";
        const secret =
          typeof record.secret === "string" ? record.secret.trim() : "";
        const active = Boolean(record.active);
        if (!kid || !secret) return null;
        return { kid, secret, active } satisfies WidgetJwtKey;
      })
      .filter((item): item is WidgetJwtKey => Boolean(item));
    if (keys.length === 0) throw new Error("Sem chaves válidas.");
    return keys;
  } catch (error) {
    if (env.NODE_ENV === "production") {
      throw new Error(
        `WIDGET_EMBED_JWT_KEYS_JSON inválido: ${(error as Error).message}`,
      );
    }
    return [{ kid: "legacy-hs256", secret: getWidgetJwtSecret(), active: true }];
  }
}

function getActiveWidgetJwtKey(): WidgetJwtKey {
  const keys = parseWidgetJwtKeyring();
  const configuredKid = env.WIDGET_EMBED_ACTIVE_KID?.trim();
  if (configuredKid) {
    const byKid = keys.find((key) => key.kid === configuredKid);
    if (!byKid) {
      throw new Error(
        `WIDGET_EMBED_ACTIVE_KID="${configuredKid}" não encontrado no keyring.`,
      );
    }
    return byKid;
  }
  return keys.find((key) => key.active) ?? keys[0];
}

function getJwtSecretByKid(kid: string | undefined): string {
  const keys = parseWidgetJwtKeyring();
  if (!kid) return getWidgetJwtSecret();
  const match = keys.find((key) => key.kid === kid);
  if (match) return match.secret;
  if (env.WIDGET_EMBED_JWT_SECRET) return getWidgetJwtSecret();
  throw new Error(`kid "${kid}" não encontrado no keyring.`);
}

export async function signWidgetEmbedToken(
  payload: Omit<WidgetEmbedTokenPayload, "jti">,
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const ttlSeconds = env.WIDGET_EMBED_TOKEN_TTL_SECONDS ?? 900;
  const jti = crypto.randomUUID();
  const activeKey = getActiveWidgetJwtKey();
  return new SignJWT({
    tenant_id: payload.tenant_id,
    company_id: payload.company_id,
    allowed_origins: payload.allowed_origins,
    retention_days: payload.retention_days ?? null,
    theme_config: payload.theme_config ?? null,
  })
    .setProtectedHeader({ alg: "HS256", typ: "JWT", kid: activeKey.kid })
    .setSubject(payload.sub)
    .setIssuedAt(now)
    .setExpirationTime(now + ttlSeconds)
    .setJti(jti)
    .sign(encoder.encode(activeKey.secret));
}

export async function verifyWidgetEmbedToken(token: string) {
  const protectedHeaderRaw = token.split(".")[0] ?? "";
  const protectedHeaderJson = Buffer.from(
    protectedHeaderRaw.replace(/-/g, "+").replace(/_/g, "/"),
    "base64",
  ).toString("utf-8");
  const protectedHeader = JSON.parse(protectedHeaderJson) as { kid?: string };
  const secret = getJwtSecretByKid(protectedHeader.kid);
  const verified = await jwtVerify(token, encoder.encode(secret), {
    algorithms: ["HS256"],
  });
  const payload = verified.payload as {
    sub?: string;
    tenant_id?: string;
    company_id?: string | null;
    allowed_origins?: unknown;
    theme_config?: WidgetThemeConfigTokenPayload | null;
    retention_days?: number | null;
    jti?: string;
    exp?: number;
  };
  return {
    agent_id: payload.sub ?? "",
    tenant_id: payload.tenant_id ?? "",
    company_id: payload.company_id ?? null,
    allowed_origins: Array.isArray(payload.allowed_origins)
      ? payload.allowed_origins
          .map((item) => String(item).trim())
          .filter(Boolean)
      : [],
    retention_days:
      typeof payload.retention_days === "number"
        ? payload.retention_days
        : null,
    theme_config: payload.theme_config ?? null,
    jti: payload.jti ?? "",
    exp: typeof payload.exp === "number" ? payload.exp : null,
    kid: protectedHeader.kid ?? null,
  };
}
