'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { getSetting, setSetting } = require('./db');

const PRODUCT = 'smartrescafe';
const PUB_PATH = path.join(__dirname, 'vendor-pub.pem');

// The machine's own identifier, from the place each system keeps one that survives a reinstall
// of the program and, on Windows and macOS, a reinstall of the system itself.
function machineId() {
  // Linux
  for (const f of ['/etc/machine-id', '/var/lib/dbus/machine-id']) {
    try { const s = fs.readFileSync(f, 'utf8').trim(); if (s) return 'lin:' + s; } catch { /* next */ }
  }
  // macOS: the hardware UUID of the logic board, unchanged by reinstalling the system
  if (process.platform === 'darwin') {
    try {
      const out = execFileSync('/usr/sbin/ioreg', ['-rd1', '-c', 'IOPlatformExpertDevice'], { timeout: 3000, encoding: 'utf8' });
      const m = out.match(/"IOPlatformUUID"\s*=\s*"([^"]+)"/);
      if (m) return 'mac:' + m[1];
    } catch { /* fall through */ }
  }
  // Windows: MachineGuid, which belongs to the installed system
  if (process.platform === 'win32') {
    try {
      const out = execFileSync('reg', ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid'], { timeout: 3000, encoding: 'utf8' });
      const m = out.match(/MachineGuid\s+REG_SZ\s+([0-9a-fA-F-]{20,})/);
      if (m) return 'win:' + m[1].trim();
    } catch { /* fall through */ }
  }
  return 'host:' + os.hostname();
}

function cpuModel() {
  try {
    const cpu = fs.readFileSync('/proc/cpuinfo', 'utf8');
    const m = cpu.match(/model name\s*:\s*(.+)/);
    if (m) return m[1].trim();
  } catch { /* ignore */ }
  return os.cpus()[0]?.model || '';
}

function macs() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const i of list || []) if (!i.internal && i.mac && i.mac !== '00:00:00:00:00:00') out.push(i.mac);
  }
  return out.sort();
}

function fingerprints() {
  const parts = [machineId(), cpuModel(), macs().join(',')];
  return parts.map((p, i) => crypto.createHash('sha256').update(`srcf|${i}|${p}`).digest('hex'));
}

function codeFromHash(h) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 16; i++) {
    const byte = parseInt(h.slice(i * 2, i * 2 + 2), 16);
    out += alphabet[byte % alphabet.length];
  }
  return 'SRCF-' + out.match(/.{4}/g).join('-');
}

function deviceCode() { return codeFromHash(fingerprints()[0]); }
function deviceCodes() { return fingerprints().map(codeFromHash); }

// SQLite writes 'YYYY-MM-DD HH:MM:SS' in UTC with no zone; ISO strings carry one.
// Read both the same way so a clock check can never be fooled by the format.
function parseTs(v) {
  if (!v) return NaN;
  const s2 = String(v);
  if (/[zZ]$|[+-]\d\d:?\d\d$/.test(s2)) return Date.parse(s2);
  return Date.parse(s2.replace(' ', 'T') + 'Z');
}

function canonical(payload) {
  const keys = Object.keys(payload).sort();
  return JSON.stringify(payload, keys);
}

function publicKey() {
  // A test run mints its own key pair and points SRCF_PUBKEY at its public key, so the
  // suite runs on a machine that has no vendor private key at all. Production sets nothing.
  const file = process.env.SRCF_PUBKEY || PUB_PATH;
  try { return crypto.createPublicKey(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

// One short name for the key the app trusts. The relay prints the same name from its
// signing secret, so a worker deployed with the wrong key is caught on the first check
// instead of every device failing with "bad signature".
function keyFingerprint() {
  const key = publicKey();
  if (!key) return null;
  try {
    const raw = key.export({ type: 'spki', format: 'der' }).subarray(-32); // Ed25519 raw public key
    const h = crypto.createHash('sha256').update(raw).digest('hex').toUpperCase();
    return h.slice(0, 4) + '-' + h.slice(4, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16);
  } catch { return null; }
}

function verifyLicense(text, acceptedCodes) {
  let doc;
  try { doc = JSON.parse(String(text)); } catch { return { ok: false, error: 'الملف مش ملف ترخيص صالح.' }; }
  const key = publicKey();
  if (!key) return { ok: false, error: 'مفتاح التحقق مش موجود في البرنامج.' };
  const { sig, ...payload } = doc;
  if (!sig || !payload || payload.product !== PRODUCT) return { ok: false, error: 'الترخيص مش بتاع Smart ResCafe.' };
  let ok = false;
  try {
    ok = crypto.verify(null, Buffer.from(canonical(payload)), key, Buffer.from(sig, 'base64'));
  } catch { ok = false; }
  if (!ok) return { ok: false, error: 'توقيع الترخيص مش صحيح — الملف متعدل أو مش من عندنا.' };
  const codes = acceptedCodes || deviceCodes();
  const allowed = [payload.device, ...(payload.devices || [])].filter(Boolean);
  // every licence is bound to the machine it was issued for, lifetime ones included
  if (allowed.length && !allowed.some((c) => codes.includes(c))) {
    return { ok: false, error: 'الترخيص ده لجهاز تاني.', payload, wrongDevice: true };
  }
  if (!payload.lifetime && payload.expires) {
    const exp = new Date(payload.expires + 'T23:59:59');
    if (Date.now() > exp.getTime()) return { ok: false, error: 'الترخيص منتهي.', payload, expired: true };
  }
  return { ok: true, payload };
}

function ensureState(db) {
  let row = db.prepare('SELECT * FROM license_state WHERE id=1').get();
  if (!row) {
    const now = new Date().toISOString();
    db.prepare(`INSERT INTO license_state(id,device_code,installed_at,trial_started_at,license_status,last_seen_at)
      VALUES(1,?,?,?,'trial',?)`).run(deviceCode(), now, now, now);
    row = db.prepare('SELECT * FROM license_state WHERE id=1').get();
  }
  // The database remembers which machine it was installed on. If it opens somewhere else, this
  // copy was moved: whatever licence or trial it carries belongs to the old machine, so it is
  // cleared here and the app asks for activation instead of quietly working on a second PC.
  const here = deviceCode();
  if (row.device_code && here && row.device_code !== here) {
    db.prepare("UPDATE license_state SET device_code=?, moved_from=?, moved_at=?, license_json=NULL, license_status='moved' WHERE id=1")
      .run(here, row.device_code, new Date().toISOString());
    row = db.prepare('SELECT * FROM license_state WHERE id=1').get();
  }
  return row;
}

function trialIntegrity(db) {
  const row = db.prepare('SELECT trial_started_at, device_code FROM license_state WHERE id=1').get();
  if (!row) return { ok: true };
  const stored = getSetting(db, 'trial_sig', null);
  const sig = crypto.createHash('sha256').update(`${row.device_code}|${row.trial_started_at}`).digest('hex');
  if (!stored) { setSetting(db, 'trial_sig', sig); return { ok: true }; }
  return { ok: stored === sig };
}

function daysUntil(dateStr) {
  if (!dateStr) return null;
  const d = new Date(dateStr + 'T23:59:59').getTime();
  return Math.max(0, Math.ceil((d - Date.now()) / 86400000));
}

function state(db) {
  const row = ensureState(db);
  const days = Number(getSetting(db, 'license_trial_days', 7));
  const integrity = trialIntegrity(db);
  const now = Date.now();
  let tamper = row.tamper_flag === 1 || !integrity.ok;

  const last = row.last_seen_at ? parseTs(row.last_seen_at) : now;
  if (now + 60 * 60 * 1000 < last) tamper = true;
  db.prepare('UPDATE license_state SET last_seen_at=?, tamper_flag=? WHERE id=1')
    .run(new Date(now).toISOString(), tamper ? 1 : 0);

  if (row.license_json) {
    const v = verifyLicense(row.license_json);
    if (v.ok) {
      const p = v.payload;
      return {
        mode: 'licensed', customer: p.customer || '', plan: p.plan || '',
        source: p.source === 'relay' ? 'relay' : 'file',
        expiresAt: p.lifetime ? null : p.expires || null, lifetime: !!p.lifetime,
        daysLeft: p.lifetime ? null : daysUntil(p.expires),
        deviceCode: row.device_code, tamper, writeAllowed: true,
      };
    }
    return { mode: 'invalid', error: v.error, deviceCode: row.device_code, tamper, writeAllowed: false, daysLeft: 0 };
  }

  if (row.license_status === 'moved') {
    return {
      mode: 'moved', customer: '', plan: '', expiresAt: null, lifetime: false, daysLeft: 0,
      deviceCode: row.device_code, movedFrom: row.moved_from, movedAt: row.moved_at,
      tamper: false, writeAllowed: false,
      error: 'النسخة دي كانت متسطبة على جهاز تاني. لازم تفعّلها على الجهاز ده الأول — الكتابة مقفولة لحد ما تتفعّل.',
    };
  }

  const started = parseTs(row.trial_started_at);
  const leftMs = days * 86400000 - (now - started);
  const daysLeft = Math.max(0, Math.ceil(leftMs / 86400000));
  const trialOk = leftMs > 0 && !tamper;
  return {
    mode: trialOk ? 'trial' : 'expired',
    customer: '', plan: 'تجريبي', expiresAt: null, lifetime: false,
    daysLeft, deviceCode: row.device_code, tamper, writeAllowed: trialOk, trialDays: days,
  };
}

function activate(db, text) {
  const v = verifyLicense(text);
  if (!v.ok) return v;
  const p = v.payload;
  db.prepare(`UPDATE license_state SET license_json=?, license_status='licensed', customer=?, expires_at=?, lifetime=? WHERE id=1`)
    .run(String(text), p.customer || '', p.lifetime ? null : p.expires || null, p.lifetime ? 1 : 0);
  return { ok: true, payload: p };
}

// Deactivating frees the seat: the relay releases the device, the phones paired to it are cut
// off, and this copy locks until it is activated again. That is what makes a real migration
// possible without a second licence.
function deactivate(db, opts = {}) {
  db.prepare("UPDATE license_state SET license_json=NULL, license_status=?, customer='', expires_at=NULL, lifetime=0 WHERE id=1")
    .run(opts.status || 'released');
}

module.exports = { parseTs, PRODUCT, deviceCode, deviceCodes, verifyLicense, state, activate, deactivate, canonical, publicKey, fingerprints, keyFingerprint, PUB_PATH };
