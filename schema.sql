-- Riftground D1 schema
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  display_name TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS auth_codes (
  email TEXT PRIMARY KEY,
  code_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS rooms_meta (
  code TEXT PRIMARY KEY,
  host_user_id TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS decks (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  cards_json TEXT NOT NULL,
  raw_text TEXT,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_decks_user ON decks(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS public_rooms (
  code TEXT PRIMARY KEY,
  host TEXT NOT NULL,
  seats INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_public_expiry ON public_rooms(expires_at);

CREATE TABLE IF NOT EXISTS waiting (
  uid TEXT PRIMARY KEY, mode TEXT NOT NULL, since INTEGER NOT NULL, expires INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS pairings (
  code TEXT PRIMARY KEY, mode TEXT NOT NULL, a TEXT NOT NULL, b TEXT NOT NULL,
  created INTEGER NOT NULL, winner TEXT, finished INTEGER
);
CREATE INDEX IF NOT EXISTS pairs_a ON pairings(a,created);
CREATE INDEX IF NOT EXISTS pairs_b ON pairings(b,created);

CREATE TABLE IF NOT EXISTS match_decks (
  uid TEXT NOT NULL, code TEXT NOT NULL, cards TEXT NOT NULL,
  PRIMARY KEY(uid,code)
);
