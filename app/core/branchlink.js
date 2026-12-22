// Devices in one branch, over the internet, through the branch hub on the shop's own Cloudflare.
// The main device keeps one outbound WebSocket open and holds the database; a second device gets
// the branch key by swapping a six-digit code, and every frame between them is AES-GCM with that
// key, so the hub forwards blobs it cannot read.
const crypto = require('crypto');
const { getSetting, setSetting, nowLocal } = require('./db');

const TIMEOUT_MS = 12000;

function ensureTables(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS branch_outbox(id TEXT PRIMARY KEY, op TEXT NOT NULL, created_at TEXT NOT NULL, sent_at TEXT);
           CREATE TABLE IF NOT EXISTS branch_seen(id TEXT PRIMARY KEY, at TEXT NOT NULL);`);
}

function hubUrl(db) { return String(getSetting(db, 'branch_hub', '') || '').replace(/\/+$/, ''); }
function branchId(db) {
  let id = String(getSetting(db, 'branch_id', '') || '');
  if (!id) { id = crypto.randomBytes(9).toString('hex'); setSetting(db, 'branch_id', id); }
  return id;
}
function branchKey(db) {
  let k = String(getSetting(db, 'branch_key', '') || '');
  if (k.length !== 64) { k = crypto.randomBytes(32).toString('hex'); setSetting(db, 'branch_key', k); }
  return Buffer.from(k, 'hex');
}
function role(db) { return String(getSetting(db, 'branch_role', 'main') || 'main'); }

// ---- crypto -------------------------------------------------------------------
function seal(key, obj) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([c.update(Buffer.from(JSON.stringify(obj), 'utf8')), c.final()]);
  return { iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data: body.toString('base64') };
}
function open(key, blob) {
  if (!blob || !blob.iv) throw new Error('الرسالة مشفرة غلط');
  const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(blob.iv, 'base64'));
  d.setAuthTag(Buffer.from(blob.tag, 'base64'));
  const out = Buffer.concat([d.update(Buffer.from(blob.data, 'base64')), d.final()]);
  return JSON.parse(out.toString('utf8'));
}
function wrapKey(branchKeyBuf, code) {
  const k = crypto.pbkdf2Sync(String(code), 'smartrescafe-branch', 120000, 32, 'sha256');
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', k, iv);
  const body = Buffer.concat([c.update(branchKeyBuf), c.final()]);
  return { iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data: body.toString('base64') };
}
function unwrapKey(blob, code) {
  const k = crypto.pbkdf2Sync(String(code), 'smartrescafe-branch', 120000, 32, 'sha256');
  const d = crypto.createDecipheriv('aes-256-gcm', k, Buffer.from(blob.iv, 'base64'));
  d.setAuthTag(Buffer.from(blob.tag, 'base64'));
  return Buffer.concat([d.update(Buffer.from(blob.data, 'base64')), d.final()]);
}

// ---- talking to the hub -------------------------------------------------------
function wsUrl(db, params) {
  const base = hubUrl(db);
  if (!base) throw new Error('مفيش عنوان للـ hub');
  const u = base.replace(/^http/, 'ws') + '/b/' + branchId(db) + '/ws?' + new URLSearchParams(params).toString();
  return u;
}
function connect(url) {
  const WS = globalThis.WebSocket || require('ws');
  const ws = new WS(url);
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('السيرفر مش راد')), TIMEOUT_MS);
    ws.addEventListener ? ws.addEventListener('open', () => { clearTimeout(t); resolve(ws); })
                       : ws.on('open', () => { clearTimeout(t); resolve(ws); });
    const fail = (e) => { clearTimeout(t); reject(e instanceof Error ? e : new Error('اتصال فشل')); };
    ws.addEventListener ? ws.addEventListener('error', fail) : ws.on('error', fail);
  });
}

// ---- the main device ----------------------------------------------------------
// It answers a second device by asking its own local API, so there is one copy of the business
// logic and the second device sees exactly what the main device sees.
function localApi(db, port, token, op) {
  const url = 'http://127.0.0.1:' + port + '/api' + op.path;
  return fetch(url, {
    method: op.method || 'GET',
    headers: { 'content-type': 'application/json', 'x-token': op.token || token },
    body: op.body ? JSON.stringify(op.body) : undefined,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }));
}

// The main device answers a second device through its own API, which needs a session. This is
// that session: one long-lived token for the owner, created once and kept in settings.
function internalToken(db) {
  let tok = String(getSetting(db, 'branch_internal_token', '') || '');
  if (tok && db.prepare('SELECT token FROM sessions WHERE token=?').get(tok)) return tok;
  tok = crypto.randomBytes(24).toString('hex');
  db.prepare('INSERT INTO sessions(token,user_id,created_at,expires_at,device_id) VALUES(?,?,?,?,?)')
    .run(tok, 1, nowLocal(), '2099-12-31 23:59:59', null);
  setSetting(db, 'branch_internal_token', tok);
  return tok;
}

let mainWs = null;
async function startMain(db, { port, token }) {
  if (mainWs) return { ok: true, already: true };
  const ws = await connect(wsUrl(db, { role: 'main' }));
  mainWs = ws;
  const key = branchKey(db);
  const on = (data) => {
    let m; try { m = JSON.parse(data); } catch { return; }
    if (m.t === 'pair') {
      // hand the branch key over wrapped with a key derived from the code the shop typed
      ws.send(JSON.stringify({ t: 'key', session: m.session, blob: wrapKey(key, m.code) }));
      return;
    }
    if (m.t === 'req' && m.session) {
      let op; try { op = open(key, m.blob); } catch { return; }
      ensureTables(db);
      if (op.opId && db.prepare('SELECT id FROM branch_seen WHERE id=?').get(op.opId)) {
        ws.send(JSON.stringify({ t: 'res', session: m.session, id: m.id, blob: seal(key, { status: 200, body: { repeat: true } }) }));
        return;
      }
      // a device that is not the owner's answers to the same rules the app applies: a waiter's
      // tablet cannot raise a price, void a line, or reach a screen that is not his
      const actor = op.token
        ? db.prepare('SELECT u.id,u.name,u.role FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=?').get(op.token)
        : null;
      const verdict = require('./branchperm').check(db, op, actor);
      if (!verdict.ok) {
        ws.send(JSON.stringify({ t: 'res', session: m.session, id: m.id, blob: seal(key, { status: verdict.status, body: { error: verdict.error } }) }));
        return;
      }
      // an order opened from a waiter's tablet belongs to that waiter, whoever the shop's own
      // session is on the main device
      if (actor && actor.role === 'waiter' && /^\/orders$/.test(op.path) && String(op.method || 'GET').toUpperCase() === 'POST') {
        op.body = Object.assign({}, op.body || {}, { waiterId: actor.id });
      }
      if (op.opId) db.prepare('INSERT OR IGNORE INTO branch_seen(id, at) VALUES(?,?)').run(op.opId, nowLocal());
      localApi(db, port, token, op).then((res) => {
        ws.send(JSON.stringify({ t: 'res', session: m.session, id: m.id, blob: seal(key, res) }));
      }).catch((e) => {
        ws.send(JSON.stringify({ t: 'res', session: m.session, id: m.id, blob: seal(key, { status: 500, body: { error: e.message } }) }));
      });
    }
  };
  ws.addEventListener ? ws.addEventListener('message', (e) => on(e.data)) : ws.on('message', (d) => on(d.toString()));
  setSetting(db, 'branch_last_connect', nowLocal());
  return { ok: true, branch: branchId(db) };
}

function stopMain() { if (mainWs) { try { mainWs.close(); } catch {} mainWs = null; } }

// ---- the second device --------------------------------------------------------
let secWs = null;
const waiting = new Map();
async function pair(db, { code }) {
  const base = hubUrl(db);
  if (!base) throw new Error('مفيش عنوان للـ hub');
  const r = await fetch(base + '/b/' + branchId(db) + '/pair', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const out = await r.json().catch(() => ({}));
  if (!r.ok || !out.session) throw new Error(out.error || 'الكود مش مقبول');
  setSetting(db, 'branch_session', out.session);
  setSetting(db, 'branch_role', 'secondary');
  const ws = await connect(wsUrl(db, { role: 'secondary', session: out.session }));
  secWs = ws;
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('الجهاز الرئيسي مش راد')), TIMEOUT_MS);
    const on = (data) => {
      let m; try { m = JSON.parse(data); } catch { return; }
      if (m.t === 'key') {
        try { setSetting(db, 'branch_key', unwrapKey(m.blob, code).toString('hex')); clearTimeout(t); resolve(); }
        catch (e) { clearTimeout(t); reject(new Error('مفتاح الفرع مش مقروء')); }
      }
    };
    ws.addEventListener ? ws.addEventListener('message', (e) => on(e.data)) : ws.on('message', (d) => on(d.toString()));
  });
  ws.addEventListener ? ws.addEventListener('message', (e) => reply(e.data)) : ws.on('message', (d) => reply(d.toString()));
  return { ok: true, session: out.session };
}

function reply(data) {
  let m; try { m = JSON.parse(data); } catch { return; }
  if (m.t === 'main-online' && lastDb) { mainOffline = false; flush(lastDb).catch(() => {}); return; }
  if (m.t === 'main-offline') { mainOffline = true; setSettingOffline(); for (const w of waiting.values()) w.reject(new Error('الجهاز الرئيسي مقفول')); waiting.clear(); return; }
  if (m.t === 'res' && m.id && waiting.has(m.id)) {
    const w = waiting.get(m.id); waiting.delete(m.id);
    try { w.resolve(open(branchKey(w.db), m.blob)); } catch (e) { w.reject(new Error('الرد مش مقروء')); }
  }
}
function setSettingOffline() { if (lastDb) setSetting(lastDb, 'branch_main_offline_at', nowLocal()); }

let lastDb = null;
let mainOffline = false;
// the raw round trip: send the op over the socket and wait for the main device's answer
async function send(db, op) {
  if (!secWs) throw new Error('الجهاز الرئيسي مقفول');
  const id = crypto.randomBytes(8).toString('hex');
  const key = branchKey(db);
  const p = new Promise((resolve, reject) => {
    const t = setTimeout(() => { waiting.delete(id); reject(new Error('الجهاز الرئيسي مش راد')); }, TIMEOUT_MS);
    waiting.set(id, { db, resolve: (v) => { clearTimeout(t); resolve(v); }, reject: (e) => { clearTimeout(t); reject(e); } });
  });
  secWs.send(JSON.stringify({ t: 'req', id, blob: seal(key, op) }));
  return p;
}

// a call from the app: if the main device is closed and the op carries an id, it waits in the
// outbox instead of being lost
async function call(db, op) {
  lastDb = db;
  ensureTables(db);
  const hold = () => { if (op.opId) db.prepare('INSERT OR IGNORE INTO branch_outbox(id, op, created_at) VALUES(?,?,?)').run(op.opId, JSON.stringify(op), nowLocal()); };
  if (!secWs || mainOffline) { hold(); throw new Error('الجهاز الرئيسي مقفول'); }
  try { return await send(db, op); }
  catch (e) { if (/مقفول/.test(e.message)) hold(); throw e; }
}

// anything queued while the main device was closed goes out once, in order
async function flush(db) {
  ensureTables(db);
  const rows = db.prepare('SELECT id, op FROM branch_outbox WHERE sent_at IS NULL ORDER BY created_at').all();
  for (const r of rows) {
    try {
      const res = await send(db, JSON.parse(r.op));
      if (res && res.status) db.prepare('DELETE FROM branch_outbox WHERE id=?').run(r.id);
    } catch (e) { if (/مقفول|مش راد/.test(e.message)) return; }
  }
}

function stopSecondary() { if (secWs) { try { secWs.close(); } catch {} secWs = null; } waiting.clear(); mainOffline = false; }

async function newCode(db) {
  const base = hubUrl(db);
  if (!base) throw new Error('مفيش عنوان للـ hub');
  const r = await fetch(base + '/b/' + branchId(db) + '/code', { method: 'POST', signal: AbortSignal.timeout(TIMEOUT_MS) });
  const out = await r.json().catch(() => ({}));
  if (!r.ok || !out.code) throw new Error(out.error || 'الكود مامشيش');
  setSetting(db, 'branch_code', String(out.code));
  setSetting(db, 'branch_code_at', nowLocal());
  return { code: String(out.code), minutes: out.minutes || 10 };
}

// how many devices the hub sees right now: the main one and the secondaries
async function health(db) {
  const base = hubUrl(db);
  if (!base) return { main: false, secondaries: 0 };
  try {
    const r = await fetch(base + '/b/' + branchId(db) + '/health', { signal: AbortSignal.timeout(4000) });
    const j = await r.json();
    return { main: Boolean(j.main), secondaries: Number(j.secondaries || 0) };
  } catch { return { main: false, secondaries: 0, unreachable: true }; }
}

async function revoke(db, session) {
  const base = hubUrl(db);
  if (!base) throw new Error('مفيش عنوان للـ hub');
  const r = await fetch(base + '/b/' + branchId(db) + '/revoke', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ session }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const out = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(out.error || 'الجهاز مامشيش');
  return out;
}

function state(db) {
  const hub = hubUrl(db);
  return {
    on: Boolean(getSetting(db, 'branch_link', false)),
    hub,
    waiter_url: hub ? hub + '/w/' + branchId(db) : '',
    code: String(getSetting(db, 'branch_code', '') || ''),
    code_at: getSetting(db, 'branch_code_at', null),
    branch: branchId(db),
    role: role(db),
    connected: Boolean(mainWs || secWs),
    last_connect: getSetting(db, 'branch_last_connect', null),
    main_offline_at: getSetting(db, 'branch_main_offline_at', null),
  };
}

module.exports = { state, startMain, stopMain, pair, call, flush, stopSecondary, branchId, hubUrl, seal, open, internalToken, newCode, ensureTables, revoke, health };
