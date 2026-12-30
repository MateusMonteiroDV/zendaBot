import type { AppointmentRepository, TenantRepository, UpdateTenantConfigInput } from "../ports.ts";
import type { TenantRow } from "../../domain/types.ts";
import { serializeAppointment, serializeTenant } from "../../domain/types.ts";
import { isValidIsoDate, parseHm } from "../../domain/scheduling.ts";

export interface SchedulingUseCasesDeps {
  tenantRepo: TenantRepository;
  appointmentRepo: AppointmentRepository;
}

export async function computeSlotsForDate(appointmentRepo: AppointmentRepository, tenant: TenantRow, dateStr: string) {
  const cleanDate = isValidIsoDate(dateStr) ? dateStr : new Date(Date.now() + 86400_000).toISOString().slice(0, 10);
  const [startH, startM] = parseHm(tenant.business_hours_start, 8, 0);
  const [endH, endM] = parseHm(tenant.business_hours_end, 18, 0);
  const duration = Math.max(15, Number(tenant.appointment_duration_minutes) || 30);

  const dayStart = new Date(`${cleanDate}T00:00:00.000Z`);
  const dayEnd = new Date(`${cleanDate}T23:59:59.999Z`);

  const results = await appointmentRepo.findScheduledInRange(
    tenant.id,
    dayStart.toISOString(),
    dayEnd.toISOString()
  );

  const busy = results.map((r) => ({
    s: new Date(r.start_time).getTime(),
    e: new Date(r.end_time).getTime(),
  }));

  const slots: Array<{ startTime: string; endTime: string; available: boolean }> = [];
  let cursorMin = startH * 60 + startM;
  const endMin = endH * 60 + endM;

  while (cursorMin + duration <= endMin) {
    const h = String(Math.floor(cursorMin / 60)).padStart(2, "0");
    const m = String(cursorMin % 60).padStart(2, "0");
    const slotStart = new Date(`${cleanDate}T${h}:${m}:00.000Z`);
    const slotEnd = new Date(slotStart.getTime() + duration * 60_000);
    const sMs = slotStart.getTime();
    const eMs = slotEnd.getTime();
    const overlaps = busy.some((b) => sMs < b.e && eMs > b.s);
    slots.push({
      startTime: slotStart.toISOString(),
      endTime: slotEnd.toISOString(),
      available: !overlaps,
    });
    cursorMin += duration;
  }
  return { date: cleanDate, slots };
}

export async function bookAppointmentInDb(
  appointmentRepo: AppointmentRepository,
  tenant: TenantRow,
  params: {
    clientName: string;
    clientPhone: string;
    clientEmail?: string;
    serviceName?: string;
    startTime: string;
    endTime?: string;
    notes?: string;
  }
) {
  const startDate = new Date(params.startTime);
  if (Number.isNaN(startDate.getTime())) {
    throw new Error("Invalid startTime format");
  }
  const duration = Math.max(15, Number(tenant.appointment_duration_minutes) || 30);
  const endDate = params.endTime ? new Date(params.endTime) : new Date(startDate.getTime() + duration * 60_000);
  if (Number.isNaN(endDate.getTime()) || endDate <= startDate) {
    throw new Error("Invalid endTime format");
  }

  const conflict = await appointmentRepo.hasConflict(tenant.id, startDate.toISOString(), endDate.toISOString());

  if (conflict) {
    return { conflict: true as const };
  }

  const id = crypto.randomUUID();
  const googleEventId = `edge-cal-${id.slice(0, 8)}`;
  const summary = params.serviceName || "Consultation";

  try {
    const row = await appointmentRepo.create({
      id,
      tenantId: tenant.id,
      clientPhone: params.clientPhone,
      clientName: params.clientName,
      googleEventId,
      startTime: startDate.toISOString(),
      endTime: endDate.toISOString(),
      summary,
      description: params.notes || "",
      clientEmail: params.clientEmail || "",
    });
    return { conflict: false as const, appointment: serializeAppointment(row) };
  } catch (err) {
    if (err instanceof Error && /UNIQUE constraint failed|SQLITE_CONSTRAINT/i.test(err.message)) {
      return { conflict: true as const };
    }
    throw err;
  }
}

export type SchedulingJsonResult<T> =
  | { ok: true; status: 200 | 201; data: T }
  | { ok: false; status: 400 | 409; message: string };

export function createSchedulingUseCases(deps: SchedulingUseCasesDeps) {
  async function getAvailableSlots(tenant: TenantRow, dateParam?: string | null) {
    const cleanParam = dateParam || new Date(Date.now() + 86400_000).toISOString().slice(0, 10);
    return computeSlotsForDate(deps.appointmentRepo, tenant, cleanParam);
  }

  async function bookAppointment(
    tenant: TenantRow,
    body: {
      clientName?: string;
      clientPhone?: string;
      clientEmail?: string;
      serviceName?: string;
      startTime?: string;
      endTime?: string;
      notes?: string;
    } | null
  ): Promise<SchedulingJsonResult<{ appointment: ReturnType<typeof serializeAppointment> }>> {
    if (!body?.clientName || !body?.clientPhone || !body?.startTime) {
      return { ok: false, status: 400, message: "clientName, clientPhone, and startTime are required." };
    }
    try {
      const booked = await bookAppointmentInDb(deps.appointmentRepo, tenant, {
        clientName: body.clientName,
        clientPhone: body.clientPhone,
        clientEmail: body.clientEmail,
        serviceName: body.serviceName,
        startTime: body.startTime,
        endTime: body.endTime,
        notes: body.notes,
      });
      if (booked.conflict) return { ok: false, status: 409, message: "Selected time slot is already booked." };
      return { ok: true, status: 201, data: { appointment: booked.appointment } };
    } catch (err) {
      return { ok: false, status: 400, message: err instanceof Error ? err.message : "Failed to book appointment" };
    }
  }

  async function cancelAppointment(
    tenantId: string,
    body: { eventId?: string; clientPhone?: string } | null
  ): Promise<SchedulingJsonResult<{ cancelled: true }>> {
    const target = body?.eventId || body?.clientPhone;
    if (!target) return { ok: false, status: 400, message: "eventId or clientPhone is required." };
    await deps.appointmentRepo.cancelByTarget(tenantId, target);
    return { ok: true, status: 200, data: { cancelled: true } };
  }

  async function listAppointments(tenantId: string, phoneParam?: string | null) {
    const phone = (phoneParam || "").trim();
    const results = await deps.appointmentRepo.listByTenant(tenantId, phone || undefined);
    return { appointments: results.map(serializeAppointment) };
  }

  function getConfig(tenant: TenantRow) {
    return {
      calendarId: tenant.calendar_id,
      timeZone: tenant.timezone,
      businessHoursStart: tenant.business_hours_start,
      businessHoursEnd: tenant.business_hours_end,
      appointmentDurationMinutes: tenant.appointment_duration_minutes,
    };
  }

  async function updateConfig(tenantId: string, body: UpdateTenantConfigInput | null) {
    const updated = await deps.tenantRepo.updateConfig(tenantId, {
      calendarId: body?.calendarId,
      timeZone: body?.timeZone,
      businessHoursStart: body?.businessHoursStart,
      businessHoursEnd: body?.businessHoursEnd,
      appointmentDurationMinutes: body?.appointmentDurationMinutes,
    });
    return serializeTenant(updated);
  }

  return {
    getAvailableSlots,
    bookAppointment,
    cancelAppointment,
    listAppointments,
    getConfig,
    updateConfig,
  };
}
