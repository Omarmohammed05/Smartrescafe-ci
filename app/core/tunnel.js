'use strict';
// Reaching the shop from outside.
//
// The shop sits behind its router, so nothing can open it from the internet. When the owner
// turns this on, the program starts Cloudflare's tunnel (cloudflared) on this machine: the
// machine opens an outbound connection to Cloudflare and gets a public link back. Nothing is
// forwarded on the router and no shop data is copied anywhere — the tunnel points at the
// local API that is already running here.
//
// The link is public, so the app itself is the lock: a request that arrives through the
// tunnel is refused unless the device paired with a six-digit code shown in the settings,
// and the owner can cut any paired device off from the same screen.
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { getSetting, setSetting, audit, nowLocal } = require('./db');

const CODE_MINUTES = 10;
const URL_RE = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/i;

let child = null;
let state = { running: false, url: null, started_at: null, error: null, log: [] };
const listeners = new Set();

function emit() { for (const fn of listeners) { try { fn(snapshot()); } catch { /* a listener must not break the tunnel */ } } }
function snapshot() { return { ...state, log: state.log.slice(-20) }; }
function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }

// cloudflared ships separately from the app (it is its own binary), so look in the places a
// shop machine is likely to have it before giving up with a message that says what to do.
function binaryPath(db) {
  const set = String(getSetting(db, 'tunnel_binary', '') || '');
  if (set && fs.existsSync(set)) return set;
  const names = process.platform === 'win32' ? ['cloudflared.exe'] : ['cloudflared'];
  const places = [
    path.join(__dirname, '..', '..', 'vendor'),
    path.join(process.resourcesPath || '', 'bin'),
    '/usr/local/bin', '/usr/bin', '/opt/homebrew/bin',
    path.join(os.homedir(), 'bin'),
  ];
  for (const dir of places) {
    for (const n of names) {
      const p = path.join(dir, n);
      try { if (dir && fs.existsSync(p)) return p; } catch { /* unreadable dir */ }
    }
  }
  return names[0]; // let PATH resolve it; spawn will fail loudly if it is not there
}

function start(db, opts = {}) {
  if (child) return snapshot();
  const port = Number(opts.port || 0);
  if (!port) { state = { ...state, error: 'البورت المحلي مش معروف' }; emit(); return snapshot(); }
  const bin = opts.binary || binaryPath(db);
  const args = ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${port}`];
  state = { running: true, url: null, started_at: nowLocal(), error: null, log: [] };
  emit();
  try {
    child = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (e) {
    state = { ...state, running: false, error: 'مش لاقي cloudflared: ' + e.message };
    emit();
    return snapshot();
  }
  const take = (buf) => {
    const text = String(buf);
    for (const line of text.split('\n')) {
      const t = line.trim();
      if (!t) continue;
      state.log.push(t.slice(0, 200));
      const m = t.match(URL_RE);
      if (m && !state.url) {
        state.url = m[0];
        setSetting(db, 'tunnel_url', state.url);
        emit();
      }
    }
    if (state.log.length > 200) state.log = state.log.slice(-100);
  };
  child.stdout.on('data', take);
  child.stderr.on('data', take);
  child.on('error', (e) => {
    state = { ...state, running: false, error: 'cloudflared مشتغلش: ' + e.message };
    child = null;
    emit();
  });
  child.on('exit', (code) => {
    state = { ...state, running: false, url: null, error: code ? `النفق قفل (${code})` : null };
    child = null;
    emit();
  });
  return snapshot();
}

function stop(db, userId) {
  if (!child) { state = { ...state, running: false, url: null }; emit(); return snapshot(); }
  try { child.kill('SIGTERM'); } catch { /* already gone */ }
  child = null;
  state = { ...state, running: false, url: null };
  if (db) audit(db, userId || null, 'tunnel_stop', 'tunnel', null, {});
  emit();
  return snapshot();
}

// ---------------------------------------------------------------- pairing
function hash(v) { return crypto.createHash('sha256').update(String(v)).digest('hex'); }

function codeState(db) {
  const code = getSetting(db, 'tunnel_code', null);
  const expires = getSetting(db, 'tunnel_code_expires', null);
  const live = code && expires && new Date(expires).getTime() > Date.now();
  return { code: live ? code : null, expires: live ? expires : null };
}

function newCode(db, userId) {
  const code = String(crypto.randomInt(100000, 1000000));
  const expires = new Date(Date.now() + CODE_MINUTES * 60e3).toISOString();
  setSetting(db, 'tunnel_code', code);
  setSetting(db, 'tunnel_code_expires', expires);
  audit(db, userId, 'tunnel_code', 'tunnel', null, { expires });
  return { code, expires };
}

function devices(db) {
  return db.prepare('SELECT id, name, ip, created_at, last_seen, active FROM remote_devices ORDER BY id DESC LIMIT 50').all();
}

// A device swaps the code for a token. The token is stored hashed and sent back as an
// HttpOnly cookie, so the browser keeps it and the shop can revoke it by row.
function pair(db, code, name, ip) {
  const live = codeState(db);
  if (!live.code) { const e = new Error('مفيش كود شغال — اعمل كود جديد من البرنامج'); e.status = 400; throw e; }
  if (String(code || '').replace(/\D/g, '') !== String(live.code)) { const e = new Error('الكود غلط'); e.status = 400; throw e; }
  const token = crypto.randomBytes(24).toString('hex');
  const id = db.prepare('INSERT INTO remote_devices(token_hash,name,ip,created_at,last_seen,active) VALUES(?,?,?,?,?,1)')
    .run(hash(token), String(name || 'جهاز من بره').slice(0, 60), String(ip || '').slice(0, 60), nowLocal(), nowLocal()).lastInsertRowid;
  // one code, one device
  setSetting(db, 'tunnel_code', null);
  setSetting(db, 'tunnel_code_expires', null);
  audit(db, null, 'tunnel_pair', 'remote_device', id, { name: name || null });
  return { token, id };
}

function checkToken(db, token) {
  if (!token) return null;
  const row = db.prepare('SELECT * FROM remote_devices WHERE token_hash=? AND active=1').get(hash(token));
  if (!row) return null;
  db.prepare('UPDATE remote_devices SET last_seen=? WHERE id=?').run(nowLocal(), row.id);
  return row;
}

function revoke(db, id, userId) {
  db.prepare('UPDATE remote_devices SET active=0 WHERE id=?').run(Number(id));
  audit(db, userId, 'tunnel_revoke', 'remote_device', id, {});
  return devices(db);
}

function stateFor(db) {
  const c = codeState(db);
  return {
    ...snapshot(),
    binary: binaryPath(db),
    installed: true,
    code: c.code, code_expires: c.expires,
    devices: devices(db),
    last_url: getSetting(db, 'tunnel_url', null),
  };
}

module.exports = { start, stop, stateFor, newCode, pair, checkToken, revoke, devices, onChange, hash, CODE_MINUTES };
