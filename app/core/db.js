'use strict';
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const Database = require('better-sqlite3');

const SCHEMA = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');

function r2(n) { return Math.round((Number(n) || 0) * 100) / 100; }

function openDb(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(SCHEMA);
  migrate(db);
  return db;
}

// Small forward migrations for columns added after the first release. Each one checks
// before it runs, so an existing shop database upgrades in place without losing data.
function migrate(db) {
  const cols = (t) => db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name);
  if (!cols('items').includes('image')) db.exec('ALTER TABLE items ADD COLUMN image TEXT');
  if (!cols('purchases').includes('invoice_no')) db.exec('ALTER TABLE purchases ADD COLUMN invoice_no TEXT');
  if (!cols('closings').includes('kind')) db.exec("ALTER TABLE closings ADD COLUMN kind TEXT DEFAULT 'day'");
  // phase 1 additions: delivery on the order, custom roles on the user
  if (!cols('orders').includes('delivery_fee')) db.exec('ALTER TABLE orders ADD COLUMN delivery_fee REAL NOT NULL DEFAULT 0');
  if (!cols('orders').includes('zone_id')) db.exec('ALTER TABLE orders ADD COLUMN zone_id INTEGER');
  if (!cols('orders').includes('driver_id')) db.exec('ALTER TABLE orders ADD COLUMN driver_id INTEGER');
  if (!cols('users').includes('role_id')) db.exec('ALTER TABLE users ADD COLUMN role_id INTEGER');
  // a line can carry its own discount and a typed price, so the number pad can change either
  if (!cols('order_items').includes('discount')) db.exec('ALTER TABLE order_items ADD COLUMN discount REAL NOT NULL DEFAULT 0');
  // the balance a material starts with, and the minimum an item should keep on hand
  if (!cols('stock_items').includes('opening_qty')) db.exec('ALTER TABLE stock_items ADD COLUMN opening_qty REAL NOT NULL DEFAULT 0');
  if (!cols('items').includes('min_qty')) db.exec('ALTER TABLE items ADD COLUMN min_qty REAL NOT NULL DEFAULT 0');
  // an item sold by weight: its price is per its unit, and the quantity is a decimal of it
  if (!cols('items').includes('weighed')) db.exec('ALTER TABLE items ADD COLUMN weighed INTEGER NOT NULL DEFAULT 0');
  // multi-device: every session belongs to the device that opened it, so one device can be
  // signed out without touching the till next to it
  if (!cols('sessions').includes('device_id')) db.exec('ALTER TABLE sessions ADD COLUMN device_id INTEGER');
  // a database that arrives on a different machine is recorded, so the screen can say why
  if (!cols('license_state').includes('moved_from')) db.exec('ALTER TABLE license_state ADD COLUMN moved_from TEXT');
  if (!cols('license_state').includes('moved_at')) db.exec('ALTER TABLE license_state ADD COLUMN moved_at TEXT');
  // an online order waits in 'held' with this marker until the restaurant rings the customer
  if (!cols('online_orders').includes('confirm_state')) db.exec('ALTER TABLE online_orders ADD COLUMN confirm_state TEXT');
  // a menu is shared until a branch needs its own prices: NULL means every branch
  if (!cols('items').includes('branch_id')) db.exec('ALTER TABLE items ADD COLUMN branch_id INTEGER');
  if (cols('online_orders').length && !cols('online_orders').includes('relay_id')) db.exec('ALTER TABLE online_orders ADD COLUMN relay_id TEXT');
  if (cols('online_orders').length && !cols('online_orders').includes('pushed_progress')) db.exec('ALTER TABLE online_orders ADD COLUMN pushed_progress TEXT');
  // the built-in kitchen role gains the inventory screen so the kitchen can knock off what it
  // used; a shop's own edit of that role is left alone
  try {
    const k = db.prepare("SELECT * FROM roles WHERE name='kitchen' AND builtin=1").get();
    if (k) {
      const perms = JSON.parse(k.perms);
      if (!perms.includes('stock')) db.prepare('UPDATE roles SET perms=? WHERE id=?').run(JSON.stringify([...perms, 'stock']), k.id);
    }
  } catch { /* roles table not there yet on a brand new file */ }
  // full-edit pass: the records that are archived instead of erased need a flag to sit behind
  if (!cols('areas').includes('active')) db.exec('ALTER TABLE areas ADD COLUMN active INTEGER NOT NULL DEFAULT 1');
  if (!cols('customers').includes('active')) db.exec('ALTER TABLE customers ADD COLUMN active INTEGER NOT NULL DEFAULT 1');
  if (!cols('suppliers').includes('active')) db.exec('ALTER TABLE suppliers ADD COLUMN active INTEGER NOT NULL DEFAULT 1');
  if (!cols('expenses').includes('active')) db.exec('ALTER TABLE expenses ADD COLUMN active INTEGER NOT NULL DEFAULT 1');
  if (!cols('purchases').includes('active')) db.exec('ALTER TABLE purchases ADD COLUMN active INTEGER NOT NULL DEFAULT 1');
  // the payments check has to grow to accept a loyalty-points line, so rebuild the table
  const paySql = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='payments'").get();
  if (paySql && !paySql.sql.includes("'points'")) {
    db.exec(`PRAGMA foreign_keys=OFF;
      BEGIN;
      CREATE TABLE payments_new (
        id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
        method TEXT NOT NULL CHECK(method IN ('cash','card','wallet','credit','points')),
        amount REAL NOT NULL, tendered REAL, change REAL, ref TEXT,
        user_id INTEGER, created_at TEXT NOT NULL);
      INSERT INTO payments_new(id,order_id,method,amount,tendered,change,ref,user_id,created_at)
        SELECT id,order_id,method,amount,tendered,change,ref,user_id,created_at FROM payments;
      DROP TABLE payments;
      ALTER TABLE payments_new RENAME TO payments;
      COMMIT;
      PRAGMA foreign_keys=ON;`);
  }
  seedRoles(db);
}

// One permission list for the whole app. A role holds a subset of these keys, and the
// API checks the key before it lets a route through, so a cashier cannot reach the
// licence screen or the settings just because the screen exists.
const PERMS = {
  pos: 'الكاشير', tables: 'الطاولات', orders: 'الطلبات', kitchen: 'المطبخ',
  menu: 'المنيو والأصناف', stock: 'المخزون', purchases: 'المشتريات والموردين',
  discount: 'الخصم', void: 'الإلغاء والاسترجاع', customers: 'العملاء والولاء',
  delivery: 'التوصيل', reservations: 'الحجوزات', reports: 'التقارير',
  closing: 'إغلاق الوردية', profit: 'الأرباح', staff: 'الموظفين',
  settings: 'الإعدادات', license: 'الترخيص', backup: 'النسخ الاحتياطي',
};
const ALL_PERMS = Object.keys(PERMS);
const DEFAULT_ROLES = {
  owner: ALL_PERMS,
  manager: ALL_PERMS.filter((k) => k !== 'license'),
  cashier: ['pos', 'tables', 'orders', 'customers', 'delivery', 'reservations', 'discount', 'closing'],
  waiter: ['pos', 'tables', 'orders', 'customers', 'reservations'],
  // the kitchen device needs its tickets and the inventory it draws down, nothing else
  kitchen: ['kitchen', 'orders', 'stock'],
};

function seedRoles(db) {
  const ins = db.prepare('INSERT OR IGNORE INTO roles(name,perms,builtin) VALUES(?,?,1)');
  for (const [name, perms] of Object.entries(DEFAULT_ROLES)) ins.run(name, JSON.stringify(perms));
}

// The owner is never locked out, even if a role row is edited badly.
function permsOf(db, user) {
  if (!user) return [];
  if (user.role === 'owner' && !user.role_id) return ALL_PERMS;
  const row = user.role_id
    ? db.prepare('SELECT perms FROM roles WHERE id=?').get(user.role_id)
    : db.prepare('SELECT perms FROM roles WHERE name=?').get(user.role);
  if (!row) return user.role === 'owner' ? ALL_PERMS : [];
  try { return JSON.parse(row.perms); } catch { return []; }
}

function can(perms, key) { return !key || perms.includes(key); }

function getSetting(db, key, fallback = null) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  if (!row) return fallback;
  try { return JSON.parse(row.value); } catch { return row.value; }
}

function setSetting(db, key, value) {
  db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value')
    .run(key, JSON.stringify(value));
}

function audit(db, userId, action, entity, entityId, details) {
  db.prepare('INSERT INTO audit_log(at,user_id,action,entity,entity_id,details) VALUES(?,?,?,?,?,?)')
    .run(new Date().toISOString(), userId ?? null, action, entity ?? null,
      entityId == null ? null : String(entityId), details ? JSON.stringify(details) : null);
}

function hashPin(pin, salt) {
  const s = salt || crypto.randomBytes(16).toString('hex');
  const h = crypto.scryptSync(String(pin), s, 32).toString('hex');
  return `scrypt$${s}$${h}`;
}

function verifyPin(pin, stored) {
  if (!stored) return false;
  const [algo, salt, hash] = String(stored).split('$');
  if (algo !== 'scrypt' || !salt || !hash) return false;
  const test = crypto.scryptSync(String(pin), salt, 32).toString('hex');
  const a = Buffer.from(hash, 'hex'), b = Buffer.from(test, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function nextOrderNumber(db, branchId) {
  const prefix = getSetting(db, 'order_prefix', '');
  const row = db.prepare("SELECT COUNT(*) c FROM orders WHERE branch_id IS ?").get(branchId ?? null);
  const n = Number(row.c) + 1;
  return `${prefix}${String(n).padStart(4, '0')}`;
}

function nowLocal() {
  const d = new Date();
  const pad = (x) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

module.exports = {
  PERMS, ALL_PERMS, DEFAULT_ROLES, seedRoles, permsOf, can, openDb, getSetting, setSetting, audit, hashPin, verifyPin, nextOrderNumber, r2, nowLocal };
