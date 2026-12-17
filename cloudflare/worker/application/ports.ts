import type { AgentDecision } from "../domain/types.ts";

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

export interface SchedulingAiRequest {
  tenantId: string;
  businessName: string;
  todayIso: string;
  tomorrowIso: string;
  historyMessages: ChatMessage[];
}

export interface SchedulingAiGateway {
  decide(input: SchedulingAiRequest): Promise<AgentDecision | null>;
}

export interface FallbackInput {
  text: string;
  todayIso: string;
  tomorrowIso: string;
}

export interface FallbackPolicy {
  decide(input: FallbackInput): AgentDecision;
}

export type GoogleOAuthExchangeResult =
  | { ok: true; profile: { email: string; name?: string } }
  | { ok: false; reason: "error" | "unverified" };
