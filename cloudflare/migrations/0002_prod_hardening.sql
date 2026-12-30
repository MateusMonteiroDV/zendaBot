CREATE UNIQUE INDEX IF NOT EXISTS idx_appointments_active_slot
  ON appointments(tenant_id, start_time)
  WHERE status = 'scheduled';

CREATE TABLE IF NOT EXISTS webhook_idempotency (
  tenant_id TEXT NOT NULL REFERENCES user_owner(id) ON DELETE CASCADE,
  message_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'processing',
  response_status INTEGER DEFAULT NULL,
  response_body TEXT DEFAULT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (tenant_id, message_id)
);
