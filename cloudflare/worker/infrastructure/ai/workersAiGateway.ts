import type { Env } from "../../env.ts";
import type { SchedulingAiGateway } from "../../application/ports.ts";
import type { AgentDecision } from "../../domain/types.ts";
import { isPlainObject, optionalTrimmedString } from "../../domain/scheduling.ts";
import { SCHEDULING_TOOLS, TOOL_TO_ACTION } from "../../domain/schedulingTools.ts";

export const AI_MODEL = "@cf/meta/llama-3.1-8b-instruct-fast";
export const FALLBACK_AI_MODEL = "@cf/meta/llama-3.1-8b-instruct";

export type CircuitBreakerState = "closed" | "open" | "half_open";

export interface AiCircuitBreaker {
  getState(): CircuitBreakerState;
  canTryPrimary(): boolean;
  recordPrimarySuccess(): void;
  recordPrimaryFailure(): void;
  reset(): void;
}

export interface AiCircuitBreakerOptions {
  failureThreshold?: number;
  cooldownMs?: number;
  now?: () => number;
}

export function createAiCircuitBreaker(options: AiCircuitBreakerOptions = {}): AiCircuitBreaker {
  const failureThreshold = options.failureThreshold ?? 5;
  const cooldownMs = options.cooldownMs ?? 30_000;
  const now = options.now ?? (() => Date.now());

  let state: CircuitBreakerState = "closed";
  let consecutiveFailures = 0;
  let openedAtMs: number | null = null;
  let halfOpenProbeInFlight = false;

  return {
    getState() {
      return state;
    },

    canTryPrimary() {
      if (state === "closed") return true;
      if (state === "open") {
        if (openedAtMs !== null && now() - openedAtMs >= cooldownMs) {
          state = "half_open";
          halfOpenProbeInFlight = true;
          return true;
        }
        return false;
      }
      // half_open: allow a single probe in flight so concurrent requests route to fallback.
      if (halfOpenProbeInFlight) return false;
      halfOpenProbeInFlight = true;
      return true;
    },

    recordPrimarySuccess() {
      state = "closed";
      consecutiveFailures = 0;
      openedAtMs = null;
      halfOpenProbeInFlight = false;
    },

    recordPrimaryFailure() {
      if (state === "half_open") {
        state = "open";
        openedAtMs = now();
        halfOpenProbeInFlight = false;
        return;
      }
      consecutiveFailures += 1;
      if (consecutiveFailures >= failureThreshold) {
        state = "open";
        openedAtMs = now();
      }
    },

    reset() {
      state = "closed";
      consecutiveFailures = 0;
      openedAtMs = null;
      halfOpenProbeInFlight = false;
    },
  };
}

export interface WorkersAiGatewayOptions {
  primaryModel?: string;
  fallbackModel?: string | null;
  maxPrimaryRetries?: number;
  retryDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
  circuitBreaker?: AiCircuitBreaker;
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

export function parseAiResponse(aiRes: unknown, tenantId: string): AgentDecision | null {
  if (!isPlainObject(aiRes)) {
    console.warn("[ai] AI response is not an object; invoking fallback policy", { tenantId });
    return null;
  }

  const { calls, malformed } = extractToolCalls(aiRes);
  if (malformed) {
    console.warn("[ai] malformed tool_calls envelope; invoking fallback policy", { tenantId });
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
    console.warn("[ai] empty or unsupported AI payload; invoking fallback policy", { tenantId });
    return null;
  }

  return {
    action: "reply",
    reply: textReply,
  };
}

export function createWorkersAiGateway(
  ai: Env["AI"],
  options: WorkersAiGatewayOptions = {}
): SchedulingAiGateway {
  const primaryModel = options.primaryModel ?? AI_MODEL;
  const fallbackModel = options.fallbackModel === undefined ? FALLBACK_AI_MODEL : options.fallbackModel;
  const maxPrimaryRetries = options.maxPrimaryRetries ?? 1;
  const retryDelayMs = options.retryDelayMs ?? 150;
  const sleep = options.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
  const circuitBreaker = options.circuitBreaker ?? createAiCircuitBreaker();

  return {
    async decide({ tenantId, businessName, todayIso, tomorrowIso, historyMessages }) {
      const requestInput = {
        messages: [
          {
            role: "system",
            content:
              `You are an AI scheduling receptionist for ${businessName || "the clinic"}. Today is ${todayIso} and tomorrow is ${tomorrowIso}. Use the provided tools to check open slots (get_available_slots), book an appointment (book_appointment), list scheduled appointments (list_appointments), or cancel the latest appointment (cancel_appointment). Reply directly with text only for greetings or general questions when no tool applies.`,
          },
          ...historyMessages,
        ],
        tools: SCHEDULING_TOOLS,
        max_tokens: 300,
        temperature: 0.1,
      };

      // Only provider exceptions trigger retries, circuit breaker transitions, or fallback model routing.
      // Invalid/unknown tool payloads from a healthy model fail closed immediately to save Neurons.
      if (circuitBreaker.canTryPrimary()) {
        const attempts = circuitBreaker.getState() === "half_open" ? 1 : 1 + maxPrimaryRetries;
        for (let attempt = 1; attempt <= attempts; attempt += 1) {
          try {
            const aiRes = await ai.run(primaryModel, requestInput);
            circuitBreaker.recordPrimarySuccess();
            return parseAiResponse(aiRes, tenantId);
          } catch (err) {
            console.warn("[webhook] Workers AI call failed; invoking fallback policy", {
              tenantId,
              model: primaryModel,
              attempt,
              error: err instanceof Error ? err.message : "unknown",
            });
            if (attempt < attempts && retryDelayMs > 0) {
              await sleep(retryDelayMs);
            }
          }
        }
        circuitBreaker.recordPrimaryFailure();
      } else {
        console.warn("[webhook] Workers AI primary circuit open; routing to fallback model", {
          tenantId,
          model: primaryModel,
        });
      }

      if (fallbackModel && fallbackModel !== primaryModel) {
        try {
          const fallbackRes = await ai.run(fallbackModel, requestInput);
          return parseAiResponse(fallbackRes, tenantId);
        } catch (err) {
          console.warn("[webhook] Workers AI fallback model failed; invoking fallback policy", {
            tenantId,
            model: fallbackModel,
            error: err instanceof Error ? err.message : "unknown",
          });
          return null;
        }
      }

      return null;
    },
  };
}
