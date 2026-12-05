PRAGMA foreign_keys = ON;

CREATE TABLE participants (
  id TEXT PRIMARY KEY,
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  normalized_name TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE event_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  registration_open INTEGER NOT NULL DEFAULT 1 CHECK (registration_open IN (0, 1)),
  draw_completed INTEGER NOT NULL DEFAULT 0 CHECK (draw_completed IN (0, 1)),
  draw_completed_at INTEGER,
  draw_claim TEXT,
  draw_claim_at INTEGER,
  CHECK (draw_completed = 1 OR draw_completed_at IS NULL)
);
INSERT INTO event_settings (id, registration_open, draw_completed) VALUES (1, 1, 0);

CREATE TABLE assignments (
  giver_id TEXT PRIMARY KEY REFERENCES participants(id) ON DELETE CASCADE,
  receiver_id TEXT NOT NULL UNIQUE REFERENCES participants(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  revealed_at INTEGER,
  CHECK (giver_id <> receiver_id)
);

CREATE TABLE participant_sessions (
  id TEXT PRIMARY KEY,
  participant_id TEXT NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
  session_token_hash TEXT NOT NULL UNIQUE,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX participant_sessions_expiry ON participant_sessions(expires_at);

CREATE TABLE admin_sessions (
  id TEXT PRIMARY KEY,
  session_token_hash TEXT NOT NULL UNIQUE,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX admin_sessions_expiry ON admin_sessions(expires_at);

CREATE TABLE auth_attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  subject_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX auth_attempts_subject_time ON auth_attempts(subject_hash, created_at);
