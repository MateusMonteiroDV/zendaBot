interface Env {
  DB: D1Database;
  AI: {
    run(
      model: string,
      input: Record<string, unknown>
    ): Promise<{
      response?: unknown;
      tool_calls?: unknown;
      choices?: Array<{ message?: { content?: unknown; tool_calls?: unknown } }>;
      [key: string]: unknown;
    }>;
  };
  ASSETS: Fetcher;
  JWT_SECRET?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
}

interface JwtPayload {
  sub: string;
  email: string;
  exp: number;
}

interface TenantRow {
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

interface AppointmentRow {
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

interface AgentDecision {
  action: "check_slots" | "book" | "list" | "cancel" | "reply";
  date?: string;
  time?: string;
  clientName?: string;
  serviceName?: string;
  reply?: string;
}

const AI_MODEL = "@cf/meta/llama-3.1-8b-instruct-fast";

const DEFAULT_REPLY =
  "Hi! I can check available times, book an appointment, list upcoming visits, or cancel an appointment.";

const SERVICE_UNAVAILABLE_MESSAGE =
  "Scheduling service is temporarily unavailable. Please try again shortly.";

const TOOL_NAMES: Record<AgentDecision["action"], string> = {
  check_slots: "get_available_slots",
  book: "book_appointment",
  list: "list_appointments",
  cancel: "cancel_appointment",
  reply: "reply",
};

const TOOL_TO_ACTION: Record<string, Exclude<AgentDecision["action"], "reply">> = {
  get_available_slots: "check_slots",
  book_appointment: "book",
  list_appointments: "list",
  cancel_appointment: "cancel",
};

const SCHEDULING_TOOLS = [
  {
    type: "function" as const,
    function: {
      name: "get_available_slots",
      description: "Check available appointment time slots for a specific date.",
      parameters: {
        type: "object",
        properties: {
          date: {
            type: "string",
            description: 'Target date in YYYY-MM-DD format, "today", or "tomorrow". Defaults to tomorrow.',
          },
        },
        required: [],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "book_appointment",
      description: "Book a new appointment for a patient on a specific date and time.",
      parameters: {
        type: "object",
        properties: {
          date: {
            type: "string",
            description: 'Booking date in YYYY-MM-DD format, "today", or "tomorrow".',
          },
          time: {
            type: "string",
            description: 'Appointment start time in HH:MM (24-hour) or "10:00 AM" format.',
          },
          clientName: {
            type: "string",
            description: "Patient's full name.",
          },
          serviceName: {
            type: "string",
            description: 'Service or consultation type (e.g., "Dental Checkup").',
          },
        },
        required: ["date", "time", "clientName"],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "list_appointments",
      description: "List currently scheduled appointments.",
      parameters: {
        type: "object",
        properties: {},
        required: [],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "cancel_appointment",
      description: "Cancel the latest scheduled appointment.",
      parameters: {
        type: "object",
        properties: {},
        required: [],
      },
    },
  },
];

function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function optionalTrimmedString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

function b64urlEncode(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function b64urlDecode(str: string): Uint8Array {
  const padded = str.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (str.length % 4)) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function getSecret(env: Env): string {
  if (!env.JWT_SECRET) throw new Error("JWT_SECRET binding is not configured");
  return env.JWT_SECRET;
}

async function hmacSign(data: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data));
  return b64urlEncode(new Uint8Array(sig));
}

async function hmacVerify(data: string, signature: string, secret: string): Promise<boolean> {
  const expected = await hmacSign(data, secret);
  if (expected.length !== signature.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
  return diff === 0;
}

async function signJwt(payload: Omit<JwtPayload, "exp">, env: Env, ttlSeconds = 60 * 60 * 24 * 7): Promise<string> {
  const header = b64urlEncode(new TextEncoder().encode(JSON.stringify({ alg: "HS256", typ: "JWT" })));
  const fullPayload: JwtPayload = { ...payload, exp: Math.floor(Date.now() / 1000) + ttlSeconds };
  const body = b64urlEncode(new TextEncoder().encode(JSON.stringify(fullPayload)));
  const sig = await hmacSign(`${header}.${body}`, getSecret(env));
  return `${header}.${body}.${sig}`;
}

async function verifyJwt(token: string, env: Env): Promise<JwtPayload | null> {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  if (!(await hmacVerify(`${header}.${body}`, sig, getSecret(env)))) return null;
  try {
    const payload = JSON.parse(new TextDecoder().decode(b64urlDecode(body))) as JwtPayload;
    if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const baseKey = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: 100_000, hash: "SHA-256" }, baseKey, 256);
  return `pbkdf2:${b64urlEncode(salt)}:${b64urlEncode(new Uint8Array(bits))}`;
}

async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split(":");
  if (parts.length !== 3 || parts[0] !== "pbkdf2") return false;
  const salt = b64urlDecode(parts[1]);
  const baseKey = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: 100_000, hash: "SHA-256" }, baseKey, 256);
  return b64urlEncode(new Uint8Array(bits)) === parts[2];
}

function serializeTenant(row: TenantRow) {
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

function serializeAppointment(row: AppointmentRow) {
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

async function getAuthTenant(request: Request, env: Env): Promise<TenantRow | null> {
  const authHeader = request.headers.get("authorization");
  if (!authHeader?.startsWith("Bearer ")) return null;
  const claims = await verifyJwt(authHeader.slice(7).trim(), env);
  if (!claims) return null;
  const tenant = await env.DB.prepare("SELECT * FROM user_owner WHERE id = ?").bind(claims.sub).first<TenantRow>();
  return tenant || null;
}

function parseHm(hm: string, fallbackH: number, fallbackM: number): [number, number] {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hm || "");
  if (!m) return [fallbackH, fallbackM];
  return [Math.min(23, Number(m[1])), Math.min(59, Number(m[2]))];
}

async function computeSlotsForDate(env: Env, tenant: TenantRow, dateStr: string) {
  const cleanDate = isValidIsoDate(dateStr) ? dateStr : new Date(Date.now() + 86400_000).toISOString().slice(0, 10);
  const [startH, startM] = parseHm(tenant.business_hours_start, 8, 0);
  const [endH, endM] = parseHm(tenant.business_hours_end, 18, 0);
  const duration = Math.max(15, Number(tenant.appointment_duration_minutes) || 30);

  const dayStart = new Date(`${cleanDate}T00:00:00.000Z`);
  const dayEnd = new Date(`${cleanDate}T23:59:59.999Z`);

  const { results } = await env.DB.prepare(
    `SELECT start_time, end_time FROM appointments
     WHERE tenant_id = ? AND status = 'scheduled' AND start_time >= ? AND start_time <= ?`
  )
    .bind(tenant.id, dayStart.toISOString(), dayEnd.toISOString())
    .all<{ start_time: string; end_time: string }>();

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

async function bookAppointmentInDb(
  env: Env,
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

  const conflict = await env.DB.prepare(
    `SELECT id FROM appointments
     WHERE tenant_id = ? AND status = 'scheduled' AND start_time < ? AND end_time > ?`
  )
    .bind(tenant.id, endDate.toISOString(), startDate.toISOString())
    .first();

  if (conflict) {
    return { conflict: true as const };
  }

  const id = crypto.randomUUID();
  const googleEventId = `edge-cal-${id.slice(0, 8)}`;
  const summary = params.serviceName || "Consultation";

  await env.DB.prepare(
    `INSERT INTO appointments (id, tenant_id, client_phone, client_name, google_event_id, start_time, end_time, status, summary, description, client_email)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'scheduled', ?, ?, ?)`
  )
    .bind(
      id,
      tenant.id,
      params.clientPhone,
      params.clientName,
      googleEventId,
      startDate.toISOString(),
      endDate.toISOString(),
      summary,
      params.notes || "",
      params.clientEmail || ""
    )
    .run();

  const row = await env.DB.prepare("SELECT * FROM appointments WHERE id = ?").bind(id).first<AppointmentRow>();
  return { conflict: false as const, appointment: serializeAppointment(row!) };
}

async function ensureDemoTenant(env: Env): Promise<TenantRow> {
  const demoEmail = "demo@zendabot.app";
  let tenant = await env.DB.prepare("SELECT * FROM user_owner WHERE email = ?").bind(demoEmail).first<TenantRow>();

  if (!tenant) {
    const id = crypto.randomUUID();
    const pwdHash = await hashPassword("DemoZenda!2026");
    await env.DB.prepare(
      `INSERT INTO user_owner (id, user_name, email, user_password, business_name, calendar_id, timezone, business_hours_start, business_hours_end, appointment_duration_minutes, auth_provider)
       VALUES (?, 'Dr. Maya Lin', ?, ?, 'BrightSmile Dental Clinic', 'primary', 'America/New_York', '08:00', '18:00', 30, 'demo')`
    )
      .bind(id, demoEmail, pwdHash)
      .run();
    tenant = await env.DB.prepare("SELECT * FROM user_owner WHERE id = ?").bind(id).first<TenantRow>();
  }

  const count = await env.DB.prepare("SELECT COUNT(*) AS cnt FROM appointments WHERE tenant_id = ?")
    .bind(tenant!.id)
    .first<{ cnt: number }>();

  if ((count?.cnt ?? 0) === 0) {
    const tomorrow = new Date(Date.now() + 86400_000).toISOString().slice(0, 10);
    const dayAfter = new Date(Date.now() + 2 * 86400_000).toISOString().slice(0, 10);
    const seeds = [
      {
        name: "Lucas Vance",
        phone: "14155550132",
        summary: "Initial Consultation",
        start: `${tomorrow}T09:00:00.000Z`,
        end: `${tomorrow}T09:30:00.000Z`,
      },
      {
        name: "Elena Rostova",
        phone: "14155550174",
        summary: "Dental Cleaning",
        start: `${tomorrow}T14:00:00.000Z`,
        end: `${tomorrow}T14:30:00.000Z`,
      },
      {
        name: "Marcus Chen",
        phone: "14155550198",
        summary: "Follow-up Evaluation",
        start: `${dayAfter}T11:00:00.000Z`,
        end: `${dayAfter}T11:30:00.000Z`,
      },
    ];
    for (const s of seeds) {
      const apptId = crypto.randomUUID();
      await env.DB.prepare(
        `INSERT INTO appointments (id, tenant_id, client_phone, client_name, google_event_id, start_time, end_time, status, summary, description, client_email)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'scheduled', ?, 'Seeded live demo appointment', '')`
      )
        .bind(apptId, tenant!.id, s.phone, s.name, `edge-cal-${apptId.slice(0, 8)}`, s.start, s.end, s.summary)
        .run();
    }
  }

  return tenant!;
}

function resolveRelativeDate(raw: string | undefined, defaultDate: string): string {
  const lower = (raw || "").toLowerCase().trim();
  const today = new Date();
  if (!lower || lower === "tomorrow" || lower === "amanha" || lower === "amanhã") {
    return new Date(today.getTime() + 86400_000).toISOString().slice(0, 10);
  }
  if (lower === "today" || lower === "hoje") {
    return today.toISOString().slice(0, 10);
  }
  if (isValidIsoDate(lower)) return lower;
  return defaultDate;
}

function parseBookingDate(
  raw: string | undefined,
  todayIso: string,
  tomorrowIso: string
): { valid: true; isoDate: string } | { valid: false } {
  const lower = (raw || "").toLowerCase().trim();
  if (!lower || lower === "tomorrow" || lower === "amanha" || lower === "amanhã") {
    return { valid: true, isoDate: tomorrowIso };
  }
  if (lower === "today" || lower === "hoje") {
    return { valid: true, isoDate: todayIso };
  }
  if (isValidIsoDate(lower)) {
    return { valid: true, isoDate: lower };
  }
  return { valid: false };
}

function normalizeTimeHm(raw: string | undefined): string | null {
  if (!raw) return null;
  const m = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i.exec(raw.trim());
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2] || "0");
  const mer = m[3]?.toLowerCase();
  if (mer) {
    if (h < 1 || h > 12) return null;
    if (mer === "pm" && h < 12) h += 12;
    if (mer === "am" && h === 12) h = 0;
  }
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

function heuristicAgentDecision(text: string, tomorrowIso: string, todayIso: string): AgentDecision {
  const lower = text.toLowerCase();
  const date = lower.includes("today") || lower.includes("hoje") ? todayIso : tomorrowIso;
  const isoMatch = /\b(\d{4}-\d{2}-\d{2})\b/.exec(text);
  const resolvedDate = isoMatch ? isoMatch[1] : date;

  if (/(cancel|cancelar|desmarcar)/i.test(lower)) {
    return { action: "cancel" };
  }
  if (/(my appointments|check my|booked|agendamentos|consultas marcadas|verificar)/i.test(lower)) {
    return { action: "list" };
  }
  if (/(available|free|slots|openings|hor[aá]rios|vagas|dispon[ií]ve)/i.test(lower)) {
    return { action: "check_slots", date: resolvedDate };
  }
  if (/(book|schedule|appointment|agendar|marcar)/i.test(lower)) {
    const timeMatch = /(?<!-)\b(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)\b(?!-)/i.exec(text);
    const time = timeMatch ? normalizeTimeHm(timeMatch[1]) || undefined : undefined;
    const forMatch = /\b(?:for|para)\s+([A-Za-zÀ-ÿ]+(?:\s+[A-Za-zÀ-ÿ]+)?)/i.exec(text);
    const clientName = forMatch ? forMatch[1].trim() : undefined;
    const svcMatch = /[-–]\s*([A-Za-zÀ-ÿ0-9\s]{3,40})$/.exec(text);
    const serviceName = svcMatch ? svcMatch[1].trim() : "Consultation";
    return { action: "book", date: resolvedDate, time, clientName, serviceName };
  }

  return {
    action: "reply",
    reply:
      "I can check open appointment times, book an appointment, list your bookings, or cancel an existing visit. Try asking: 'What times are available tomorrow?'",
  };
}

function extractToolCalls(res: Record<string, unknown>): { calls: unknown[]; malformed: boolean } {
  if (res.tool_calls !== undefined && res.tool_calls !== null) {
    if (!Array.isArray(res.tool_calls)) return { calls: [], malformed: true };
    if (res.tool_calls.length > 0) return { calls: res.tool_calls, malformed: false };
  }

  if (res.choices !== undefined && res.choices !== null) {
    if (!Array.isArray(res.choices)) return { calls: [], malformed: true };
    const firstChoice = res.choices[0];
    if (isPlainObject(firstChoice) && isPlainObject(firstChoice.message)) {
      const msgCalls = firstChoice.message.tool_calls;
      if (msgCalls !== undefined && msgCalls !== null) {
        if (!Array.isArray(msgCalls)) return { calls: [], malformed: true };
        return { calls: msgCalls, malformed: false };
      }
    }
  }

  return { calls: [], malformed: false };
}

function parseToolCallEntry(rawCall: unknown, tenantId: string): AgentDecision | null {
  if (!isPlainObject(rawCall)) {
    console.warn("[ai] tool_call entry is not an object", { tenantId });
    return null;
  }

  let rawName: unknown;
  let rawArgs: unknown;

  if (rawCall.function !== undefined) {
    if (!isPlainObject(rawCall.function)) {
      console.warn("[ai] tool_call.function is not an object", { tenantId });
      return null;
    }
    rawName = rawCall.function.name;
    rawArgs = rawCall.function.arguments;
  } else {
    rawName = rawCall.name;
    rawArgs = rawCall.arguments;
  }

  const toolName = optionalTrimmedString(rawName);
  if (!toolName || !Object.hasOwn(TOOL_TO_ACTION, toolName)) {
    console.warn("[ai] unknown or missing tool name", {
      tenantId,
      toolName: toolName ? toolName.slice(0, 64) : `type:${rawName === null ? "null" : Array.isArray(rawName) ? "array" : typeof rawName}`,
    });
    return null;
  }

  let args: Record<string, unknown>;
  if (typeof rawArgs === "string") {
    try {
      const parsed = JSON.parse(rawArgs);
      if (!isPlainObject(parsed)) {
        console.warn("[ai] parsed tool_call arguments is not an object", { tenantId });
        return null;
      }
      args = parsed;
    } catch {
      console.warn("[ai] malformed JSON in tool_call arguments", { tenantId });
      return null;
    }
  } else if (isPlainObject(rawArgs)) {
    args = rawArgs;
  } else {
    console.warn("[ai] non-object tool_call arguments", {
      tenantId,
      type: rawArgs === null ? "null" : Array.isArray(rawArgs) ? "array" : typeof rawArgs,
    });
    return null;
  }

  return {
    action: TOOL_TO_ACTION[toolName],
    date: optionalTrimmedString(args.date),
    time: optionalTrimmedString(args.time),
    clientName: optionalTrimmedString(args.clientName),
    serviceName: optionalTrimmedString(args.serviceName),
  };
}

function parseAiResponse(aiRes: unknown, tenantId: string): AgentDecision | null {
  if (!isPlainObject(aiRes)) {
    console.warn("[ai] AI response is not an object; using heuristic fallback", { tenantId });
    return null;
  }

  const { calls, malformed } = extractToolCalls(aiRes);
  if (malformed) {
    console.warn("[ai] malformed tool_calls envelope; using heuristic fallback", { tenantId });
    return null;
  }

  if (calls.length > 0) {
    if (calls.length > 1) {
      console.warn("[ai] multiple tool_calls received; executing only the first", {
        tenantId,
        count: calls.length,
      });
    }
    return parseToolCallEntry(calls[0], tenantId);
  }

  let rawText: unknown;
  if (typeof aiRes.response === "string") {
    rawText = aiRes.response;
  } else if (Array.isArray(aiRes.choices) && isPlainObject(aiRes.choices[0]) && isPlainObject(aiRes.choices[0].message)) {
    rawText = aiRes.choices[0].message.content;
  }

  const textReply = optionalTrimmedString(rawText);
  if (!textReply) {
    console.warn("[ai] empty or unsupported AI payload; using heuristic fallback", { tenantId });
    return null;
  }

  return {
    action: "reply",
    reply: textReply,
  };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;

    if (request.method === "OPTIONS") return new Response(null, { status: 204 });

    // ─── Health ───────────────────────────────────────────────────────────────
    if ((path === "/health" || path === "/api/health") && request.method === "GET") {
      return json({ status: "ok", database: "cloudflare-d1", ai: AI_MODEL, mode: "edge-simulator" });
    }

    // ─── Google OAuth ─────────────────────────────────────────────────────────
    if (path === "/api/auth/google/status" && request.method === "GET") {
      return json({
        enabled: Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET),
        callbackUrl: `${url.origin}/api/auth/google/callback`,
      });
    }

    if (path === "/api/auth/google" && request.method === "GET") {
      if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
        return Response.redirect(`${url.origin}/login?oauth=unconfigured`, 302);
      }
      const statePayload = b64urlEncode(
        new TextEncoder().encode(JSON.stringify({ nonce: crypto.randomUUID(), exp: Date.now() + 600_000 }))
      );
      const stateSig = await hmacSign(statePayload, getSecret(env));
      const authUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
      authUrl.searchParams.set("client_id", env.GOOGLE_CLIENT_ID);
      authUrl.searchParams.set("redirect_uri", `${url.origin}/api/auth/google/callback`);
      authUrl.searchParams.set("response_type", "code");
      authUrl.searchParams.set("scope", "openid email profile");
      authUrl.searchParams.set("state", `${statePayload}.${stateSig}`);
      authUrl.searchParams.set("prompt", "select_account");
      return Response.redirect(authUrl.toString(), 302);
    }

    if (path === "/api/auth/google/callback" && request.method === "GET") {
      if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
        return Response.redirect(`${url.origin}/login?oauth=unconfigured`, 302);
      }
      const code = url.searchParams.get("code");
      const state = url.searchParams.get("state");
      if (!code || !state || !state.includes(".")) {
        return Response.redirect(`${url.origin}/login?oauth=error`, 302);
      }
      const [statePayload, stateSig] = state.split(".");
      if (!(await hmacVerify(statePayload, stateSig, getSecret(env)))) {
        return Response.redirect(`${url.origin}/login?oauth=error`, 302);
      }
      try {
        const parsedState = JSON.parse(new TextDecoder().decode(b64urlDecode(statePayload))) as { exp: number };
        if (parsedState.exp < Date.now()) return Response.redirect(`${url.origin}/login?oauth=expired`, 302);
      } catch {
        return Response.redirect(`${url.origin}/login?oauth=error`, 302);
      }

      const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          code,
          client_id: env.GOOGLE_CLIENT_ID,
          client_secret: env.GOOGLE_CLIENT_SECRET,
          redirect_uri: `${url.origin}/api/auth/google/callback`,
          grant_type: "authorization_code",
        }),
      });
      if (!tokenRes.ok) return Response.redirect(`${url.origin}/login?oauth=error`, 302);
      const tokenData = (await tokenRes.json()) as { access_token?: string };
      if (!tokenData.access_token) return Response.redirect(`${url.origin}/login?oauth=error`, 302);

      const userRes = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
        headers: { authorization: `Bearer ${tokenData.access_token}` },
      });
      if (!userRes.ok) return Response.redirect(`${url.origin}/login?oauth=error`, 302);
      const profile = (await userRes.json()) as { email?: string; email_verified?: boolean; name?: string };
      if (!profile.email || !profile.email_verified) {
        return Response.redirect(`${url.origin}/login?oauth=unverified`, 302);
      }

      const email = profile.email.toLowerCase();
      let tenant = await env.DB.prepare("SELECT * FROM user_owner WHERE email = ?").bind(email).first<TenantRow>();
      if (!tenant) {
        const id = crypto.randomUUID();
        const pwdHash = await hashPassword(crypto.randomUUID());
        const name = profile.name || email.split("@")[0];
        await env.DB.prepare(
          `INSERT INTO user_owner (id, user_name, email, user_password, business_name, auth_provider)
           VALUES (?, ?, ?, ?, ?, 'google')`
        )
          .bind(id, name, email, pwdHash, `${name}'s Clinic`)
          .run();
        tenant = await env.DB.prepare("SELECT * FROM user_owner WHERE id = ?").bind(id).first<TenantRow>();
      }

      const jwt = await signJwt({ sub: tenant!.id, email: tenant!.email }, env);
      return Response.redirect(`${url.origin}/login#oauth_token=${jwt}`, 302);
    }

    // ─── Auth API ─────────────────────────────────────────────────────────────
    if (path === "/api/auth/demo" && request.method === "POST") {
      const tenant = await ensureDemoTenant(env);
      const token = await signJwt({ sub: tenant.id, email: tenant.email }, env);
      return json({ token, user: serializeTenant(tenant) });
    }

    if (path === "/api/auth/register" && request.method === "POST") {
      const body = (await request.json().catch(() => null)) as {
        name?: string;
        email?: string;
        password?: string;
        businessName?: string;
        calendarId?: string;
      } | null;

      if (!body?.name?.trim() || !body?.email?.trim() || !body?.password || body.password.length < 6) {
        return json({ message: "Name, valid email, and password (6+ chars) are required." }, 400);
      }
      const email = body.email.trim().toLowerCase();
      const existing = await env.DB.prepare("SELECT id FROM user_owner WHERE email = ?").bind(email).first();
      if (existing) return json({ message: "Email is already registered." }, 409);

      const id = crypto.randomUUID();
      const pwdHash = await hashPassword(body.password);
      await env.DB.prepare(
        `INSERT INTO user_owner (id, user_name, email, user_password, business_name, calendar_id, auth_provider)
         VALUES (?, ?, ?, ?, ?, ?, 'password')`
      )
        .bind(id, body.name.trim(), email, pwdHash, (body.businessName || body.name).trim(), (body.calendarId || "primary").trim())
        .run();

      const tenant = await env.DB.prepare("SELECT * FROM user_owner WHERE id = ?").bind(id).first<TenantRow>();
      const token = await signJwt({ sub: id, email }, env);
      return json({ token, user: serializeTenant(tenant!) }, 201);
    }

    if (path === "/api/auth/login" && request.method === "POST") {
      const body = (await request.json().catch(() => null)) as { email?: string; password?: string } | null;
      if (!body?.email || !body?.password) return json({ message: "Email and password are required." }, 400);
      const tenant = await env.DB.prepare("SELECT * FROM user_owner WHERE email = ?")
        .bind(body.email.trim().toLowerCase())
        .first<TenantRow>();

      if (!tenant || !(await verifyPassword(body.password, tenant.user_password))) {
        return json({ message: "Invalid email or password." }, 401);
      }
      const token = await signJwt({ sub: tenant.id, email: tenant.email }, env);
      return json({ token, user: serializeTenant(tenant) });
    }

    if (path === "/api/auth/me" && request.method === "GET") {
      const tenant = await getAuthTenant(request, env);
      if (!tenant) return json({ message: "Unauthorized" }, 401);
      return json({ user: serializeTenant(tenant) });
    }

    // ─── Authenticated Tenant Scheduling & WhatsApp Simulator ─────────────────
    const waMatch = path.match(/^\/api\/whatsapp\/([^/]+)\/(status|connect|disconnect|webhook)$/);
    if (waMatch) {
      const tenantId = waMatch[1];
      const action = waMatch[2];
      const authTenant = await getAuthTenant(request, env);
      if (!authTenant || authTenant.id !== tenantId) return json({ message: "Unauthorized" }, 401);

      if (action === "status" || action === "connect" || action === "disconnect") {
        return json({
          status: "simulator_mode",
          mode: "cloudflare_edge",
          qrCode: null,
          qrImage: null,
          message:
            "Web Reception Chat is active and synced with your live schedule.",
        });
      }

      if (action === "webhook" && request.method === "POST") {
        const body = (await request.json().catch(() => null)) as {
          key?: { remoteJid?: string };
          pushName?: string;
          message?: { conversation?: string };
        } | null;

        const incomingText = body?.message?.conversation?.trim();
        if (!incomingText) return json({ message: "Empty message text." }, 400);

        const rawJid = body?.key?.remoteJid || "14155550000@s.whatsapp.net";
        const clientPhone = rawJid.split("@")[0] || "14155550000";
        const senderName = body?.pushName || "Web Guest";

        let historyRows: { results: Array<{ role: string; content: string }> };
        try {
          await env.DB.prepare(
            "INSERT INTO chat_history (id, tenant_id, client_phone, role, content) VALUES (?, ?, ?, 'user', ?)"
          )
            .bind(crypto.randomUUID(), authTenant.id, clientPhone, incomingText)
            .run();

          historyRows = await env.DB.prepare(
            "SELECT role, content FROM chat_history WHERE tenant_id = ? AND client_phone = ? ORDER BY created_at DESC, rowid DESC LIMIT 8"
          )
            .bind(authTenant.id, clientPhone)
            .all<{ role: string; content: string }>();
        } catch (err) {
          console.error("[webhook] chat_history D1 failure", {
            tenantId: authTenant.id,
            error: err instanceof Error ? err.message : "unknown",
          });
          return json(
            {
              message: SERVICE_UNAVAILABLE_MESSAGE,
              reply: SERVICE_UNAVAILABLE_MESSAGE,
              toolUsed: "error:chat_history",
            },
            503
          );
        }

        const todayIso = new Date().toISOString().slice(0, 10);
        const tomorrowIso = new Date(Date.now() + 86400_000).toISOString().slice(0, 10);
        const historyMessages = historyRows.results
          .slice()
          .reverse()
          .filter((m) => typeof m.content === "string" && m.content.trim().length > 0)
          .map((m) => ({
            role: (m.role === "assistant" ? "assistant" : "user") as "user" | "assistant",
            content: m.content,
          }));
        const lastHistoryMessage = historyMessages[historyMessages.length - 1];
        if (!lastHistoryMessage || lastHistoryMessage.role !== "user" || lastHistoryMessage.content !== incomingText) {
          historyMessages.push({ role: "user", content: incomingText });
        }

        let decision: AgentDecision | null = null;
        let usedFallback = false;

        try {
          const aiRes = await env.AI.run(AI_MODEL, {
            messages: [
              {
                role: "system",
                content:
                  `You are an AI scheduling receptionist for ${authTenant.business_name || "the clinic"}. Today is ${todayIso} and tomorrow is ${tomorrowIso}. Use the provided tools to check open slots (get_available_slots), book an appointment (book_appointment), list scheduled appointments (list_appointments), or cancel the latest appointment (cancel_appointment). Reply directly with text only for greetings or general questions when no tool applies.`,
              },
              ...historyMessages,
            ],
            tools: SCHEDULING_TOOLS,
            max_tokens: 300,
            temperature: 0.1,
          });
          decision = parseAiResponse(aiRes, authTenant.id);
        } catch (err) {
          console.warn("[webhook] Workers AI call failed; using heuristic fallback", {
            tenantId: authTenant.id,
            error: err instanceof Error ? err.message : "unknown",
          });
          decision = null;
        }

        if (!decision) {
          decision = heuristicAgentDecision(incomingText, tomorrowIso, todayIso);
          usedFallback = true;
        }

        let reply = "";
        let toolUsed: string = decision.action;
        let createdAppointment: ReturnType<typeof serializeAppointment> | undefined;

        try {
          if (decision.action === "check_slots") {
            const targetDate = resolveRelativeDate(decision.date, tomorrowIso);
            const { slots } = await computeSlotsForDate(env, authTenant, targetDate);
            const open = slots.filter((s) => s.available);
            if (open.length === 0) {
              reply = `There are no open slots on ${targetDate}. Would you like to check another day?`;
            } else {
              const sampleTimes = open.slice(0, 8).map((s) => s.startTime.slice(11, 16)).join(", ");
              reply = `Here are the open slots for ${targetDate} (${authTenant.business_name}): ${sampleTimes}${open.length > 8 ? ` (+${open.length - 8} more)` : ""}. Reply with a time and your full name to book.`;
            }
            toolUsed = usedFallback ? "fallback:get_available_slots" : "tool:get_available_slots";
          } else if (decision.action === "book") {
            const parsedDate = parseBookingDate(decision.date, todayIso, tomorrowIso);
            if (!parsedDate.valid) {
              reply = `That booking date is invalid. Please provide a valid date in YYYY-MM-DD format, "today", or "tomorrow".`;
              toolUsed = "validation:invalid_booking_date";
            } else {
              const targetDate = parsedDate.isoDate;
              const timeHm = normalizeTimeHm(decision.time);
              const clientName = optionalTrimmedString(decision.clientName);

              if (!timeHm || !clientName) {
                const { slots } = await computeSlotsForDate(env, authTenant, targetDate);
                const open = slots.filter((s) => s.available).slice(0, 5).map((s) => s.startTime.slice(11, 16)).join(", ");
                reply = `To confirm your booking on ${targetDate}, please include both the preferred time and the patient's full name (e.g., "Book tomorrow at 10:00 AM for Sarah Connor - Dental Checkup"). Open times: ${open || "none"}.`;
                toolUsed = "validation:missing_booking_fields";
              } else {
                const booked = await bookAppointmentInDb(env, authTenant, {
                  clientName,
                  clientPhone,
                  serviceName: optionalTrimmedString(decision.serviceName) || "Consultation",
                  startTime: `${targetDate}T${timeHm}:00.000Z`,
                  notes: `Booked via AI Simulator (${senderName})`,
                });
                if (booked.conflict) {
                  reply = `The ${timeHm} slot on ${targetDate} is already booked. Please pick another time.`;
                  toolUsed = "tool:book_appointment(conflict)";
                } else {
                  createdAppointment = booked.appointment;
                  reply = `Confirmed! Booked ${booked.appointment.summary} for ${booked.appointment.clientName} on ${targetDate} at ${timeHm} UTC (Calendar ref: ${booked.appointment.googleEventId}).`;
                  toolUsed = usedFallback ? "fallback:book_appointment" : "tool:book_appointment";
                }
              }
            }
          } else if (decision.action === "list") {
            const { results } = await env.DB.prepare(
              "SELECT * FROM appointments WHERE tenant_id = ? AND status = 'scheduled' ORDER BY start_time ASC LIMIT 5"
            )
              .bind(authTenant.id)
              .all<AppointmentRow>();
            if (results.length === 0) {
              reply = "There are currently no scheduled appointments.";
            } else {
              const lines = results.map(
                (a) => `• ${a.client_name} — ${a.summary || "Consultation"} (${a.start_time.slice(0, 16).replace("T", " ")} UTC)`
              );
              reply = `Current scheduled appointments:\n${lines.join("\n")}`;
            }
            toolUsed = usedFallback ? "fallback:list_appointments" : "tool:list_appointments";
          } else if (decision.action === "cancel") {
            const latest = await env.DB.prepare(
              "SELECT * FROM appointments WHERE tenant_id = ? AND status = 'scheduled' ORDER BY created_at DESC LIMIT 1"
            )
              .bind(authTenant.id)
              .first<AppointmentRow>();
            if (!latest) {
              reply = "I could not find an active scheduled appointment to cancel.";
            } else {
              await env.DB.prepare("UPDATE appointments SET status = 'cancelled' WHERE id = ? AND tenant_id = ?")
                .bind(latest.id, authTenant.id)
                .run();
              reply = `Cancelled appointment for ${latest.client_name} (${latest.start_time.slice(0, 16).replace("T", " ")} UTC).`;
            }
            toolUsed = usedFallback ? "fallback:cancel_appointment" : "tool:cancel_appointment";
          } else {
            reply = optionalTrimmedString(decision.reply) || DEFAULT_REPLY;
            toolUsed = usedFallback ? "fallback:reply" : "ai:reply";
          }
        } catch (err) {
          console.error("[webhook] tool execution D1 failure", {
            tenantId: authTenant.id,
            action: decision.action,
            error: err instanceof Error ? err.message : "unknown",
          });
          return json(
            {
              message: SERVICE_UNAVAILABLE_MESSAGE,
              reply: SERVICE_UNAVAILABLE_MESSAGE,
              toolUsed: `${usedFallback ? "fallback" : "tool"}:${TOOL_NAMES[decision.action]}(error)`,
            },
            503
          );
        }

        reply = reply.trim() || DEFAULT_REPLY;

        try {
          await env.DB.prepare(
            "INSERT INTO chat_history (id, tenant_id, client_phone, role, content, tool_used) VALUES (?, ?, ?, 'assistant', ?, ?)"
          )
            .bind(crypto.randomUUID(), authTenant.id, clientPhone, reply, toolUsed)
            .run();
        } catch (err) {
          console.warn("[webhook] failed to persist assistant chat_history", {
            tenantId: authTenant.id,
            toolUsed,
            error: err instanceof Error ? err.message : "unknown",
          });
        }

        return json({ reply, toolUsed, appointment: createdAppointment });
      }
    }

    const schedMatch = path.match(/^\/api\/scheduling\/([^/]+)\/(slots|book|cancel|appointments|config)$/);
    if (schedMatch) {
      const tenantId = schedMatch[1];
      const action = schedMatch[2];
      const authTenant = await getAuthTenant(request, env);
      if (!authTenant || authTenant.id !== tenantId) return json({ message: "Unauthorized" }, 401);

      if (action === "slots" && request.method === "GET") {
        const dateParam = url.searchParams.get("date") || new Date(Date.now() + 86400_000).toISOString().slice(0, 10);
        const result = await computeSlotsForDate(env, authTenant, dateParam);
        return json(result);
      }

      if (action === "book" && request.method === "POST") {
        const body = (await request.json().catch(() => null)) as {
          clientName?: string;
          clientPhone?: string;
          clientEmail?: string;
          serviceName?: string;
          startTime?: string;
          endTime?: string;
          notes?: string;
        } | null;

        if (!body?.clientName || !body?.clientPhone || !body?.startTime) {
          return json({ message: "clientName, clientPhone, and startTime are required." }, 400);
        }
        try {
          const booked = await bookAppointmentInDb(env, authTenant, {
            clientName: body.clientName,
            clientPhone: body.clientPhone,
            clientEmail: body.clientEmail,
            serviceName: body.serviceName,
            startTime: body.startTime,
            endTime: body.endTime,
            notes: body.notes,
          });
          if (booked.conflict) return json({ message: "Selected time slot is already booked." }, 409);
          return json({ appointment: booked.appointment }, 201);
        } catch (err) {
          return json({ message: err instanceof Error ? err.message : "Failed to book appointment" }, 400);
        }
      }

      if (action === "cancel" && request.method === "POST") {
        const body = (await request.json().catch(() => null)) as { eventId?: string; clientPhone?: string } | null;
        const target = body?.eventId || body?.clientPhone;
        if (!target) return json({ message: "eventId or clientPhone is required." }, 400);
        await env.DB.prepare(
          `UPDATE appointments SET status = 'cancelled'
           WHERE tenant_id = ? AND status = 'scheduled' AND (google_event_id = ? OR id = ? OR client_phone = ?)`
        )
          .bind(authTenant.id, target, target, target)
          .run();
        return json({ cancelled: true });
      }

      if (action === "appointments" && request.method === "GET") {
        const phone = (url.searchParams.get("phone") || "").trim();
        const query = phone
          ? env.DB.prepare("SELECT * FROM appointments WHERE tenant_id = ? AND client_phone LIKE ? ORDER BY start_time DESC")
              .bind(authTenant.id, `%${phone}%`)
          : env.DB.prepare("SELECT * FROM appointments WHERE tenant_id = ? ORDER BY start_time DESC").bind(authTenant.id);
        const { results } = await query.all<AppointmentRow>();
        return json({ appointments: results.map(serializeAppointment) });
      }

      if (action === "config" && request.method === "GET") {
        return json({
          calendarId: authTenant.calendar_id,
          timeZone: authTenant.timezone,
          businessHoursStart: authTenant.business_hours_start,
          businessHoursEnd: authTenant.business_hours_end,
          appointmentDurationMinutes: authTenant.appointment_duration_minutes,
        });
      }

      if (action === "config" && request.method === "PUT") {
        const body = (await request.json().catch(() => null)) as {
          calendarId?: string;
          timeZone?: string;
          businessHoursStart?: string;
          businessHoursEnd?: string;
          appointmentDurationMinutes?: number;
        } | null;
        await env.DB.prepare(
          `UPDATE user_owner
           SET calendar_id = COALESCE(?, calendar_id),
               timezone = COALESCE(?, timezone),
               business_hours_start = COALESCE(?, business_hours_start),
               business_hours_end = COALESCE(?, business_hours_end),
               appointment_duration_minutes = COALESCE(?, appointment_duration_minutes)
           WHERE id = ?`
        )
          .bind(
            body?.calendarId ?? null,
            body?.timeZone ?? null,
            body?.businessHoursStart ?? null,
            body?.businessHoursEnd ?? null,
            body?.appointmentDurationMinutes ?? null,
            authTenant.id
          )
          .run();
        const updated = await env.DB.prepare("SELECT * FROM user_owner WHERE id = ?").bind(authTenant.id).first<TenantRow>();
        return json(serializeTenant(updated!));
      }
    }

    if (path.startsWith("/api/")) return json({ message: "Not found" }, 404);

    const assetRes = await env.ASSETS.fetch(request);
    if (assetRes.status === 404 && request.method === "GET" && !path.includes(".")) {
      return env.ASSETS.fetch(new Request(new URL("/", url.origin), { method: "GET", headers: request.headers }));
    }
    return assetRes;
  },
};
