import assert from "node:assert/strict";
import { test } from "node:test";
import type {
  AppointmentRepository,
  ChatHistoryRepository,
  FallbackPolicy,
  GoogleOAuthClient,
  PasswordHasher,
  SchedulingAiGateway,
  TenantRepository,
  TokenService,
} from "../worker/application/ports.ts";
import { createAuthUseCases } from "../worker/application/use-cases/auth.ts";
import {
  createProcessWebhookMessage,
  SERVICE_UNAVAILABLE_MESSAGE,
} from "../worker/application/use-cases/processWebhookMessage.ts";
import { createLangGraphWebhookProcessor } from "../worker/infrastructure/agent/langGraphSchedulingAgent.ts";
import { failClosedFallbackPolicy } from "../worker/infrastructure/fallback/failClosedFallbackPolicy.ts";
import type { TenantRow } from "../worker/domain/types.ts";

const baseTenant: TenantRow = {
  id: "t-1",
  user_name: "Dr. Ana",
  email: "ana@clinic.test",
  user_password: "hashed:secret",
  business_name: "Ana Clinic",
  calendar_id: "primary",
  timezone: "America/Sao_Paulo",
  business_hours_start: "08:00",
  business_hours_end: "18:00",
  appointment_duration_minutes: 30,
};

function makeMemoryRepos() {
  const tenants = new Map<string, TenantRow>();

  const tenantRepo: TenantRepository = {
    async findById(id) {
      return tenants.get(id) ?? null;
    },
    async findByEmail(email) {
      for (const t of tenants.values()) {
        if (t.email === email) return t;
      }
      return null;
    },
    async existsByEmail(email) {
      return Boolean(await this.findByEmail(email));
    },
    async create(input) {
      const row: TenantRow = {
        id: input.id,
        user_name: input.userName,
        email: input.email,
        user_password: input.passwordHash,
        business_name: input.businessName,
        calendar_id: input.calendarId ?? "primary",
        timezone: input.timezone ?? "America/Sao_Paulo",
        business_hours_start: input.businessHoursStart ?? "08:00",
        business_hours_end: input.businessHoursEnd ?? "18:00",
        appointment_duration_minutes: input.appointmentDurationMinutes ?? 30,
      };
      tenants.set(row.id, row);
      return row;
    },
    async updateConfig(tenantId, config) {
      const cur = tenants.get(tenantId)!;
      const next: TenantRow = {
        ...cur,
        calendar_id: config.calendarId ?? cur.calendar_id,
        timezone: config.timeZone ?? cur.timezone,
        business_hours_start: config.businessHoursStart ?? cur.business_hours_start,
        business_hours_end: config.businessHoursEnd ?? cur.business_hours_end,
        appointment_duration_minutes: config.appointmentDurationMinutes ?? cur.appointment_duration_minutes,
      };
      tenants.set(tenantId, next);
      return next;
    },
  };

  const appointmentRepo: AppointmentRepository = {
    async findScheduledInRange() {
      return [];
    },
    async hasConflict() {
      return false;
    },
    async insert() {},
    async create(input) {
      return {
        id: input.id,
        tenant_id: input.tenantId,
        client_phone: input.clientPhone,
        client_name: input.clientName,
        google_event_id: input.googleEventId,
        start_time: input.startTime,
        end_time: input.endTime,
        status: "scheduled",
        summary: input.summary,
        description: input.description,
        client_email: input.clientEmail,
      };
    },
    async countByTenant() {
      return 0;
    },
    async listUpcomingScheduled() {
      return [];
    },
    async findLatestScheduled() {
      return null;
    },
    async cancelById() {},
    async cancelByTarget() {},
    async listByTenant() {
      return [];
    },
  };

  return { tenantRepo, appointmentRepo };
}

test("processWebhookMessage returns 503 without calling aiGateway when initial chat_history fails", async () => {
  const origError = console.error;
  console.error = () => {};
  try {
    const { appointmentRepo } = makeMemoryRepos();
    let aiCalled = 0;

    const chatHistoryRepo: ChatHistoryRepository = {
      async appendUserMessage() {
        throw new Error("D1 unavailable");
      },
      async appendAssistantMessage() {},
      async getRecent() {
        return [];
      },
    };
    const aiGateway: SchedulingAiGateway = {
      async decide() {
        aiCalled += 1;
        return { action: "reply", reply: "nope" };
      },
    };
    const fallbackPolicy: FallbackPolicy = {
      decide() {
        return { action: "reply", reply: "fallback" };
      },
    };

    const processWebhookMessage = createProcessWebhookMessage({
      appointmentRepo,
      chatHistoryRepo,
      aiGateway,
      fallbackPolicy,
    });

    const result = await processWebhookMessage({
      tenant: baseTenant,
      payload: { message: { conversation: "Hello" } },
    });

    assert.equal(result.status, 503);
    assert.equal(aiCalled, 0);
    assert.deepEqual(result.body, {
      message: SERVICE_UNAVAILABLE_MESSAGE,
      reply: SERVICE_UNAVAILABLE_MESSAGE,
      toolUsed: "error:chat_history",
    });
  } finally {
    console.error = origError;
  }
});

test("processWebhookMessage delegates to injected fallbackPolicy when aiGateway returns null", async () => {
  const { appointmentRepo } = makeMemoryRepos();
  const persisted: Array<{ role: string; content: string; toolUsed?: string }> = [];

  const chatHistoryRepo: ChatHistoryRepository = {
    async appendUserMessage(_id, _t, _p, content) {
      persisted.push({ role: "user", content });
    },
    async appendAssistantMessage(_id, _t, _p, content, toolUsed) {
      persisted.push({ role: "assistant", content, toolUsed });
    },
    async getRecent() {
      return [{ role: "user", content: "Oi" }];
    },
  };

  const aiGateway: SchedulingAiGateway = {
    async decide() {
      return null;
    },
  };
  const fallbackPolicy: FallbackPolicy = {
    decide() {
      return { action: "reply", reply: "Mocked fallback reply" };
    },
  };

  const processWebhookMessage = createProcessWebhookMessage({
    appointmentRepo,
    chatHistoryRepo,
    aiGateway,
    fallbackPolicy,
  });

  const result = await processWebhookMessage({
    tenant: baseTenant,
    payload: { message: { conversation: "Oi" } },
  });

  assert.equal(result.status, 200);
  assert.deepEqual(result.body, {
    reply: "Mocked fallback reply",
    toolUsed: "fallback:reply",
    appointment: undefined,
  });
  assert.equal(persisted[1]?.toolUsed, "fallback:reply");
});

test("auth use cases handle register, duplicate email 409, and login 401/200 purely in memory", async () => {
  const { tenantRepo, appointmentRepo } = makeMemoryRepos();
  const passwordHasher: PasswordHasher = {
    async hash(pwd) {
      return `hashed:${pwd}`;
    },
    async verify(pwd, stored) {
      return stored === `hashed:${pwd}`;
    },
  };
  const tokenService: TokenService = {
    async signJwt(payload) {
      return `jwt:${payload.sub}:${payload.email}`;
    },
    async verifyJwt() {
      return null;
    },
    async signState(payload) {
      return `sig:${payload}`;
    },
    async verifyState() {
      return true;
    },
    encodeBase64Url: (b) => Buffer.from(b).toString("base64url"),
    decodeBase64Url: (s) => new Uint8Array(Buffer.from(s, "base64url")),
  };
  const googleOAuthClient: GoogleOAuthClient = {
    isConfigured: () => false,
    buildAuthUrl: () => "",
    exchangeCodeForProfile: async () => ({ ok: false, reason: "error" }),
  };

  const auth = createAuthUseCases({
    tenantRepo,
    appointmentRepo,
    passwordHasher,
    tokenService,
    googleOAuthClient,
  });

  const bad = await auth.register({ name: "Ana", email: "ana@test.com", password: "123" });
  assert.equal(bad.ok, false);
  if (!bad.ok) assert.equal(bad.status, 400);

  const created = await auth.register({ name: "Ana", email: "Ana@Test.com", password: "password123" });
  assert.equal(created.ok, true);
  if (created.ok) {
    assert.equal(created.status, 201);
    assert.equal(created.data.user.email, "ana@test.com");
  }

  const dup = await auth.register({ name: "Ana", email: "ana@test.com", password: "password123" });
  assert.equal(dup.ok, false);
  if (!dup.ok) assert.equal(dup.status, 409);

  const wrongPwd = await auth.login({ email: "ana@test.com", password: "wrong" });
  assert.equal(wrongPwd.ok, false);
  if (!wrongPwd.ok) assert.equal(wrongPwd.status, 401);

  const okLogin = await auth.login({ email: "ana@test.com", password: "password123" });
  assert.equal(okLogin.ok, true);
  if (okLogin.ok) assert.equal(okLogin.status, 200);
});

test("createLangGraphWebhookProcessor handles AI reply, custom fallback decision, and fail-closed 503", async () => {
  const { appointmentRepo } = makeMemoryRepos();
  const persisted: Array<{ role: string; content: string; toolUsed?: string }> = [];

  const chatHistoryRepo: ChatHistoryRepository = {
    async appendUserMessage(_id, _t, _p, content) {
      persisted.push({ role: "user", content });
    },
    async appendAssistantMessage(_id, _t, _p, content, toolUsed) {
      persisted.push({ role: "assistant", content, toolUsed });
    },
    async getRecent() {
      return [];
    },
  };

  // 1) Direct AI path: decide_action -> execute_tool -> END
  const directGraph = createLangGraphWebhookProcessor({
    appointmentRepo,
    chatHistoryRepo,
    aiGateway: { async decide() { return { action: "reply", reply: "Graph AI reply" }; } },
    fallbackPolicy: failClosedFallbackPolicy,
  });
  const directRes = await directGraph({
    tenant: baseTenant,
    payload: { message: { conversation: "Hi" } },
  });
  assert.equal(directRes.status, 200);
  assert.deepEqual(directRes.body, {
    reply: "Graph AI reply",
    toolUsed: "ai:reply",
    appointment: undefined,
  });

  // 2) Fallback decision path: decide_action -> fallback_policy -> execute_tool -> END
  const fallbackGraph = createLangGraphWebhookProcessor({
    appointmentRepo,
    chatHistoryRepo,
    aiGateway: { async decide() { return null; } },
    fallbackPolicy: { decide() { return { action: "reply", reply: "Graph fallback reply" }; } },
  });
  const fallbackRes = await fallbackGraph({
    tenant: baseTenant,
    payload: { message: { conversation: "Hi again" } },
  });
  assert.equal(fallbackRes.status, 200);
  assert.deepEqual(fallbackRes.body, {
    reply: "Graph fallback reply",
    toolUsed: "fallback:reply",
    appointment: undefined,
  });

  // 3) Fail-closed path: decide_action -> fallback_policy(none) -> END (503, no assistant chat_history write)
  const countBeforeFail = persisted.filter((m) => m.role === "assistant").length;
  const failClosedGraph = createLangGraphWebhookProcessor({
    appointmentRepo,
    chatHistoryRepo,
    aiGateway: { async decide() { return null; } },
    fallbackPolicy: failClosedFallbackPolicy,
  });
  const failRes = await failClosedGraph({
    tenant: baseTenant,
    payload: { message: { conversation: "Book tomorrow at 10am for Ana" } },
  });
  assert.equal(failRes.status, 503);
  assert.deepEqual(failRes.body, {
    message: SERVICE_UNAVAILABLE_MESSAGE,
    reply: SERVICE_UNAVAILABLE_MESSAGE,
    toolUsed: "error:ai_unavailable",
  });
  assert.equal(persisted.filter((m) => m.role === "assistant").length, countBeforeFail);
});
