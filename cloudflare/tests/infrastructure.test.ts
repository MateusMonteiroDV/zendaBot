import assert from "node:assert/strict";
import { test } from "node:test";
import type { Env } from "../worker/env.ts";
import {
  AI_MODEL,
  createAiCircuitBreaker,
  createWorkersAiGateway,
  FALLBACK_AI_MODEL,
  parseAiResponse,
} from "../worker/infrastructure/ai/workersAiGateway.ts";
import { heuristicFallbackPolicy } from "../worker/infrastructure/fallback/heuristicFallbackPolicy.ts";
import { buildGoogleAuthUrl, exchangeGoogleCodeForProfile } from "../worker/infrastructure/oauth/googleOAuthClient.ts";
import {
  b64urlDecode,
  b64urlEncode,
  hashPassword,
  hmacSign,
  hmacVerify,
  signJwt,
  verifyJwt,
  verifyPassword,
} from "../worker/infrastructure/security/webCryptoSecurity.ts";

const mockEnv = { JWT_SECRET: "unit-test-secret" } as Env;

test("webCryptoSecurity signs/verifies HMAC, JWT, and PBKDF2 passwords", async () => {
  const bytes = new TextEncoder().encode("hello+edge/world");
  const encoded = b64urlEncode(bytes);
  assert.deepEqual(b64urlDecode(encoded), bytes);

  const sig = await hmacSign("payload", "secret");
  assert.equal(await hmacVerify("payload", sig, "secret"), true);
  assert.equal(await hmacVerify("payload", sig, "wrong"), false);

  const jwt = await signJwt({ sub: "t1", email: "a@b.test" }, mockEnv, 60);
  const claims = await verifyJwt(jwt, mockEnv);
  assert.equal(claims?.sub, "t1");
  assert.equal(claims?.email, "a@b.test");
  assert.equal(await verifyJwt(`${jwt}x`, mockEnv), null);

  const expiredJwt = await signJwt({ sub: "t1", email: "a@b.test" }, mockEnv, -10);
  assert.equal(await verifyJwt(expiredJwt, mockEnv), null);

  const hash = await hashPassword("Passw0rd!");
  assert.equal(hash.startsWith("pbkdf2:"), true);
  assert.equal(await verifyPassword("Passw0rd!", hash), true);
  assert.equal(await verifyPassword("WrongPass!", hash), false);
});

test("heuristicFallbackPolicy maps todayIso and tomorrowIso without inverting arguments", () => {
  const todayIso = "2026-12-16";
  const tomorrowIso = "2026-12-17";

  assert.deepEqual(
    heuristicFallbackPolicy.decide({ text: "What slots are available today?", todayIso, tomorrowIso }),
    { action: "check_slots", date: todayIso }
  );
  assert.deepEqual(
    heuristicFallbackPolicy.decide({ text: "What slots are available tomorrow?", todayIso, tomorrowIso }),
    { action: "check_slots", date: tomorrowIso }
  );
  assert.deepEqual(
    heuristicFallbackPolicy.decide({
      text: "Book 2026-12-20 at 10:00 for Sarah Connor - Dental Checkup",
      todayIso,
      tomorrowIso,
    }),
    {
      action: "book",
      date: "2026-12-20",
      time: "10:00",
      clientName: "Sarah Connor",
      serviceName: "Dental Checkup",
    }
  );
});

test("workersAiGateway calls AI_MODEL with tools and falls back cleanly on errors", async () => {
  assert.deepEqual(parseAiResponse({ response: "  Hi!  ", tool_calls: null }, "t1"), {
    action: "reply",
    reply: "Hi!",
  });

  let capturedModel = "";
  let capturedInput: Record<string, unknown> = {};

  const gateway = createWorkersAiGateway({
    async run(model, input) {
      capturedModel = model;
      capturedInput = input;
      return { tool_calls: [{ name: "list_appointments", arguments: {} }] };
    },
  });

  const decision = await gateway.decide({
    tenantId: "t1",
    businessName: "BrightSmile",
    todayIso: "2026-12-16",
    tomorrowIso: "2026-12-17",
    historyMessages: [{ role: "user", content: "List my appointments" }],
  });

  assert.equal(capturedModel, AI_MODEL);
  assert.equal(Array.isArray(capturedInput.tools), true);
  assert.deepEqual(decision, {
    action: "list",
    date: undefined,
    time: undefined,
    clientName: undefined,
    serviceName: undefined,
  });

  const origWarn = console.warn;
  const warnings: unknown[][] = [];
  console.warn = (...args: unknown[]) => warnings.push(args);
  try {
    const failingGateway = createWorkersAiGateway({
      async run() {
        throw new Error("Simulated AI error");
      },
    });
    const failed = await failingGateway.decide({
      tenantId: "t1",
      businessName: "BrightSmile",
      todayIso: "2026-12-16",
      tomorrowIso: "2026-12-17",
      historyMessages: [{ role: "user", content: "Hello" }],
    });
    assert.equal(failed, null);
    assert.equal(String(warnings[0][0]).includes("[webhook] Workers AI call failed"), true);
  } finally {
    console.warn = origWarn;
  }
});

test("googleOAuthClient builds authorization URL and handles verified/unverified profiles", async () => {
  const url = new URL(
    buildGoogleAuthUrl({
      clientId: "cid-123",
      redirectUri: "https://example.test/api/auth/google/callback",
      state: "payload.sig",
    })
  );
  assert.equal(url.origin, "https://accounts.google.com");
  assert.equal(url.searchParams.get("client_id"), "cid-123");
  assert.equal(url.searchParams.get("state"), "payload.sig");

  const origFetch = globalThis.fetch;
  try {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const target = String(input);
      if (target.includes("oauth2.googleapis.com/token")) {
        return new Response(JSON.stringify({ access_token: "at-1" }), { status: 200 });
      }
      return new Response(JSON.stringify({ email: "Dr@Clinic.Test", email_verified: true, name: "Dr. Lin" }), {
        status: 200,
      });
    }) as typeof fetch;

    const okResult = await exchangeGoogleCodeForProfile({
      code: "c1",
      clientId: "cid",
      clientSecret: "csec",
      redirectUri: "https://example.test/cb",
    });
    assert.deepEqual(okResult, { ok: true, profile: { email: "dr@clinic.test", name: "Dr. Lin" } });

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const target = String(input);
      if (target.includes("oauth2.googleapis.com/token")) {
        return new Response(JSON.stringify({ access_token: "at-1" }), { status: 200 });
      }
      return new Response(JSON.stringify({ email: "dr@clinic.test", email_verified: false }), { status: 200 });
    }) as typeof fetch;

    const unverified = await exchangeGoogleCodeForProfile({
      code: "c1",
      clientId: "cid",
      clientSecret: "csec",
      redirectUri: "https://example.test/cb",
    });
    assert.deepEqual(unverified, { ok: false, reason: "unverified" });
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("workersAiGateway retries transient failures, falls back on persistent failure, uses circuit breaker, and fails closed on invalid payloads", async () => {
  const origWarn = console.warn;
  console.warn = () => {};

  try {
    // 1) Transient primary error recovers on retry with 0 fallback calls.
    const transientCalls: string[] = [];
    const sleepCalls: number[] = [];
    const transientGateway = createWorkersAiGateway(
      {
        async run(model) {
          transientCalls.push(model);
          if (transientCalls.length === 1) throw new Error("Transient 502");
          return { response: "Recovered" };
        },
      },
      { retryDelayMs: 50, sleep: async (ms) => { sleepCalls.push(ms); } }
    );
    const recovered = await transientGateway.decide({
      tenantId: "t1",
      businessName: "BrightSmile",
      todayIso: "2026-12-30",
      tomorrowIso: "2026-12-31",
      historyMessages: [{ role: "user", content: "Hi" }],
    });
    assert.deepEqual(recovered, { action: "reply", reply: "Recovered" });
    assert.deepEqual(transientCalls, [AI_MODEL, AI_MODEL]);
    assert.deepEqual(sleepCalls, [50]);

    // 2) Persistent primary failure falls back to FALLBACK_AI_MODEL.
    const fallbackCalls: string[] = [];
    const fallbackGateway = createWorkersAiGateway(
      {
        async run(model) {
          fallbackCalls.push(model);
          if (model === AI_MODEL) throw new Error("Primary down");
          return { tool_calls: [{ name: "list_appointments", arguments: {} }] };
        },
      },
      { retryDelayMs: 0 }
    );
    const fallbackDecision = await fallbackGateway.decide({
      tenantId: "t1",
      businessName: "BrightSmile",
      todayIso: "2026-12-30",
      tomorrowIso: "2026-12-31",
      historyMessages: [{ role: "user", content: "List" }],
    });
    assert.equal(fallbackDecision?.action, "list");
    assert.deepEqual(fallbackCalls, [AI_MODEL, AI_MODEL, FALLBACK_AI_MODEL]);

    // 3) Circuit breaker opens after threshold, skips primary during cooldown, then closes on half-open success.
    let fakeNow = 1000;
    let primaryShouldFail = true;
    const cbCalls: string[] = [];
    const circuitBreaker = createAiCircuitBreaker({
      failureThreshold: 2,
      cooldownMs: 30_000,
      now: () => fakeNow,
    });
    const cbGateway = createWorkersAiGateway(
      {
        async run(model) {
          cbCalls.push(model);
          if (model === AI_MODEL && primaryShouldFail) throw new Error("Primary outage");
          return { response: `ok:${model}` };
        },
      },
      { retryDelayMs: 0, maxPrimaryRetries: 0, circuitBreaker }
    );

    const req = {
      tenantId: "t1",
      businessName: "BrightSmile",
      todayIso: "2026-12-30",
      tomorrowIso: "2026-12-31",
      historyMessages: [{ role: "user" as const, content: "Hi" }],
    };

    await cbGateway.decide(req); // failure 1 -> closed
    assert.equal(circuitBreaker.getState(), "closed");
    await cbGateway.decide(req); // failure 2 -> open
    assert.equal(circuitBreaker.getState(), "open");

    cbCalls.length = 0;
    const openRes = await cbGateway.decide(req); // open -> skips primary
    assert.deepEqual(openRes, { action: "reply", reply: `ok:${FALLBACK_AI_MODEL}` });
    assert.deepEqual(cbCalls, [FALLBACK_AI_MODEL]);

    fakeNow += 30_000;
    primaryShouldFail = false;
    cbCalls.length = 0;
    const halfOpenRes = await cbGateway.decide(req); // half_open -> probe primary -> closed
    assert.deepEqual(halfOpenRes, { action: "reply", reply: `ok:${AI_MODEL}` });
    assert.deepEqual(cbCalls, [AI_MODEL]);
    assert.equal(circuitBreaker.getState(), "closed");

    // 4) Invalid/unknown tool payload from healthy primary fails closed immediately without invoking fallback.
    const invalidCalls: string[] = [];
    const invalidGateway = createWorkersAiGateway({
      async run(model) {
        invalidCalls.push(model);
        return { tool_calls: [{ name: "delete_database", arguments: {} }] };
      },
    });
    const invalidRes = await invalidGateway.decide(req);
    assert.equal(invalidRes, null);
    assert.deepEqual(invalidCalls, [AI_MODEL]);
  } finally {
    console.warn = origWarn;
  }
});
