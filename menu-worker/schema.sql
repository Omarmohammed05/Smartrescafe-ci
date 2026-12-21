CREATE TABLE IF NOT EXISTS menu_snapshots (
  token TEXT PRIMARY KEY,
  payload TEXT NOT NULL,
  shop TEXT,
  pushed_at TEXT NOT NULL,
  key_hash TEXT
);
CREATE TABLE IF NOT EXISTS menu_orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  token TEXT NOT NULL,
  client_ref TEXT NOT NULL,
  payload TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'pending',
  shop_order_number TEXT,
  progress TEXT,
  created_at TEXT NOT NULL,
  drained_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS menu_orders_ref ON menu_orders(token, client_ref);
CREATE INDEX IF NOT EXISTS menu_orders_pending ON menu_orders(token, state, id);
