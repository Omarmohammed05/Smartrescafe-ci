'use strict';
// Owner dashboard on the phone.
//
// The shop sits behind its own router, so nothing outside can open it. Instead of exposing
// the branch, this module asks the licence relay for work every couple of seconds, answers
// it from the local database, and hands the answer back. The phone never reaches the shop,
// the relay never stores shop data, and the shop only answers the short list below.
//
// Access: the owner (or anyone with the settings permission) generates a six-digit code in
// the app; the phone swaps it for its own token, which shows up in the app's list and can be
// revoked there. A revoked phone is refused at the relay before its request reaches the shop.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { getSetting, setSetting, audit, r2, nowLocal } = require('./db');
const license = require('./license');

const POLL_MS = 2000;
const TIMEOUT_MS = 6000;
const CODE_MINUTES = 10;

function relayUrl(db) {
  return String(getSetting(db, 'license_relay_url', '') || '').replace(/\/+$/, '');
}

// The secret this shop shows the relay. It also lives in a file beside the database, because
// the relay keys the shop by the machine's device code: a wiped database (a fresh install, the
// «البدء من جديد» wipe, a restore) would otherwise come back with a new secret and the relay
// would answer «مش مسموح» to the shop's own assistant and online orders from then on.
function secretFile(db) {
  try {
    const name = db && db.name;
    if (!name || name === ':memory:') return null;
    return path.join(path.dirname(name), 'secret.key');
  } catch { return null; }
}

function secret(db) {
  const file = secretFile(db);
  let s = String(getSetting(db, 'dash_secret', '') || '');
  if (s.length < 24 && file) {
    try { if (fs.existsSync(file)) s = fs.readFileSync(file, 'utf8').trim(); } catch {}
  }
  if (s.length < 24) s = crypto.randomBytes(24).toString('hex');
  if (getSetting(db, 'dash_secret', '') !== s) setSetting(db, 'dash_secret', s);
  if (file) { try { if (!fs.existsSync(file)) fs.writeFileSync(file, s, { mode: 0o600 }); } catch {} }
  return s;
}

function shopName(db) {
  return String(getSetting(db, 'restaurant_name', '') || '');
}

function phones(db) {
  const list = getSetting(db, 'dash_phones', []);
  return Array.isArray(list) ? list : [];
}

function state(db) {
  const code = getSetting(db, 'dash_code', null);
  const expires = getSetting(db, 'dash_code_expires', null);
  const live = code && expires && new Date(expires).getTime() > Date.now();
  return {
    relay: relayUrl(db),
    enabled: !!getSetting(db, 'dash_enabled', false),
    device: license.deviceCode(),
    code: live ? code : null,
    code_expires: live ? expires : null,
    phones: phones(db),
    last_poll: getSetting(db, 'dash_last_poll', null),
    last_error: getSetting(db, 'dash_last_error', null),
    paired: phones(db).length,
    dashboard_url: relayUrl(db) ? relayUrl(db) + '/d' : null,
  };
}

async function post(url, body, opts = {}) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const res = await (opts.fetchImpl || fetch)(url, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body), signal: ctl.signal,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || ('HTTP ' + res.status));
    return data;
  } finally { clearTimeout(timer); }
}

// A fresh six-digit code, registered with the relay so a phone can swap it for a token.
async function newCode(db, userId, opts = {}) {
  const url = relayUrl(db);
  if (!url) { const e = new Error('مفيش سيرفر ترخيص متظبط — الترخيص أونلاين الأول'); e.status = 400; throw e; }
  const code = String(crypto.randomInt(100000, 1000000));
  const expires = new Date(Date.now() + CODE_MINUTES * 60e3).toISOString();
  const r = await post(url + '/api/dash/code', {
    device: license.deviceCode(), secret: secret(db), code, minutes: CODE_MINUTES, shop: shopName(db),
  }, opts).catch((e) => { const err = new Error('السيرفر مش راضي يسجل الكود: ' + e.message); err.status = 502; throw err; });
  setSetting(db, 'dash_code', code);
  setSetting(db, 'dash_code_expires', r.expires || expires);
  setSetting(db, 'dash_enabled', true);
  setSetting(db, 'dash_user_id', userId || null);
  setSetting(db, 'dash_last_error', null);
  audit(db, userId, 'dash_code', 'dashboard', null, { expires: r.expires || expires });
  return state(db);
}

async function revoke(db, phoneId, userId, opts = {}) {
  const url = relayUrl(db);
  if (url) {
    await post(url + '/api/dash/revoke', { device: license.deviceCode(), secret: secret(db), phone_id: phoneId }, opts)
      .catch((e) => { setSetting(db, 'dash_last_error', e.message); });
  }
  const left = phones(db).filter((p) => String(p.phone_id) !== String(phoneId));
  setSetting(db, 'dash_phones', left);
  audit(db, userId, 'dash_revoke', 'dashboard', phoneId, { left: left.length });
  return state(db);
}

function off(db, userId) {
  setSetting(db, 'dash_enabled', false);
  audit(db, userId, 'dash_off', 'dashboard', null, {});
  return state(db);
}

// ---------------------------------------------------------------- what the phone may see
// Everything here is a read except close_complaint, and every path is in the relay's
// whitelist, so a phone cannot ask for anything else.
function summary(db) {
  const day = nowLocal().slice(0, 10);
  const paid = db.prepare("SELECT COUNT(*) c, COALESCE(SUM(total),0) t FROM orders WHERE status='paid' AND substr(COALESCE(closed_at,created_at),1,10)=?").get(day);
  const open = db.prepare("SELECT COUNT(*) c, COALESCE(SUM(total),0) t FROM orders WHERE status IN ('open','held')").get();
  const kitchen = db.prepare("SELECT status, COUNT(*) c FROM order_items WHERE status IN ('new','preparing','ready') GROUP BY status").all();
  const kcount = (s) => (kitchen.find((x) => x.status === s) || { c: 0 }).c;
  const low = db.prepare('SELECT COUNT(*) c FROM stock_items WHERE active=1 AND qty<=min_qty').get().c;
  const complaints = db.prepare("SELECT COUNT(*) c FROM complaints WHERE status='open'").get().c;
  const last = db.prepare(`SELECT id, number, total, type, closed_at, created_at FROM orders WHERE status='paid'
    ORDER BY id DESC LIMIT 5`).all();
  const shifts = db.prepare("SELECT id, opened_at FROM shifts WHERE status='open' ORDER BY id DESC LIMIT 1").get();
  return {
    at: nowLocal(),
    shop: shopName(db),
    today: { orders: paid.c, total: r2(paid.t), avg: paid.c ? r2(paid.t / paid.c) : 0 },
    open: { orders: open.c, total: r2(open.t) },
    kitchen: { new: kcount('new'), preparing: kcount('preparing'), ready: kcount('ready') },
    low_stock: low,
    complaints,
    shift: shifts ? { open: true, since: shifts.opened_at } : { open: false },
    last_invoices: last.map((o) => ({ id: o.id, number: o.number, total: r2(o.total), at: o.closed_at || o.created_at })),
  };
}

function openOrders(db) {
  return db.prepare(`SELECT o.id,o.number,o.type,o.total,o.created_at,o.status,t.name table_name,
      (SELECT COUNT(*) FROM order_items i WHERE i.order_id=o.id AND i.status<>'void') lines
    FROM orders o LEFT JOIN tables t ON t.id=o.table_id WHERE o.status IN ('open','held')
    ORDER BY o.created_at DESC LIMIT 20`).all()
    .map((o) => ({ ...o, total: r2(o.total) }));
}

function lowStock(db) {
  return db.prepare('SELECT name, unit, qty, min_qty FROM stock_items WHERE active=1 AND qty<=min_qty ORDER BY qty LIMIT 20').all()
    .map((s) => ({ name: s.name, unit: s.unit, qty: r2(s.qty), min: r2(s.min_qty) }));
}

function complaints(db) {
  return db.prepare("SELECT id, name, phone, text, at FROM complaints WHERE status='open' ORDER BY id DESC LIMIT 20").all();
}

function closeComplaint(db, id, userId) {
  const c = db.prepare('SELECT * FROM complaints WHERE id=?').get(Number(id));
  if (!c) throw new Error('الشكوى مش موجودة');
  db.prepare("UPDATE complaints SET status='closed', resolution=COALESCE(resolution,'اتقفلت من لوحة الموبايل') WHERE id=?").run(c.id);
  audit(db, userId, 'complaint_close', 'complaint', c.id, { from: 'dashboard' });
  return { ok: true, id: c.id };
}

function execute(db, path, params, userId) {
  switch (path) {
    case 'summary': return summary(db);
    case 'orders': return openOrders(db);
    case 'stock': return lowStock(db);
    case 'complaints': return complaints(db);
    case 'close_complaint': return closeComplaint(db, params && params.id, userId);
    default: throw new Error('الطلب مش معروف');
  }
}

// One round trip: pick up whatever the phone asked for, answer it from the local database,
// and send the answers back. Also refreshes the paired-phone list the settings screen shows.
async function pollOnce(db, opts = {}) {
  const url = relayUrl(db);
  if (!url || !getSetting(db, 'dash_enabled', false)) return { ok: false, skipped: true };
  let data;
  try {
    data = await post(url + '/api/dash/poll', { device: license.deviceCode(), secret: secret(db) }, opts);
  } catch (e) {
    setSetting(db, 'dash_last_error', e.message);
    return { ok: false, error: e.message };
  }
  setSetting(db, 'dash_last_error', null);
  setSetting(db, 'dash_last_poll', new Date().toISOString());
  if (Array.isArray(data.phones)) setSetting(db, 'dash_phones', data.phones);
  const userId = getSetting(db, 'dash_user_id', null);
  let answered = 0;
  for (const req of data.requests || []) {
    let answer;
    try { answer = { ok: true, data: execute(db, req.path, req.body, userId) }; }
    catch (e) { answer = { ok: false, error: e.message }; }
    try {
      await post(url + '/api/dash/answer', { device: license.deviceCode(), secret: secret(db), id: req.id, answer }, opts);
      answered++;
    } catch (e) { setSetting(db, 'dash_last_error', e.message); }
  }
  return { ok: true, answered, phones: (data.phones || []).length };
}

let timer = null;
function start(db, opts = {}) {
  if (timer) return timer;
  timer = setInterval(() => { pollOnce(db, opts).catch(() => {}); }, opts.everyMs || POLL_MS);
  if (timer.unref) timer.unref();
  return timer;
}
function stop() { if (timer) { clearInterval(timer); timer = null; } }

module.exports = { state, newCode, revoke, off, execute, pollOnce, start, stop, summary, secret, POLL_MS };
