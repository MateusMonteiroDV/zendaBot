import type { WorkerContainer } from "../../container.ts";
import { json, requireAuthTenant } from "./response.ts";

export async function handleWhatsappRoutes(
  request: Request,
  url: URL,
  container: WorkerContainer
): Promise<Response | null> {
  const waMatch = url.pathname.match(/^\/api\/whatsapp\/([^/]+)\/(status|connect|disconnect|webhook)$/);
  if (!waMatch) return null;

  const tenantId = waMatch[1];
  const action = waMatch[2];
  const authResult = await requireAuthTenant(request, container, tenantId);
  if (authResult instanceof Response) return authResult;

  if (action === "status" || action === "connect" || action === "disconnect") {
    return json({
      status: "simulator_mode",
      mode: "cloudflare_edge",
      qrCode: null,
      qrImage: null,
      message: "Web Reception Chat is active and synced with your live schedule.",
    });
  }

  if (action === "webhook" && request.method === "POST") {
    const body = (await request.json().catch(() => null)) as {
      key?: { id?: string; remoteJid?: string };
      pushName?: string;
      message?: { conversation?: string };
    } | null;
    const result = await container.processWebhookMessage({ tenant: authResult, payload: body });
    return json(result.body, result.status);
  }

  return null;
}
