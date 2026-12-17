import type { WorkerContainer } from "../../container.ts";
import type { TenantRow } from "../../domain/types.ts";

export function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

export async function requireAuthTenant(
  request: Request,
  container: WorkerContainer,
  expectedTenantId?: string
): Promise<TenantRow | Response> {
  const authTenant = await container.auth.authenticateToken(request.headers.get("authorization"));
  if (!authTenant || (expectedTenantId !== undefined && authTenant.id !== expectedTenantId)) {
    return json({ message: "Unauthorized" }, 401);
  }
  return authTenant;
}
