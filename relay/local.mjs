// Local harness for the licence relay: the same routes as the Worker, an in-memory table
// instead of D1, and Node's crypto instead of WebCrypto. Used by the test suite and by
// `node relay/local.mjs` when you want to try the device flow before deploying.
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { canonical, buildPayload, decide, renewIfNeeded, cleanRequest, today, dashRoute, orderRoute, assistantRoute } from './core.mjs';

export function createRelay({ privateKey, adminToken = 'admin', now = () => new Date() } = {}) {
  const rows = new Map();
  const key = (product, device) => product + '|' + device;

  // the dashboard relay keeps its own small table space: one Map per kind of row, the same
  // shape the Worker's D1 table holds
  const tables = new Map();
  const bucket = (t) => { if (!tables.has(t)) tables.set(t, new Map()); return tables.get(t); };
  const store = {
    async get(t, k) { return bucket(t).get(k) || null; },
    async put(t, k, v) { bucket(t).set(k, v); },
    async del(t, k) { bucket(t).delete(k); },
    async list(t) { return [...bucket(t).values()]; },
  };
  const hash = async (v) => crypto.createHash('sha256').update(String(v)).digest('hex');

  function keyName() {
    const raw = crypto.createPublicKey(privateKey).export({ type: 'spki', format: 'der' }).subarray(-32);
    const h = crypto.createHash('sha256').update(raw).digest('hex').toUpperCase();
    return h.slice(0, 4) + '-' + h.slice(4, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16);
  }

  function sign(payload) {
    const sig = crypto.sign(null, Buffer.from(canonical(payload)), privateKey);
    return JSON.stringify({ ...payload, sig: sig.toString('base64') });
  }

  async function handle(method, path, body, headers = {}) {
    const nowIso = now().toISOString();
    if (path === '/health') return { status: 200, body: { ok: true, key: keyName() } };

    if (path === '/api/licence/request' && method === 'POST') {
      const c = cleanRequest(body || {});
      if (c.error) return { status: 400, body: { error: c.error } };
      const k = key(c.product, c.device);
      const row = rows.get(k);
      if (!row) {
        rows.set(k, { product: c.product, device: c.device, shop: c.shop || null, phone: c.phone || null, status: 'pending',
          plan: 'pro', days: 365, lifetime: 0, expires: null, first_seen: nowIso, last_seen: nowIso });
      } else {
        row.last_seen = nowIso;
        if (c.shop) row.shop = c.shop;
      }
      return { status: 200, body: { status: decide(rows.get(k)).status } };
    }

    if (path === '/api/licence/check' && method === 'POST') {
      const c = cleanRequest(body || {});
      if (c.error) return { status: 400, body: { error: c.error } };
      const row = rows.get(key(c.product, c.device));
      if (!row) return { status: 200, body: { status: 'pending' } };
      row.last_seen = nowIso;
      const d = decide(row);
      if (d.status !== 'active') return { status: 200, body: { status: d.status } };
      const renewed = renewIfNeeded(row);
      row.expires = renewed.expires;
      const payload = buildPayload(row);
      return { status: 200, body: { status: 'active', licence: sign(payload), expires: payload.expires, lifetime: payload.lifetime, key: keyName() } };
    }

    if (path.startsWith('/api/order/')) {
      const qs = path.includes('?') ? path.slice(path.indexOf('?') + 1) : '';
      const clean = path.split('?')[0];
      const query = Object.fromEntries(new URLSearchParams(qs));
      return orderRoute({
        store, hash, body: body || {}, path: clean, method, query,
        shopOf: async (b) => {
          const device = String((b && b.device) || '').toUpperCase();
          if (!device) return null;
          const shop = await store.get('shop', device);
          if (!shop || shop.secret_hash !== await hash(String((b && b.secret) || ''))) return null;
          return { device };
        },
      });
    }

    if (path.startsWith('/api/assistant/')) {
      const qs = path.includes('?') ? path.slice(path.indexOf('?') + 1) : '';
      const clean = path.split('?')[0];
      const query = Object.fromEntries(new URLSearchParams(qs));
      return assistantRoute({
        store, hash, path: clean, method, body: { ...query, ...(body || {}) },
        shopOf: async (b) => {
          const device = String((b && b.device) || '').toUpperCase();
          if (!device) return null;
          const shop = await store.get('shop', device);
          if (!shop || shop.secret_hash !== await hash(String((b && b.secret) || ''))) return null;
          const row = rows.get(key('smartrescafe', device));
          const licence = (row && row.shop) || shop.shop || device;
          return { device, licence: String(licence).trim().toLowerCase() || device };
        },
        // the harness has no provider key: it answers with a fixed invoice so the screens and the
        // approval path can be tried offline. The deployed worker calls Google for real.
        ask: async (c) => ({ text: JSON.stringify({
          kind: c.image ? 'purchase' : 'answer',
          supplier: c.image ? 'شركة الألبان المتحدة' : '',
          date: now().toISOString().slice(0, 10),
          lines: c.image ? [
            { name: 'لبن', qty: 12, unit: 'كرتونة', price: 25 },
            { name: 'سكر', qty: 6, unit: 'شيكارة', price: 40 },
            { name: 'بن', qty: 4, unit: 'كجم', price: 180 },
          ] : [],
          answer: c.image ? '' : 'دي نسخة تجريبية من غير مفتاح مزوّد — المساعد الحقيقي على السيرفر.',
        }), stub: true }),
      });
    }

    if (path === '/api/licence/release' && method === 'POST') {
      const device = String((body && body.device) || '').toUpperCase();
      if (!device) return { status: 400, body: { error: 'كود الجهاز مطلوب' } };
      const shop = await store.get('shop', device);
      if (shop && shop.secret_hash !== await hash(String((body && body.secret) || ''))) return { status: 401, body: { error: 'مش مسموح' } };
      const row = rows.get(key('smartrescafe', device));
      if (row) row.status = 'released';
      let cut = 0;
      for (const [k, v] of bucket('phone')) {
        if (v.device === device && !v.revoked_at) { bucket('phone').set(k, { ...v, revoked_at: nowIso }); cut += 1; }
      }
      return { status: 200, body: { ok: true, released: device, phones_revoked: cut } };
    }

    if (path.startsWith('/api/dash/')) {
      return dashRoute({ store, hash, now: now(), body: body || {}, path, method });
    }

    if (path === '/d' || path === '/d/') {
      return { status: 200, html: fs.readFileSync(new URL('./dash.html', import.meta.url), 'utf8') };
    }

    if (path === '/admin') return { status: 200, html: '<!doctype html><title>relay</title><h1>relay admin</h1>' };

    if (path.startsWith('/api/admin/')) {
      // the same rule as the worker: five misses and this caller waits fifteen minutes
      const who = String(headers['x-admin-token-ip'] || 'local');
      const lock = await store.get('adminfail', who);
      if (lock && lock.until && new Date(lock.until) > now()) {
        return { status: 429, body: { error: 'المحاولات كتير — استنى شوية وجرب تاني' } };
      }
      const token = headers['x-admin-token'] || '';
      if (token !== adminToken) {
        const v = { fails: ((lock && lock.fails) || 0) + 1 };
        if (v.fails >= 5) { v.until = new Date(now().getTime() + 15 * 60e3).toISOString(); v.fails = 0; }
        await store.put('adminfail', who, v);
        return { status: 401, body: { error: 'مفتاح الإدارة غلط' } };
      }
      await store.del('adminfail', who);
      if (path === '/api/admin/devices') return { status: 200, body: { devices: [...rows.values()], today: today(now()) } };
      if (path === '/api/admin/approve') {
        const row = rows.get(key('smartrescafe', String(body.device || '').toUpperCase()));
        if (!row) return { status: 404, body: { error: 'الجهاز مش موجود' } };
        const lifetime = body.lifetime ? 1 : 0;
        const days = Number(body.days || 365);
        row.status = 'active';
        row.days = days;
        row.lifetime = lifetime;
        row.plan = body.plan || 'pro';
        row.expires = lifetime ? null : new Date(now().getTime() + days * 86400e3).toISOString().slice(0, 10);
        row.approved_at = nowIso;
        if (body.shop) row.shop = body.shop;
        return { status: 200, body: { ok: true } };
      }
      if (path === '/api/admin/issue') {
        const c = cleanRequest({ product: 'smartrescafe', device: body.device });
        if (c.error) return { status: 400, body: { error: c.error } };
        const days = Number(body.days || 365);
        const lifetime = body.lifetime ? 1 : 0;
        const row = { device: c.device, shop: body.shop || '', plan: body.plan || 'pro', days, lifetime,
          expires: lifetime ? null : new Date(now().getTime() + days * 86400e3).toISOString().slice(0, 10) };
        const payload = { ...buildPayload(row, now()), source: 'file' };  // a downloaded file, not a live check-in
        return { status: 200, body: { licence: sign(payload), expires: payload.expires, lifetime: payload.lifetime,
          key: keyName(), filename: 'smartrescafe-' + c.device + '.src' } };
      }
      if (path === '/api/admin/revoke') {
        const device = String(body.device || '').toUpperCase();
        const row = rows.get(key('smartrescafe', device));
        if (row) row.status = 'revoked';
        // a revoked licence must not leave a paired phone able to read that shop
        let cut = 0;
        for (const [k, v] of bucket('phone')) {
          if (v.device === device && !v.revoked_at) { bucket('phone').set(k, { ...v, revoked_at: nowIso }); cut += 1; }
        }
        return { status: 200, body: { ok: true, phones_revoked: cut } };
      }
      if (path === '/api/admin/delete') {
        rows.delete(key('smartrescafe', String(body.device || '').toUpperCase()));
        return { status: 200, body: { ok: true } };
      }
      return { status: 404, body: { error: 'مسار غير معروف' } };
    }
    return { status: 404, body: { error: 'مسار غير معروف' } };
  }

  return { handle, rows };
}

export function startRelay(opts) {
  const relay = createRelay(opts);
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      let body = {};
      try { body = raw ? JSON.parse(raw) : {}; } catch { body = {}; }
      const url = new URL(req.url, 'http://127.0.0.1');
      Promise.resolve(relay.handle(req.method, url.pathname, body, { 'x-admin-token': req.headers['x-admin-token'] || url.searchParams.get('token') || '' }))
        .then((out) => {
          if (out.html) { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(out.html); }
          res.writeHead(out.status, { 'content-type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify(out.body));
        })
        .catch((e) => { res.writeHead(500, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: e.message })); });
    });
  });
  return { relay, server };
}

if (process.argv[1] && process.argv[1].endsWith('local.mjs')) {
  const pem = process.env.SRCF_RELAY_KEY;
  if (!pem) { console.error('SRCF_RELAY_KEY must point at a PEM file with an Ed25519 private key'); process.exit(1); }
  const privateKey = crypto.createPrivateKey(fs.readFileSync(pem, 'utf8'));
  const { server } = startRelay({ privateKey, adminToken: process.env.SRCF_ADMIN_TOKEN || 'admin' });
  server.listen(4199, '127.0.0.1', () => console.log('relay on http://127.0.0.1:4199 (admin token: ' + (process.env.SRCF_ADMIN_TOKEN || 'admin') + ')'));
}
