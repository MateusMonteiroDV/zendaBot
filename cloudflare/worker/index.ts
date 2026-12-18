import type { Env } from "./env.ts";
import type { AgentDecision, AppointmentRow, TenantRow } from "./domain/types.ts";
import { serializeAppointment, serializeTenant } from "./domain/types.ts";
import {
  isValidIsoDate,
  normalizeTimeHm,
  optionalTrimmedString,
  parseBookingDate,
  parseHm,
  resolveRelativeDate,
} from "./domain/scheduling.ts";
import { DEFAULT_REPLY, TOOL_NAMES } from "./domain/schedulingTools.ts";
import { AI_MODEL, createWorkersAiGateway } from "./infrastructure/ai/workersAiGateway.ts";
import { heuristicFallbackPolicy } from "./infrastructure/fallback/heuristicFallbackPolicy.ts";
import { buildGoogleAuthUrl, exchangeGoogleCodeForProfile } from "./infrastructure/oauth/googleOAuthClient.ts";
import {
  b64urlDecode,
  b64urlEncode,
  getSecret,
  hashPassword,
  hmacSign,
  hmacVerify,
  signJwt,
  verifyJwt,
  verifyPassword,
} from "./infrastructure/security/webCryptoSecurity.ts";

const SERVICE_UNAVAILABLE_MESSAGE =
  "Scheduling service is temporarily unavailable. Please try again shortly.";

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

async function getAuthTenant(request: Request, env: Env): Promise<TenantRow | null> {
  const authHeader = request.headers.get("authorization");
  if (!authHeader?.startsWith("Bearer ")) return null;
  const claims = await verifyJwt(authHeader.slice(7).trim(), env);
  if (!claims) return null;
  const tenant = await env.DB.prepare("SELECT * FROM user_owner WHERE id = ?").bind(claims.sub).first<TenantRow>();
  return tenant || null;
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
      const authUrl = buildGoogleAuthUrl({
        clientId: env.GOOGLE_CLIENT_ID,
        redirectUri: `${url.origin}/api/auth/google/callback`,
        state: `${statePayload}.${stateSig}`,
      });
      return Response.redirect(authUrl, 302);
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

      const oauthResult = await exchangeGoogleCodeForProfile({
        code,
        clientId: env.GOOGLE_CLIENT_ID,
        clientSecret: env.GOOGLE_CLIENT_SECRET,
        redirectUri: `${url.origin}/api/auth/google/callback`,
      });
      if (!oauthResult.ok) {
        return Response.redirect(`${url.origin}/login?oauth=${oauthResult.reason}`, 302);
      }

      const email = oauthResult.profile.email;
      let tenant = await env.DB.prepare("SELECT * FROM user_owner WHERE email = ?").bind(email).first<TenantRow>();
      if (!tenant) {
        const id = crypto.randomUUID();
        const pwdHash = await hashPassword(crypto.randomUUID());
        const name = oauthResult.profile.name || email.split("@")[0];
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

        const aiGateway = createWorkersAiGateway(env.AI);
        let decision = await aiGateway.decide({
          tenantId: authTenant.id,
          businessName: authTenant.business_name,
          todayIso,
          tomorrowIso,
          historyMessages,
        });
        let usedFallback = false;

        if (!decision) {
          decision = heuristicFallbackPolicy.decide({
            text: incomingText,
            todayIso,
            tomorrowIso,
          });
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
