'use strict';
// More than one branch on one account.
//
// Everything the shop already had — orders, tables, shifts, staff — carries a branch_id. This
// module makes sure there is always at least one branch, remembers which one the screen is
// looking at, and gives the rest of the app one place to ask "which branch, or all of them?".
const { getSetting, setSetting, nowLocal } = require('./db');

function all(db) {
  return db.prepare('SELECT * FROM branches ORDER BY active DESC, id').all();
}

function active(db) {
  return db.prepare('SELECT * FROM branches WHERE active=1 ORDER BY id').all();
}

function byId(db, id) {
  return db.prepare('SELECT * FROM branches WHERE id=?').get(Number(id)) || null;
}

// An install that predates branches has rows with no branch at all. Rather than leave them
// invisible, the first branch takes them over: nothing a shop already recorded disappears
// because the feature arrived later.
function ensureDefault(db) {
  let first = db.prepare('SELECT * FROM branches ORDER BY id LIMIT 1').get();
  if (!first) {
    const name = String(getSetting(db, 'restaurant_name', '') || '').trim() || 'الفرع الرئيسي';
    const phone = getSetting(db, 'restaurant_phone', null);
    const address = getSetting(db, 'restaurant_address', null);
    const id = db.prepare('INSERT INTO branches(name,phone,address,active,created_at) VALUES(?,?,?,1,?)')
      .run(name, phone || null, address || null, nowLocal()).lastInsertRowid;
    first = byId(db, id);
  }
  for (const table of ['orders', 'tables', 'shifts', 'users', 'reservations', 'expenses', 'purchases']) {
    try { db.prepare(`UPDATE ${table} SET branch_id=? WHERE branch_id IS NULL`).run(first.id); } catch { /* no such column */ }
  }
  try { db.prepare('UPDATE items SET branch_id=NULL WHERE branch_id=0').run(); } catch { /* nothing to fix */ }
  return first;
}

function current(db) {
  const set = Number(getSetting(db, 'current_branch', 0)) || 0;
  const row = set ? byId(db, set) : null;
  if (row && row.active) return row;
  return active(db)[0] || ensureDefault(db);
}

function setCurrent(db, id) {
  const row = byId(db, id);
  if (!row) throw new Error('الفرع مش موجود');
  setSetting(db, 'current_branch', row.id);
  return row;
}

function create(db, body = {}) {
  const name = String(body.name || '').trim();
  if (!name) throw new Error('اسم الفرع مطلوب');
  const id = db.prepare('INSERT INTO branches(name,phone,address,active,created_at) VALUES(?,?,?,1,?)')
    .run(name, String(body.phone || '').trim() || null, String(body.address || '').trim() || null, nowLocal()).lastInsertRowid;
  return byId(db, id);
}

function update(db, id, body = {}) {
  const row = byId(db, id);
  if (!row) throw new Error('الفرع مش موجود');
  if (body.name !== undefined) {
    const name = String(body.name).trim();
    if (!name) throw new Error('اسم الفرع مطلوب');
    db.prepare('UPDATE branches SET name=? WHERE id=?').run(name, row.id);
  }
  if (body.phone !== undefined) db.prepare('UPDATE branches SET phone=? WHERE id=?').run(String(body.phone).trim() || null, row.id);
  if (body.address !== undefined) db.prepare('UPDATE branches SET address=? WHERE id=?').run(String(body.address).trim() || null, row.id);
  if (body.active !== undefined) {
    const on = body.active === true || body.active === 1 || body.active === '1';
    // the last active branch cannot be switched off: the shop would have nowhere to sell
    if (!on && active(db).length <= 1) throw new Error('لازم يفضل فرع واحد مفتوح على الأقل');
    db.prepare('UPDATE branches SET active=? WHERE id=?').run(on ? 1 : 0, row.id);
  }
  return byId(db, id);
}

// "all" for the owner looking at everything, otherwise one branch id
function scope(db, wanted) {
  if (String(wanted) === 'all') return { all: true, branchId: null, branch: null };
  const id = Number(wanted) || (current(db) || {}).id;
  const branch = id ? byId(db, id) : null;
  return { all: false, branchId: branch ? branch.id : null, branch };
}

module.exports = { all, active, byId, ensureDefault, current, setCurrent, create, update, scope };
