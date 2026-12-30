import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import { Miniflare } from "miniflare";
import { createD1AppointmentRepository } from "../worker/infrastructure/d1/d1AppointmentRepository.ts";
import { createD1ChatHistoryRepository } from "../worker/infrastructure/d1/d1ChatHistoryRepository.ts";
import { createD1TenantRepository } from "../worker/infrastructure/d1/d1TenantRepository.ts";
import { createD1WebhookIdempotencyRepository } from "../worker/infrastructure/d1/d1WebhookIdempotencyRepository.ts";

const __dirname = dirname(fileURLToPath(import.meta.url));
const migrationsDir = resolve(__dirname, "../migrations");
const migrationSqlList = readdirSync(migrationsDir)
  .filter((name) => name.endsWith(".sql"))
  .sort()
  .map((name) => readFileSync(resolve(migrationsDir, name), "utf8"));

let mf: Miniflare;
let db: D1Database;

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

before(async () => {
  mf = new Miniflare({
    enableDevRegistry: false,
    telemetry: { enabled: false },
    workers: [
      {
        config: {
          name: "zendabot-d1-test",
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
              id: "test-d1-repos",
            },
          },
        },
      },
    ],
  });
  db = await mf.getD1Database("DB");
  await applySchema(db);
});

after(async () => {
  await mf?.dispose();
});

beforeEach(async () => {
  await db.prepare("DELETE FROM webhook_idempotency").run();
  await db.prepare("DELETE FROM chat_history").run();
  await db.prepare("DELETE FROM appointments").run();
  await db.prepare("DELETE FROM user_owner").run();
});

test("d1TenantRepository creates defaults, checks existence, and preserves COALESCE on updateConfig", async () => {
  const tenantRepo = createD1TenantRepository(db);
  const created = await tenantRepo.create({
    id: "t-1",
    userName: "Dr. Ana",
    email: "ana@clinic.test",
    passwordHash: "hash-1",
    businessName: "Ana Clinic",
    authProvider: "password",
  });

  assert.equal(created.timezone, "America/Sao_Paulo");
  assert.equal(created.calendar_id, "primary");
  assert.equal(created.business_hours_start, "08:00");
  assert.equal(created.business_hours_end, "18:00");
  assert.equal(created.appointment_duration_minutes, 30);
  assert.equal(await tenantRepo.existsByEmail("ana@clinic.test"), true);
  assert.equal(await tenantRepo.existsByEmail("missing@clinic.test"), false);
  assert.equal((await tenantRepo.findByEmail("ana@clinic.test"))?.id, "t-1");

  const updated = await tenantRepo.updateConfig("t-1", { timeZone: "America/New_York", appointmentDurationMinutes: 45 });
  assert.equal(updated.timezone, "America/New_York");
  assert.equal(updated.appointment_duration_minutes, 45);
  assert.equal(updated.calendar_id, "primary");
  assert.equal(updated.business_hours_start, "08:00");
});

test("d1AppointmentRepository handles conflicts, tenant isolation, cancellation, and phone filter", async () => {
  const tenantRepo = createD1TenantRepository(db);
  const apptRepo = createD1AppointmentRepository(db);

  await tenantRepo.create({
    id: "t-1",
    userName: "Owner 1",
    email: "o1@test",
    passwordHash: "h1",
    businessName: "Clinic 1",
    authProvider: "password",
  });
  await tenantRepo.create({
    id: "t-2",
    userName: "Owner 2",
    email: "o2@test",
    passwordHash: "h2",
    businessName: "Clinic 2",
    authProvider: "password",
  });

  await apptRepo.create({
    id: "a-1",
    tenantId: "t-1",
    clientPhone: "14155550111",
    clientName: "Alice",
    googleEventId: "g-1",
    startTime: "2026-12-20T10:00:00.000Z",
    endTime: "2026-12-20T10:30:00.000Z",
    summary: "Consult",
    description: "",
    clientEmail: "",
  });

  // Overlapping vs adjacent slots
  assert.equal(await apptRepo.hasConflict("t-1", "2026-12-20T10:15:00.000Z", "2026-12-20T10:45:00.000Z"), true);
  assert.equal(await apptRepo.hasConflict("t-1", "2026-12-20T10:30:00.000Z", "2026-12-20T11:00:00.000Z"), false);
  assert.equal(await apptRepo.hasConflict("t-2", "2026-12-20T10:00:00.000Z", "2026-12-20T10:30:00.000Z"), false);

  await apptRepo.insert({
    id: "a-2",
    tenantId: "t-1",
    clientPhone: "14155550222",
    clientName: "Bob",
    googleEventId: "g-2",
    startTime: "2026-12-20T11:00:00.000Z",
    endTime: "2026-12-20T11:30:00.000Z",
    summary: "Cleaning",
    description: "",
    clientEmail: "",
  });

  assert.equal(await apptRepo.countByTenant("t-1"), 2);
  assert.equal((await apptRepo.listByTenant("t-1", "0222")).length, 1);

  // Tenant isolation on cancelById
  await apptRepo.cancelById("a-1", "t-2");
  assert.equal((await apptRepo.listUpcomingScheduled("t-1", 5)).length, 2);

  await apptRepo.cancelById("a-1", "t-1");
  assert.equal((await apptRepo.listUpcomingScheduled("t-1", 5)).length, 1);

  await apptRepo.cancelByTarget("t-1", "g-2");
  assert.equal(await apptRepo.findLatestScheduled("t-1"), null);
});

test("d1ChatHistoryRepository preserves ordering with rowid tie-break", async () => {
  const tenantRepo = createD1TenantRepository(db);
  const chatRepo = createD1ChatHistoryRepository(db);

  await tenantRepo.create({
    id: "t-1",
    userName: "Owner 1",
    email: "o1@test",
    passwordHash: "h1",
    businessName: "Clinic 1",
    authProvider: "password",
  });

  await chatRepo.appendUserMessage("m-1", "t-1", "555", "First");
  await chatRepo.appendAssistantMessage("m-2", "t-1", "555", "Second", "ai:reply");
  await db
    .prepare("UPDATE chat_history SET created_at = ? WHERE id IN (?, ?)")
    .bind("2026-12-17T12:00:00.000Z", "m-1", "m-2")
    .run();

  const recent = await chatRepo.getRecent("t-1", "555", 8);
  assert.equal(recent.length, 2);
  assert.deepEqual(recent[0], { role: "assistant", content: "Second" });
  assert.deepEqual(recent[1], { role: "user", content: "First" });
});

test("d1AppointmentRepository scopes list/cancel lookup by clientPhone and enforces partial unique active slot", async () => {
  const tenantRepo = createD1TenantRepository(db);
  const apptRepo = createD1AppointmentRepository(db);

  await tenantRepo.create({
    id: "t-1",
    userName: "Owner 1",
    email: "o1@test",
    passwordHash: "h1",
    businessName: "Clinic 1",
    authProvider: "password",
  });

  await apptRepo.create({
    id: "a-1",
    tenantId: "t-1",
    clientPhone: "14155550111",
    clientName: "Alice",
    googleEventId: "g-1",
    startTime: "2026-12-20T10:00:00.000Z",
    endTime: "2026-12-20T10:30:00.000Z",
    summary: "Consult",
    description: "",
    clientEmail: "",
  });

  await apptRepo.create({
    id: "a-2",
    tenantId: "t-1",
    clientPhone: "14155550222",
    clientName: "Bob",
    googleEventId: "g-2",
    startTime: "2026-12-20T11:00:00.000Z",
    endTime: "2026-12-20T11:30:00.000Z",
    summary: "Cleaning",
    description: "",
    clientEmail: "",
  });

  assert.deepEqual(
    (await apptRepo.listUpcomingScheduled("t-1", 5, "14155550111")).map((r) => r.id),
    ["a-1"]
  );
  assert.equal((await apptRepo.findLatestScheduled("t-1", "14155550111"))?.id, "a-1");
  assert.equal(await apptRepo.findLatestScheduled("t-1", "14155559999"), null);

  await assert.rejects(
    () =>
      apptRepo.create({
        id: "a-dup",
        tenantId: "t-1",
        clientPhone: "14155550333",
        clientName: "Carol",
        googleEventId: "g-dup",
        startTime: "2026-12-20T10:00:00.000Z",
        endTime: "2026-12-20T10:30:00.000Z",
        summary: "Dup",
        description: "",
        clientEmail: "",
      }),
    /UNIQUE constraint failed/i
  );

  // Cancelling frees the slot for re-booking under the partial unique index.
  await apptRepo.cancelById("a-1", "t-1");
  const rebooked = await apptRepo.create({
    id: "a-rebook",
    tenantId: "t-1",
    clientPhone: "14155550333",
    clientName: "Carol",
    googleEventId: "g-rebook",
    startTime: "2026-12-20T10:00:00.000Z",
    endTime: "2026-12-20T10:30:00.000Z",
    summary: "Rebook",
    description: "",
    clientEmail: "",
  });
  assert.equal(rebooked.id, "a-rebook");
});

test("d1WebhookIdempotencyRepository handles atomic claim, in_progress, replay, release, and stale reclaim", async () => {
  const tenantRepo = createD1TenantRepository(db);
  await tenantRepo.create({
    id: "t-1",
    userName: "Owner 1",
    email: "o1@test",
    passwordHash: "h1",
    businessName: "Clinic 1",
    authProvider: "password",
  });

  let fakeNow = Date.parse("2026-12-30T10:00:00.000Z");
  const repo = createD1WebhookIdempotencyRepository(db, () => fakeNow);

  assert.deepEqual(await repo.claim("t-1", "msg-1"), { state: "claimed" });
  assert.deepEqual(await repo.claim("t-1", "msg-1"), { state: "in_progress" });

  // Stale processing record can be reclaimed atomically after staleAfterMs.
  fakeNow += 61_000;
  assert.deepEqual(await repo.claim("t-1", "msg-1", 60_000), { state: "claimed" });
  assert.deepEqual(await repo.claim("t-1", "msg-1", 60_000), { state: "in_progress" });

  // Complete stores cached payload for replays.
  await repo.complete("t-1", "msg-1", 200, { reply: "Cached ok", toolUsed: "ai:reply" });
  assert.deepEqual(await repo.claim("t-1", "msg-1"), {
    state: "completed",
    status: 200,
    body: { reply: "Cached ok", toolUsed: "ai:reply" },
  });

  // Release removes processing entries so transient failures can be retried.
  assert.deepEqual(await repo.claim("t-1", "msg-2"), { state: "claimed" });
  await repo.release("t-1", "msg-2");
  assert.deepEqual(await repo.claim("t-1", "msg-2"), { state: "claimed" });

  // Release must not delete completed records.
  await repo.release("t-1", "msg-1");
  assert.deepEqual(await repo.claim("t-1", "msg-1"), {
    state: "completed",
    status: 200,
    body: { reply: "Cached ok", toolUsed: "ai:reply" },
  });
});
