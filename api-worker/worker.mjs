// The developer API for Smart ResCafe.
//
// A third-party site never reaches the shop directly. It calls this worker at a stable
// address; the worker proves the caller holds a key, proves the request was not tampered
// with or replayed, limits how fast it can be called, and answers reads from the menu
// snapshot the shop already pushes. The shop's own database stays where it is.
//
// Phase 1: keys, signatures, replay protection, rate limiting, and the read endpoints
// (shop, menu, one item). Orders and webhooks come in phase 2.

const enc = new TextEncoder();
const CLOCK_SKEW_S = 300;   // a request older than five minutes is refused
const NONCE_TTL_S = 600;    // a nonce is remembered long enough to catch a replay

const json = (body, status = 200, extra = {}) => new Response(JSON.stringify(body, null, 2) + '\n', {
  status,
  headers: {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    ...extra,
  },
});

const err = (status, code, message, extra = {}, headers = {}) =>
  json({ error: { code, message, ...extra } }, status, headers);

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

async function sha256Hex(text) {
  return hex(await crypto.subtle.digest('SHA-256', enc.encode(text)));
}

async function hmacHex(secret, message) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, enc.encode(message)));
}

// Constant-time compare, so a wrong signature cannot be guessed byte by byte.
function sameHex(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// The client secret is never stored in the clear: it is encrypted with a worker secret, so a
// copy of the database on its own reveals nothing.
async function decryptSecret(env, blob) {
  const raw = Uint8Array.from(atob(blob), (c) => c.charCodeAt(0));
  const iv = raw.slice(0, 12);
  const data = raw.slice(12);
  const masterHex = String(env.API_MASTER || '');
  if (masterHex.length !== 64) throw new Error('API_MASTER missing');
  const master = Uint8Array.from(masterHex.match(/../g).map((h) => parseInt(h, 16)));
  const key = await crypto.subtle.importKey('raw', master, { name: 'AES-GCM' }, false, ['decrypt']);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, data);
  return new TextDecoder().decode(plain);
}

async function snapshot(env, shopToken) {
  return env.DB.prepare('SELECT * FROM menu_snapshots WHERE token=?').bind(shopToken).first();
}

function menuBody(row) {
  let payload = {};
  try { payload = JSON.parse(row.payload || '{}'); } catch { payload = {}; }
  const ageHours = (Date.now() - Date.parse(row.pushed_at || 0)) / 3600000;
  return {
    shop: row.shop || payload.shop || '',
    currency: payload.currency || 'ج.م',
    categories: payload.categories || [],
    items: payload.items || [],
    pushed_at: row.pushed_at,
    stale: !(ageHours < 12),
    stale_hours: Math.max(0, Math.round(ageHours)),
  };
}

async function authenticate(request, env, url) {
  const keyId = request.headers.get('x-srcf-key') || '';
  const ts = request.headers.get('x-srcf-timestamp') || '';
  const nonce = request.headers.get('x-srcf-nonce') || '';
  const sig = request.headers.get('x-srcf-signature') || '';
  if (!keyId || !ts || !nonce || !sig) {
    return { fail: err(401, 'missing_credentials', 'X-SRCF-Key, X-SRCF-Timestamp, X-SRCF-Nonce and X-SRCF-Signature are required') };
  }

  const row = await env.DB.prepare('SELECT * FROM api_keys WHERE key_id=?').bind(keyId).first();
  if (!row || row.status !== 'active') return { fail: err(401, 'invalid_key', 'Unknown or disabled key') };

  const tsNum = Number(ts);
  if (!Number.isFinite(tsNum) || Math.abs(Math.floor(Date.now() / 1000) - tsNum) > CLOCK_SKEW_S) {
    return { fail: err(401, 'clock_skew', 'Timestamp is more than five minutes away from the server clock') };
  }

  let secret;
  try { secret = await decryptSecret(env, row.secret_enc); } catch { return { fail: err(500, 'key_unreadable', 'The key cannot be read') }; }

  const bodyText = ['POST', 'PUT', 'PATCH'].includes(request.method) ? await request.clone().text() : '';
  const base = [request.method, url.pathname, ts, nonce, await sha256Hex(bodyText)].join('\n');
  const expected = await hmacHex(secret, base);
  if (!sameHex(expected, sig.toLowerCase())) {
    return { fail: err(401, 'bad_signature', 'Signature does not match this request') };
  }

  // A nonce may be used once; older ones are pruned on the way through.
  try {
    await env.DB.prepare('INSERT INTO api_nonces(key_id,nonce,ts) VALUES(?,?,?)').bind(keyId, nonce, tsNum).run();
  } catch {
    return { fail: err(401, 'replay', 'This nonce was already used') };
  }
  await env.DB.prepare('DELETE FROM api_nonces WHERE ts < ?').bind(Math.floor(Date.now() / 1000) - NONCE_TTL_S).run();

  // Rate limit: one counter per key per minute.
  const minute = Math.floor(Date.now() / 60000);
  const rl = await env.DB.prepare(
    'INSERT INTO api_rate(key_id,minute,count) VALUES(?,?,1) ON CONFLICT(key_id,minute) DO UPDATE SET count=count+1 RETURNING count'
  ).bind(keyId, minute).first();
  const count = (rl && rl.count) || 1;
  if (count > row.rate_per_min) {
    const retry = 60 - (Math.floor(Date.now() / 1000) % 60);
    return { fail: err(429, 'rate_limited', 'Too many requests for this key', { limit: row.rate_per_min, retry_after_s: retry }, { 'retry-after': String(retry) }) };
  }

  const scopes = (() => { try { return JSON.parse(row.scopes || '[]'); } catch { return []; } })();
  return { key: row, scopes };
}

function needs(scope, scopes) {
  return scopes.includes(scope) ? null : err(403, 'insufficient_scope', 'This key does not carry the ' + scope + ' scope', { required: scope });
}

async function log(env, keyId, request, url, status, started) {
  try {
    await env.DB.prepare('INSERT INTO api_requests(key_id,at,method,path,status,ms) VALUES(?,?,?,?,?,?)')
      .bind(keyId, new Date().toISOString(), request.method, url.pathname, status, Date.now() - started).run();
    await env.DB.prepare('UPDATE api_keys SET last_used_at=? WHERE key_id=?').bind(new Date().toISOString(), keyId).run();
  } catch { /* logging must never break a request */ }
}

export default {
  async fetch(request, env) {
    const started = Date.now();
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';

    if (path === '/' || path === '/v1/health') {
      return json({ ok: true, product: 'smartrescafe', service: 'api', version: 'v1' });
    }
    if (!path.startsWith('/v1/')) return err(404, 'not_found', 'No such endpoint');

    const auth = await authenticate(request, env, url);
    if (auth.fail) return auth.fail;
    const { key, scopes } = auth;

    try {
      if (path === '/v1/shop') {
        const bad = needs('read.menu', scopes); if (bad) return bad;
        const row = await snapshot(env, key.shop_token);
        if (!row) return err(404, 'shop_not_ready', 'The shop has not published its menu yet');
        const m = menuBody(row);
        const out = json({ shop: m.shop, currency: m.currency, categories: m.categories.length, items: m.items.length, pushed_at: m.pushed_at, stale: m.stale });
        await log(env, key.key_id, request, url, out.status, started);
        return out;
      }

      if (path === '/v1/menu') {
        const bad = needs('read.menu', scopes); if (bad) return bad;
        const row = await snapshot(env, key.shop_token);
        if (!row) return err(404, 'shop_not_ready', 'The shop has not published its menu yet');
        const out = json(menuBody(row));
        await log(env, key.key_id, request, url, out.status, started);
        return out;
      }

      const itemMatch = path.match(/^\/v1\/items\/([^/]+)$/);
      if (itemMatch) {
        const bad = needs('read.menu', scopes); if (bad) return bad;
        const row = await snapshot(env, key.shop_token);
        if (!row) return err(404, 'shop_not_ready', 'The shop has not published its menu yet');
        const m = menuBody(row);
        const id = decodeURIComponent(itemMatch[1]);
        const item = m.items.find((i) => String(i.id) === id);
        if (!item) return err(404, 'item_not_found', 'No item with this id on the current menu');
        const out = json({ ...item, currency: m.currency, pushed_at: m.pushed_at, stale: m.stale });
        await log(env, key.key_id, request, url, out.status, started);
        return out;
      }

      return err(404, 'not_found', 'No such endpoint');
    } catch (e) {
      return err(500, 'server_error', String((e && e.message) || e));
    }
  },
};
