import type { AppointmentRepository, BusyInterval, CreateAppointmentInput } from "../../application/ports.ts";
import type { AppointmentRow } from "../../domain/types.ts";

export function createD1AppointmentRepository(db: D1Database): AppointmentRepository {
  async function insert(input: CreateAppointmentInput): Promise<void> {
    await db
      .prepare(
        `INSERT INTO appointments (id, tenant_id, client_phone, client_name, google_event_id, start_time, end_time, status, summary, description, client_email)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'scheduled', ?, ?, ?)`
      )
      .bind(
        input.id,
        input.tenantId,
        input.clientPhone,
        input.clientName,
        input.googleEventId,
        input.startTime,
        input.endTime,
        input.summary,
        input.description,
        input.clientEmail
      )
      .run();
  }

  return {
    async findScheduledInRange(tenantId: string, startIso: string, endIso: string): Promise<BusyInterval[]> {
      const { results } = await db
        .prepare(
          `SELECT start_time, end_time FROM appointments
           WHERE tenant_id = ? AND status = 'scheduled' AND start_time >= ? AND start_time <= ?`
        )
        .bind(tenantId, startIso, endIso)
        .all<BusyInterval>();
      return results;
    },

    async hasConflict(tenantId: string, startIso: string, endIso: string): Promise<boolean> {
      const conflict = await db
        .prepare(
          `SELECT id FROM appointments
           WHERE tenant_id = ? AND status = 'scheduled' AND start_time < ? AND end_time > ?`
        )
        .bind(tenantId, endIso, startIso)
        .first();
      return Boolean(conflict);
    },

    insert,

    async create(input: CreateAppointmentInput): Promise<AppointmentRow> {
      await insert(input);
      const row = await db.prepare("SELECT * FROM appointments WHERE id = ?").bind(input.id).first<AppointmentRow>();
      return row!;
    },

    async countByTenant(tenantId: string): Promise<number> {
      const row = await db
        .prepare("SELECT COUNT(*) AS cnt FROM appointments WHERE tenant_id = ?")
        .bind(tenantId)
        .first<{ cnt: number }>();
      return row?.cnt ?? 0;
    },

    async listUpcomingScheduled(tenantId: string, limit = 5, clientPhone?: string): Promise<AppointmentRow[]> {
      const query = clientPhone
        ? db
            .prepare(
              "SELECT * FROM appointments WHERE tenant_id = ? AND status = 'scheduled' AND client_phone = ? ORDER BY start_time ASC LIMIT ?"
            )
            .bind(tenantId, clientPhone, limit)
        : db
            .prepare("SELECT * FROM appointments WHERE tenant_id = ? AND status = 'scheduled' ORDER BY start_time ASC LIMIT ?")
            .bind(tenantId, limit);
      const { results } = await query.all<AppointmentRow>();
      return results;
    },

    async findLatestScheduled(tenantId: string, clientPhone?: string): Promise<AppointmentRow | null> {
      const query = clientPhone
        ? db
            .prepare(
              "SELECT * FROM appointments WHERE tenant_id = ? AND status = 'scheduled' AND client_phone = ? ORDER BY created_at DESC, rowid DESC LIMIT 1"
            )
            .bind(tenantId, clientPhone)
        : db
            .prepare("SELECT * FROM appointments WHERE tenant_id = ? AND status = 'scheduled' ORDER BY created_at DESC LIMIT 1")
            .bind(tenantId);
      const latest = await query.first<AppointmentRow>();
      return latest || null;
    },

    async cancelById(id: string, tenantId: string): Promise<void> {
      await db
        .prepare("UPDATE appointments SET status = 'cancelled' WHERE id = ? AND tenant_id = ?")
        .bind(id, tenantId)
        .run();
    },

    async cancelByTarget(tenantId: string, target: string): Promise<void> {
      await db
        .prepare(
          `UPDATE appointments SET status = 'cancelled'
           WHERE tenant_id = ? AND status = 'scheduled' AND (google_event_id = ? OR id = ? OR client_phone = ?)`
        )
        .bind(tenantId, target, target, target)
        .run();
    },

    async listByTenant(tenantId: string, phoneFilter?: string): Promise<AppointmentRow[]> {
      const query = phoneFilter
        ? db
            .prepare("SELECT * FROM appointments WHERE tenant_id = ? AND client_phone LIKE ? ORDER BY start_time DESC")
            .bind(tenantId, `%${phoneFilter}%`)
        : db.prepare("SELECT * FROM appointments WHERE tenant_id = ? ORDER BY start_time DESC").bind(tenantId);
      const { results } = await query.all<AppointmentRow>();
      return results;
    },
  };
}
