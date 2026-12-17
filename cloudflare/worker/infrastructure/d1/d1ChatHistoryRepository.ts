import type { ChatHistoryRepository, ChatHistoryRow } from "../../application/ports.ts";

export function createD1ChatHistoryRepository(db: D1Database): ChatHistoryRepository {
  return {
    async appendUserMessage(id: string, tenantId: string, clientPhone: string, content: string): Promise<void> {
      await db
        .prepare("INSERT INTO chat_history (id, tenant_id, client_phone, role, content) VALUES (?, ?, ?, 'user', ?)")
        .bind(id, tenantId, clientPhone, content)
        .run();
    },

    async appendAssistantMessage(
      id: string,
      tenantId: string,
      clientPhone: string,
      content: string,
      toolUsed: string
    ): Promise<void> {
      await db
        .prepare(
          "INSERT INTO chat_history (id, tenant_id, client_phone, role, content, tool_used) VALUES (?, ?, ?, 'assistant', ?, ?)"
        )
        .bind(id, tenantId, clientPhone, content, toolUsed)
        .run();
    },

    async getRecent(tenantId: string, clientPhone: string, limit = 8): Promise<ChatHistoryRow[]> {
      const { results } = await db
        .prepare(
          "SELECT role, content FROM chat_history WHERE tenant_id = ? AND client_phone = ? ORDER BY created_at DESC, rowid DESC LIMIT ?"
        )
        .bind(tenantId, clientPhone, limit)
        .all<ChatHistoryRow>();
      return results;
    },
  };
}
