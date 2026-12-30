import type { Env } from "./env.ts";
import type { GoogleOAuthClient, PasswordHasher, TokenService } from "./application/ports.ts";
import { createAuthUseCases } from "./application/use-cases/auth.ts";
import { createSchedulingUseCases } from "./application/use-cases/scheduling.ts";
import { createLangGraphWebhookProcessor } from "./infrastructure/agent/langGraphSchedulingAgent.ts";
import {
  AI_MODEL,
  createAiCircuitBreaker,
  createWorkersAiGateway,
  FALLBACK_AI_MODEL,
} from "./infrastructure/ai/workersAiGateway.ts";
import { createD1AppointmentRepository } from "./infrastructure/d1/d1AppointmentRepository.ts";
import { createD1ChatHistoryRepository } from "./infrastructure/d1/d1ChatHistoryRepository.ts";
import { createD1TenantRepository } from "./infrastructure/d1/d1TenantRepository.ts";
import { createD1WebhookIdempotencyRepository } from "./infrastructure/d1/d1WebhookIdempotencyRepository.ts";
import { failClosedFallbackPolicy } from "./infrastructure/fallback/failClosedFallbackPolicy.ts";
import { buildGoogleAuthUrl, exchangeGoogleCodeForProfile } from "./infrastructure/oauth/googleOAuthClient.ts";
import {
  b64urlDecode,
  b64urlEncode,
  getSecret,
  hashPassword,
  hmacSign,
  hmacVerify,
  signJwt,
  verifyJwt,
  verifyPassword,
} from "./infrastructure/security/webCryptoSecurity.ts";

export { AI_MODEL };

// Isolate-scoped circuit breaker for Cloudflare Free (no Redis/KV required).
const aiCircuitBreaker = createAiCircuitBreaker();

export function createWorkerContainer(env: Env) {
  const tenantRepo = createD1TenantRepository(env.DB);
  const appointmentRepo = createD1AppointmentRepository(env.DB);
  const chatHistoryRepo = createD1ChatHistoryRepository(env.DB);
  const idempotencyRepo = createD1WebhookIdempotencyRepository(env.DB);

  const passwordHasher: PasswordHasher = {
    hash: hashPassword,
    verify: verifyPassword,
  };

  const tokenService: TokenService = {
    signJwt: (payload, ttlSeconds) => signJwt(payload, env, ttlSeconds),
    verifyJwt: (token) => verifyJwt(token, env),
    signState: (payload) => hmacSign(payload, getSecret(env)),
    verifyState: (payload, signature) => hmacVerify(payload, signature, getSecret(env)),
    encodeBase64Url: b64urlEncode,
    decodeBase64Url: b64urlDecode,
  };

  const googleOAuthClient: GoogleOAuthClient = {
    isConfigured: () => Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET),
    buildAuthUrl: ({ redirectUri, state }) =>
      buildGoogleAuthUrl({
        clientId: env.GOOGLE_CLIENT_ID!,
        redirectUri,
        state,
      }),
    exchangeCodeForProfile: ({ code, redirectUri }) =>
      exchangeGoogleCodeForProfile({
        code,
        clientId: env.GOOGLE_CLIENT_ID!,
        clientSecret: env.GOOGLE_CLIENT_SECRET!,
        redirectUri,
      }),
  };

  const aiGateway = createWorkersAiGateway(env.AI, {
    fallbackModel: env.AI_FALLBACK_MODEL?.trim() || FALLBACK_AI_MODEL,
    circuitBreaker: aiCircuitBreaker,
  });

  const auth = createAuthUseCases({
    tenantRepo,
    appointmentRepo,
    passwordHasher,
    tokenService,
    googleOAuthClient,
  });

  const scheduling = createSchedulingUseCases({
    tenantRepo,
    appointmentRepo,
  });

  const processWebhookMessage = createLangGraphWebhookProcessor({
    appointmentRepo,
    chatHistoryRepo,
    aiGateway,
    fallbackPolicy: failClosedFallbackPolicy,
    idempotencyRepo,
  });

  return {
    aiModel: AI_MODEL,
    auth,
    scheduling,
    processWebhookMessage,
  };
}

export type WorkerContainer = ReturnType<typeof createWorkerContainer>;
