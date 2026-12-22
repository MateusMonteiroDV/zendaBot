export interface JwtPayload {
  sub: string;
  email: string;
  exp: number;
}

export interface TenantRow {
  id: string;
  user_name: string;
  email: string;
  user_password: string;
  business_name: string;
  calendar_id: string;
  timezone: string;
  business_hours_start: string;
  business_hours_end: string;
  appointment_duration_minutes: number;
}

export interface AppointmentRow {
  id: string;
  tenant_id: string;
  client_phone: string;
  client_name: string;
  google_event_id: string | null;
  start_time: string;
  end_time: string;
  status: string;
  summary: string;
  description: string;
  client_email: string;
}

export interface AgentDecision {
  action: "check_slots" | "book" | "list" | "cancel" | "reply";
  date?: string;
  time?: string;
  clientName?: string;
  serviceName?: string;
  reply?: string;
}

export function serializeTenant(row: TenantRow) {
  return {
    id: row.id,
    name: row.business_name || row.user_name,
    userName: row.user_name,
    email: row.email,
    businessName: row.business_name || row.user_name,
    calendarId: row.calendar_id,
    timeZone: row.timezone,
    businessHoursStart: row.business_hours_start,
    businessHoursEnd: row.business_hours_end,
    appointmentDurationMinutes: row.appointment_duration_minutes,
  };
}

export function serializeAppointment(row: AppointmentRow) {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    clientPhone: row.client_phone,
    clientName: row.client_name,
    googleEventId: row.google_event_id,
    startTime: row.start_time,
    endTime: row.end_time,
    status: row.status,
    summary: row.summary,
    description: row.description,
    clientEmail: row.client_email,
  };
}
