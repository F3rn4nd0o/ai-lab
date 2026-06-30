import fastify from "fastify";
import fastifyCors from "@fastify/cors";
import fastifyMultipart from "@fastify/multipart";
import { aiRoutes } from "./http/routes";
import { requireNotSupportWrite } from "./http/middlewares/require-not-support-write";
import { requireTrustedContextSignature } from "./http/middlewares/require-trusted-context-signature";

const app = fastify({ bodyLimit: 15 * 1024 * 1024 });

app.register(fastifyCors, {
  origin: true,
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: [
    "Content-Type",
    "Authorization",
    "domain",
    "X-Tenant-Id",
    "X-User-Id",
    "X-Company-Id",
    "X-User-Role",
    "X-Billing-Type",
    "X-Forwarded-By",
    "X-Support-Mode",
    "X-Support-Session-Id",
    "X-Support-Viewer-User-Id",
    "X-Support-Target-User-Id",
    "X-Support-Target-Role",
    "X-Trusted-Ts",
    "X-Trusted-Signature",
  ],
  credentials: true,
});
app.register(fastifyMultipart, {
  limits: {
    fileSize: 10 * 1024 * 1024,
    files: 1,
  },
});

app.addHook("onRequest", requireTrustedContextSignature);
app.addHook("onRequest", requireNotSupportWrite);

app.get("/api/v2/actuator/health", async () => ({ status: "ok" }));

app.register(aiRoutes, { prefix: "/api/v2" });

export { app };
