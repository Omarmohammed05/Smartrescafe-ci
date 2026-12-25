// The developer API for Smart ResCafe.
//
// A third-party site never reaches the shop directly. It calls this worker at a stable
// address; the worker proves the caller holds a key, proves the request was not tampered
// with or replayed, limits how fast it can be called, and answers from the menu snapshot the
// shop already pushes. Orders queue here and the shop's own app pulls them, prices them from
// its own database and answers back; the partner hears about it through a signed webhook.
//
// Phase 1: keys, signatures, replay protection, rate limiting, reads.
// Phase 2: orders, opening hours, idempotency, the shop's pull/ack, webhooks.

import { openAt, nextOpen, describe } from './hours.mjs';

const enc = new TextEncoder();
const CLOCK_SKEW_S = 300;
const NONCE_TTL_S = 600;
const IDEM_TTL_H = 24;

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

function sameHex(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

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

async function encryptSecret(env, secret) {
  const masterHex = String(env.API_MASTER || '');
  if (masterHex.length !== 64) throw new Error('API_MASTER missing');
  const master = Uint8Array.from(masterHex.match(/../g).map((h) => parseInt(h, 16)));
  const key = await crypto.subtle.importKey('raw', master, { name: 'AES-GCM' }, false, ['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(secret));
  const out = new Uint8Array(iv.length + data.byteLength);
  out.set(iv, 0);
  out.set(new Uint8Array(data), iv.length);
  return btoa(String.fromCharCode(...out));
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
    hours: payload.hours || null,
    confirm_timeout_minutes: payload.confirm_timeout_minutes || 0,
    pushed_at: row.pushed_at,
    stale: !(ageHours < 12),
    stale_hours: Math.max(0, Math.round(ageHours)),
  };
}

// The shop's side is proved the same way it already proves itself to the menu worker: the
// push key it holds, checked against the hash stored with its snapshot.
async function shopAuth(request, env) {
  const key = request.headers.get('x-push-key') || '';
  if (key.length < 16) return { fail: err(401, 'missing_push_key', 'x-push-key is required') };
  const body = await request.clone().json().catch(() => ({}));
  // a GET has no body, so the shop's token may also arrive in the query string
  const shopToken = String(body.shop_token || new URL(request.url).searchParams.get('shop_token') || '').slice(0, 60);
  if (!shopToken) return { fail: err(400, 'missing_shop_token', 'shop_token is required') };
  const snap = await snapshot(env, shopToken);
  if (!snap) return { fail: err(404, 'shop_not_ready', 'The shop has not published its menu yet') };
  if (snap.key_hash && snap.key_hash !== (await sha256Hex(key))) {
    return { fail: err(403, 'bad_push_key', 'The push key does not match this shop') };
  }
  return { shopToken, body };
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

  try {
    await env.DB.prepare('INSERT INTO api_nonces(key_id,nonce,ts) VALUES(?,?,?)').bind(keyId, nonce, tsNum).run();
  } catch {
    return { fail: err(401, 'replay', 'This nonce was already used') };
  }
  await env.DB.prepare('DELETE FROM api_nonces WHERE ts < ?').bind(Math.floor(Date.now() / 1000) - NONCE_TTL_S).run();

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
  return { key: row, scopes, secret };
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

const newId = () => 'ord_' + hex(crypto.getRandomValues(new Uint8Array(8)));

function orderView(row) {
  let payload = {};
  try { payload = JSON.parse(row.payload || '{}'); } catch { payload = {}; }
  return {
    id: row.id,
    state: row.state,
    order_number: row.order_number || null,
    total: row.total === null || row.total === undefined ? null : row.total,
    currency: row.currency || null,
    progress: row.progress ? JSON.parse(row.progress) : null,
    reason: row.reason || null,
    created_at: row.created_at,
    updated_at: row.updated_at,
    lines: payload.lines || [],
    customer: payload.customer || null,
    fulfilment: payload.fulfilment || null,
  };
}

// An online order waits for the restaurant to ring the customer and confirm it. If nobody
// answers in the time the shop allows, it is refused with a reason rather than left hanging.
async function expireStale(env, ctx, shopToken, menu) {
  const minutes = Number((menu && menu.confirm_timeout_minutes) || 0);
  if (!minutes) return 0;
  const cutoff = new Date(Date.now() - minutes * 60000).toISOString();
  const stale = await env.DB.prepare("SELECT * FROM api_orders WHERE shop_token=? AND state='pending_confirmation' AND created_at < ?")
    .bind(shopToken, cutoff).all();
  let n = 0;
  for (const row of (stale.results || [])) {
    const now = new Date().toISOString();
    await env.DB.prepare("UPDATE api_orders SET state='rejected', reason=?, updated_at=? WHERE id=?")
      .bind('no_answer', now, row.id).run();
    const key = await env.DB.prepare('SELECT * FROM api_keys WHERE key_id=?').bind(row.key_id).first();
    if (key) {
      const secret = await decryptSecret(env, key.secret_enc).catch(() => null);
      if (secret) {
        const fresh = await env.DB.prepare('SELECT * FROM api_orders WHERE id=?').bind(row.id).first();
        ctx.waitUntil(fireWebhook(env, ctx, fresh, 'order.rejected', secret));
      }
    }
    n += 1;
  }
  return n;
}

async function fireWebhook(env, ctx, orderRow, event, secret) {
  const hook = await env.DB.prepare('SELECT * FROM api_webhooks WHERE key_id=? AND active=1').bind(orderRow.key_id).first();
  if (!hook || !hook.url) return;
  const body = JSON.stringify({ event, order: orderView(orderRow), at: new Date().toISOString() });
  const delays = [0, 2000, 8000];
  for (let attempt = 0; attempt < delays.length; attempt += 1) {
    if (delays[attempt]) await new Promise((r) => setTimeout(r, delays[attempt]));
    const ts = String(Math.floor(Date.now() / 1000));
    const sig = await hmacHex(secret, ts + '.' + body);
    let status = 0;
    try {
      const res = await fetch(hook.url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-srcf-event': event, 'x-srcf-timestamp': ts, 'x-srcf-signature': sig },
        body,
      });
      status = res.status;
    } catch { status = 0; }
    await env.DB.prepare('INSERT INTO api_webhook_deliveries(order_id,event,url,status,attempts,ok,at) VALUES(?,?,?,?,?,?,?)')
      .bind(orderRow.id, event, hook.url, status, attempt + 1, status >= 200 && status < 300 ? 1 : 0, new Date().toISOString()).run();
    if (status >= 200 && status < 300) return;
  }
}

const core = {
  async fetch(request, env, ctx) {
    const started = Date.now();
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';

    if (path === '/' || path === '/v1/health') {
      return json({ ok: true, product: 'smartrescafe', service: 'api', version: 'v1' });
    }
    if (!path.startsWith('/v1/')) return err(404, 'not_found', 'No such endpoint');

    // ---- the shop's own side: it holds the push key, not an API key
    if (path.startsWith('/v1/shop/') && path !== '/v1/shop') {
      const shop = await shopAuth(request, env);
      if (shop.fail) return shop.fail;
      const action = path.slice('/v1/shop/'.length);

      if (action === 'pull') {
        const snapRow = await snapshot(env, shop.shopToken);
        await expireStale(env, ctx, shop.shopToken, snapRow ? menuBody(snapRow) : null);
        const rows = await env.DB.prepare("SELECT * FROM api_orders WHERE shop_token=? AND state='pending_confirmation' ORDER BY created_at LIMIT 20")
          .bind(shop.shopToken).all();
        return json({ orders: (rows.results || []).map(orderView) });
      }

      if (action === 'ack') {
        const id = String(shop.body.id || '');
        const row = await env.DB.prepare('SELECT * FROM api_orders WHERE id=? AND shop_token=?').bind(id, shop.shopToken).first();
        if (!row) return err(404, 'order_not_found', 'No such order for this shop');
        const accepted = shop.body.accepted !== false;
        const state = accepted ? 'confirmed' : 'rejected';
        const now = new Date().toISOString();
        await env.DB.prepare('UPDATE api_orders SET state=?, order_number=?, total=?, currency=?, reason=?, updated_at=? WHERE id=?')
          .bind(state, String(shop.body.order_number || ''), shop.body.total === undefined ? null : Number(shop.body.total),
            String(shop.body.currency || ''), accepted ? null : String(shop.body.reason || 'refused by the shop'), now, id).run();
        const fresh = await env.DB.prepare('SELECT * FROM api_orders WHERE id=?').bind(id).first();
        const key = await env.DB.prepare('SELECT * FROM api_keys WHERE key_id=?').bind(row.key_id).first();
        if (key) {
          const secret = await decryptSecret(env, key.secret_enc).catch(() => null);
          if (secret) ctx.waitUntil(fireWebhook(env, ctx, fresh, accepted ? 'order.confirmed' : 'order.rejected', secret));
        }
        return json({ ok: true, order: orderView(fresh) });
      }

      if (action === 'status') {
        const id = String(shop.body.id || '');
        const row = await env.DB.prepare('SELECT * FROM api_orders WHERE id=? AND shop_token=?').bind(id, shop.shopToken).first();
        if (!row) return err(404, 'order_not_found', 'No such order for this shop');
        const now = new Date().toISOString();
        await env.DB.prepare('UPDATE api_orders SET state=?, progress=?, updated_at=? WHERE id=?')
          .bind(String(shop.body.state || row.state), JSON.stringify(shop.body.progress || {}), now, id).run();
        const fresh = await env.DB.prepare('SELECT * FROM api_orders WHERE id=?').bind(id).first();
        const key = await env.DB.prepare('SELECT * FROM api_keys WHERE key_id=?').bind(row.key_id).first();
        if (key) {
          const secret = await decryptSecret(env, key.secret_enc).catch(() => null);
          if (secret) ctx.waitUntil(fireWebhook(env, ctx, fresh, 'order.status_changed', secret));
        }
        return json({ ok: true, order: orderView(fresh) });
      }


      if (action === 'keys' && request.method === 'GET') {
        const rows = await env.DB.prepare('SELECT key_id,name,scopes,rate_per_min,status,created_at,last_used_at FROM api_keys WHERE shop_token=? ORDER BY created_at DESC')
          .bind(shop.shopToken).all();
        return json({ keys: (rows.results || []).map((k) => ({ ...k, scopes: JSON.parse(k.scopes || '[]') })) });
      }

      if (action === 'keys' && request.method === 'POST') {
        const body = shop.body;
        const name = String(body.name || '').trim().slice(0, 60);
        if (!name) return err(422, 'name_required', 'A key needs a name');
        const allowed = ['read.menu', 'read.orders', 'write.orders'];
        const scopes = (Array.isArray(body.scopes) ? body.scopes : ['read.menu']).filter((x) => allowed.includes(x));
        if (!scopes.length) return err(422, 'scopes_required', 'Pick at least one scope');
        const rate = Math.min(600, Math.max(5, Number(body.rate_per_min) || 60));
        const keyId = 'sk_live_' + hex(crypto.getRandomValues(new Uint8Array(6)));
        const secret = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('');
        await env.DB.prepare('INSERT INTO api_keys(key_id,shop_token,name,secret_enc,scopes,rate_per_min,status,created_at) VALUES(?,?,?,?,?,?,?,?)')
          .bind(keyId, shop.shopToken, name, await encryptSecret(env, secret), JSON.stringify(scopes), rate, 'active', new Date().toISOString()).run();
        // the secret leaves this response once and is never readable again
        return json({ key: { key_id: keyId, name, scopes, rate_per_min: rate, status: 'active' }, secret }, 201);
      }

      if (action === 'keys/revoke' && request.method === 'POST') {
        const keyId = String(shop.body.key_id || '');
        const row = await env.DB.prepare('SELECT * FROM api_keys WHERE key_id=? AND shop_token=?').bind(keyId, shop.shopToken).first();
        if (!row) return err(404, 'key_not_found', 'No such key for this shop');
        await env.DB.prepare("UPDATE api_keys SET status='disabled' WHERE key_id=?").bind(keyId).run();
        return json({ ok: true, key_id: keyId, status: 'disabled' });
      }

      if (action === 'keys/rotate' && request.method === 'POST') {
        const keyId = String(shop.body.key_id || '');
        const row = await env.DB.prepare('SELECT * FROM api_keys WHERE key_id=? AND shop_token=?').bind(keyId, shop.shopToken).first();
        if (!row) return err(404, 'key_not_found', 'No such key for this shop');
        const secret = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('');
        await env.DB.prepare("UPDATE api_keys SET secret_enc=?, status='active' WHERE key_id=?")
          .bind(await encryptSecret(env, secret), keyId).run();
        return json({ ok: true, key_id: keyId, secret });
      }
      return err(404, 'not_found', 'No such endpoint');
    }

    // ---- the partner's side
    const auth = await authenticate(request, env, url);
    if (auth.fail) return auth.fail;
    const { key, scopes, secret } = auth;

    try {
      if (path === '/v1/shop' || path === '/v1/menu') {
        const bad = needs('read.menu', scopes); if (bad) return bad;
        const row = await snapshot(env, key.shop_token);
        if (!row) return err(404, 'shop_not_ready', 'The shop has not published its menu yet');
        const m = menuBody(row);
        const state = m.hours ? openAt(m.hours, Date.now()) : { open: true };
        const next = state.open ? null : nextOpen(m.hours || { week: {} }, Date.now());
        if (path === '/v1/shop') {
          const out = json({
            shop: m.shop, currency: m.currency,
            categories: m.categories.length, items: m.items.length,
            open: state.open,
            closed_reason: state.open ? null : (state.reason || 'closed'),
            next_open_at: next,
            hours: describe(m.hours || {}),
            pushed_at: m.pushed_at, stale: m.stale,
          });
          await log(env, key.key_id, request, url, out.status, started);
          return out;
        }
        const out = json({ ...m, open: state.open, closed_reason: state.open ? null : (state.reason || 'closed'), next_open_at: next });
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
        const state = m.hours ? openAt(m.hours, Date.now()) : { open: true };
        const out = json({ ...item, currency: m.currency, open: state.open, pushed_at: m.pushed_at, stale: m.stale });
        await log(env, key.key_id, request, url, out.status, started);
        return out;
      }

      // ---- create an order
      if (path === '/v1/orders' && request.method === 'POST') {
        const bad = needs('write.orders', scopes); if (bad) return bad;
        const rawBody = await request.text();
        let body;
        try { body = JSON.parse(rawBody); } catch { return err(400, 'bad_json', 'The body is not valid JSON'); }

        // The same order sent twice is answered with the first one, never made twice.
        const idem = String(request.headers.get('idempotency-key') || body.client_ref || '').slice(0, 120);
        if (idem) {
          const seen = await env.DB.prepare('SELECT * FROM api_idempotency WHERE key_id=? AND idem_key=?').bind(key.key_id, idem).first();
          if (seen) {
            const ageH = (Date.now() - Date.parse(seen.created_at)) / 3600000;
            if (ageH < IDEM_TTL_H) return json({ ...JSON.parse(seen.body), duplicate: true }, seen.status);
          }
        }

        const items = Array.isArray(body.items) ? body.items : [];
        if (!items.length) return err(422, 'empty_order', 'At least one item is required');

        const row = await snapshot(env, key.shop_token);
        if (!row) return err(404, 'shop_not_ready', 'The shop has not published its menu yet');
        const m = menuBody(row);

        // Opening hours are judged here, before anything is queued.
        if (m.hours) {
          const state = openAt(m.hours, Date.now());
          if (!state.open) {
            return err(409, 'shop_closed', 'The shop is closed right now', {
              reason: state.reason || 'closed',
              next_open_at: nextOpen(m.hours, Date.now()),
            });
          }
        }

        const lines = [];
        for (const raw of items) {
          const id = String(raw.item_id === undefined ? raw.id : raw.item_id);
          const qty = Number(raw.qty === undefined ? raw.quantity : raw.qty);
          if (!Number.isFinite(qty) || qty <= 0 || qty > 99) {
            return err(422, 'bad_quantity', 'Quantity must be between 1 and 99', { item_id: id });
          }
          const item = m.items.find((i) => String(i.id) === id);
          if (!item) return err(422, 'item_unavailable', 'This item is not on the current menu', { item_id: id });
          lines.push({
            item_id: item.id, name: item.name, qty,
            unit_price: item.price,          // the shop's price at the moment of ordering
            notes: String(raw.notes || '').slice(0, 200),
          });
        }

        const customer = {
          name: String((body.customer && body.customer.name) || '').slice(0, 80),
          phone: String((body.customer && body.customer.phone) || '').slice(0, 30),
        };
        const fulfilment = {
          type: String((body.fulfilment && body.fulfilment.type) || 'pickup'),
          address: String((body.fulfilment && body.fulfilment.address) || '').slice(0, 200),
        };
        if (!customer.name || !customer.phone) return err(422, 'customer_required', 'customer.name and customer.phone are required');
        if (fulfilment.type === 'delivery' && !fulfilment.address) return err(422, 'address_required', 'A delivery order needs an address');

        const id = newId();
        const now = new Date().toISOString();
        const payload = JSON.stringify({ lines, customer, fulfilment, client_ref: body.client_ref || null });
        await env.DB.prepare('INSERT INTO api_orders(id,key_id,shop_token,payload,state,created_at,updated_at) VALUES(?,?,?,?,?,?,?)')
          .bind(id, key.key_id, key.shop_token, payload, 'pending_confirmation', now, now).run();

        const freshRow = await env.DB.prepare('SELECT * FROM api_orders WHERE id=?').bind(id).first();
        ctx.waitUntil(fireWebhook(env, ctx, freshRow, 'order.pending_confirmation', secret));

        const response = {
          id, state: 'pending_confirmation',
          note: 'The restaurant rings the customer to confirm. Nothing goes to the kitchen until it does; watch the webhook for order.confirmed or order.rejected.',
          lines: lines.map((l) => ({ item_id: l.item_id, name: l.name, qty: l.qty })),
          created_at: now,
        };
        if (idem) {
          await env.DB.prepare('INSERT OR REPLACE INTO api_idempotency(key_id,idem_key,method,path,status,body,created_at) VALUES(?,?,?,?,?,?,?)')
            .bind(key.key_id, idem, request.method, path, 202, JSON.stringify(response), now).run();
        }
        await log(env, key.key_id, request, url, 202, started);
        return json(response, 202);
      }

      // ---- read or cancel one order
      const orderMatch = path.match(/^\/v1\/orders\/([^/]+)(\/cancel)?$/);
      if (orderMatch) {
        const id = decodeURIComponent(orderMatch[1]);
        const snapRow = await snapshot(env, key.shop_token);
        await expireStale(env, ctx, key.shop_token, snapRow ? menuBody(snapRow) : null);
        const row = await env.DB.prepare('SELECT * FROM api_orders WHERE id=? AND key_id=?').bind(id, key.key_id).first();
        if (!row) return err(404, 'order_not_found', 'No such order for this key');

        if (orderMatch[2]) {
          const bad = needs('write.orders', scopes); if (bad) return bad;
          if (row.state !== 'pending_confirmation') return err(409, 'cannot_cancel', 'The shop already answered this order', { state: row.state });
          const now = new Date().toISOString();
          await env.DB.prepare("UPDATE api_orders SET state='cancelled', updated_at=? WHERE id=?").bind(now, id).run();
          const fresh = await env.DB.prepare('SELECT * FROM api_orders WHERE id=?').bind(id).first();
          ctx.waitUntil(fireWebhook(env, ctx, fresh, 'order.cancelled', secret));
          return json(orderView(fresh));
        }

        const bad = needs('read.orders', scopes); if (bad) return bad;
        return json(orderView(row));
      }

      return err(404, 'not_found', 'No such endpoint');
    } catch (e) {
      return err(500, 'server_error', String((e && e.message) || e));
    }
  },
};

// Browsers call this API from a partner's page (the docs sandbox does it live), so every
// response carries CORS. Safe to open: requests are signed with the key secret, no cookies.
const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers': 'content-type, x-srcf-key, x-srcf-timestamp, x-srcf-nonce, x-srcf-signature, idempotency-key',
  'access-control-max-age': '600',
};

export default {
  async fetch(request, env, ctx) {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    const res = await core.fetch(request, env, ctx);
    const out = new Response(res.body, res);
    for (const [k, v] of Object.entries(CORS)) out.headers.set(k, v);
    return out;
  },
};
