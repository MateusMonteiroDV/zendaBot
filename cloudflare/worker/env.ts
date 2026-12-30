export interface Env {
  DB: D1Database;
  AI: {
    run(
      model: string,
      input: Record<string, unknown>
    ): Promise<{
      response?: unknown;
      tool_calls?: unknown;
      choices?: Array<{ message?: { content?: unknown; tool_calls?: unknown } }>;
      [key: string]: unknown;
    }>;
  };
  ASSETS: Fetcher;
  AI_FALLBACK_MODEL?: string;
  JWT_SECRET?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
}
