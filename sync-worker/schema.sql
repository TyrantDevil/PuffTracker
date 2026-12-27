-- Puff Tracker optional sync schema for Cloudflare D1 (SQLite)
-- Keeps puff events (with soft-delete tombstones), pod timeline, daily limit, and rate limits.

CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  timestamp TEXT NOT NULL,
  created_at TEXT NOT NULL,
  local_date TEXT NOT NULL,
  pod_id TEXT,
  mood TEXT,
  note TEXT,
  source TEXT NOT NULL DEFAULT 'app',
  deleted_at TEXT,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_events_local_date ON events (local_date);
CREATE INDEX IF NOT EXISTS idx_events_updated_at ON events (updated_at);
CREATE INDEX IF NOT EXISTS idx_events_deleted_at ON events (deleted_at);

CREATE TABLE IF NOT EXISTS pods (
  id TEXT PRIMARY KEY,
  number INTEGER NOT NULL,
  base_puffs INTEGER NOT NULL DEFAULT 0,
  started_at TEXT,
  ended_at TEXT,
  final_puffs INTEGER,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS rate_limits (
  bucket TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  window_start INTEGER NOT NULL
);
