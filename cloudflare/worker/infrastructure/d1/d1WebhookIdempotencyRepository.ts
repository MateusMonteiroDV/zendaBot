import type {
  WebhookIdempotencyClaimResult,
  WebhookIdempotencyRepository,
} from "../../application/ports.ts";
import { isPlainObject } from "../../domain/scheduling.ts";

interface IdempotencyRow {
  status: string;
  response_status: number | null;
  response_body: string | null;
  updated_at: string;
}

const DEFAULT_STALE_AFTER_MS = 60_000;

export function createD1WebhookIdempotencyRepository(
  db: D1Database,
  now: () => number = () => Date.now()
): WebhookIdempotencyRepository {
  async function tryInsertClaim(tenantId: string, messageId: string, nowIso: string): Promise<boolean> {
    const claimed = await db
      .prepare(
        `INSERT INTO webhook_idempotency (tenant_id, message_id, status, created_at, updated_at)
         VALUES (?, ?, 'processing', ?, ?)
         ON CONFLICT (tenant_id, message_id) DO NOTHING
         RETURNING message_id`
      )
      .bind(tenantId, messageId, nowIso, nowIso)
      .first<{ message_id: string }>();
    return Boolean(claimed);
  }

  return {
    async claim(
      tenantId: string,
      messageId: string,
      staleAfterMs = DEFAULT_STALE_AFTER_MS
    ): Promise<WebhookIdempotencyClaimResult> {
      const nowMs = now();
      const nowIso = new Date(nowMs).toISOString();

      if (await tryInsertClaim(tenantId, messageId, nowIso)) {
        return { state: "claimed" };
      }

      const row = await db
        .prepare(
          `SELECT status, response_status, response_body, updated_at
           FROM webhook_idempotency
           WHERE tenant_id = ? AND message_id = ?`
        )
        .bind(tenantId, messageId)
        .first<IdempotencyRow>();

      if (!row) {
        // Concurrent release deleted the row between INSERT and SELECT; retry atomic claim once.
        if (await tryInsertClaim(tenantId, messageId, nowIso)) {
          return { state: "claimed" };
        }
        return { state: "in_progress" };
      }

      if (row.status === "completed" && row.response_status !== null && typeof row.response_body === "string") {
        try {
          const parsed = JSON.parse(row.response_body);
          if (isPlainObject(parsed)) {
            return { state: "completed", status: row.response_status, body: parsed };
          }
        } catch {
          // Treat corrupted cached payload as in_progress so callers fail safely without duplicating mutations.
        }
      }

      if (row.status === "processing") {
        const updatedMs = Date.parse(row.updated_at);
        if (Number.isFinite(updatedMs) && nowMs - updatedMs >= staleAfterMs) {
          const reclaimed = await db
            .prepare(
              `UPDATE webhook_idempotency
               SET updated_at = ?
               WHERE tenant_id = ? AND message_id = ? AND status = 'processing' AND updated_at = ?
               RETURNING message_id`
            )
            .bind(nowIso, tenantId, messageId, row.updated_at)
            .first<{ message_id: string }>();
          if (reclaimed) {
            return { state: "claimed" };
          }
        }
      }

      return { state: "in_progress" };
    },

    async complete(tenantId: string, messageId: string, status: number, body: Record<string, unknown>): Promise<void> {
      const nowIso = new Date(now()).toISOString();
      await db
        .prepare(
          `UPDATE webhook_idempotency
           SET status = 'completed', response_status = ?, response_body = ?, updated_at = ?
           WHERE tenant_id = ? AND message_id = ?`
        )
        .bind(status, JSON.stringify(body), nowIso, tenantId, messageId)
        .run();
    },

    async release(tenantId: string, messageId: string): Promise<void> {
      await db
        .prepare(
          `DELETE FROM webhook_idempotency
           WHERE tenant_id = ? AND message_id = ? AND status = 'processing'`
        )
        .bind(tenantId, messageId)
        .run();
    },
  };
}
