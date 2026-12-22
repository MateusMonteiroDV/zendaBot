import type { CreateTenantInput, TenantRepository, UpdateTenantConfigInput } from "../../application/ports.ts";
import type { TenantRow } from "../../domain/types.ts";

export function createD1TenantRepository(db: D1Database): TenantRepository {
  return {
    async findById(id: string): Promise<TenantRow | null> {
      const tenant = await db.prepare("SELECT * FROM user_owner WHERE id = ?").bind(id).first<TenantRow>();
      return tenant || null;
    },

    async findByEmail(email: string): Promise<TenantRow | null> {
      const tenant = await db.prepare("SELECT * FROM user_owner WHERE email = ?").bind(email).first<TenantRow>();
      return tenant || null;
    },

    async existsByEmail(email: string): Promise<boolean> {
      const existing = await db.prepare("SELECT id FROM user_owner WHERE email = ?").bind(email).first();
      return Boolean(existing);
    },

    async create(input: CreateTenantInput): Promise<TenantRow> {
      await db
        .prepare(
          `INSERT INTO user_owner (id, user_name, email, user_password, business_name, calendar_id, timezone, business_hours_start, business_hours_end, appointment_duration_minutes, auth_provider)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          input.id,
          input.userName,
          input.email,
          input.passwordHash,
          input.businessName,
          input.calendarId ?? "primary",
          input.timezone ?? "America/Sao_Paulo",
          input.businessHoursStart ?? "08:00",
          input.businessHoursEnd ?? "18:00",
          input.appointmentDurationMinutes ?? 30,
          input.authProvider
        )
        .run();

      const tenant = await db.prepare("SELECT * FROM user_owner WHERE id = ?").bind(input.id).first<TenantRow>();
      return tenant!;
    },

    async updateConfig(tenantId: string, config: UpdateTenantConfigInput): Promise<TenantRow> {
      await db
        .prepare(
          `UPDATE user_owner
           SET calendar_id = COALESCE(?, calendar_id),
               timezone = COALESCE(?, timezone),
               business_hours_start = COALESCE(?, business_hours_start),
               business_hours_end = COALESCE(?, business_hours_end),
               appointment_duration_minutes = COALESCE(?, appointment_duration_minutes)
           WHERE id = ?`
        )
        .bind(
          config.calendarId ?? null,
          config.timeZone ?? null,
          config.businessHoursStart ?? null,
          config.businessHoursEnd ?? null,
          config.appointmentDurationMinutes ?? null,
          tenantId
        )
        .run();

      const updated = await db.prepare("SELECT * FROM user_owner WHERE id = ?").bind(tenantId).first<TenantRow>();
      return updated!;
    },
  };
}
