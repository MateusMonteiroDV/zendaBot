import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import { Miniflare } from "miniflare";
import worker from "../worker/index.ts";

const __dirname = dirname(fileURLToPath(import.meta.url));
const migrationsDir = resolve(__dirname, "../migrations");
const migrationSqlList = readdirSync(migrationsDir)
  .filter((name) => name.endsWith(".sql"))
  .sort()
  .map((name) => readFileSync(resolve(migrationsDir, name), "utf8"));

const JWT_SECRET = "test-jwt-secret-for-miniflare";

let mf: Miniflare;
let db: D1Database;
let tenantId: string;
let authToken: string;

const mockAssets = {
  fetch: async () => new Response("Not found", { status: 404 }),
} as unknown as Fetcher;

function futureIsoDate(daysAhead: number): string {
  return new Date(Date.now() + daysAhead * 86400_000).toISOString().slice(0, 10);
}

async function applySchema(d1: D1Database) {
  for (const sql of migrationSqlList) {
    const statements = sql
      .split(";")
      .map((s) => s.trim())
      .filter(Boolean);
    for (const stmt of statements) {
      await d1.prepare(stmt).run();
    }
  }
}

async function callWorker(
  path: string,
  options: {
    method?: string;
    token?: string;
    body?: unknown;
    dbOverride?: D1Database;
    aiRun?: (model: string, input: Record<string, unknown>) => Promise<Record<string, unknown>>;
  } = {}
) {
  const headers: Record<string, string> = {};
  if (options.token) headers.authorization = `Bearer ${options.token}`;
  if (options.body !== undefined) headers["content-type"] = "application/json";

  const req = new Request(`https://example.test${path}`, {
    method: options.method || "POST",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  return worker.fetch(req, {
    DB: options.dbOverride || db,
    AI: {
      run:
        options.aiRun ||
        (async () => ({
          response: "Default mock reply",
        })),
    },
    ASSETS: mockAssets,
    JWT_SECRET,
  });
}

async function sendWebhook(
  text: string,
  options: {
    targetTenantId?: string;
    token?: string | null;
    remoteJid?: string;
    messageId?: string;
    dbOverride?: D1Database;
    aiRun?: (model: string, input: Record<string, unknown>) => Promise<Record<string, unknown>>;
  } = {}
) {
  const id = options.targetTenantId ?? tenantId;
  const token = options.token === null ? undefined : options.token ?? authToken;
  const key: { id?: string; remoteJid: string } = {
    remoteJid: options.remoteJid || "14155550100@s.whatsapp.net",
  };
  if (options.messageId !== undefined) {
    key.id = options.messageId;
  }
  return callWorker(`/api/whatsapp/${id}/webhook`, {
    method: "POST",
    token,
    dbOverride: options.dbOverride,
    aiRun: options.aiRun,
    body: {
      key,
      pushName: "Web Guest",
      message: { conversation: text },
    },
  });
}

before(async () => {
  mf = new Miniflare({
    enableDevRegistry: false,
    telemetry: { enabled: false },
    workers: [
      {
        config: {
          name: "zendabot-test",
          compatibilityDate: "2026-12-01",
          manifest: {
            mainModule: "index.js",
            modules: {
              "index.js": {
                type: "esm",
                contents: "export default { fetch() { return new Response('ok'); } };",
              },
            },
          },
          env: {
            DB: {
              type: "d1",
              id: "zendabot-test-db",
            },
          },
        },
      },
    ],
  });
  db = await mf.getD1Database("DB");
  await applySchema(db);

  const res = await callWorker("/api/auth/register", {
    method: "POST",
    body: {
      name: "Dr. Test",
      email: "clinic@test.dev",
      password: "Password123!",
      businessName: "Test Dental Clinic",
    },
  });
  assert.equal(res.status, 201);
  const data = (await res.json()) as { token: string; user: { id: string } };
  authToken = data.token;
  tenantId = data.user.id;
});

beforeEach(async () => {
  await db.prepare("DELETE FROM webhook_idempotency").run();
  await db.prepare("DELETE FROM appointments").run();
  await db.prepare("DELETE FROM chat_history").run();
});

after(async () => {
  await mf?.dispose();
});

test("rejects missing token and mismatched tenantId with 401 and 0 AI calls", async () => {
  let aiCalls = 0;
  const aiRun = async () => {
    aiCalls += 1;
    return { response: "unexpected" };
  };

  const noTokenRes = await sendWebhook("Hello", { token: null, aiRun });
  assert.equal(noTokenRes.status, 401);

  const wrongTenantRes = await sendWebhook("Hello", {
    targetTenantId: "other-tenant-id",
    aiRun,
  });
  assert.equal(wrongTenantRes.status, 401);

  const emptyTextRes = await sendWebhook("   ", { aiRun });
  assert.equal(emptyTextRes.status, 400);
  assert.equal(aiCalls, 0);
});

test("passes active AI_MODEL, 4 sanitized tools, and non-duplicated structured messages", async () => {
  await db
    .prepare("INSERT INTO chat_history (id, tenant_id, client_phone, role, content) VALUES (?, ?, ?, ?, ?)")
    .bind("h1", tenantId, "14155550100", "user", "Hi there")
    .run();
  await db
    .prepare("INSERT INTO chat_history (id, tenant_id, client_phone, role, content) VALUES (?, ?, ?, ?, ?)")
    .bind("h2", tenantId, "14155550100", "assistant", "Hello! How can I help?")
    .run();

  let capturedModel = "";
  let capturedInput: Record<string, unknown> = {};

  const res = await sendWebhook("What slots are open tomorrow?", {
    aiRun: async (model, input) => {
      capturedModel = model;
      capturedInput = input;
      return {
        tool_calls: [{ name: "get_available_slots", arguments: { date: "tomorrow" } }],
      };
    },
  });

  assert.equal(res.status, 200);
  assert.equal(capturedModel, "@cf/meta/llama-3.1-8b-instruct-fast");

  const tools = capturedInput.tools as Array<{
    type: string;
    function: {
      name: string;
      parameters?: { properties?: Record<string, unknown> };
    };
  }>;
  assert.equal(Array.isArray(tools), true);
  assert.deepEqual(
    tools.map((t) => ({ type: t.type, name: t.function.name })),
    [
      { type: "function", name: "get_available_slots" },
      { type: "function", name: "book_appointment" },
      { type: "function", name: "list_appointments" },
      { type: "function", name: "cancel_appointment" },
    ]
  );
  for (const tool of tools) {
    const props = Object.keys(tool.function.parameters?.properties || {});
    assert.equal(props.includes("tenantId"), false);
    assert.equal(props.includes("clientPhone"), false);
    assert.equal(props.includes("status"), false);
  }

  const messages = capturedInput.messages as Array<{ role: string; content: string }>;
  assert.equal(messages[0].role, "system");
  assert.deepEqual(messages.slice(1), [
    { role: "user", content: "Hi there" },
    { role: "assistant", content: "Hello! How can I help?" },
    { role: "user", content: "What slots are open tomorrow?" },
  ]);
});

test("legacy tool_calls books appointment in D1, detects conflict, and calls AI once per request", async () => {
  const bookingDate = futureIsoDate(2);
  let aiCalls = 0;

  const firstRes = await sendWebhook(`Book ${bookingDate} at 10:00 for Sarah Connor`, {
    aiRun: async () => {
      aiCalls += 1;
      return {
        tool_calls: [
          {
            name: "book_appointment",
            arguments: {
              date: bookingDate,
              time: "10:00",
              clientName: "Sarah Connor",
              serviceName: "Dental Checkup",
            },
          },
        ],
      };
    },
  });

  assert.equal(firstRes.status, 200);
  assert.equal(aiCalls, 1);
  const firstBody = (await firstRes.json()) as {
    reply: string;
    toolUsed: string;
    appointment?: { clientName: string; startTime: string };
  };
  assert.equal(firstBody.toolUsed, "tool:book_appointment");
  assert.equal(firstBody.appointment?.clientName, "Sarah Connor");
  assert.match(firstBody.reply, /Confirmed!/);

  const apptCount = await db
    .prepare("SELECT COUNT(*) AS cnt FROM appointments WHERE tenant_id = ?")
    .bind(tenantId)
    .first<{ cnt: number }>();
  assert.equal(apptCount?.cnt, 1);

  const chatCount = await db
    .prepare("SELECT COUNT(*) AS cnt FROM chat_history WHERE tenant_id = ?")
    .bind(tenantId)
    .first<{ cnt: number }>();
  assert.equal(chatCount?.cnt, 2);

  const conflictRes = await sendWebhook(`Book ${bookingDate} at 10:00 for John Doe`, {
    aiRun: async () => {
      aiCalls += 1;
      return {
        tool_calls: [
          {
            name: "book_appointment",
            arguments: {
              date: bookingDate,
              time: "10:00",
              clientName: "John Doe",
            },
          },
        ],
      };
    },
  });

  assert.equal(conflictRes.status, 200);
  assert.equal(aiCalls, 2);
  const conflictBody = (await conflictRes.json()) as {
    reply: string;
    toolUsed: string;
    appointment?: unknown;
  };
  assert.equal(conflictBody.toolUsed, "tool:book_appointment(conflict)");
  assert.equal(conflictBody.appointment, undefined);
  assert.match(conflictBody.reply, /Available times on/);
  const alternativesSection = conflictBody.reply.split("Available times on")[1] ?? "";
  assert.match(alternativesSection, /08:00/);
  assert.equal(alternativesSection.includes("10:00"), false);

  const apptCountAfter = await db
    .prepare("SELECT COUNT(*) AS cnt FROM appointments WHERE tenant_id = ?")
    .bind(tenantId)
    .first<{ cnt: number }>();
  assert.equal(apptCountAfter?.cnt, 1);
});

test("supports OpenAI tool_calls in res.tool_calls and res.choices[0].message.tool_calls for book, list, cancel, and slot filtering", async () => {
  const bookingDate = futureIsoDate(3);
  const bookRes = await sendWebhook("Book", {
    aiRun: async () => ({
      choices: [
        {
          message: {
            role: "assistant",
            content: null,
            tool_calls: [
              {
                id: "call_book_1",
                type: "function",
                function: {
                  name: "book_appointment",
                  arguments: JSON.stringify({
                    date: bookingDate,
                    time: "09:00",
                    clientName: "Alice Mercer",
                    serviceName: "Cleaning",
                  }),
                },
              },
            ],
          },
        },
      ],
    }),
  });
  assert.equal(bookRes.status, 200);
  const bookBody = (await bookRes.json()) as {
    reply: string;
    toolUsed: string;
    appointment?: { clientName: string; summary: string; startTime: string };
  };
  assert.equal(bookBody.toolUsed, "tool:book_appointment");
  assert.equal(bookBody.appointment?.clientName, "Alice Mercer");
  assert.equal(bookBody.appointment?.summary, "Cleaning");
  assert.equal(bookBody.appointment?.startTime, `${bookingDate}T09:00:00.000Z`);

  const checkRes = await sendWebhook(`What times are open on ${bookingDate}?`, {
    aiRun: async () => ({
      tool_calls: [
        {
          id: "call_slots_1",
          type: "function",
          function: {
            name: "get_available_slots",
            arguments: JSON.stringify({ date: bookingDate }),
          },
        },
      ],
    }),
  });
  assert.equal(checkRes.status, 200);
  const checkBody = (await checkRes.json()) as { reply: string; toolUsed: string };
  assert.equal(checkBody.toolUsed, "tool:get_available_slots");
  assert.match(checkBody.reply, /08:00/);
  assert.match(checkBody.reply, /08:30/);
  assert.match(checkBody.reply, /09:30/);
  assert.equal(checkBody.reply.includes("09:00"), false);

  const rawSlotsRes = await callWorker(`/api/scheduling/${tenantId}/slots?date=${bookingDate}`, {
    method: "GET",
    token: authToken,
  });
  assert.equal(rawSlotsRes.status, 200);
  const rawSlotsBody = (await rawSlotsRes.json()) as {
    slots: Array<{ startTime: string; available: boolean }>;
  };
  const slot0900 = rawSlotsBody.slots.find((s) => s.startTime.endsWith("T09:00:00.000Z"));
  const slot0930 = rawSlotsBody.slots.find((s) => s.startTime.endsWith("T09:30:00.000Z"));
  assert.equal(slot0900?.available, false);
  assert.equal(slot0930?.available, true);

  const listRes = await sendWebhook("Check my appointments", {
    aiRun: async () => ({
      tool_calls: [
        {
          id: "call_list_1",
          type: "function",
          function: {
            name: "list_appointments",
            arguments: "{}",
          },
        },
      ],
    }),
  });
  assert.equal(listRes.status, 200);
  const listBody = (await listRes.json()) as { reply: string; toolUsed: string };
  assert.equal(listBody.toolUsed, "tool:list_appointments");
  assert.match(listBody.reply, /Alice Mercer/);

  const cancelRes = await sendWebhook("Cancel latest", {
    aiRun: async () => ({
      choices: [
        {
          message: {
            role: "assistant",
            content: null,
            tool_calls: [
              {
                id: "call_cancel_1",
                type: "function",
                function: {
                  name: "cancel_appointment",
                  arguments: "{}",
                },
              },
            ],
          },
        },
      ],
    }),
  });
  assert.equal(cancelRes.status, 200);
  const cancelBody = (await cancelRes.json()) as { reply: string; toolUsed: string };
  assert.equal(cancelBody.toolUsed, "tool:cancel_appointment");
  assert.match(cancelBody.reply, /Cancelled appointment for Alice Mercer/);

  const row = await db
    .prepare("SELECT status FROM appointments WHERE tenant_id = ?")
    .bind(tenantId)
    .first<{ status: string }>();
  assert.equal(row?.status, "cancelled");
});

test("executes only the first tool_call when multiple tool_calls are returned", async () => {
  const bookingDate = futureIsoDate(3);
  await sendWebhook("Book", {
    aiRun: async () => ({
      tool_calls: [
        {
          name: "book_appointment",
          arguments: { date: bookingDate, time: "14:00", clientName: "Bob Stone" },
        },
      ],
    }),
  });

  const warnings: unknown[][] = [];
  const origWarn = console.warn;
  console.warn = (...args: unknown[]) => warnings.push(args);

  try {
    const res = await sendWebhook("List and cancel", {
      aiRun: async () => ({
        tool_calls: [
          { name: "list_appointments", arguments: {} },
          { name: "cancel_appointment", arguments: {} },
        ],
      }),
    });

    assert.equal(res.status, 200);
    const body = (await res.json()) as { toolUsed: string; reply: string };
    assert.equal(body.toolUsed, "tool:list_appointments");
    assert.match(body.reply, /Bob Stone/);

    const row = await db
      .prepare("SELECT status FROM appointments WHERE tenant_id = ?")
      .bind(tenantId)
      .first<{ status: string }>();
    assert.equal(row?.status, "scheduled");
    assert.equal(
      warnings.some((w) => String(w[0]).includes("multiple tool_calls")),
      true
    );
  } finally {
    console.warn = origWarn;
  }
});

test("returns trimmed ai:reply for pure non-empty text including tool_calls: null", async () => {
  const res = await sendWebhook("Hi", {
    aiRun: async () => ({
      response: "   Welcome to Test Dental Clinic! How may I help?   ",
      tool_calls: null as unknown as undefined,
    }),
  });

  assert.equal(res.status, 200);
  const body = (await res.json()) as { reply: string; toolUsed: string };
  assert.equal(body.toolUsed, "ai:reply");
  assert.equal(body.reply, "Welcome to Test Dental Clinic! How may I help?");

  const openAiNullCallsRes = await sendWebhook("Hi again", {
    aiRun: async () => ({
      choices: [
        {
          message: {
            role: "assistant",
            content: "  Sure, ask me about tomorrow's times!  ",
            tool_calls: null,
          },
        },
      ],
    }),
  });
  assert.equal(openAiNullCallsRes.status, 200);
  const openAiBody = (await openAiNullCallsRes.json()) as { reply: string; toolUsed: string };
  assert.equal(openAiBody.toolUsed, "ai:reply");
  assert.equal(openAiBody.reply, "Sure, ask me about tomorrow's times!");

  const apptCount = await db
    .prepare("SELECT COUNT(*) AS cnt FROM appointments WHERE tenant_id = ?")
    .bind(tenantId)
    .first<{ cnt: number }>();
  assert.equal(apptCount?.cnt, 0);
});

test("fails closed with 503 error:ai_unavailable on prototype/unknown tool, malformed args, empty payloads, and AI errors without mutating D1", async () => {
  const warnings: unknown[][] = [];
  const origWarn = console.warn;
  console.warn = (...args: unknown[]) => warnings.push(args);

  const beforeAppointments = await db
    .prepare("SELECT COUNT(*) AS cnt FROM appointments WHERE tenant_id = ?")
    .bind(tenantId)
    .first<{ cnt: number }>();
  const beforeChat = await db
    .prepare("SELECT COUNT(*) AS cnt FROM chat_history WHERE tenant_id = ? AND role = 'assistant'")
    .bind(tenantId)
    .first<{ cnt: number }>();

  const longUnknownTool = `unknown_${"x".repeat(120)}`;
  const fallbackPayloads: Array<{ label: string; aiRun: () => Promise<Record<string, unknown>> }> = [
    {
      label: "unknown tool",
      aiRun: async () => ({ tool_calls: [{ name: longUnknownTool, arguments: {} }] }),
    },
    {
      label: "prototype tool toString",
      aiRun: async () => ({ tool_calls: [{ name: "toString", arguments: {} }] }),
    },
    {
      label: "prototype tool constructor",
      aiRun: async () => ({ tool_calls: [{ name: "constructor", arguments: {} }] }),
    },
    {
      label: "prototype tool valueOf",
      aiRun: async () => ({ tool_calls: [{ name: "valueOf", arguments: {} }] }),
    },
    {
      label: "prototype tool __proto__",
      aiRun: async () => ({ tool_calls: [{ name: "__proto__", arguments: {} }] }),
    },
    {
      label: "malformed JSON arguments",
      aiRun: async () => ({
        tool_calls: [{ function: { name: "get_available_slots", arguments: "{bad json" } }],
      }),
    },
    {
      label: "non-object arguments array",
      aiRun: async () => ({ tool_calls: [{ name: "get_available_slots", arguments: ["2026-12-20"] }] }),
    },
    {
      label: "null payload",
      aiRun: async () => null as unknown as Record<string, unknown>,
    },
    {
      label: "empty object",
      aiRun: async () => ({}),
    },
    {
      label: "empty tool_calls array",
      aiRun: async () => ({ tool_calls: [] }),
    },
    {
      label: "usage-only object",
      aiRun: async () => ({ usage: { prompt_tokens: 12, completion_tokens: 0, total_tokens: 12 } }),
    },
    {
      label: "empty response string",
      aiRun: async () => ({ response: "" }),
    },
    {
      label: "whitespace response",
      aiRun: async () => ({ response: "   \n  " }),
    },
    {
      label: "empty OpenAI content",
      aiRun: async () => ({ choices: [{ message: { role: "assistant", content: "", tool_calls: [] } }] }),
    },
    {
      label: "AI exception",
      aiRun: async () => {
        throw new Error("Simulated Workers AI outage");
      },
    },
  ];

  try {
    for (const item of fallbackPayloads) {
      const availRes = await sendWebhook("What times are available tomorrow?", {
        aiRun: item.aiRun,
      });
      assert.equal(availRes.status, 503, `${item.label} availability status`);
      const availBody = (await availRes.json()) as { message: string; reply: string; toolUsed: string };
      assert.equal(availBody.toolUsed, "error:ai_unavailable", item.label);
      assert.equal(availBody.reply.trim().length > 0, true, item.label);

      const greetRes = await sendWebhook("Hello there", {
        aiRun: item.aiRun,
      });
      assert.equal(greetRes.status, 503, `${item.label} greeting status`);
      const greetBody = (await greetRes.json()) as { message: string; reply: string; toolUsed: string };
      assert.equal(greetBody.toolUsed, "error:ai_unavailable", item.label);
      assert.equal(greetBody.reply.trim().length > 0, true, item.label);
    }

    const afterAppointments = await db
      .prepare("SELECT COUNT(*) AS cnt FROM appointments WHERE tenant_id = ?")
      .bind(tenantId)
      .first<{ cnt: number }>();
    const afterChat = await db
      .prepare("SELECT COUNT(*) AS cnt FROM chat_history WHERE tenant_id = ? AND role = 'assistant'")
      .bind(tenantId)
      .first<{ cnt: number }>();
    assert.equal(afterAppointments?.cnt, beforeAppointments?.cnt);
    assert.equal(afterChat?.cnt, beforeChat?.cnt);

    assert.equal(warnings.length >= fallbackPayloads.length * 2, true);
    for (const entry of warnings) {
      const meta = entry[1] as { tenantId?: string; toolName?: string } | undefined;
      assert.equal(meta?.tenantId, tenantId);
      if (meta?.toolName) {
        assert.equal(meta.toolName.length <= 64, true);
      }
    }
    const serializedWarnings = JSON.stringify(warnings);
    assert.equal(serializedWarnings.includes("What times are available tomorrow?"), false);
  } finally {
    console.warn = origWarn;
  }
});

test("fail-closed rejects regex booking when AI fails, while normalizing/validating tool_calls times and endTime", async () => {
  const bookingDate = futureIsoDate(5);
  const origWarn = console.warn;
  console.warn = () => {};

  try {
    const failedBookRes = await sendWebhook(`Book ${bookingDate} at 10:00 for Sarah Connor`, {
      aiRun: async () => ({}),
    });
    assert.equal(failedBookRes.status, 503);
    const failedBookBody = (await failedBookRes.json()) as {
      toolUsed: string;
      appointment?: unknown;
    };
    assert.equal(failedBookBody.toolUsed, "error:ai_unavailable");
    assert.equal(failedBookBody.appointment, undefined);

    const sarahCount = await db
      .prepare("SELECT COUNT(*) AS cnt FROM appointments WHERE tenant_id = ? AND client_name = 'Sarah Connor'")
      .bind(tenantId)
      .first<{ cnt: number }>();
    assert.equal(sarahCount?.cnt, 0);

    const pmBookRes = await sendWebhook(`Book ${bookingDate} at 02:30 PM for Elena Vance`, {
      aiRun: async () => ({
        tool_calls: [
          {
            name: "book_appointment",
            arguments: { date: bookingDate, time: "02:30 PM", clientName: "Elena Vance" },
          },
        ],
      }),
    });
    assert.equal(pmBookRes.status, 200);
    const pmBookBody = (await pmBookRes.json()) as {
      toolUsed: string;
      appointment?: { startTime: string };
    };
    assert.equal(pmBookBody.toolUsed, "tool:book_appointment");
    assert.equal(pmBookBody.appointment?.startTime, `${bookingDate}T14:30:00.000Z`);

    for (const badTime of ["25:00", "13:00 PM", bookingDate]) {
      const badTimeRes = await sendWebhook("Book appointment", {
        aiRun: async () => ({
          tool_calls: [
            {
              name: "book_appointment",
              arguments: { date: bookingDate, time: badTime, clientName: "John Doe" },
            },
          ],
        }),
      });
      assert.equal(badTimeRes.status, 200, badTime);
      const badTimeBody = (await badTimeRes.json()) as { toolUsed: string };
      assert.equal(badTimeBody.toolUsed, "validation:missing_booking_fields", badTime);
    }

    const badEndRes = await callWorker(`/api/scheduling/${tenantId}/book`, {
      method: "POST",
      token: authToken,
      body: {
        clientName: "Direct User",
        clientPhone: "14155550199",
        startTime: `${bookingDate}T16:00:00.000Z`,
        endTime: `${bookingDate}T15:30:00.000Z`,
      },
    });
    assert.equal(badEndRes.status, 400);

    const invalidEndRes = await callWorker(`/api/scheduling/${tenantId}/book`, {
      method: "POST",
      token: authToken,
      body: {
        clientName: "Direct User",
        clientPhone: "14155550199",
        startTime: `${bookingDate}T16:00:00.000Z`,
        endTime: "not-a-timestamp",
      },
    });
    assert.equal(invalidEndRes.status, 400);
  } finally {
    console.warn = origWarn;
  }
});

test("sanitizes non-string fields and rejects invalid ISO dates without rollover or exception", async () => {
  const nonStringRes = await sendWebhook("Book appointment", {
    aiRun: async () => ({
      tool_calls: [
        {
          name: "book_appointment",
          arguments: {
            date: 20261220,
            time: { hour: 10 },
            clientName: ["Sarah"],
            serviceName: { name: "Checkup" },
          },
        },
      ],
    }),
  });
  assert.equal(nonStringRes.status, 200);
  const nonStringBody = (await nonStringRes.json()) as { reply: string; toolUsed: string };
  assert.equal(nonStringBody.toolUsed, "validation:missing_booking_fields");
  assert.equal(nonStringBody.reply.includes("[object Object]"), false);

  for (const badDate of ["2026-02-30", "2026-13-45"]) {
    const badBookRes = await sendWebhook(`Book ${badDate} at 10:00 for Sarah`, {
      aiRun: async () => ({
        tool_calls: [
          {
            name: "book_appointment",
            arguments: {
              date: badDate,
              time: "10:00",
              clientName: "Sarah Connor",
            },
          },
        ],
      }),
    });
    assert.equal(badBookRes.status, 200, badDate);
    const badBookBody = (await badBookRes.json()) as { reply: string; toolUsed: string };
    assert.equal(badBookBody.toolUsed, "validation:invalid_booking_date", badDate);
    assert.equal(badBookBody.reply.includes("2026-03-02"), false, badDate);

    const slotsRes = await callWorker(`/api/scheduling/${tenantId}/slots?date=${badDate}`, {
      method: "GET",
      token: authToken,
    });
    assert.equal(slotsRes.status, 200, `slots ${badDate}`);
    const slotsBody = (await slotsRes.json()) as { date: string; slots: unknown[] };
    assert.equal(slotsBody.date, futureIsoDate(1), `slots fallback ${badDate}`);
  }

  const apptCount = await db
    .prepare("SELECT COUNT(*) AS cnt FROM appointments WHERE tenant_id = ?")
    .bind(tenantId)
    .first<{ cnt: number }>();
  assert.equal(apptCount?.cnt, 0);
});

test("returns 503 JSON without leaking internals on D1 initial chat_history or tool errors, and preserves 200 on final chat_history failure", async () => {
  const origError = console.error;
  const origWarn = console.warn;
  console.error = () => {};
  console.warn = () => {};

  try {
    let aiCallsOnInitialFailure = 0;
    const failingChatDb = {
      prepare(sql: string) {
        if (sql.includes("INSERT INTO chat_history")) {
          return {
            bind() {
              return {
                async run() {
                  throw new Error("SQLITE_FULL: database or disk is full");
                },
              };
            },
          };
        }
        return db.prepare(sql);
      },
    } as unknown as D1Database;

    const initErrRes = await sendWebhook("Book tomorrow at 10:00 for Sarah", {
      dbOverride: failingChatDb,
      aiRun: async () => {
        aiCallsOnInitialFailure += 1;
        return { response: "should not be called" };
      },
    });
    assert.equal(initErrRes.status, 503);
    assert.equal(aiCallsOnInitialFailure, 0);
    const initErrBody = (await initErrRes.json()) as { message: string; reply: string; toolUsed: string };
    assert.equal(initErrBody.toolUsed, "error:chat_history");
    assert.equal(initErrBody.message.includes("SQLITE_FULL"), false);
    assert.equal(initErrBody.reply.includes("SQLITE_FULL"), false);

    const chatAfterInitErr = await db
      .prepare("SELECT COUNT(*) AS cnt FROM chat_history WHERE tenant_id = ?")
      .bind(tenantId)
      .first<{ cnt: number }>();
    assert.equal(chatAfterInitErr?.cnt, 0);
    const apptAfterInitErr = await db
      .prepare("SELECT COUNT(*) AS cnt FROM appointments WHERE tenant_id = ?")
      .bind(tenantId)
      .first<{ cnt: number }>();
    assert.equal(apptAfterInitErr?.cnt, 0);

    const failingToolDb = {
      prepare(sql: string) {
        if (sql.includes("FROM appointments") || sql.includes("INTO appointments")) {
          return {
            bind() {
              return {
                async first() {
                  throw new Error("D1_ERROR: select appointments failed");
                },
                async all() {
                  throw new Error("D1_ERROR: select appointments failed");
                },
                async run() {
                  throw new Error("D1_ERROR: insert appointments failed");
                },
              };
            },
          };
        }
        return db.prepare(sql);
      },
    } as unknown as D1Database;

    const toolErrRes = await sendWebhook("Book tomorrow at 10:00 for Sarah", {
      dbOverride: failingToolDb,
      aiRun: async () => ({
        tool_calls: [
          {
            name: "book_appointment",
            arguments: { date: futureIsoDate(2), time: "10:00", clientName: "Sarah Connor" },
          },
        ],
      }),
    });
    assert.equal(toolErrRes.status, 503);
    const toolErrBody = (await toolErrRes.json()) as {
      message: string;
      reply: string;
      toolUsed: string;
      appointment?: unknown;
    };
    assert.equal(toolErrBody.toolUsed, "tool:book_appointment(error)");
    assert.equal(toolErrBody.appointment, undefined);
    assert.equal(toolErrBody.message.includes("D1_ERROR"), false);
    assert.equal(toolErrBody.reply.includes("D1_ERROR"), false);

    const apptAfterToolErr = await db
      .prepare("SELECT COUNT(*) AS cnt FROM appointments WHERE tenant_id = ?")
      .bind(tenantId)
      .first<{ cnt: number }>();
    assert.equal(apptAfterToolErr?.cnt, 0);
    const assistantAfterToolErr = await db
      .prepare("SELECT COUNT(*) AS cnt FROM chat_history WHERE tenant_id = ? AND role = 'assistant'")
      .bind(tenantId)
      .first<{ cnt: number }>();
    assert.equal(assistantAfterToolErr?.cnt, 0);

    const failingFinalChatDb = {
      prepare(sql: string) {
        if (sql.includes("INSERT INTO chat_history") && sql.includes("tool_used")) {
          return {
            bind() {
              return {
                async run() {
                  throw new Error("D1_ERROR: assistant chat_history write failed");
                },
              };
            },
          };
        }
        return db.prepare(sql);
      },
    } as unknown as D1Database;

    const bookingDate = futureIsoDate(4);
    const finalErrRes = await sendWebhook(`Book ${bookingDate} at 15:00 for Marcus Lee`, {
      dbOverride: failingFinalChatDb,
      aiRun: async () => ({
        tool_calls: [
          {
            name: "book_appointment",
            arguments: { date: bookingDate, time: "15:00", clientName: "Marcus Lee" },
          },
        ],
      }),
    });
    assert.equal(finalErrRes.status, 200);
    const finalErrBody = (await finalErrRes.json()) as {
      toolUsed: string;
      appointment?: { clientName: string };
    };
    assert.equal(finalErrBody.toolUsed, "tool:book_appointment");
    assert.equal(finalErrBody.appointment?.clientName, "Marcus Lee");

    const saved = await db
      .prepare("SELECT client_name FROM appointments WHERE tenant_id = ?")
      .bind(tenantId)
      .first<{ client_name: string }>();
    assert.equal(saved?.client_name, "Marcus Lee");
  } finally {
    console.error = origError;
    console.warn = origWarn;
  }
});

test("deduplicates webhook retries by key.id and releases claim on transient 503", async () => {
  const bookingDate = futureIsoDate(6);
  let aiCalls = 0;

  const first = await sendWebhook(`Book ${bookingDate} at 11:00 for Nora`, {
    messageId: "wamid-123",
    aiRun: async () => {
      aiCalls += 1;
      return {
        tool_calls: [
          {
            name: "book_appointment",
            arguments: { date: bookingDate, time: "11:00", clientName: "Nora" },
          },
        ],
      };
    },
  });
  assert.equal(first.status, 200);
  const firstBody = (await first.json()) as { toolUsed: string; reply: string };
  assert.equal(firstBody.toolUsed, "tool:book_appointment");

  const replay = await sendWebhook(`Book ${bookingDate} at 11:00 for Nora`, {
    messageId: "wamid-123",
    aiRun: async () => {
      aiCalls += 1;
      return { response: "Should not run" };
    },
  });
  assert.equal(replay.status, 200);
  const replayBody = (await replay.json()) as { toolUsed: string; reply: string };
  assert.equal(replayBody.toolUsed, "tool:book_appointment");
  assert.equal(replayBody.reply, firstBody.reply);
  assert.equal(aiCalls, 1);

  const apptCount = await db
    .prepare("SELECT COUNT(*) AS cnt FROM appointments WHERE tenant_id = ?")
    .bind(tenantId)
    .first<{ cnt: number }>();
  assert.equal(apptCount?.cnt, 1);

  // Transient 503 releases idempotency claim so a later retry succeeds.
  const origWarn = console.warn;
  console.warn = () => {};
  try {
    const failed = await sendWebhook("Say hi", {
      messageId: "wamid-retry-ok",
      aiRun: async () => {
        throw new Error("Temporary outage");
      },
    });
    assert.equal(failed.status, 503);

    const recovered = await sendWebhook("Say hi", {
      messageId: "wamid-retry-ok",
      aiRun: async () => ({ response: "Hello after retry!" }),
    });
    assert.equal(recovered.status, 200);
    const recoveredBody = (await recovered.json()) as { toolUsed: string; reply: string };
    assert.equal(recoveredBody.toolUsed, "ai:reply");
    assert.equal(recoveredBody.reply, "Hello after retry!");
  } finally {
    console.warn = origWarn;
  }
});

test("prevents double-booking under concurrent webhook requests for the same slot", async () => {
  const bookingDate = futureIsoDate(7);
  const [resA, resB] = await Promise.all([
    sendWebhook(`Book ${bookingDate} at 13:00 for Patient A`, {
      remoteJid: "14155550101@s.whatsapp.net",
      aiRun: async () => ({
        tool_calls: [
          {
            name: "book_appointment",
            arguments: { date: bookingDate, time: "13:00", clientName: "Patient A" },
          },
        ],
      }),
    }),
    sendWebhook(`Book ${bookingDate} at 13:00 for Patient B`, {
      remoteJid: "14155550102@s.whatsapp.net",
      aiRun: async () => ({
        tool_calls: [
          {
            name: "book_appointment",
            arguments: { date: bookingDate, time: "13:00", clientName: "Patient B" },
          },
        ],
      }),
    }),
  ]);

  assert.equal(resA.status, 200);
  assert.equal(resB.status, 200);
  const bodyA = (await resA.json()) as { toolUsed: string };
  const bodyB = (await resB.json()) as { toolUsed: string };
  assert.deepEqual([bodyA.toolUsed, bodyB.toolUsed].sort(), [
    "tool:book_appointment",
    "tool:book_appointment(conflict)",
  ]);

  const apptCount = await db
    .prepare("SELECT COUNT(*) AS cnt FROM appointments WHERE tenant_id = ?")
    .bind(tenantId)
    .first<{ cnt: number }>();
  assert.equal(apptCount?.cnt, 1);
});

test("isolates list_appointments and cancel_appointment by clientPhone within the same tenant", async () => {
  const bookingDate = futureIsoDate(8);

  const bookA = await sendWebhook(`Book ${bookingDate} at 15:00 for Patient A`, {
    remoteJid: "14155550100@s.whatsapp.net",
    aiRun: async () => ({
      tool_calls: [
        {
          name: "book_appointment",
          arguments: { date: bookingDate, time: "15:00", clientName: "Patient A" },
        },
      ],
    }),
  });
  assert.equal(bookA.status, 200);

  const listB = await sendWebhook("List my appointments", {
    remoteJid: "14155550200@s.whatsapp.net",
    aiRun: async () => ({
      tool_calls: [{ name: "list_appointments", arguments: {} }],
    }),
  });
  assert.equal(listB.status, 200);
  const listBBody = (await listB.json()) as { reply: string };
  assert.equal(listBBody.reply.includes("Patient A"), false);
  assert.match(listBBody.reply, /no scheduled appointments/i);

  const cancelB = await sendWebhook("Cancel my appointment", {
    remoteJid: "14155550200@s.whatsapp.net",
    aiRun: async () => ({
      tool_calls: [{ name: "cancel_appointment", arguments: {} }],
    }),
  });
  assert.equal(cancelB.status, 200);
  const cancelBBody = (await cancelB.json()) as { reply: string };
  assert.match(cancelBBody.reply, /could not find an active scheduled appointment/i);

  const rowA = await db
    .prepare("SELECT status FROM appointments WHERE tenant_id = ? AND client_phone = ?")
    .bind(tenantId, "14155550100")
    .first<{ status: string }>();
  assert.equal(rowA?.status, "scheduled");
});
