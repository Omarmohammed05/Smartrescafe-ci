'use strict';
// Online licence check. The device asks the relay (a Cloudflare Worker) for its licence;
// if the owner approved it, the relay returns a signed licence file and this module verifies
// it with the same vendor public key the offline path uses, then stores it like a hand-issued
// file. No internet, a slow relay, or a pending approval all fall back to whatever the device
// already has — a shop never loses its licence because the network is down.
const fs = require('node:fs');
const path = require('node:path');
const { getSetting, setSetting } = require('./db');
const license = require('./license');
const dash = require('./dashboard');

const TIMEOUT_MS = 4000;
const DAY = 86400e3;

function relayUrl(db) {
  return String(getSetting(db, 'license_relay_url', '') || '').replace(/\/+$/, '');
}

function state(db) {
  return {
    url: relayUrl(db),
    enabled: Boolean(relayUrl(db)),
    status: getSetting(db, 'license_relay_status', 'never'),
    last_check: getSetting(db, 'license_relay_last_check', null),
    last_error: getSetting(db, 'license_relay_error', null),
    device: license.deviceCode(),
  };
}

async function post(url, body, fetchImpl) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const res = await (fetchImpl || fetch)(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: ctl.signal,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || ('HTTP ' + res.status));
    return data;
  } finally { clearTimeout(timer); }
}

// Hand the seat back. The relay releases this device and cuts off its phones, and the copy
// here locks, so the same licence can be activated on the replacement machine.
async function release(db, opts = {}) {
  const url = opts.url || relayUrl(db);
  const body = { product: 'smartrescafe', device: license.deviceCode(), secret: dash.secret(db) };
  if (url) {
    try { await post(url + '/api/licence/release', body, opts.fetchImpl); }
    catch (e) { return { ok: false, error: 'مش قادر أوصل للسيرفر — جرّب تاني لما النت يرجع' }; }
  }
  license.deactivate(db, { status: 'released' });
  return { ok: true, device: license.deviceCode() };
}

// Ask the relay where this device stands. Never throws: the caller gets a status it can act on.
async function check(db, opts = {}) {
  const url = opts.url || relayUrl(db);
  if (!url) return { ok: false, skipped: true, status: 'disabled' };
  const body = { product: 'smartrescafe', device: license.deviceCode(), version: opts.version || '' };
  let data;
  try {
    data = await post(url + '/api/licence/check', body, opts.fetchImpl);
  } catch (e) {
    setSetting(db, 'license_relay_status', 'offline');
    setSetting(db, 'license_relay_error', e.message);
    setSetting(db, 'license_relay_last_check', new Date().toISOString());
    return { ok: false, status: 'offline', error: e.message };
  }
  setSetting(db, 'license_relay_last_check', new Date().toISOString());
  setSetting(db, 'license_relay_error', null);

  // the relay names the key it signs with; if that is not the key this build trusts, stop
  // here rather than letting every device fail with a confusing "bad signature"
  const mine = license.keyFingerprint();
  if (data.key && mine && data.key !== mine) {
    setSetting(db, 'license_relay_status', 'key_mismatch');
    setSetting(db, 'license_relay_error', `السيرفر بيوقّع بمفتاح ${data.key} والبرنامج متظبط على ${mine}`);
    return { ok: false, status: 'key_mismatch', error: 'relay key does not match this build' };
  }

  if (data.status === 'active' && data.licence) {
    const v = license.verifyLicense(data.licence);
    if (!v.ok) {
      setSetting(db, 'license_relay_status', 'bad_signature');
      return { ok: false, status: 'bad_signature', error: v.error };
    }
    license.activate(db, data.licence);
    setSetting(db, 'license_relay_status', 'active');
    // keep the file next to the database so a reinstall or an offline start still has it
    try {
      const dir = opts.dataDir || path.join(process.cwd(), 'data');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'licence.src'), data.licence);
    } catch { /* the licence is already in the database */ }
    return { ok: true, status: 'active', expires: data.expires, lifetime: Boolean(data.lifetime) };
  }

  setSetting(db, 'license_relay_status', data.status || 'pending');
  if (data.status === 'revoked' || data.status === 'expired') {
    // the owner took it back or stopped renewing: drop an online licence, keep an offline one
    const cur = license.state(db);
    if (cur.mode === 'licensed' && cur.source === 'relay') license.deactivate(db);
  }
  return { ok: true, status: data.status || 'pending' };
}

// Ask to be put on the list (the first run on a new machine).
async function request(db, opts = {}) {
  const url = opts.url || relayUrl(db);
  if (!url) return { ok: false, skipped: true, status: 'disabled' };
  try {
    const data = await post(url + '/api/licence/request', {
      product: 'smartrescafe', device: license.deviceCode(),
      shop: getSetting(db, 'restaurant_name', ''), phone: getSetting(db, 'restaurant_phone', ''),
    }, opts.fetchImpl);
    setSetting(db, 'license_relay_status', data.status || 'pending');
    return { ok: true, status: data.status || 'pending' };
  } catch (e) {
    return { ok: false, status: 'offline', error: e.message };
  }
}

// Called on start and then every six hours: a shop that keeps working keeps its licence.
async function refresh(db, opts = {}) {
  const cur = license.state(db);
  const last = getSetting(db, 'license_relay_last_check', null);
  const due = !last || (Date.now() - Date.parse(last)) > 6 * 3600e3;
  if (!due && !opts.force) return { ok: true, status: 'skipped', mode: cur.mode };
  if (cur.mode === 'licensed' && cur.source === 'file') return { ok: true, status: 'file_licence', mode: cur.mode };
  if (cur.mode === 'trial') await request(db, opts);
  const r = await check(db, opts);
  return { ...r, mode: license.state(db).mode };
}

module.exports = { release, relayUrl, state, check, request, refresh, TIMEOUT_MS, DAY };
