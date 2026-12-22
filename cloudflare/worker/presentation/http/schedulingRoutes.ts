import type { WorkerContainer } from "../../container.ts";
import { json, requireAuthTenant } from "./response.ts";

export async function handleSchedulingRoutes(
  request: Request,
  url: URL,
  container: WorkerContainer
): Promise<Response | null> {
  const schedMatch = url.pathname.match(/^\/api\/scheduling\/([^/]+)\/(slots|book|cancel|appointments|config)$/);
  if (!schedMatch) return null;

  const tenantId = schedMatch[1];
  const action = schedMatch[2];
  const authResult = await requireAuthTenant(request, container, tenantId);
  if (authResult instanceof Response) return authResult;

  if (action === "slots" && request.method === "GET") {
    return json(await container.scheduling.getAvailableSlots(authResult, url.searchParams.get("date")));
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
    const result = await container.scheduling.bookAppointment(authResult, body);
    if (!result.ok) return json({ message: result.message }, result.status);
    return json(result.data, result.status);
  }

  if (action === "cancel" && request.method === "POST") {
    const body = (await request.json().catch(() => null)) as { eventId?: string; clientPhone?: string } | null;
    const result = await container.scheduling.cancelAppointment(authResult.id, body);
    if (!result.ok) return json({ message: result.message }, result.status);
    return json(result.data, result.status);
  }

  if (action === "appointments" && request.method === "GET") {
    return json(await container.scheduling.listAppointments(authResult.id, url.searchParams.get("phone")));
  }

  if (action === "config" && request.method === "GET") {
    return json(container.scheduling.getConfig(authResult));
  }

  if (action === "config" && request.method === "PUT") {
    const body = (await request.json().catch(() => null)) as {
      calendarId?: string;
      timeZone?: string;
      businessHoursStart?: string;
      businessHoursEnd?: string;
      appointmentDurationMinutes?: number;
    } | null;
    return json(await container.scheduling.updateConfig(authResult.id, body));
  }

  return null;
}
