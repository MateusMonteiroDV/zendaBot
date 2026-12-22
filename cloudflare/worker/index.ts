import type { Env } from "./env.ts";
import { AI_MODEL, createWorkerContainer } from "./container.ts";
import { handleAuthRoutes } from "./presentation/http/authRoutes.ts";
import { json } from "./presentation/http/response.ts";
import { handleSchedulingRoutes } from "./presentation/http/schedulingRoutes.ts";
import { handleWhatsappRoutes } from "./presentation/http/whatsappRoutes.ts";

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;

    if (request.method === "OPTIONS") return new Response(null, { status: 204 });

    if ((path === "/health" || path === "/api/health") && request.method === "GET") {
      return json({ status: "ok", database: "cloudflare-d1", ai: AI_MODEL, mode: "edge-simulator" });
    }

    if (path.startsWith("/api/")) {
      const container = createWorkerContainer(env);
      const apiResponse =
        (await handleAuthRoutes(request, url, container)) ??
        (await handleWhatsappRoutes(request, url, container)) ??
        (await handleSchedulingRoutes(request, url, container));
      return apiResponse ?? json({ message: "Not found" }, 404);
    }

    const assetRes = await env.ASSETS.fetch(request);
    if (assetRes.status === 404 && request.method === "GET" && !path.includes(".")) {
      return env.ASSETS.fetch(new Request(new URL("/", url.origin), { method: "GET", headers: request.headers }));
    }
    return assetRes;
  },
};
