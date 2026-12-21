PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS branches (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT, address TEXT,
  active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, branch_id INTEGER, name TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('owner','manager','cashier','waiter','kitchen')),
  pin_hash TEXT, password_hash TEXT, active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY, user_id INTEGER NOT NULL,
  created_at TEXT NOT NULL, expires_at TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS areas (
  id INTEGER PRIMARY KEY, branch_id INTEGER, name TEXT NOT NULL, sort INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1);

CREATE TABLE IF NOT EXISTS tables (
  id INTEGER PRIMARY KEY, branch_id INTEGER, area_id INTEGER, name TEXT NOT NULL,
  seats INTEGER NOT NULL DEFAULT 4,
  status TEXT NOT NULL DEFAULT 'free' CHECK(status IN ('free','occupied','reserved','cleaning')),
  x INTEGER, y INTEGER, shape TEXT NOT NULL DEFAULT 'square',
  current_order_id INTEGER, active INTEGER NOT NULL DEFAULT 1);

CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, name_en TEXT, color TEXT,
  printer_id INTEGER, sort INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1);

CREATE TABLE IF NOT EXISTS items (
  id INTEGER PRIMARY KEY,
  min_qty REAL NOT NULL DEFAULT 0, category_id INTEGER, code TEXT, barcode TEXT,
  name TEXT NOT NULL, name_en TEXT, price REAL NOT NULL DEFAULT 0, cost REAL NOT NULL DEFAULT 0,
  tax_rate REAL, unit TEXT NOT NULL DEFAULT 'حبة', kitchen_printer_id INTEGER,
  active INTEGER NOT NULL DEFAULT 1, sort INTEGER NOT NULL DEFAULT 0, notes TEXT);

CREATE INDEX IF NOT EXISTS items_cat ON items(category_id);
CREATE INDEX IF NOT EXISTS items_barcode ON items(barcode);

CREATE TABLE IF NOT EXISTS modifier_groups (
  id INTEGER PRIMARY KEY, item_id INTEGER, name TEXT NOT NULL,
  required INTEGER NOT NULL DEFAULT 0, max_select INTEGER NOT NULL DEFAULT 1, sort INTEGER NOT NULL DEFAULT 0);

CREATE TABLE IF NOT EXISTS modifiers (
  id INTEGER PRIMARY KEY, group_id INTEGER, name TEXT NOT NULL,
  price REAL NOT NULL DEFAULT 0, sort INTEGER NOT NULL DEFAULT 0);

CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY, name TEXT, phone TEXT UNIQUE, address TEXT,
  balance REAL NOT NULL DEFAULT 0, points INTEGER NOT NULL DEFAULT 0, notes TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));

CREATE TABLE IF NOT EXISTS shifts (
  id INTEGER PRIMARY KEY, branch_id INTEGER, user_id INTEGER,
  opened_at TEXT NOT NULL, closed_at TEXT, opening_cash REAL NOT NULL DEFAULT 0,
  closing_cash REAL, expected_cash REAL, status TEXT NOT NULL DEFAULT 'open', notes TEXT);

CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY, number TEXT, branch_id INTEGER,
  type TEXT NOT NULL DEFAULT 'dine_in' CHECK(type IN ('dine_in','takeaway','delivery','pickup')),
  table_id INTEGER, waiter_id INTEGER, cashier_id INTEGER, shift_id INTEGER, customer_id INTEGER,
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','held','paid','void')),
  guests INTEGER NOT NULL DEFAULT 1,
  subtotal REAL NOT NULL DEFAULT 0, discount REAL NOT NULL DEFAULT 0, discount_pct REAL NOT NULL DEFAULT 0,
  service_rate REAL NOT NULL DEFAULT 0, tax_rate REAL NOT NULL DEFAULT 0,
  service_total REAL NOT NULL DEFAULT 0, tax_total REAL NOT NULL DEFAULT 0,
  total REAL NOT NULL DEFAULT 0, paid REAL NOT NULL DEFAULT 0, change_due REAL NOT NULL DEFAULT 0,
  notes TEXT, delivery_address TEXT,
  created_at TEXT NOT NULL, closed_at TEXT, uuid TEXT);

CREATE INDEX IF NOT EXISTS orders_status ON orders(status, created_at);
CREATE INDEX IF NOT EXISTS orders_table ON orders(table_id, status);

CREATE TABLE IF NOT EXISTS order_items (
  id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  item_id INTEGER, name TEXT NOT NULL, qty REAL NOT NULL DEFAULT 1,
  unit_price REAL NOT NULL DEFAULT 0, modifiers TEXT, notes TEXT,
  line_subtotal REAL NOT NULL DEFAULT 0, line_total REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'new' CHECK(status IN ('new','sent','preparing','ready','served','void')),
  printer_id INTEGER, sent_at TEXT, seat_no INTEGER NOT NULL DEFAULT 1,
  void_reason TEXT, created_at TEXT NOT NULL);

CREATE INDEX IF NOT EXISTS oi_order ON order_items(order_id);

CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  method TEXT NOT NULL CHECK(method IN ('cash','card','wallet','credit','points')),
  amount REAL NOT NULL, tendered REAL, change REAL, ref TEXT,
  user_id INTEGER, created_at TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS stock_items (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, unit TEXT NOT NULL DEFAULT 'كجم',
  opening_qty REAL NOT NULL DEFAULT 0,
  qty REAL NOT NULL DEFAULT 0, min_qty REAL NOT NULL DEFAULT 0, cost REAL NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1);

CREATE TABLE IF NOT EXISTS recipes (
  id INTEGER PRIMARY KEY, item_id INTEGER NOT NULL, stock_item_id INTEGER NOT NULL,
  qty REAL NOT NULL DEFAULT 0, UNIQUE(item_id, stock_item_id));

CREATE TABLE IF NOT EXISTS stock_moves (
  id INTEGER PRIMARY KEY, stock_item_id INTEGER NOT NULL, qty REAL NOT NULL,
  kind TEXT NOT NULL, ref TEXT, user_id INTEGER, at TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS suppliers (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT, notes TEXT,
  active INTEGER NOT NULL DEFAULT 1);

CREATE TABLE IF NOT EXISTS purchases (
  id INTEGER PRIMARY KEY, supplier_id INTEGER, at TEXT NOT NULL, total REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'received', notes TEXT, user_id INTEGER,
  active INTEGER NOT NULL DEFAULT 1);

CREATE TABLE IF NOT EXISTS purchase_items (
  id INTEGER PRIMARY KEY, purchase_id INTEGER NOT NULL REFERENCES purchases(id) ON DELETE CASCADE,
  stock_item_id INTEGER, qty REAL NOT NULL, unit_cost REAL NOT NULL);

CREATE TABLE IF NOT EXISTS printers (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'receipt' CHECK(kind IN ('receipt','kitchen','report')),
  transport TEXT NOT NULL DEFAULT 'network' CHECK(transport IN ('network','usb','spooler','file')),
  host TEXT, port INTEGER NOT NULL DEFAULT 9100,
  width_mm INTEGER NOT NULL DEFAULT 80,
  code_page INTEGER NOT NULL DEFAULT 22,
  arabic_mode TEXT NOT NULL DEFAULT 'codepage' CHECK(arabic_mode IN ('codepage','raster')),
  chars_per_line INTEGER, active INTEGER NOT NULL DEFAULT 1, is_default INTEGER NOT NULL DEFAULT 0);

CREATE TABLE IF NOT EXISTS print_jobs (
  id INTEGER PRIMARY KEY, printer_id INTEGER, kind TEXT NOT NULL, order_id INTEGER,
  text TEXT, status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','printed','failed')),
  attempts INTEGER NOT NULL DEFAULT 0, error TEXT,
  created_at TEXT NOT NULL, printed_at TEXT);

CREATE TABLE IF NOT EXISTS license_state (
  id INTEGER PRIMARY KEY CHECK(id = 1), device_code TEXT, installed_at TEXT,
  trial_started_at TEXT, license_json TEXT, license_status TEXT,
  customer TEXT, expires_at TEXT, lifetime INTEGER NOT NULL DEFAULT 0,
  last_seen_at TEXT, tamper_flag INTEGER NOT NULL DEFAULT 0,
  moved_from TEXT, moved_at TEXT);

CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY, at TEXT NOT NULL, user_id INTEGER, action TEXT NOT NULL,
  entity TEXT, entity_id TEXT, details TEXT);

CREATE TABLE IF NOT EXISTS expenses (
  id INTEGER PRIMARY KEY, at TEXT NOT NULL, category TEXT, amount REAL NOT NULL,
  note TEXT, user_id INTEGER, shift_id INTEGER, active INTEGER NOT NULL DEFAULT 1);

CREATE TABLE IF NOT EXISTS closings (
  id INTEGER PRIMARY KEY, at TEXT NOT NULL, shift_id INTEGER, data TEXT);

-- ---- phase 1: customers, loyalty, delivery, reservations, roles -----------------
CREATE TABLE IF NOT EXISTS customer_moves (
  id INTEGER PRIMARY KEY, customer_id INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('points','credit')),
  amount REAL NOT NULL, order_id INTEGER, reason TEXT, user_id INTEGER, at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS customer_moves_c ON customer_moves(customer_id, at);

CREATE TABLE IF NOT EXISTS zones (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, fee REAL NOT NULL DEFAULT 0,
  min_order REAL NOT NULL DEFAULT 0, minutes INTEGER NOT NULL DEFAULT 30,
  active INTEGER NOT NULL DEFAULT 1);

CREATE TABLE IF NOT EXISTS drivers (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT, zone_id INTEGER,
  active INTEGER NOT NULL DEFAULT 1, notes TEXT);

CREATE TABLE IF NOT EXISTS reservations (
  id INTEGER PRIMARY KEY, table_id INTEGER, customer_id INTEGER,
  name TEXT NOT NULL, phone TEXT, at TEXT NOT NULL, party INTEGER NOT NULL DEFAULT 2,
  status TEXT NOT NULL DEFAULT 'booked' CHECK(status IN ('booked','seated','done','cancelled','no_show')),
  notes TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
CREATE INDEX IF NOT EXISTS reservations_at ON reservations(at, status);

CREATE TABLE IF NOT EXISTS roles (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE,
  perms TEXT NOT NULL DEFAULT '[]', builtin INTEGER NOT NULL DEFAULT 0);

-- ---- complaints register (home dashboard counter) ------------------------------
CREATE TABLE IF NOT EXISTS complaints (
  id INTEGER PRIMARY KEY, at TEXT NOT NULL, customer_id INTEGER, order_id INTEGER,
  name TEXT, phone TEXT, text TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','closed')),
  resolution TEXT, user_id INTEGER);
CREATE INDEX IF NOT EXISTS complaints_status ON complaints(status, at);

-- ---- call centre ---------------------------------------------------------------
CREATE TABLE IF NOT EXISTS calls (
  id INTEGER PRIMARY KEY, at TEXT NOT NULL, phone TEXT, customer_id INTEGER, name TEXT,
  direction TEXT NOT NULL DEFAULT 'in' CHECK(direction IN ('in','out')),
  outcome TEXT NOT NULL DEFAULT 'ordered' CHECK(outcome IN ('ordered','no_answer','info','cancelled','complaint')),
  order_id INTEGER, notes TEXT, user_id INTEGER);
CREATE INDEX IF NOT EXISTS calls_at ON calls(at);

-- ---- devices: one row per install that signs in on this branch -------------------
CREATE TABLE IF NOT EXISTS devices (
  id INTEGER PRIMARY KEY, branch_id INTEGER, name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'main' CHECK(kind IN ('main','client')),
  fingerprint TEXT UNIQUE, ip TEXT, last_seen TEXT, created_at TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1);
CREATE INDEX IF NOT EXISTS devices_seen ON devices(last_seen);

-- ---- the audit log is append-only, enforced by the database itself ---------------
-- Nothing in the app updates or deletes an audit row, and these two triggers make sure
-- nothing else can either: an edit or a delete on the log aborts.
CREATE INDEX IF NOT EXISTS audit_at ON audit_log(at);
CREATE INDEX IF NOT EXISTS audit_entity ON audit_log(entity, entity_id);
CREATE TRIGGER IF NOT EXISTS audit_log_no_update BEFORE UPDATE ON audit_log
BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;
CREATE TRIGGER IF NOT EXISTS audit_log_no_delete BEFORE DELETE ON audit_log
BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;

-- ---- devices that reach the shop from outside through the tunnel ------------------
-- One row per phone or laptop that paired with a code from the settings screen. The token
-- is stored hashed; revoking a row cuts that device off on its next request.
CREATE TABLE IF NOT EXISTS remote_devices (
  id INTEGER PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE, name TEXT, ip TEXT,
  created_at TEXT NOT NULL, last_seen TEXT, active INTEGER NOT NULL DEFAULT 1);
CREATE INDEX IF NOT EXISTS remote_devices_active ON remote_devices(active);


-- Orders that came in from the customer's own phone. The order itself is a normal row in
-- orders, so the counter, the kitchen and the reports need no special case; this table only
-- remembers where it came from and stops a double tap from making two orders.
CREATE TABLE IF NOT EXISTS online_orders (
  id INTEGER PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  branch_id INTEGER, client_ref TEXT, phone TEXT, note TEXT,
  created_at TEXT NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS online_orders_ref ON online_orders(client_ref);

-- What the shop is told about, in the app. A new online order raises one.
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY, kind TEXT NOT NULL, title TEXT NOT NULL, body TEXT,
  ref_id INTEGER, created_at TEXT NOT NULL, seen INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS notifications_seen ON notifications(seen, id);
