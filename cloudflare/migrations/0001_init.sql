CREATE TABLE IF NOT EXISTS user_owner (
  id TEXT PRIMARY KEY,
  user_name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  user_password TEXT NOT NULL,
  business_name TEXT NOT NULL DEFAULT '',
  calendar_id TEXT NOT NULL DEFAULT 'primary',
  timezone TEXT NOT NULL DEFAULT 'America/Sao_Paulo',
  business_hours_start TEXT NOT NULL DEFAULT '08:00',
  business_hours_end TEXT NOT NULL DEFAULT '18:00',
  appointment_duration_minutes INTEGER NOT NULL DEFAULT 30,
  auth_provider TEXT NOT NULL DEFAULT 'password',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_user_owner_email ON user_owner(email);

CREATE TABLE IF NOT EXISTS appointments (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES user_owner(id) ON DELETE CASCADE,
  client_phone TEXT NOT NULL,
  client_name TEXT NOT NULL,
  google_event_id TEXT DEFAULT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'scheduled',
  summary TEXT DEFAULT '',
  description TEXT DEFAULT '',
  client_email TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_appointments_tenant_id ON appointments(tenant_id);
CREATE INDEX IF NOT EXISTS idx_appointments_start_time ON appointments(start_time);

CREATE TABLE IF NOT EXISTS chat_history (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES user_owner(id) ON DELETE CASCADE,
  client_phone TEXT NOT NULL,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  tool_used TEXT DEFAULT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_chat_history_tenant_phone ON chat_history(tenant_id, client_phone, created_at);
