import type { AgentDecision, AppointmentRow, JwtPayload, TenantRow } from "../domain/types.ts";

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

export interface SchedulingAiRequest {
  tenantId: string;
  businessName: string;
  todayIso: string;
  tomorrowIso: string;
  historyMessages: ChatMessage[];
}

export interface SchedulingAiGateway {
  decide(input: SchedulingAiRequest): Promise<AgentDecision | null>;
}

export interface FallbackInput {
  text: string;
  todayIso: string;
  tomorrowIso: string;
}

export interface FallbackPolicy {
  decide(input: FallbackInput): AgentDecision | null;
}

export type GoogleOAuthExchangeResult =
  | { ok: true; profile: { email: string; name?: string } }
  | { ok: false; reason: "error" | "unverified" };


export interface CreateTenantInput {
  id: string;
  userName: string;
  email: string;
  passwordHash: string;
  businessName: string;
  calendarId?: string;
  timezone?: string;
  businessHoursStart?: string;
  businessHoursEnd?: string;
  appointmentDurationMinutes?: number;
  authProvider: "password" | "google" | "demo";
}

export interface UpdateTenantConfigInput {
  calendarId?: string;
  timeZone?: string;
  businessHoursStart?: string;
  businessHoursEnd?: string;
  appointmentDurationMinutes?: number;
}

export interface TenantRepository {
  findById(id: string): Promise<TenantRow | null>;
  findByEmail(email: string): Promise<TenantRow | null>;
  existsByEmail(email: string): Promise<boolean>;
  create(input: CreateTenantInput): Promise<TenantRow>;
  updateConfig(tenantId: string, config: UpdateTenantConfigInput): Promise<TenantRow>;
}

export interface BusyInterval {
  start_time: string;
  end_time: string;
}

export interface CreateAppointmentInput {
  id: string;
  tenantId: string;
  clientPhone: string;
  clientName: string;
  googleEventId: string;
  startTime: string;
  endTime: string;
  summary: string;
  description: string;
  clientEmail: string;
}

export interface AppointmentRepository {
  findScheduledInRange(tenantId: string, startIso: string, endIso: string): Promise<BusyInterval[]>;
  hasConflict(tenantId: string, startIso: string, endIso: string): Promise<boolean>;
  insert(input: CreateAppointmentInput): Promise<void>;
  create(input: CreateAppointmentInput): Promise<AppointmentRow>;
  countByTenant(tenantId: string): Promise<number>;
  listUpcomingScheduled(tenantId: string, limit?: number, clientPhone?: string): Promise<AppointmentRow[]>;
  findLatestScheduled(tenantId: string, clientPhone?: string): Promise<AppointmentRow | null>;
  cancelById(id: string, tenantId: string): Promise<void>;
  cancelByTarget(tenantId: string, target: string): Promise<void>;
  listByTenant(tenantId: string, phoneFilter?: string): Promise<AppointmentRow[]>;
}

export interface ChatHistoryRow {
  role: string;
  content: string;
}

export interface ChatHistoryRepository {
  appendUserMessage(id: string, tenantId: string, clientPhone: string, content: string): Promise<void>;
  appendAssistantMessage(id: string, tenantId: string, clientPhone: string, content: string, toolUsed: string): Promise<void>;
  getRecent(tenantId: string, clientPhone: string, limit?: number): Promise<ChatHistoryRow[]>;
}

export type WebhookIdempotencyClaimResult =
  | { state: "claimed" }
  | { state: "in_progress" }
  | { state: "completed"; status: number; body: Record<string, unknown> };

export interface WebhookIdempotencyRepository {
  claim(tenantId: string, messageId: string, staleAfterMs?: number): Promise<WebhookIdempotencyClaimResult>;
  complete(tenantId: string, messageId: string, status: number, body: Record<string, unknown>): Promise<void>;
  release(tenantId: string, messageId: string): Promise<void>;
}

export interface PasswordHasher {
  hash(password: string): Promise<string>;
  verify(password: string, stored: string): Promise<boolean>;
}

export interface TokenService {
  signJwt(payload: Omit<JwtPayload, "exp">, ttlSeconds?: number): Promise<string>;
  verifyJwt(token: string): Promise<JwtPayload | null>;
  signState(payload: string): Promise<string>;
  verifyState(payload: string, signature: string): Promise<boolean>;
  encodeBase64Url(bytes: Uint8Array): string;
  decodeBase64Url(str: string): Uint8Array;
}

export interface GoogleOAuthClient {
  isConfigured(): boolean;
  buildAuthUrl(params: { redirectUri: string; state: string }): string;
  exchangeCodeForProfile(params: { code: string; redirectUri: string }): Promise<GoogleOAuthExchangeResult>;
}
