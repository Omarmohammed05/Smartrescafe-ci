'use strict';
// Backup restore: merge or full replace, with a safety copy taken before anything is touched
// and a check of the chosen file so a wrong pick can never half-restore a shop.
const fs = require('node:fs');
const crypto = require('node:crypto');
const path = require('node:path');
const Database = require('better-sqlite3');
const { getSetting, audit, nowLocal } = require('./db');

// Tables that belong to the machine, not the shop: a restore never overwrites these, so the
// licence, the logins and the printers of this till stay as they are.
const KEEP = new Set(['users', 'sessions', 'roles', 'license_state', 'devices', 'remote_devices',
  'settings', 'audit_log', 'print_jobs', 'printers', 'notifications', 'online_orders']);

// Copy order: parents before children, so a remapped id is already known when a child needs it.
const ORDER = ['branches', 'areas', 'zones', 'categories', 'items', 'stock_items', 'suppliers',
  'customers', 'tables', 'drivers', 'modifier_groups', 'modifiers', 'shifts', 'orders', 'order_items',
  'payments', 'purchases', 'purchase_items', 'recipes', 'stock_moves', 'customer_moves', 'closings',
  'expenses', 'reservations', 'complaints', 'calls'];

// What makes a row "the same row" when merging: the shop's own natural key.
// A second, weaker key for rows whose first key is empty in an old file (an item saved without a
// code, a customer saved without a phone): matched on the name instead of being copied twice.
const NATURAL_ALT = { items: ['name'], customers: ['name'], suppliers: ['name'], stock_items: ['name'], drivers: ['name'] };

const NATURAL = {
  branches: ['name'], areas: ['name'], zones: ['name'], categories: ['name'], items: ['code'],
  stock_items: ['name'], suppliers: ['name'], customers: ['phone'], tables: ['name'], drivers: ['phone'],
  modifier_groups: ['name'], modifiers: ['name'], orders: ['number'], shifts: ['opened_at'],
  purchases: ['invoice_no'], reservations: ['at', 'name'], expenses: ['at', 'title'], closings: ['at'],
  complaints: ['at'], calls: ['at'], recipes: ['item_id', 'stock_item_id'],
  purchase_items: ['purchase_id', 'item_id'],
};

// Which table each *_id column points at, for the ones that get remapped on merge.
const REF = {
  area_id: 'areas', zone_id: 'zones', category_id: 'categories', item_id: 'items',
  stock_item_id: 'stock_items', material_id: 'stock_items', supplier_id: 'suppliers',
  customer_id: 'customers', table_id: 'tables', driver_id: 'drivers', order_id: 'orders',
  purchase_id: 'purchases', shift_id: 'shifts', group_id: 'modifier_groups',
  modifier_id: 'modifiers', parent_id: 'categories', branch_id: 'branches',
};

const backupsDir = (dataDir) => path.join(dataDir || path.join(process.cwd(), 'data'), 'backups');
const stamp = () => nowLocal().replace(/[: ]/g, '-');

function tableNames(db) {
  return db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all().map((r) => r.name);
}
function cols(db, t) {
  return db.prepare(`PRAGMA table_info("${t}")`).all().map((c) => c.name);
}

// A safety copy of the shop's current data, made before any restore touches it.
// The name carries a random tail so two copies in the same second never collide, and the copy
// is opened again before it is trusted: a restore must never run without a copy that works.
function safetyCopy(db, dataDir) {
  const dir = backupsDir(dataDir);
  fs.mkdirSync(dir, { recursive: true });
  const name = 'smartrescafe-before-restore-' + stamp() + '-' + crypto.randomBytes(2).toString('hex') + '.db';
  const file = path.join(dir, name);
  try {
    db.prepare('VACUUM INTO ?').run(file);
  } catch {
    // the database is in WAL mode, so the three files together are what makes a usable copy
    fs.copyFileSync(db.name, file);
    for (const ext of ['-wal', '-shm']) {
      if (fs.existsSync(db.name + ext)) fs.copyFileSync(db.name + ext, file + ext);
    }
  }
  const probe = new Database(file, { readonly: true, fileMustExist: true });
  try {
    const n = probe.prepare("SELECT COUNT(*) c FROM sqlite_master WHERE type='table'").get().c;
    if (n < 5) throw new Error('نسخة الأمان طلعت فاضية — الاسترجاع اتوقف قبل أي تغيير');
  } finally { try { probe.close(); } catch { /* closed */ } }
  return { file: name, bytes: fs.statSync(file).size };
}

function openCandidate(dataDir, file) {
  const name = path.basename(String(file || ''));
  const full = path.join(backupsDir(dataDir), name);
  if (!name.endsWith('.db')) throw new Error('اختار ملف نسخة احتياطية (.db)');
  if (!fs.existsSync(full)) throw new Error('الملف مش موجود في مجلد النسخ الاحتياطي');
  const cand = new Database(full, { readonly: true, fileMustExist: true });
  try {
    const integrity = cand.pragma('integrity_check', { simple: true });
    if (integrity !== 'ok') throw new Error('الملف مش سليم — فحص السلامة رجع: ' + integrity);
    const tables = tableNames(cand);
    const need = ['settings', 'items', 'orders', 'order_items', 'payments', 'categories'];
    const missing = need.filter((t) => !tables.includes(t));
    if (missing.length) throw new Error('الملف ده مش قاعدة بيانات Smart ResCafe (ناقص: ' + missing.join(', ') + ')');
    const shopRow = cand.prepare("SELECT value FROM settings WHERE key='restaurant_name'").get();
    const shop = shopRow ? String(shopRow.value).replace(/^"|"$/g, '').trim() : '';
    const count = (t) => { try { return cand.prepare(`SELECT COUNT(*) c FROM "${t}"`).get().c; } catch { return 0; } };
    return {
      cand, name, full, shop,
      summary: {
        file: name, bytes: fs.statSync(full).size, shop,
        orders: count('orders'), items: count('items'), customers: count('customers'),
        tables: count('tables'), categories: count('categories'),
      },
    };
  } catch (e) {
    try { cand.close(); } catch { /* already closed */ }
    throw e;
  }
}

// The check the screen shows before anything happens: is this a real database, is it this shop,
// and what is inside it compared with what the till holds now.
function check(db, dataDir, file) {
  const c = openCandidate(dataDir, file);
  try {
    const currentShop = String(getSetting(db, 'restaurant_name') || '').trim();
    const same = (a, b) => a.replace(/\s+/g, ' ').trim() === b.replace(/\s+/g, ' ').trim();
    if (currentShop && c.shop && !same(currentShop, c.shop)) {
      throw new Error(`الملف ده لمحل تاني: «${c.shop}» — والمحل الحالي «${currentShop}». مفيش حاجة اتغيرت.`);
    }
    const count = (t) => { try { return db.prepare(`SELECT COUNT(*) c FROM "${t}"`).get().c; } catch { return 0; } };
    const safe = safetyCopy(db, dataDir);
    audit(db, null, 'restore_check', 'db', null, { file: c.name, safety: safe.file });
    return {
      backup: c.summary,
      current: {
        shop: currentShop || '—', orders: count('orders'), items: count('items'),
        customers: count('customers'), tables: count('tables'), categories: count('categories'),
      },
      safety: safe,
    };
  } finally { try { c.cand.close(); } catch { /* closed */ } }
}

function naturalKey(row, keys) {
  if (!keys) return null;
  const parts = keys.map((k) => (row[k] == null ? '' : String(row[k]).trim()));
  if (parts.every((p) => p === '')) return null;
  return parts.join('\u0001');
}

// Copy one table's rows from the backup into the live database.
// merge=false: every row goes in with its own id (a full replace).
// merge=true: a row whose natural key is already here keeps the row we have, and its id is
//             remembered so children can be pointed at the existing parent.
function copyTable(db, cand, table, { merge, maps }) {
  const liveCols = new Set(cols(db, table));
  const shared = cols(cand, table).filter((c) => liveCols.has(c));
  if (!shared.length) return { inserted: 0, skipped: 0 };
  const rows = cand.prepare(`SELECT ${shared.map((c) => `"${c}"`).join(',')} FROM "${table}"`).all();
  const keys = NATURAL[table];
  const idCol = shared.includes('id') ? 'id' : null;
  const map = new Map();
  if (idCol) maps[table] = map;
  const refs = shared.filter((c) => REF[c] && maps[REF[c]]);
  let inserted = 0; let skipped = 0;
  const insertCols = shared.filter((c) => !(merge && c === 'id'));
  const ins = db.prepare(`INSERT INTO "${table}" (${insertCols.map((c) => `"${c}"`).join(',')}) VALUES (${insertCols.map(() => '?').join(',')})`);
  for (const raw of rows) {
    const row = { ...raw };
    for (const c of refs) {
      const m = maps[REF[c]];
      if (row[c] != null && m.has(row[c])) row[c] = m.get(row[c]);
    }
    if (merge) {
      let hit = null;
      for (const kset of [keys, NATURAL_ALT[table]].filter(Boolean)) {
        if (naturalKey(row, kset) == null) continue;
        const where = kset.map((x) => `"${x}" IS ?`).join(' AND ');
        hit = db.prepare(`SELECT id FROM "${table}" WHERE ${where} LIMIT 1`).get(...kset.map((x) => (row[x] == null ? null : row[x])));
        if (hit) break;
      }
      if (hit) { if (idCol) map.set(raw.id, hit.id); skipped++; continue; }
    }
    let newId = raw.id;
    if (merge && idCol) {
      const taken = db.prepare(`SELECT 1 FROM "${table}" WHERE id=?`).get(raw.id);
      const useCols = taken ? insertCols.filter((c) => c !== 'id') : insertCols;
      const st = db.prepare(`INSERT INTO "${table}" (${useCols.map((c) => `"${c}"`).join(',')}) VALUES (${useCols.map(() => '?').join(',')})`);
      const r = st.run(...useCols.map((c) => (row[c] == null ? null : row[c])));
      newId = taken ? Number(r.lastInsertRowid) : raw.id;
      map.set(raw.id, newId);
    } else {
      ins.run(...insertCols.map((c) => (row[c] == null ? null : row[c])));
    }
    inserted++;
  }
  return { inserted, skipped };
}

// mode 'replace': the backup becomes the shop's data. mode 'merge': what is here stays and the
// backup's rows are added next to it. Either way the licence, the users and the printers stay.
function apply(db, dataDir, userId, file, mode, confirm) {
  if (!['merge', 'replace'].includes(mode)) throw new Error('اختار دمج أو استبدال كامل');
  if (mode === 'replace' && String(confirm || '').trim() !== 'استبدال') {
    throw new Error('الاستبدال الكامل محتاج تكتب كلمة «استبدال» للتأكيد');
  }
  const c = openCandidate(dataDir, file);
  const safe = safetyCopy(db, dataDir);
  const report = { mode, file: c.name, safety: safe.file, tables: {}, inserted: 0, skipped: 0 };
  try {
    const liveTables = tableNames(db);
    const backupTables = tableNames(c.cand);
    const target = ORDER.filter((t) => backupTables.includes(t) && liveTables.includes(t) && !KEEP.has(t));
    db.pragma('foreign_keys = OFF');
    try {
      const run = db.transaction(() => {
        if (mode === 'replace') for (const t of target) db.prepare(`DELETE FROM "${t}"`).run();
        const maps = {};
        for (const t of target) {
          const r = copyTable(db, c.cand, t, { merge: mode === 'merge', maps });
          report.tables[t] = r;
          report.inserted += r.inserted; report.skipped += r.skipped;
        }
      });
      run();
    } finally { db.pragma('foreign_keys = ON'); }
    audit(db, userId, mode === 'replace' ? 'restore_replace' : 'restore_merge', 'db', null,
      { file: c.name, safety: safe.file, inserted: report.inserted, skipped: report.skipped });
    return report;
  } finally { try { c.cand.close(); } catch { /* closed */ } }
}

module.exports = { check, apply, safetyCopy, backupsDir };
