import type {
  AppointmentRepository,
  ChatHistoryRepository,
  ChatHistoryRow,
  FallbackPolicy,
  SchedulingAiGateway,
  WebhookIdempotencyRepository,
} from "../ports.ts";
import type { AgentDecision, TenantRow } from "../../domain/types.ts";
import { serializeAppointment } from "../../domain/types.ts";
import { normalizeTimeHm, optionalTrimmedString, parseBookingDate, resolveRelativeDate } from "../../domain/scheduling.ts";
import { DEFAULT_REPLY, TOOL_NAMES } from "../../domain/schedulingTools.ts";
import { bookAppointmentInDb, computeSlotsForDate } from "./scheduling.ts";

export const SERVICE_UNAVAILABLE_MESSAGE =
  "Scheduling service is temporarily unavailable. Please try again shortly.";

export function buildAiUnavailableResult(): ProcessWebhookResult {
  return {
    status: 503,
    body: {
      message: SERVICE_UNAVAILABLE_MESSAGE,
      reply: SERVICE_UNAVAILABLE_MESSAGE,
      toolUsed: "error:ai_unavailable",
    },
  };
}

export interface ProcessWebhookMessageDeps {
  appointmentRepo: AppointmentRepository;
  chatHistoryRepo: ChatHistoryRepository;
  aiGateway: SchedulingAiGateway;
  fallbackPolicy: FallbackPolicy;
  idempotencyRepo?: WebhookIdempotencyRepository;
}

export interface WebhookPayload {
  key?: { id?: string; remoteJid?: string };
  pushName?: string;
  message?: { conversation?: string };
}

export type ProcessWebhookResult =
  | { status: 400; body: { message: string } }
  | {
      status: 200;
      body: {
        reply: string;
        toolUsed: string;
        appointment: ReturnType<typeof serializeAppointment> | undefined;
      };
    }
  | {
      status: 503;
      body: {
        message: string;
        reply: string;
        toolUsed: string;
      };
    };

export interface WebhookContext {
  authTenant: TenantRow;
  incomingText: string;
  clientPhone: string;
  senderName: string;
  todayIso: string;
  tomorrowIso: string;
  historyMessages: Array<{ role: "user" | "assistant"; content: string }>;
}

/**
 * Guards webhook processing with atomic D1 idempotency when `payload.key.id` is provided.
 * Duplicate completed messages return the cached response without calling the AI or mutating D1.
 */
export async function withWebhookIdempotency(
  deps: Pick<ProcessWebhookMessageDeps, "idempotencyRepo">,
  input: { tenant: TenantRow; payload: WebhookPayload | null },
  run: () => Promise<ProcessWebhookResult>
): Promise<ProcessWebhookResult> {
  const messageId = optionalTrimmedString(input.payload?.key?.id);
  const idempotencyRepo = deps.idempotencyRepo;
  if (!idempotencyRepo || !messageId) {
    return run();
  }

  let claim;
  try {
    claim = await idempotencyRepo.claim(input.tenant.id, messageId);
  } catch (err) {
    console.error("[webhook] idempotency D1 failure", {
      tenantId: input.tenant.id,
      error: err instanceof Error ? err.message : "unknown",
    });
    return {
      status: 503,
      body: {
        message: SERVICE_UNAVAILABLE_MESSAGE,
        reply: SERVICE_UNAVAILABLE_MESSAGE,
        toolUsed: "error:idempotency",
      },
    };
  }

  if (claim.state === "completed") {
    return { status: claim.status, body: claim.body } as ProcessWebhookResult;
  }

  if (claim.state === "in_progress") {
    return {
      status: 200,
      body: {
        reply: "Your message is already being processed. Please wait a moment.",
        toolUsed: "idempotency:in_progress",
        appointment: undefined,
      },
    };
  }

  let result: ProcessWebhookResult;
  try {
    result = await run();
  } catch (err) {
    await idempotencyRepo.release(input.tenant.id, messageId).catch(() => {});
    throw err;
  }

  if (result.status === 200) {
    try {
      await idempotencyRepo.complete(
        input.tenant.id,
        messageId,
        result.status,
        result.body as Record<string, unknown>
      );
    } catch (err) {
      console.warn("[webhook] failed to complete idempotency record", {
        tenantId: input.tenant.id,
        error: err instanceof Error ? err.message : "unknown",
      });
    }
  } else {
    try {
      await idempotencyRepo.release(input.tenant.id, messageId);
    } catch (err) {
      console.warn("[webhook] failed to release idempotency record", {
        tenantId: input.tenant.id,
        error: err instanceof Error ? err.message : "unknown",
      });
    }
  }

  return result;
}

/**
 * Validates the incoming webhook payload, appends the user message to D1,
 * and loads the recent chat history for AI decision making.
 */
export async function loadWebhookContext(
  deps: Pick<ProcessWebhookMessageDeps, "chatHistoryRepo">,
  input: { tenant: TenantRow; payload: WebhookPayload | null }
): Promise<{ ok: true; context: WebhookContext } | { ok: false; result: ProcessWebhookResult }> {
  const { tenant: authTenant, payload: body } = input;
  const incomingText = body?.message?.conversation?.trim();
  if (!incomingText) {
    return { ok: false, result: { status: 400, body: { message: "Empty message text." } } };
  }

  const rawJid = body?.key?.remoteJid || "14155550000@s.whatsapp.net";
  const clientPhone = rawJid.split("@")[0] || "14155550000";
  const senderName = body?.pushName || "Web Guest";

  let historyRows: ChatHistoryRow[];
  try {
    await deps.chatHistoryRepo.appendUserMessage(crypto.randomUUID(), authTenant.id, clientPhone, incomingText);
    historyRows = await deps.chatHistoryRepo.getRecent(authTenant.id, clientPhone, 8);
  } catch (err) {
    console.error("[webhook] chat_history D1 failure", {
      tenantId: authTenant.id,
      error: err instanceof Error ? err.message : "unknown",
    });
    return {
      ok: false,
      result: {
        status: 503,
        body: {
          message: SERVICE_UNAVAILABLE_MESSAGE,
          reply: SERVICE_UNAVAILABLE_MESSAGE,
          toolUsed: "error:chat_history",
        },
      },
    };
  }

  const todayIso = new Date().toISOString().slice(0, 10);
  const tomorrowIso = new Date(Date.now() + 86400_000).toISOString().slice(0, 10);
  const historyMessages = historyRows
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

  return {
    ok: true,
    context: {
      authTenant,
      incomingText,
      clientPhone,
      senderName,
      todayIso,
      tomorrowIso,
      historyMessages,
    },
  };
}

/**
 * Validates and executes a resolved AgentDecision against D1 and formats the template reply.
 */
export async function executeWebhookDecision(
  deps: Pick<ProcessWebhookMessageDeps, "appointmentRepo" | "chatHistoryRepo">,
  context: WebhookContext,
  decision: AgentDecision,
  usedFallback: boolean
): Promise<ProcessWebhookResult> {
  const { authTenant, clientPhone, senderName, todayIso, tomorrowIso } = context;

  let reply = "";
  let toolUsed: string = decision.action;
  let createdAppointment: ReturnType<typeof serializeAppointment> | undefined;

  try {
    if (decision.action === "check_slots") {
      const targetDate = resolveRelativeDate(decision.date, tomorrowIso);
      const { slots } = await computeSlotsForDate(deps.appointmentRepo, authTenant, targetDate);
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
          const { slots } = await computeSlotsForDate(deps.appointmentRepo, authTenant, targetDate);
          const open = slots.filter((s) => s.available).slice(0, 5).map((s) => s.startTime.slice(11, 16)).join(", ");
          reply = `To confirm your booking on ${targetDate}, please include both the preferred time and the patient's full name (e.g., "Book tomorrow at 10:00 AM for Sarah Connor - Dental Checkup"). Open times: ${open || "none"}.`;
          toolUsed = "validation:missing_booking_fields";
        } else {
          const booked = await bookAppointmentInDb(deps.appointmentRepo, authTenant, {
            clientName,
            clientPhone,
            serviceName: optionalTrimmedString(decision.serviceName) || "Consultation",
            startTime: `${targetDate}T${timeHm}:00.000Z`,
            notes: `Booked via AI Simulator (${senderName})`,
          });
          if (booked.conflict) {
            const { slots } = await computeSlotsForDate(deps.appointmentRepo, authTenant, targetDate);
            const alternatives = slots
              .filter((s) => s.available)
              .slice(0, 5)
              .map((s) => s.startTime.slice(11, 16))
              .join(", ");
            reply = alternatives
              ? `The ${timeHm} slot on ${targetDate} is already booked. Available times on ${targetDate}: ${alternatives}. Please pick another time.`
              : `The ${timeHm} slot on ${targetDate} is already booked, and there are no other open slots on ${targetDate}. Please pick another date.`;
            toolUsed = "tool:book_appointment(conflict)";
          } else {
            createdAppointment = booked.appointment;
            reply = `Confirmed! Booked ${booked.appointment.summary} for ${booked.appointment.clientName} on ${targetDate} at ${timeHm} UTC (Calendar ref: ${booked.appointment.googleEventId}).`;
            toolUsed = usedFallback ? "fallback:book_appointment" : "tool:book_appointment";
          }
        }
      }
    } else if (decision.action === "list") {
      const results = await deps.appointmentRepo.listUpcomingScheduled(authTenant.id, 5, clientPhone);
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
      const latest = await deps.appointmentRepo.findLatestScheduled(authTenant.id, clientPhone);
      if (!latest) {
        reply = "I could not find an active scheduled appointment to cancel.";
      } else {
        await deps.appointmentRepo.cancelById(latest.id, authTenant.id);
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
    return {
      status: 503,
      body: {
        message: SERVICE_UNAVAILABLE_MESSAGE,
        reply: SERVICE_UNAVAILABLE_MESSAGE,
        toolUsed: `${usedFallback ? "fallback" : "tool"}:${TOOL_NAMES[decision.action]}(error)`,
      },
    };
  }

  reply = reply.trim() || DEFAULT_REPLY;

  try {
    await deps.chatHistoryRepo.appendAssistantMessage(
      crypto.randomUUID(),
      authTenant.id,
      clientPhone,
      reply,
      toolUsed
    );
  } catch (err) {
    console.warn("[webhook] failed to persist assistant chat_history", {
      tenantId: authTenant.id,
      toolUsed,
      error: err instanceof Error ? err.message : "unknown",
    });
  }

  return {
    status: 200,
    body: { reply, toolUsed, appointment: createdAppointment },
  };
}

export function createProcessWebhookMessage(deps: ProcessWebhookMessageDeps) {
  return async function processWebhookMessage(input: {
    tenant: TenantRow;
    payload: WebhookPayload | null;
  }): Promise<ProcessWebhookResult> {
    return withWebhookIdempotency(deps, input, async () => {
      const loaded = await loadWebhookContext(deps, input);
      if (!loaded.ok) return loaded.result;

      const { context } = loaded;
      let decision = await deps.aiGateway.decide({
        tenantId: context.authTenant.id,
        businessName: context.authTenant.business_name,
        todayIso: context.todayIso,
        tomorrowIso: context.tomorrowIso,
        historyMessages: context.historyMessages,
      });
      let usedFallback = false;

      if (!decision) {
        decision = deps.fallbackPolicy.decide({
          text: context.incomingText,
          todayIso: context.todayIso,
          tomorrowIso: context.tomorrowIso,
        });
        usedFallback = Boolean(decision);
      }

      if (!decision) {
        return buildAiUnavailableResult();
      }

      return executeWebhookDecision(deps, context, decision, usedFallback);
    });
  };
}
