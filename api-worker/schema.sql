-- Developer API tables. Additive only: nothing here touches the menu worker's own tables.
CREATE TABLE IF NOT EXISTS api_keys (
  key_id        TEXT PRIMARY KEY,
  shop_token    TEXT NOT NULL,
  name          TEXT NOT NULL,
  secret_enc    TEXT NOT NULL,          -- AES-GCM, keyed by the worker secret API_MASTER
  scopes        TEXT NOT NULL,          -- JSON array, e.g. ["read.menu"]
  rate_per_min  INTEGER NOT NULL DEFAULT 60,
  status        TEXT NOT NULL DEFAULT 'active',
  created_at    TEXT NOT NULL,
  last_used_at  TEXT
);
CREATE INDEX IF NOT EXISTS api_keys_shop ON api_keys(shop_token);

CREATE TABLE IF NOT EXISTS api_nonces (
  key_id  TEXT NOT NULL,
  nonce   TEXT NOT NULL,
  ts      INTEGER NOT NULL,
  PRIMARY KEY (key_id, nonce)
);
CREATE INDEX IF NOT EXISTS api_nonces_ts ON api_nonces(ts);

CREATE TABLE IF NOT EXISTS api_rate (
  key_id  TEXT NOT NULL,
  minute  INTEGER NOT NULL,
  count   INTEGER NOT NULL,
  PRIMARY KEY (key_id, minute)
);

CREATE TABLE IF NOT EXISTS api_idempotency (
  key_id     TEXT NOT NULL,
  idem_key   TEXT NOT NULL,
  method     TEXT NOT NULL,
  path       TEXT NOT NULL,
  status     INTEGER NOT NULL,
  body       TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (key_id, idem_key)
);

CREATE TABLE IF NOT EXISTS api_requests (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  key_id   TEXT NOT NULL,
  at       TEXT NOT NULL,
  method   TEXT NOT NULL,
  path     TEXT NOT NULL,
  status   INTEGER NOT NULL,
  ms       INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS api_requests_key ON api_requests(key_id, id);
