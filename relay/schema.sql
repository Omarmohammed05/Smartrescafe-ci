-- Cloudflare D1 schema for the Smart ResCafe licence relay.
-- One row per device. A device asks once, the owner approves it from the admin page, and
-- every check-in afterwards renews the window silently.
CREATE TABLE IF NOT EXISTS devices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product TEXT NOT NULL,
  device TEXT NOT NULL,
  shop TEXT,
  phone TEXT,
  status TEXT NOT NULL DEFAULT 'pending',   -- pending | active | revoked
  plan TEXT DEFAULT 'pro',
  days INTEGER DEFAULT 365,
  lifetime INTEGER NOT NULL DEFAULT 0,
  expires TEXT,
  note TEXT,
  first_seen TEXT NOT NULL,
  last_seen TEXT NOT NULL,
  approved_at TEXT,
  UNIQUE(product, device)
);

CREATE INDEX IF NOT EXISTS devices_status ON devices(product, status);

-- Owner dashboard relay. The shop polls for work and the relay passes answers back, so the
-- branch is never exposed to the internet. Nothing about a shop's sales is stored here: a
-- request lives only until the phone that asked for it collects the answer.
CREATE TABLE IF NOT EXISTS dash_kv (
  k TEXT PRIMARY KEY,      -- 'shop:<device>' | 'code:<code>' | 'phone:<hash>' | 'req:<id>'
  v TEXT NOT NULL,         -- the row as JSON
  at TEXT NOT NULL
);
