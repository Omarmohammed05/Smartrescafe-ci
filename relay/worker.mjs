// Smart ResCafe licence relay — a Cloudflare Worker.
//
// A device asks once with its code, the owner approves it from /admin, and from then on the
// device's check-in returns a signed licence file and silently rolls the window forward.
// The offline .src file keeps working as a fallback, so a shop with no internet is never locked out.
//
// Secrets (wrangler secret put):
//   LICENSE_SIGNING_KEY  base64 of the PKCS8 DER for the Ed25519 vendor key
//   ADMIN_TOKEN          the password for /admin
// Binding:
//   DB  D1 database with relay/schema.sql applied
import { canonical, buildPayload, decide, renewIfNeeded, cleanRequest, today, secretToDer, PRODUCT, dashRoute, orderRoute, assistantRoute } from './core.mjs';

const json = (body, code = 200) =>
  new Response(JSON.stringify(body), { status: code, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });

async function readJson(req) {
  try { return await req.json(); } catch { return {}; }
}

// the secret may be base64 DER, a hex seed, or a PEM with literal \n — secretToDer sorts that out
async function signingKey(secret) {
  return crypto.subtle.importKey('pkcs8', secretToDer(secret), { name: 'Ed25519' }, true, ['sign']);
}

// Ed25519 in WebCrypto: the same key the app already carries the public half of, so a
// licence from the relay verifies with the exact code path an offline file uses.
async function signPayload(payload, secret) {
  const key = await signingKey(secret);
  const sig = await crypto.subtle.sign({ name: 'Ed25519' }, key, new TextEncoder().encode(canonical(payload)));
  let bin = '';
  for (const b of new Uint8Array(sig)) bin += String.fromCharCode(b);
  return btoa(bin);
}

// The name of the key this worker signs with. The app computes the same name from the
// public half it carries, so a deployment with the wrong secret is caught on the first check.
async function keyName(secret) {
  const key = await signingKey(secret);
  const jwk = await crypto.subtle.exportKey('jwk', key);
  const bin = atob(String(jwk.x).replace(/-/g, '+').replace(/_/g, '/'));
  const raw = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) raw[i] = bin.charCodeAt(i);
  const h = [...new Uint8Array(await crypto.subtle.digest('SHA-256', raw))].map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
  return h.slice(0, 4) + '-' + h.slice(4, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16);
}

// Constant-time compare, so the admin password cannot be guessed a character at a time by
// timing the answer. Both sides are hashed first, which also makes the comparison length-safe.
async function sameSecret(a, b) {
  const enc = new TextEncoder();
  const [x, y] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(String(a))),
    crypto.subtle.digest('SHA-256', enc.encode(String(b))),
  ]);
  const p = new Uint8Array(x), q = new Uint8Array(y);
  let diff = 0;
  for (let i = 0; i < p.length; i++) diff |= p[i] ^ q[i];
  return diff === 0;
}

// Five wrong passwords and the admin side is shut for fifteen minutes, per address. A stolen
// laptop with a bot on it cannot sit there guessing the password all night.
const ADMIN_MAX_FAILS = 5;
const ADMIN_LOCK_MINUTES = 15;
function adminClient(req) {
  return String(req.headers.get('cf-connecting-ip') || req.headers.get('x-real-ip') || 'unknown').slice(0, 60);
}
async function adminLocked(env, who) {
  const row = await env.DB.prepare('SELECT v FROM dash_kv WHERE k=?').bind('adminfail:' + who).first();
  if (!row) return 0;
  let v = {};
  try { v = JSON.parse(row.v); } catch { v = {}; }
  if (!v.until) return 0;
  const left = Math.ceil((new Date(v.until).getTime() - Date.now()) / 60000);
  return left > 0 ? left : 0;
}
async function adminNoteFail(env, who) {
  const key = 'adminfail:' + who;
  const row = await env.DB.prepare('SELECT v FROM dash_kv WHERE k=?').bind(key).first();
  let v = { fails: 0 };
  try { v = JSON.parse(row.v) || v; } catch { v = { fails: 0 }; }
  v.fails = (Number(v.fails) || 0) + 1;
  v.at = new Date().toISOString();
  if (v.fails >= ADMIN_MAX_FAILS) { v.until = new Date(Date.now() + ADMIN_LOCK_MINUTES * 60e3).toISOString(); v.fails = 0; }
  await env.DB.prepare('INSERT INTO dash_kv(k,v,at) VALUES(?,?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v, at=excluded.at')
    .bind(key, JSON.stringify(v), v.at).run();
}
async function adminClearFails(env, who) {
  await env.DB.prepare('DELETE FROM dash_kv WHERE k=?').bind('adminfail:' + who).run();
}
async function adminOk(req, url, env) {
  if (!env.ADMIN_TOKEN) return false;
  const who = adminClient(req);
  if (await adminLocked(env, who)) return false;
  const token = req.headers.get('x-admin-token') || url.searchParams.get('token') || '';
  if (await sameSecret(token, env.ADMIN_TOKEN)) { await adminClearFails(env, who); return true; }
  await adminNoteFail(env, who);
  return false;
}

async function deviceRow(env, product, device) {
  return env.DB.prepare('SELECT * FROM devices WHERE product=? AND device=?').bind(product, device).first();
}

// ---- phone dashboard: the shop polls for work, the relay never holds shop data
async function hashToken(v) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(v)));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// One tiny key/value table in D1 holds the pairing codes, the paired phones and the requests
// in flight. Everything is namespaced by a prefix, and an answered request is deleted.
function d1Store(db) {
  return {
    async get(t, k) {
      const r = await db.prepare('SELECT v FROM dash_kv WHERE k=?').bind(t + ':' + k).first();
      return r ? JSON.parse(r.v) : null;
    },
    async put(t, k, v) {
      await db.prepare('INSERT INTO dash_kv(k,v,at) VALUES(?,?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v, at=excluded.at')
        .bind(t + ':' + k, JSON.stringify(v), new Date().toISOString()).run();
    },
    async del(t, k) { await db.prepare('DELETE FROM dash_kv WHERE k=?').bind(t + ':' + k).run(); },
    async list(t) {
      const r = await db.prepare('SELECT v FROM dash_kv WHERE k LIKE ?').bind(t + ':%').all();
      return (r.results || []).map((x) => JSON.parse(x.v));
    },
  };
}

// Where the provider key lives: a wrangler secret on the worker (env.GEMINI_KEY) if one is set,
// otherwise the key the owner pasted once into /admin, kept in KV. Either way the app never
// sees it, and the relay is the only thing that talks to Google.
async function providerKey(env) {
  if (env.GEMINI_KEY) return String(env.GEMINI_KEY);
  const row = await env.DB.prepare('SELECT v FROM dash_kv WHERE k=?').bind('config:gemini_key').first();
  if (!row || !row.v) return '';
  try { const v = JSON.parse(row.v); return v && v.key ? String(v.key) : ''; } catch { return ''; }
}

// The provider call lives here and only here: the app sends text and a photo, the relay adds
// the key. The prompt is fixed so a shop cannot use the key as a general chatbot.
async function geminiAsk(env, c) {
  const model = env.GEMINI_MODEL || 'gemini-2.0-flash';
  const parts = [{ text: ASSISTANT_PROMPT + (c.prompt ? '\n\nطلب المستخدم: ' + c.prompt : '') }];
  if (c.image) parts.push({ inline_data: { mime_type: c.mime, data: c.image } });
  const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent?key=' + (await providerKey(env)), {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ contents: [{ parts }], generationConfig: { temperature: 0.1, maxOutputTokens: 1024 } }),
  });
  if (!r.ok) throw new Error('provider ' + r.status);
  const data = await r.json();
  const text = (((data.candidates || [])[0] || {}).content || {}).parts?.map((p) => p.text || '').join('') || '';
  return { text, model };
}

// Workers AI: the model runs on the Cloudflare account the relay already lives on. No key, no
// account to create, nothing to paste: the binding is the credential, and the free daily
// allowance is Cloudflare's 10,000 Neurons.
async function aiAsk(env, c) {
  const model = c.image ? (env.AI_IMAGE_MODEL || '@cf/qwen/qwen3.8-27b') : (env.AI_TEXT_MODEL || '@cf/qwen/qwen3.8-27b');
  const content = [{ type: 'text', text: ASSISTANT_PROMPT + (c.prompt ? '\n\nطلب المستخدم: ' + c.prompt : '') }];
  if (c.image) content.push({ type: 'image_url', image_url: { url: 'data:' + c.mime + ';base64,' + c.image } });
  const out = await env.AI.run(model, { messages: [{ role: 'user', content }], max_tokens: 1024, temperature: 0.1 });
  let text = '';
  if (typeof out === 'string') text = out;
  else if (out && typeof out.response === 'string') text = out.response;
  else if (out && typeof out.result === 'string') text = out.result;
  else if (out && out.choices && out.choices[0] && out.choices[0].message) text = out.choices[0].message.content || '';
  else if (out && typeof out.text === 'string') text = out.text;
  else if (out && out.result && typeof out.result.response === 'string') text = out.result.response;
  // an empty answer is a real failure: say which shape came back so it can be fixed, never a blank card
  if (!text) throw new Error('ai empty: ' + JSON.stringify(Object.keys(out || {})));
  return { text: String(text), model, provider: 'workers-ai', usage: (out && out.usage) || null };
}

// Groq: the same assistant, on a key that belongs to this product alone. The vision model reads
// the invoice photo, the text model answers questions, and the answer is forced to JSON.
async function groqKey(env) {
  if (env.GROQ_KEY) return String(env.GROQ_KEY);
  const row = await env.DB.prepare('SELECT v FROM dash_kv WHERE k=?').bind('config:groq_key').first();
  if (!row || !row.v) return '';
  try { const v = JSON.parse(row.v); return v && v.key ? String(v.key) : ''; } catch { return ''; }
}

async function groqAsk(env, c) {
  const model = c.image ? (env.GROQ_IMAGE_MODEL || 'qwen/qwen3.8-27b') : (env.GROQ_TEXT_MODEL || 'openai/gpt-oss-120b');
  const content = [{ type: 'text', text: ASSISTANT_PROMPT + (c.prompt ? '\n\nطلب المستخدم: ' + c.prompt : '') }];
  if (c.image) content.push({ type: 'image_url', image_url: { url: 'data:' + c.mime + ';base64,' + c.image } });
  const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + (await groqKey(env)) },
    body: JSON.stringify({ model, messages: [{ role: 'user', content }], temperature: 0.1, max_tokens: 1024, response_format: { type: 'json_object' } }),
  });
  if (!r.ok) throw new Error('provider ' + r.status);
  const data = await r.json();
  const text = (((data.choices || [])[0] || {}).message || {}).content || '';
  return { text, model, provider: 'groq' };
}

const ASSISTANT_PROMPT = `أنت مساعد كاشير كافيه. ردّك JSON فقط بالشكل:
{"kind":"purchase"|"items"|"answer","supplier":"","date":"","total":0,"lines":[{"name":"","qty":0,"unit":"","price":0}],"answer":""}
لو الصورة فاتورة مورد، اقرأ البنود والأسعار والإجمالي. لو مش فاتورة، kind=answer واكتب الرد في answer. متخترعش أرقام مش موجودة.`;

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const p = url.pathname;

    if (p === '/' || p === '/health') {
      return json({ ok: true, product: PRODUCT, service: 'smartrescafe-licence-relay', key: await keyName(env.LICENSE_SIGNING_KEY) });
    }

    // ---- device side
    if (p === '/api/licence/request' && req.method === 'POST') {
      const b = await readJson(req);
      const c = cleanRequest(b);
      if (c.error) return json({ error: c.error }, 400);
      const now = new Date().toISOString();
      const row = await deviceRow(env, c.product, c.device);
      if (!row) {
        await env.DB.prepare(`INSERT INTO devices(product,device,shop,phone,status,plan,days,lifetime,first_seen,last_seen)
          VALUES(?,?,?,?,'pending','pro',365,0,?,?)`).bind(c.product, c.device, c.shop || null, c.phone || null, now, now).run();
      } else {
        await env.DB.prepare('UPDATE devices SET last_seen=?, shop=COALESCE(?,shop), phone=COALESCE(?,phone) WHERE id=?')
          .bind(now, c.shop || null, c.phone || null, row.id).run();
      }
      const fresh = await deviceRow(env, c.product, c.device);
      return json({ status: decide(fresh).status });
    }

    if (p === '/api/licence/check' && req.method === 'POST') {
      const b = await readJson(req);
      const c = cleanRequest(b);
      if (c.error) return json({ error: c.error }, 400);
      let row = await deviceRow(env, c.product, c.device);
      if (!row) return json({ status: 'pending' });
      await env.DB.prepare('UPDATE devices SET last_seen=? WHERE id=?').bind(new Date().toISOString(), row.id).run();
      const d = decide(row);
      if (d.status !== 'active') return json({ status: d.status });
      row = renewIfNeeded(row);
      if (row.expires && row.expires !== (await deviceRow(env, c.product, c.device)).expires) {
        await env.DB.prepare('UPDATE devices SET expires=? WHERE id=?').bind(row.expires, row.id).run();
      }
      const payload = buildPayload(row);
      const sig = await signPayload(payload, env.LICENSE_SIGNING_KEY);
      return json({ status: 'active', licence: JSON.stringify({ ...payload, sig }), expires: payload.expires,
        lifetime: payload.lifetime, key: await keyName(env.LICENSE_SIGNING_KEY) });
    }

    // ---- owner dashboard on the phone
    if (p === '/d' || p === '/d/') {
      return new Response(DASH_HTML, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
    }
    if (p.startsWith('/api/dash/')) {
      const out = await dashRoute({ store: d1Store(env.DB), hash: hashToken, body: await readJson(req), path: p, method: req.method,
        knownDevice: async (device) => Boolean(await env.DB.prepare('SELECT 1 AS x FROM devices WHERE product=? AND device=?').bind(PRODUCT, device).first()) });
      return json(out.body, out.status);
    }

    // ---- the device gives its seat back, so the same licence can move to a new machine
    if (p === '/api/licence/release' && req.method === 'POST') {
      const b = await readJson(req);
      const device = String(b.device || '').toUpperCase();
      if (!device) return json({ error: 'كود الجهاز مطلوب' }, 400);
      const store = d1Store(env.DB);
      const shop = await store.get('shop', device);
      // a paired device must prove it is that device; one that never paired has nothing to prove
      if (shop && shop.secret_hash !== await hashToken(String(b.secret || ''))) return json({ error: 'مش مسموح' }, 401);
      await env.DB.prepare("UPDATE devices SET status='released', note=COALESCE(note,'')||' | released '||? WHERE product=? AND device=?")
        .bind(new Date().toISOString().slice(0, 10), PRODUCT, device).run();
      const rows = await env.DB.prepare("SELECT k,v FROM dash_kv WHERE k LIKE 'phone:%'").all();
      let cut = 0;
      for (const r of rows.results || []) {
        let v = {};
        try { v = JSON.parse(r.v) || {}; } catch { v = {}; }
        if (v.device !== device || v.revoked_at) continue;
        v.revoked_at = new Date().toISOString();
        await env.DB.prepare('UPDATE dash_kv SET v=? WHERE k=?').bind(JSON.stringify(v), r.k).run();
        cut += 1;
      }
      return json({ ok: true, released: device, phones_revoked: cut });
    }

    // ---- admin side
    if (p === '/admin' || p === '/admin/') {
      return new Response(ADMIN_HTML, { headers: { 'content-type': 'text/html; charset=utf-8' } });
    }
    if (p.startsWith('/api/admin/')) {
      if (!(await adminOk(req, url, env))) {
        const who = adminClient(req);
        const left = await adminLocked(env, who);
        if (left) return json({ error: 'المحاولات كتير — استنى ' + left + ' دقيقة وجرب تاني' }, 429);
        return json({ error: 'مفتاح الإدارة غلط' }, 401);
      }
      if (p === '/api/admin/devices' && req.method === 'GET') {
        const rows = await env.DB.prepare('SELECT * FROM devices ORDER BY status, last_seen DESC LIMIT 500').all();
        return json({ devices: rows.results || [], today: today() });
      }
      if (p === '/api/admin/approve' && req.method === 'POST') {
        const b = await readJson(req);
        const device = String(b.device || '').toUpperCase();
        const lifetime = b.lifetime ? 1 : 0;
        const days = Number(b.days || 365);
        const now = new Date().toISOString();
        const expires = lifetime ? null : new Date(Date.now() + days * 86400e3).toISOString().slice(0, 10);
        await env.DB.prepare(`UPDATE devices SET status='active', plan=?, days=?, lifetime=?, expires=?, shop=COALESCE(?,shop), note=COALESCE(?,note), approved_at=?
          WHERE product=? AND device=?`).bind(b.plan || 'pro', days, lifetime, expires, b.shop || null, b.note || null, now, PRODUCT, device).run();
        return json({ ok: true, device, lifetime, expires });
      }
      // An offline licence file for one device, signed here. The owner never needs the
      // private key on a laptop, and the file works with the app's normal offline path.
      if (p === '/api/admin/issue' && req.method === 'POST') {
        const b = await readJson(req);
        const c = cleanRequest({ product: PRODUCT, device: b.device });
        if (c.error) return json({ error: c.error }, 400);
        const days = Number(b.days || 365);
        const lifetime = b.lifetime ? 1 : 0;
        const now = new Date();
        const row = {
          device: c.device, shop: String(b.shop || '').slice(0, 120), plan: b.plan || 'pro',
          days, lifetime, expires: lifetime ? null : new Date(now.getTime() + days * 86400e3).toISOString().slice(0, 10),
        };
        const payload = { ...buildPayload(row, now), source: 'file' };  // a downloaded file, not a live check-in
        const sig = await signPayload(payload, env.LICENSE_SIGNING_KEY);
        return json({ licence: JSON.stringify({ ...payload, sig }), expires: payload.expires, lifetime: payload.lifetime,
          key: await keyName(env.LICENSE_SIGNING_KEY), filename: 'smartrescafe-' + c.device + '.src' });
      }
      // the assistant's provider key: the owner pastes it here once, and it never leaves the worker
      if (p === '/api/admin/assistant-key' && req.method === 'GET') {
        const k = await providerKey(env);
        return json({ set: Boolean(k), source: env.GEMINI_KEY ? 'secret' : (k ? 'admin' : 'none'),
          tail: k ? k.slice(-4) : '', model: env.GEMINI_MODEL || 'gemini-2.0-flash' });
      }
      if (p === '/api/admin/assistant-key' && req.method === 'POST') {
        const b = await readJson(req);
        const key = String(b.key || '').trim();
        if (b.clear) {
          await env.DB.prepare('DELETE FROM dash_kv WHERE k=?').bind('config:gemini_key').run();
          return json({ ok: true, set: false });
        }
        if (!/^[A-Za-z0-9_\-]{20,200}$/.test(key)) return json({ error: 'المفتاح شكله غلط' }, 400);
        await env.DB.prepare('INSERT INTO dash_kv(k,v,at) VALUES(?,?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v, at=excluded.at')
          .bind('config:gemini_key', JSON.stringify({ key }), new Date().toISOString()).run();
        return json({ ok: true, set: true, tail: key.slice(-4) });
      }
      if (p === '/api/admin/groq-key' && req.method === 'GET') {
        const k = await groqKey(env);
        return json({ set: Boolean(k), source: env.GROQ_KEY ? 'secret' : (k ? 'admin' : 'none'), tail: k ? k.slice(-4) : '',
          image_model: env.GROQ_IMAGE_MODEL || 'qwen/qwen3.8-27b', text_model: env.GROQ_TEXT_MODEL || 'openai/gpt-oss-120b' });
      }
      if (p === '/api/admin/groq-key' && req.method === 'POST') {
        const b = await readJson(req);
        const key = String(b.key || '').trim();
        if (b.clear) {
          await env.DB.prepare('DELETE FROM dash_kv WHERE k=?').bind('config:groq_key').run();
          return json({ ok: true, set: false });
        }
        if (!/^[A-Za-z0-9_\-]{20,200}$/.test(key)) return json({ error: 'المفتاح شكله غلط' }, 400);
        await env.DB.prepare('INSERT INTO dash_kv(k,v,at) VALUES(?,?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v, at=excluded.at')
          .bind('config:groq_key', JSON.stringify({ key }), new Date().toISOString()).run();
        return json({ ok: true, set: true, tail: key.slice(-4) });
      }
      if (p === '/api/admin/revoke' && req.method === 'POST') {
        const b = await readJson(req);
        const device = String(b.device || '').toUpperCase();
        await env.DB.prepare("UPDATE devices SET status='revoked' WHERE product=? AND device=?").bind(PRODUCT, device).run();
        // a revoked licence must not keep a phone able to read that shop
        const rows = await env.DB.prepare("SELECT k,v FROM dash_kv WHERE k LIKE 'phone:%'").all();
        let cut = 0;
        for (const r of rows.results || []) {
          let v = {};
          try { v = JSON.parse(r.v) || {}; } catch { v = {}; }
          if (v.device !== device || v.revoked_at) continue;
          v.revoked_at = new Date().toISOString();
          await env.DB.prepare('UPDATE dash_kv SET v=? WHERE k=?').bind(JSON.stringify(v), r.k).run();
          cut += 1;
        }
        return json({ ok: true, phones_revoked: cut });
      }
      if (p === '/api/admin/delete' && req.method === 'POST') {
        const b = await readJson(req);
        await env.DB.prepare('DELETE FROM devices WHERE product=? AND device=?').bind(PRODUCT, String(b.device || '').toUpperCase()).run();
        return json({ ok: true });
      }
      }

    // ---- the assistant: the key stays here, the app never sees it
    if (p.startsWith('/api/assistant/')) {
      const store = d1Store(env.DB);
      const out = await assistantRoute({
        store, hash: hashToken, path: p, method: req.method,
        // usage is a GET, so the shop's credentials ride in the query string
        body: { ...Object.fromEntries(url.searchParams), ...(await readJson(req)) },
        shopOf: async (b) => {
          const device = String((b && b.device) || '').toUpperCase();
          if (!device) return null;
          const shop = await store.get('shop', device);
          if (!shop || shop.secret_hash !== await hashToken(String((b && b.secret) || ''))) return null;
          // which licence this device belongs to, taken from the relay's own record, never from
          // what the app claims: the customer on the issued licence, else the paired shop name
          const row = await env.DB.prepare('SELECT shop FROM devices WHERE product=? AND device=?').bind(PRODUCT, device).first();
          const licence = (row && row.shop) || shop.shop || device;
          return { device, licence: String(licence).trim().toLowerCase() || device };
        },
        ask: env.AI ? async (c) => aiAsk(env, c)
          : (await groqKey(env)) ? async (c) => groqAsk(env, c)
          : (await providerKey(env)) ? async (c) => geminiAsk(env, c)
          : null,
      });
      return json(out.body, out.status);
    }

    // ---- customer orders: the menu's own token sends them, the shop's paired credentials collect them
    if (p.startsWith('/api/order/')) {
      const store = d1Store(env.DB);
      const out = await orderRoute({
        store, hash: hashToken, body: await readJson(req), path: p, method: req.method,
        query: Object.fromEntries(url.searchParams),
        shopOf: async (b) => {
          const device = String((b && b.device) || '').toUpperCase();
          if (!device) return null;
          const shop = await store.get('shop', device);
          if (!shop || shop.secret_hash !== await hashToken(String((b && b.secret) || ''))) return null;
          return { device };
        },
        knownDevice: async (device) => Boolean(await env.DB.prepare('SELECT 1 AS x FROM devices WHERE product=? AND device=?').bind(PRODUCT, device).first()),
      });
      return json(out.body, out.status);
    }

    return json({ error: 'مسار غير معروف' }, 404);
    return json({ error: 'مسار غير معروف' }, 404);
  },
};

const ADMIN_HTML = `<!doctype html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>تراخيص Smart ResCafe</title>
<style>
 body{font-family:system-ui,"Segoe UI",Tahoma,sans-serif;background:#2B2358;color:#1F2430;margin:0;padding:18px}
 .card{background:#fff;border-radius:12px;padding:16px;max-width:1150px;margin:0 auto 14px}
 h1{font-size:18px;margin:0 0 12px}
 table{width:100%;border-collapse:collapse;font-size:13px}
 th,td{padding:8px;border-bottom:1px solid #E6E8EF;text-align:right}
 th{background:#F4F5F8;font-size:12px}
 code{background:#F4F5F8;padding:2px 6px;border-radius:5px;font-size:12px}
 button{background:#2E9E5B;color:#fff;border:0;border-radius:7px;padding:6px 10px;font-weight:700;cursor:pointer}
 button.red{background:#D8232B} button.grey{background:#6B7280}
 input{font:inherit;padding:6px 8px;border:1px solid #D9DCE6;border-radius:7px}
 .row{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:12px}
 .pill{padding:2px 8px;border-radius:9px;font-size:11px;font-weight:800}
 .pending{background:#FFF3CD;color:#8A6D00} .active{background:#E4F6EB;color:#1E6B3D} .revoked{background:#FDE7E8;color:#A3121A}
</style></head><body>
<div class="card">
  <h1>تراخيص Smart ResCafe</h1>
  <div class="row">
    <input id="token" placeholder="مفتاح الإدارة" style="width:220px">
    <button onclick="load()">تحديث</button>
    <span id="msg" style="color:#6B7280;font-size:12px"></span>
  </div>
  <div id="list">اكتب مفتاح الإدارة واضغط تحديث.</div>
</div>
<div class="card">
  <h1>مفتاح المساعد (Groq)</h1>
  <div class="row">
    <input id="gqkey" placeholder="الصق مفتاح Groq" style="width:420px;direction:ltr" type="password">
    <button onclick="saveGq()">حفظ المفتاح</button>
    <button class="grey" onclick="checkGq()">الحالة</button>
    <button class="red" onclick="clearGq()">مسح</button>
    <span id="gqmsg" style="color:#6B7280;font-size:12px"></span>
  </div>
  <p style="color:#6B7280;font-size:12px;margin:0">لو المفتاح ده متسجل، المساعد بيستخدمه هو الأول: qwen3.8-27b لصور الفواتير وgpt-oss-120b للأسئلة المكتوبة.</p>
</div>
<div class="card">
  <h1>مفتاح المساعد (جوجل)</h1>
  <div class="row">
    <input id="gkey" placeholder="الصق مفتاح Google AI Studio" style="width:420px;direction:ltr" type="password">
    <button onclick="saveKey()">حفظ المفتاح</button>
    <button class="grey" onclick="checkKey()">الحالة</button>
    <button class="red" onclick="clearKey()">مسح</button>
    <span id="kmsg" style="color:#6B7280;font-size:12px"></span>
  </div>
  <p style="color:#6B7280;font-size:12px;margin:0">المفتاح بيتحفظ على السيرفر بس، والبرنامج عند العميل مش شايفه. الاستهلاك بيتحسب لكل محل في اليوم.</p>
</div>
<script>
const el=(id)=>document.getElementById(id);
const tok=()=>{ const t=el('token').value.trim(); localStorage.setItem('srcf_admin',t); return t; };
el('token').value=localStorage.getItem('srcf_admin')||'';
const api=async(path,body)=>{
  const r=await fetch('/api/admin/'+path,{method:body?'POST':'GET',headers:{'content-type':'application/json','x-admin-token':tok()},body:body?JSON.stringify(body):undefined});
  const d=await r.json().catch(()=>({}));
  if(!r.ok) throw new Error(d.error||'خطأ');
  return d;
};
async function approve(device,lifetime){
  const days=Number(prompt('المدة بالأيام (اتساب على الموافقة)','365')||0);
  if(!days && !lifetime) return;
  await api('approve',{device,days:days||365,lifetime});
  el('msg').textContent='اتوافق على '+device; load();
}
async function revoke(device){ if(!confirm('إلغاء الترخيص للجهاز '+device+'؟')) return; await api('revoke',{device}); load(); }
async function del(device){ if(!confirm('مسح الجهاز '+device+' من القائمة؟')) return; await api('delete',{device}); load(); }
async function issue(device,lifetime){
  const days=Number(prompt('مدة الترخيص بالأيام','365')||0);
  if(!days && !lifetime) return;
  const d=await api('issue',{device,days:days||365,lifetime,shop:(prompt('اسم المحل (اختياري)','')||'')});
  const blob=new Blob([d.licence],{type:'application/json'});
  const a=document.createElement('a');
  a.href=URL.createObjectURL(blob); a.download=d.filename; a.click();
  el('msg').textContent='ملف الترخيص اتنزل: '+d.filename;
}
async function checkGq(){
  try{ const d=await api('groq-key'); el('gqmsg').textContent=d.set?('المفتاح متسجل ('+d.source+') — ينتهي بـ '+d.tail):'مفيش مفتاح متسجل'; }
  catch(e){ el('gqmsg').textContent=e.message; }
}
async function saveGq(){
  const k=el('gqkey').value.trim(); if(!k) return;
  try{ const d=await api('groq-key',{key:k}); el('gqkey').value=''; el('gqmsg').textContent='اتحفظ — ينتهي بـ '+d.tail; }
  catch(e){ el('gqmsg').textContent=e.message; }
}
async function clearGq(){ if(!confirm('مسح مفتاح Groq من السيرفر؟')) return; try{ await api('groq-key',{clear:true}); el('gqmsg').textContent='اتمسح'; }catch(e){ el('gqmsg').textContent=e.message; } }
async function checkKey(){
  try{ const d=await api('assistant-key'); el('kmsg').textContent=d.set?('المفتاح متسجل ('+d.source+') — ينتهي بـ '+d.tail):'مفيش مفتاح متسجل'; }
  catch(e){ el('kmsg').textContent=e.message; }
}
async function saveKey(){
  const k=el('gkey').value.trim(); if(!k) return;
  try{ const d=await api('assistant-key',{key:k}); el('gkey').value=''; el('kmsg').textContent='اتحفظ — ينتهي بـ '+d.tail; }
  catch(e){ el('kmsg').textContent=e.message; }
}
async function clearKey(){ if(!confirm('مسح مفتاح المساعد من السيرفر؟')) return; try{ await api('assistant-key',{clear:true}); el('kmsg').textContent='اتمسح'; }catch(e){ el('kmsg').textContent=e.message; } }
async function load(){
  try{
    const d=await api('devices');
    if(!d.devices.length){ el('list').textContent='مفيش أجهزة لسه.'; return; }
    el('list').innerHTML='<table><tr><th>الجهاز</th><th>المحل</th><th>الحالة</th><th>ينتهي</th><th>مدى الحياة</th><th>آخر ظهور</th><th></th></tr>'+
      d.devices.map(x=>'<tr><td><code>'+x.device+'</code></td><td>'+(x.shop||'—')+'</td>'+
        '<td><span class="pill '+x.status+'">'+x.status+'</span></td><td>'+(x.lifetime?'—':(x.expires||'—'))+'</td>'+
        '<td>'+(x.lifetime?'نعم':'لا')+'</td><td>'+(x.last_seen||'').slice(0,16).replace('T',' ')+'</td>'+
        '<td><button onclick="approve(\\''+x.device+'\\',false)">موافقة</button> '+
        '<button class="grey" onclick="approve(\\''+x.device+'\\',true)">مدى الحياة</button> '+
        '<button class="grey" onclick="issue(\\''+x.device+'\\',false)">ملف ترخيص</button> '+
        '<button class="red" onclick="revoke(\\''+x.device+'\\')">إلغاء</button> '+
        '<button class="grey" onclick="del(\\''+x.device+'\\')">مسح</button></td></tr>').join('')+'</table>';
  }catch(e){ el('msg').textContent=e.message; }
}
</script></body></html>`;
