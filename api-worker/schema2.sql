-- Phase 2 tables. Additive only.
CREATE TABLE IF NOT EXISTS api_orders (
  id           TEXT PRIMARY KEY,
  key_id       TEXT NOT NULL,
  shop_token   TEXT NOT NULL,
  payload      TEXT NOT NULL,          -- the order as the partner sent it, after validation
  state        TEXT NOT NULL,          -- pending | accepted | rejected | cancelled | done
  order_number TEXT,                   -- the shop's own number, set when it accepts
  total        REAL,
  currency     TEXT,
  progress     TEXT,                   -- {"stage":"kitchen","at":...}
  reason       TEXT,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS api_orders_shop ON api_orders(shop_token, state);

CREATE TABLE IF NOT EXISTS api_webhooks (
  key_id  TEXT PRIMARY KEY,
  url     TEXT NOT NULL,
  active  INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS api_webhook_deliveries (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id   TEXT NOT NULL,
  event      TEXT NOT NULL,
  url        TEXT NOT NULL,
  status     INTEGER,
  attempts   INTEGER NOT NULL DEFAULT 0,
  ok         INTEGER NOT NULL DEFAULT 0,
  at         TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS api_webhook_order ON api_webhook_deliveries(order_id);
