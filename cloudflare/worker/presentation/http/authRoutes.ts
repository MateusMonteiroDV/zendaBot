import type { WorkerContainer } from "../../container.ts";
import { json } from "./response.ts";

export async function handleAuthRoutes(
  request: Request,
  url: URL,
  container: WorkerContainer
): Promise<Response | null> {
  const path = url.pathname;

  if (path === "/api/auth/google/status" && request.method === "GET") {
    return json(container.auth.getGoogleStatus(url.origin));
  }

  if (path === "/api/auth/google" && request.method === "GET") {
    const { redirectUrl } = await container.auth.startGoogleOAuth(url.origin);
    return Response.redirect(redirectUrl, 302);
  }

  if (path === "/api/auth/google/callback" && request.method === "GET") {
    const { redirectUrl } = await container.auth.handleGoogleOAuthCallback({
      origin: url.origin,
      code: url.searchParams.get("code"),
      state: url.searchParams.get("state"),
    });
    return Response.redirect(redirectUrl, 302);
  }

  if (path === "/api/auth/demo" && request.method === "POST") {
    return json(await container.auth.demoLogin());
  }

  if (path === "/api/auth/register" && request.method === "POST") {
    const body = (await request.json().catch(() => null)) as {
      name?: string;
      email?: string;
      password?: string;
      businessName?: string;
      calendarId?: string;
    } | null;
    const result = await container.auth.register(body);
    if (!result.ok) return json({ message: result.message }, result.status);
    return json(result.data, result.status);
  }

  if (path === "/api/auth/login" && request.method === "POST") {
    const body = (await request.json().catch(() => null)) as { email?: string; password?: string } | null;
    const result = await container.auth.login(body);
    if (!result.ok) return json({ message: result.message }, result.status);
    return json(result.data, result.status);
  }

  if (path === "/api/auth/me" && request.method === "GET") {
    const profile = await container.auth.getMe(request.headers.get("authorization"));
    if (!profile) return json({ message: "Unauthorized" }, 401);
    return json(profile);
  }

  return null;
}
