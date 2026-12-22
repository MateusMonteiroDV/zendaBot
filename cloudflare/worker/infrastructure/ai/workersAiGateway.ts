import type { Env } from "../../env.ts";
import type { SchedulingAiGateway } from "../../application/ports.ts";
import type { AgentDecision } from "../../domain/types.ts";
import { isPlainObject, optionalTrimmedString } from "../../domain/scheduling.ts";
import { SCHEDULING_TOOLS, TOOL_TO_ACTION } from "../../domain/schedulingTools.ts";

export const AI_MODEL = "@cf/meta/llama-3.1-8b-instruct-fast";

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

export function createWorkersAiGateway(ai: Env["AI"]): SchedulingAiGateway {
  return {
    async decide({ tenantId, businessName, todayIso, tomorrowIso, historyMessages }) {
      try {
        const aiRes = await ai.run(AI_MODEL, {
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
        });
        return parseAiResponse(aiRes, tenantId);
      } catch (err) {
        console.warn("[webhook] Workers AI call failed; using heuristic fallback", {
          tenantId,
          error: err instanceof Error ? err.message : "unknown",
        });
        return null;
      }
    },
  };
}
