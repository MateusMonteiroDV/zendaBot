import type { LangGraphRunnableConfig } from "@langchain/langgraph/web";
import { Annotation, END, START, StateGraph } from "@langchain/langgraph/web";
import type {
  ProcessWebhookMessageDeps,
  ProcessWebhookResult,
  WebhookContext,
  WebhookPayload,
} from "../../application/use-cases/processWebhookMessage.ts";
import {
  buildAiUnavailableResult,
  executeWebhookDecision,
  loadWebhookContext,
  withWebhookIdempotency,
} from "../../application/use-cases/processWebhookMessage.ts";
import type { AgentDecision, TenantRow } from "../../domain/types.ts";

const WebhookGraphState = Annotation.Root({
  context: Annotation<WebhookContext>(),
  decision: Annotation<AgentDecision | null>({
    reducer: (_prev, next) => next,
    default: () => null,
  }),
  usedFallback: Annotation<boolean>({
    reducer: (_prev, next) => next,
    default: () => false,
  }),
  result: Annotation<ProcessWebhookResult | null>({
    reducer: (_prev, next) => next,
    default: () => null,
  }),
});

function getDeps(config?: LangGraphRunnableConfig): ProcessWebhookMessageDeps {
  const deps = config?.configurable?.deps as ProcessWebhookMessageDeps | undefined;
  if (!deps) {
    throw new Error("Missing LangGraph scheduling agent dependencies");
  }
  return deps;
}

const compiledWebhookGraph = new StateGraph(WebhookGraphState)
  .addNode("decide_action", async (state, config) => {
    const deps = getDeps(config);
    const decision = await deps.aiGateway.decide({
      tenantId: state.context.authTenant.id,
      businessName: state.context.authTenant.business_name,
      todayIso: state.context.todayIso,
      tomorrowIso: state.context.tomorrowIso,
      historyMessages: state.context.historyMessages,
    });
    return { decision, usedFallback: false };
  })
  .addNode("fallback_policy", async (state, config) => {
    const deps = getDeps(config);
    const decision = deps.fallbackPolicy.decide({
      text: state.context.incomingText,
      todayIso: state.context.todayIso,
      tomorrowIso: state.context.tomorrowIso,
    });
    if (!decision) {
      return {
        decision: null,
        usedFallback: false,
        result: buildAiUnavailableResult(),
      };
    }
    return { decision, usedFallback: true };
  })
  .addNode("execute_tool", async (state, config) => {
    const deps = getDeps(config);
    const result = await executeWebhookDecision(deps, state.context, state.decision!, state.usedFallback);
    return { result };
  })
  .addEdge(START, "decide_action")
  .addConditionalEdges("decide_action", (state) => (state.decision ? "execute_tool" : "fallback_policy"), {
    execute_tool: "execute_tool",
    fallback_policy: "fallback_policy",
  })
  .addConditionalEdges("fallback_policy", (state) => (state.decision ? "execute_tool" : END), {
    execute_tool: "execute_tool",
    [END]: END,
  })
  .addEdge("execute_tool", END)
  .compile();

/**
 * Stateless LangGraph.js orchestrator for one WhatsApp/simulator scheduling turn.
 * Compiled once per isolate; request-scoped repositories and AI bindings flow via `configurable.deps`.
 */
export function createLangGraphWebhookProcessor(deps: ProcessWebhookMessageDeps) {
  return async function processWebhookMessage(input: {
    tenant: TenantRow;
    payload: WebhookPayload | null;
  }): Promise<ProcessWebhookResult> {
    return withWebhookIdempotency(deps, input, async () => {
      const loaded = await loadWebhookContext(deps, input);
      if (!loaded.ok) return loaded.result;

      const finalState = await compiledWebhookGraph.invoke(
        { context: loaded.context },
        { configurable: { deps }, recursionLimit: 6 }
      );
      return finalState.result ?? buildAiUnavailableResult();
    });
  };
}
