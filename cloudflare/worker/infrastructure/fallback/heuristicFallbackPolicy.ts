import type { FallbackPolicy } from "../../application/ports.ts";
import type { AgentDecision } from "../../domain/types.ts";
import { normalizeTimeHm } from "../../domain/scheduling.ts";

export function heuristicAgentDecision(text: string, tomorrowIso: string, todayIso: string): AgentDecision {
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

export const heuristicFallbackPolicy: FallbackPolicy = {
  decide({ text, todayIso, tomorrowIso }) {
    return heuristicAgentDecision(text, tomorrowIso, todayIso);
  },
};
