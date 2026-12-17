import type { GoogleOAuthExchangeResult } from "../../application/ports.ts";

export function buildGoogleAuthUrl(params: { clientId: string; redirectUri: string; state: string }): string {
  const authUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  authUrl.searchParams.set("client_id", params.clientId);
  authUrl.searchParams.set("redirect_uri", params.redirectUri);
  authUrl.searchParams.set("response_type", "code");
  authUrl.searchParams.set("scope", "openid email profile");
  authUrl.searchParams.set("state", params.state);
  authUrl.searchParams.set("prompt", "select_account");
  return authUrl.toString();
}

export async function exchangeGoogleCodeForProfile(params: {
  code: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}): Promise<GoogleOAuthExchangeResult> {
  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code: params.code,
      client_id: params.clientId,
      client_secret: params.clientSecret,
      redirect_uri: params.redirectUri,
      grant_type: "authorization_code",
    }),
  });
  if (!tokenRes.ok) return { ok: false, reason: "error" };
  const tokenData = (await tokenRes.json()) as { access_token?: string };
  if (!tokenData.access_token) return { ok: false, reason: "error" };

  const userRes = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
    headers: { authorization: `Bearer ${tokenData.access_token}` },
  });
  if (!userRes.ok) return { ok: false, reason: "error" };
  const profile = (await userRes.json()) as { email?: string; email_verified?: boolean; name?: string };
  if (!profile.email || !profile.email_verified) {
    return { ok: false, reason: "unverified" };
  }

  return {
    ok: true,
    profile: {
      email: profile.email.toLowerCase(),
      name: profile.name,
    },
  };
}
