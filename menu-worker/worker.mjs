// The public menu. A worker of its own so the shop's customer page has one stable address:
// menu.gym-software.workers.dev/m/<token>. It serves the page, the menu snapshot the shop
// pushes, the order the customer sends, and the stage that order is at.
//
// Nothing of the shop's database lives here. The snapshot is what the shop chose to publish,
// and orders wait here until the shop's own collector drains them a couple of seconds later.

import { PAGE } from './page.js';

const json = (body, status = 200, extra = {}) => new Response(JSON.stringify(body), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extra },
});
const now = () => new Date().toISOString();
const STALE_HOURS = 12;

async function sha256(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function snapshot(env, token) {
  return env.DB.prepare('SELECT * FROM menu_snapshots WHERE token=?').bind(token).first();
}

async function menuPayload(env, token) {
  const row = await snapshot(env, token);
  if (!row) return null;
  let payload = {};
  try { payload = JSON.parse(row.payload || '{}'); } catch { payload = {}; }
  const ageHours = (Date.now() - Date.parse(row.pushed_at || 0)) / 3600000;
  return {
    ...payload,
    shop: row.shop || payload.shop || '',
    pushed_at: row.pushed_at,
    stale: !(ageHours < STALE_HOURS),
    stale_hours: Math.max(0, Math.round(ageHours)),
  };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const p = url.pathname;

    // ---- the page itself
    if (p.startsWith('/m/')) {
      const token = p.slice(3).split('/')[0];
      if (!token) return new Response('المنيو مش موجود', { status: 404 });
      return new Response(PAGE, {
        headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' },
      });
    }

    // ---- the shop publishes its menu
    if (p.startsWith('/api/push/') && request.method === 'POST') {
      const token = p.slice('/api/push/'.length).split('/')[0];
      if (!token) return json({ error: 'token مطلوب' }, 400);
      const key = request.headers.get('x-push-key') || '';
      if (key.length < 16) return json({ error: 'مفتاح النشر مطلوب' }, 401);
      const body = await request.json().catch(() => null);
      if (!body || !Array.isArray(body.items)) return json({ error: 'المنيو مش مفهوم' }, 400);
      const hash = await sha256(key);
      const row = await snapshot(env, token);
      if (row && row.key_hash && row.key_hash !== hash) return json({ error: 'مفتاح النشر غلط' }, 403);
      const shop = String(body.shop || (row && row.shop) || '').slice(0, 80);
      const payload = JSON.stringify({
        shop, currency: body.currency || 'ج.م',
        tax_rate: Number(body.tax_rate) || 0,
        delivery_enabled: body.delivery_enabled !== false,
        hours: body.hours || null,
        categories: body.categories || [], items: body.items || [],
      });
      if (row) {
        await env.DB.prepare('UPDATE menu_snapshots SET payload=?, shop=?, pushed_at=?, key_hash=COALESCE(key_hash,?) WHERE token=?')
          .bind(payload, shop, now(), hash, token).run();
      } else {
        await env.DB.prepare('INSERT INTO menu_snapshots(token,payload,shop,pushed_at,key_hash) VALUES(?,?,?,?,?)')
          .bind(token, payload, shop, now(), hash).run();
      }
      return json({ ok: true, items: (body.items || []).length, at: now() });
    }

    // ---- the customer's menu, order and stage
    if (p.startsWith('/api/menu/')) {
      const rest = p.slice('/api/menu/'.length);
      const token = rest.split('/')[0];
      if (!token) return json({ error: 'مش موجود' }, 404);
      if (rest.endsWith('/order') && request.method === 'POST') {
        const menu = await menuPayload(env, token);
        if (!menu) return json({ error: 'المنيو مش متاح' }, 404);
        const body = await request.json().catch(() => null);
        if (!body || !Array.isArray(body.items) || !body.items.length) return json({ error: 'السلة فاضية' }, 400);
        if (!String(body.name || '').trim()) return json({ error: 'اكتب اسمك' }, 400);
        if (!/^[0-9+ ]{8,}$/.test(String(body.phone || '').trim())) return json({ error: 'اكتب رقم موبايل صحيح' }, 400);
        if (body.type === 'delivery' && !String(body.address || '').trim()) return json({ error: 'اكتب عنوان التوصيل' }, 400);
        const clientRef = String(body.client_ref || ('c' + Date.now().toString(36))).slice(0, 60);
        const seen = await env.DB.prepare('SELECT id, state FROM menu_orders WHERE token=? AND client_ref=?').bind(token, clientRef).first();
        if (seen) return json({ state: seen.state, client_ref: clientRef, duplicate: true });
        await env.DB.prepare('INSERT INTO menu_orders(token,client_ref,payload,state,created_at) VALUES(?,?,?,?,?)')
          .bind(token, clientRef, JSON.stringify(body), 'pending', now()).run();
        return json({ state: 'pending', client_ref: clientRef });
      }
      if (rest.endsWith('/status') && request.method === 'GET') {
        const ref = String(url.searchParams.get('client_ref') || '').slice(0, 60);
        if (!ref) return json({ state: 'unknown' }, 404);
        const row = await env.DB.prepare('SELECT state, shop_order_number, progress FROM menu_orders WHERE token=? AND client_ref=?').bind(token, ref).first();
        if (!row) return json({ state: 'unknown' }, 404);
        return json({
          state: row.state, order_number: row.shop_order_number || null,
          progress: row.progress ? JSON.parse(row.progress) : null,
        });
      }
      if (request.method === 'GET') {
        const menu = await menuPayload(env, token);
        if (!menu) return json({ error: 'المنيو مش متاح' }, 404);
        return json(menu);
      }
      return json({ error: 'مش موجود' }, 404);
    }

    // ---- the shop drains the orders waiting for it
    if (p === '/api/drain' && request.method === 'POST') {
      const key = request.headers.get('x-push-key') || '';
      const body = await request.json().catch(() => ({}));
      const token = String(body.token || '').slice(0, 60);
      if (!token || key.length < 16) return json({ error: 'مطلوب' }, 401);
      const snap = await snapshot(env, token);
      if (!snap || (snap.key_hash && snap.key_hash !== (await sha256(key)))) return json({ error: 'مفتاح النشر غلط' }, 403);
      const rows = await env.DB.prepare("SELECT id, client_ref, payload, created_at FROM menu_orders WHERE token=? AND state='pending' ORDER BY id LIMIT 20")
        .bind(token).all();
      return json({ orders: (rows.results || []).map((r) => ({ id: r.id, client_ref: r.client_ref, payload: JSON.parse(r.payload || '{}'), at: r.created_at })) });
    }
    if (p === '/api/ack' && request.method === 'POST') {
      const key = request.headers.get('x-push-key') || '';
      const body = await request.json().catch(() => ({}));
      if (!body.id || key.length < 16) return json({ error: 'مطلوب' }, 401);
      await env.DB.prepare("UPDATE menu_orders SET state='accepted', shop_order_number=?, drained_at=? WHERE id=?")
        .bind(String(body.order_number || ''), now(), Number(body.id)).run();
      return json({ ok: true });
    }
    if (p === '/api/progress' && request.method === 'POST') {
      const body = await request.json().catch(() => ({}));
      if (!body.id) return json({ error: 'مطلوب' }, 400);
      await env.DB.prepare('UPDATE menu_orders SET progress=?, state=? WHERE id=?')
        .bind(JSON.stringify(body.progress || {}), String(body.state || 'accepted'), Number(body.id)).run();
      return json({ ok: true });
    }

    if (p === '/' || p === '/health') return json({ ok: true, product: 'smartrescafe', service: 'menu' });
    return json({ error: 'مش موجود' }, 404);
  },
};
