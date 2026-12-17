import type {
  AppointmentRepository,
  GoogleOAuthClient,
  PasswordHasher,
  TenantRepository,
  TokenService,
} from "../ports.ts";
import type { TenantRow } from "../../domain/types.ts";
import { serializeTenant } from "../../domain/types.ts";

export interface AuthUseCasesDeps {
  tenantRepo: TenantRepository;
  appointmentRepo: AppointmentRepository;
  passwordHasher: PasswordHasher;
  tokenService: TokenService;
  googleOAuthClient: GoogleOAuthClient;
}

export type AuthJsonResult<T> =
  | { ok: true; status: 200 | 201; data: T }
  | { ok: false; status: 400 | 401 | 409; message: string };

export function createAuthUseCases(deps: AuthUseCasesDeps) {
  async function authenticateToken(authHeader: string | null): Promise<TenantRow | null> {
    if (!authHeader?.startsWith("Bearer ")) return null;
    const claims = await deps.tokenService.verifyJwt(authHeader.slice(7).trim());
    if (!claims) return null;
    return deps.tenantRepo.findById(claims.sub);
  }

  async function ensureDemoTenant(): Promise<TenantRow> {
    const demoEmail = "demo@zendabot.app";
    let tenant = await deps.tenantRepo.findByEmail(demoEmail);

    if (!tenant) {
      const id = crypto.randomUUID();
      const pwdHash = await deps.passwordHasher.hash("DemoZenda!2026");
      tenant = await deps.tenantRepo.create({
        id,
        userName: "Dr. Maya Lin",
        email: demoEmail,
        passwordHash: pwdHash,
        businessName: "BrightSmile Dental Clinic",
        calendarId: "primary",
        timezone: "America/New_York",
        businessHoursStart: "08:00",
        businessHoursEnd: "18:00",
        appointmentDurationMinutes: 30,
        authProvider: "demo",
      });
    }

    const count = await deps.appointmentRepo.countByTenant(tenant.id);

    if (count === 0) {
      const tomorrow = new Date(Date.now() + 86400_000).toISOString().slice(0, 10);
      const dayAfter = new Date(Date.now() + 2 * 86400_000).toISOString().slice(0, 10);
      const seeds = [
        {
          name: "Lucas Vance",
          phone: "14155550132",
          summary: "Initial Consultation",
          start: `${tomorrow}T09:00:00.000Z`,
          end: `${tomorrow}T09:30:00.000Z`,
        },
        {
          name: "Elena Rostova",
          phone: "14155550174",
          summary: "Dental Cleaning",
          start: `${tomorrow}T14:00:00.000Z`,
          end: `${tomorrow}T14:30:00.000Z`,
        },
        {
          name: "Marcus Chen",
          phone: "14155550198",
          summary: "Follow-up Evaluation",
          start: `${dayAfter}T11:00:00.000Z`,
          end: `${dayAfter}T11:30:00.000Z`,
        },
      ];
      for (const s of seeds) {
        const apptId = crypto.randomUUID();
        await deps.appointmentRepo.insert({
          id: apptId,
          tenantId: tenant.id,
          clientPhone: s.phone,
          clientName: s.name,
          googleEventId: `edge-cal-${apptId.slice(0, 8)}`,
          startTime: s.start,
          endTime: s.end,
          summary: s.summary,
          description: "Seeded live demo appointment",
          clientEmail: "",
        });
      }
    }

    return tenant;
  }

  async function demoLogin() {
    const tenant = await ensureDemoTenant();
    const token = await deps.tokenService.signJwt({ sub: tenant.id, email: tenant.email });
    return { token, user: serializeTenant(tenant) };
  }

  async function register(
    body: {
      name?: string;
      email?: string;
      password?: string;
      businessName?: string;
      calendarId?: string;
    } | null
  ): Promise<AuthJsonResult<{ token: string; user: ReturnType<typeof serializeTenant> }>> {
    if (!body?.name?.trim() || !body?.email?.trim() || !body?.password || body.password.length < 6) {
      return { ok: false, status: 400, message: "Name, valid email, and password (6+ chars) are required." };
    }
    const email = body.email.trim().toLowerCase();
    const existing = await deps.tenantRepo.existsByEmail(email);
    if (existing) return { ok: false, status: 409, message: "Email is already registered." };

    const id = crypto.randomUUID();
    const pwdHash = await deps.passwordHasher.hash(body.password);
    const tenant = await deps.tenantRepo.create({
      id,
      userName: body.name.trim(),
      email,
      passwordHash: pwdHash,
      businessName: (body.businessName || body.name).trim(),
      calendarId: (body.calendarId || "primary").trim(),
      authProvider: "password",
    });
    const token = await deps.tokenService.signJwt({ sub: id, email });
    return { ok: true, status: 201, data: { token, user: serializeTenant(tenant) } };
  }

  async function login(
    body: { email?: string; password?: string } | null
  ): Promise<AuthJsonResult<{ token: string; user: ReturnType<typeof serializeTenant> }>> {
    if (!body?.email || !body?.password) {
      return { ok: false, status: 400, message: "Email and password are required." };
    }
    const tenant = await deps.tenantRepo.findByEmail(body.email.trim().toLowerCase());

    if (!tenant || !(await deps.passwordHasher.verify(body.password, tenant.user_password))) {
      return { ok: false, status: 401, message: "Invalid email or password." };
    }
    const token = await deps.tokenService.signJwt({ sub: tenant.id, email: tenant.email });
    return { ok: true, status: 200, data: { token, user: serializeTenant(tenant) } };
  }

  function getGoogleStatus(origin: string) {
    return {
      enabled: deps.googleOAuthClient.isConfigured(),
      callbackUrl: `${origin}/api/auth/google/callback`,
    };
  }

  async function startGoogleOAuth(origin: string): Promise<{ redirectUrl: string }> {
    if (!deps.googleOAuthClient.isConfigured()) {
      return { redirectUrl: `${origin}/login?oauth=unconfigured` };
    }
    const statePayload = deps.tokenService.encodeBase64Url(
      new TextEncoder().encode(JSON.stringify({ nonce: crypto.randomUUID(), exp: Date.now() + 600_000 }))
    );
    const stateSig = await deps.tokenService.signState(statePayload);
    const authUrl = deps.googleOAuthClient.buildAuthUrl({
      redirectUri: `${origin}/api/auth/google/callback`,
      state: `${statePayload}.${stateSig}`,
    });
    return { redirectUrl: authUrl };
  }

  async function handleGoogleOAuthCallback(input: {
    origin: string;
    code: string | null;
    state: string | null;
  }): Promise<{ redirectUrl: string }> {
    const { origin, code, state } = input;
    if (!deps.googleOAuthClient.isConfigured()) {
      return { redirectUrl: `${origin}/login?oauth=unconfigured` };
    }
    if (!code || !state || !state.includes(".")) {
      return { redirectUrl: `${origin}/login?oauth=error` };
    }
    const [statePayload, stateSig] = state.split(".");
    if (!(await deps.tokenService.verifyState(statePayload, stateSig))) {
      return { redirectUrl: `${origin}/login?oauth=error` };
    }
    try {
      const parsedState = JSON.parse(
        new TextDecoder().decode(deps.tokenService.decodeBase64Url(statePayload))
      ) as { exp: number };
      if (parsedState.exp < Date.now()) return { redirectUrl: `${origin}/login?oauth=expired` };
    } catch {
      return { redirectUrl: `${origin}/login?oauth=error` };
    }

    const oauthResult = await deps.googleOAuthClient.exchangeCodeForProfile({
      code,
      redirectUri: `${origin}/api/auth/google/callback`,
    });
    if (!oauthResult.ok) {
      return { redirectUrl: `${origin}/login?oauth=${oauthResult.reason}` };
    }

    const email = oauthResult.profile.email;
    let tenant = await deps.tenantRepo.findByEmail(email);
    if (!tenant) {
      const id = crypto.randomUUID();
      const pwdHash = await deps.passwordHasher.hash(crypto.randomUUID());
      const name = oauthResult.profile.name || email.split("@")[0];
      tenant = await deps.tenantRepo.create({
        id,
        userName: name,
        email,
        passwordHash: pwdHash,
        businessName: `${name}'s Clinic`,
        authProvider: "google",
      });
    }

    const jwt = await deps.tokenService.signJwt({ sub: tenant.id, email: tenant.email });
    return { redirectUrl: `${origin}/login#oauth_token=${jwt}` };
  }

  async function getMe(authHeader: string | null) {
    const tenant = await authenticateToken(authHeader);
    if (!tenant) return null;
    return { user: serializeTenant(tenant) };
  }

  return {
    authenticateToken,
    getMe,
    ensureDemoTenant,
    demoLogin,
    register,
    login,
    getGoogleStatus,
    startGoogleOAuth,
    handleGoogleOAuthCallback,
  };
}
