'use strict';
// The customer's side of the shop: a QR menu on the shop's own network, and the order that
// comes back from it. Nothing here trusts the browser. Every line is priced again from the
// local database, an item that is no longer on the menu is refused by name, and a repeated
// submit returns the order that was already made instead of making a second one.

const crypto = require('node:crypto');
const { getSetting, setSetting, nowLocal, r2, nextOrderNumber } = require('./db');
const { recalc } = require('./orders');

// A shop starts single-device: online ordering and remote access are off until someone turns
// them on from the settings screen. Notifications are local and harmless, so they start on.
const DEFAULTS = { online_ordering: false, remote_access: false, notifications: true, delivery_enabled: true };

function featureOn(db, name) {
  const raw = getSetting(db, name, DEFAULTS[name] ?? false);
  return raw === true || raw === 1 || raw === '1' || raw === 'true';
}

// The address the QR code carries. Long enough that nobody guesses it, and stable so a QR
// printed last month still opens the same menu.
function token(db) {
  let t = getSetting(db, 'online_token', '');
  if (!t || typeof t !== 'string') {
    t = crypto.randomBytes(12).toString('hex');
    setSetting(db, 'online_token', t);
  }
  return t;
}

function branchFor(db) {
  return db.prepare('SELECT * FROM branches ORDER BY id LIMIT 1').get() || null;
}

function menuFor(db) {
  const branch = branchFor(db);
  const cats = db.prepare('SELECT id,name,color,sort FROM categories WHERE active=1 ORDER BY sort,id').all();
  const items = db.prepare(`SELECT id,category_id,name,name_en,price,image,sort FROM items
    WHERE active=1 ORDER BY sort,id`).all();
  // Hours go out with the snapshot so the public menu and the developer API can say
  // "closed" without waking the shop. A shop with no hours set sends null, which means open.
  const hours = require('./hours');
  const schedule = hours.getHours(db);
  return {
    shop: getSetting(db, 'shop_name', '') || (branch ? branch.name : ''),
    currency: getSetting(db, 'currency', 'ج.م'),
    // the customer page shows the same tax the POS will charge, from the one shop setting
    tax_rate: Number(getSetting(db, 'tax_rate', 14)) || 0,
    delivery_enabled: featureOn(db, 'delivery_enabled'),
    hours: schedule ? hours.summarise(schedule) : null,
    categories: cats.map((c) => ({ id: c.id, name: c.name, color: c.color || null })),
    items: items.map((i) => ({
      id: i.id, category_id: i.category_id, name: i.name, name_en: i.name_en || null,
      price: r2(i.price), image: i.image || null,
    })),
  };
}

function notify(db, kind, title, body, refId) {
  if (!featureOn(db, 'notifications')) return null;
  const info = db.prepare('INSERT INTO notifications(kind,title,body,ref_id,created_at) VALUES(?,?,?,?,?)')
    .run(kind, title, body || null, refId || null, nowLocal());
  return info.lastInsertRowid;
}

function submitOrder(db, body, opts = {}) {
  const clientRef = String(body.client_ref || '').slice(0, 80);
  if (clientRef) {
    const seen = db.prepare('SELECT order_id FROM online_orders WHERE client_ref=?').get(clientRef);
    if (seen) {
      const again = db.prepare('SELECT id,number,total FROM orders WHERE id=?').get(seen.order_id);
      if (again) return { status: 200, body: { ok: true, order: again, repeat: true, refused: [] } };
    }
  }

  const lines = Array.isArray(body.lines) ? body.lines : [];
  if (!lines.length) return { status: 400, body: { error: 'مفيش أصناف في الطلب' } };

  const priced = [];
  const refused = [];
  for (const l of lines) {
    const item = db.prepare('SELECT * FROM items WHERE id=? AND active=1').get(Number(l.itemId));
    const qty = Math.min(99, Math.max(0, Number(l.qty) || 0));
    if (!item) { refused.push({ itemId: l.itemId, reason: 'الصنف مش متاح' }); continue; }
    if (!qty) { refused.push({ itemId: l.itemId, reason: 'الكمية غلط' }); continue; }
    priced.push({ item, qty, note: String(l.note || '').slice(0, 200) });
  }
  if (!priced.length) return { status: 400, body: { error: 'الأصناف دي مش متاحة دلوقتي', refused } };

  const branch = branchFor(db);
  const type = ['pickup', 'delivery', 'takeaway'].includes(body.type) ? body.type : 'pickup';
  const custName = String(body.name || '').trim().slice(0, 80);
  const custAddress = String(body.address || '').trim().slice(0, 300);
  if (opts.requireAddress && type === 'delivery' && !custAddress) return { status: 400, body: { error: 'اكتب عنوان التوصيل' } };
  const now = nowLocal();
  const number = nextOrderNumber(db, branch ? branch.id : null);
  const rawNote = String(body.note || '').slice(0, 300);
  const note = [custName ? ('العميل: ' + custName) : '', rawNote].filter(Boolean).join(' — ') || null;
  // An online order waits in 'confirm' until the restaurant rings the customer and accepts it.
  // Nothing reaches the kitchen before that: its items stay 'new', and the kitchen only shows
  // items that were actually sent.
  const heldStatus = opts.hold ? 'held' : 'open';
  // same tax/service settings the cashier reads, so the website total and the POS total agree
  const taxRate = Number(getSetting(db, 'tax_rate', 14)) || 0;
  const serviceRate = getSetting(db, 'service_enabled', true) ? (Number(getSetting(db, 'service_rate', 12)) || 0) : 0;
  const info = db.prepare(`INSERT INTO orders(number,branch_id,type,status,guests,notes,delivery_address,service_rate,tax_rate,created_at)
    VALUES(?,?,?,?,1,?,?,?,?,?)`).run(number, branch ? branch.id : null, type, heldStatus, note,
    type === 'delivery' ? custAddress : null, serviceRate, taxRate, now);
  const orderId = info.lastInsertRowid;

  for (const l of priced) {
    const line = r2(l.item.price * l.qty);
    // an online order goes straight to the kitchen screen like a POS order that was sent;
    // only a held (confirmation-first) order waits with its lines still 'new'
    db.prepare(`INSERT INTO order_items(order_id,item_id,name,qty,unit_price,notes,line_subtotal,line_total,status,printer_id,sent_at,created_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(orderId, l.item.id, l.item.name, l.qty, r2(l.item.price), l.note || null, line, line,
        opts.hold ? 'new' : 'sent', l.item.kitchen_printer_id, opts.hold ? null : now, now);
  }
  recalc(db, orderId);

  db.prepare('INSERT INTO online_orders(order_id,branch_id,client_ref,phone,note,created_at,confirm_state) VALUES(?,?,?,?,?,?,?)')
    .run(orderId, branch ? branch.id : null, clientRef || null, String(body.phone || '').slice(0, 30) || null, note, now, opts.hold ? 'waiting' : null);

  const order = db.prepare('SELECT id,number,total FROM orders WHERE id=?').get(orderId);
  notify(db, 'online_order', 'طلب أونلاين جديد', `طلب ${order.number} — ${r2(order.total)}`, orderId);
  return { status: 200, body: { ok: true, order, refused } };
}

function listNotifications(db, since) {
  const rows = db.prepare('SELECT * FROM notifications WHERE id>? ORDER BY id DESC LIMIT 50').all(Number(since) || 0);
  const unseen = db.prepare('SELECT COUNT(*) c FROM notifications WHERE seen=0').get().c;
  return { notifications: rows, unseen, latest: rows.length ? rows[0].id : Number(since) || 0 };
}

function markSeen(db, ids) {
  if (Array.isArray(ids) && ids.length) {
    const stmt = db.prepare('UPDATE notifications SET seen=1 WHERE id=?');
    for (const id of ids) stmt.run(Number(id));
    return;
  }
  db.prepare('UPDATE notifications SET seen=1 WHERE seen=0').run();
}

// ---------------------------------------------------------------- the shop side of the relay
// While online ordering is on, the shop asks the relay for orders, saves each one through the
// same intake the QR page uses (so a repeated delivery cannot make a second order), tells the
// relay it saved them, and pushes how far each order has actually got in the kitchen.

function relayUrl(db) {
  return String(getSetting(db, 'license_relay_url', '') || '').replace(/\/+$/, '');
}

async function defaultPost(url, body) {
  const r = await fetch(url, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body || {}),
    signal: AbortSignal.timeout(8000),
  });
  return r.json();
}

// ---- the public menu lives on its own worker, so the shop pushes a snapshot on every change
// and drains the orders the worker collected. No tunnel, no fixed address to rediscover.
const DEFAULT_MENU_BASE = 'https://smartrescafe-menu.gym-software.workers.dev';
function menuBase(db) {
  // installs from before the default existed have an empty setting; they still get the
  // deployed menu worker, so turning ordering on is enough to get a public link
  return String(getSetting(db, 'online_public_base', '') || DEFAULT_MENU_BASE).replace(/\/+$/, '');
}
function pushKey(db) {
  let k = getSetting(db, 'menu_push_key', '');
  if (!k || String(k).length < 16) {
    k = crypto.randomBytes(24).toString('hex');
    setSetting(db, 'menu_push_key', k);
  }
  return k;
}
// ---- the address a customer sees. The shop keeps a short public link in settings, because
// the worker's own address is long and ugly on a table card. The worker address stays as the
// fallback, and the stored short link remembers which token it was made for, so a token reset
// can tell the old short link is stale instead of quietly sending people to a dead menu.
const DEFAULT_SHORT_LINK = 'https://is.gd/rescafe';
function storedLink(db) {
  return String(getSetting(db, 'online_public_link', '') || '').trim();
}
// the shop's own word in the short address: is.gd takes a name, not a path, so the shop name
// becomes the last segment (is.gd/smartcafe). It is fixed once chosen so the printed QR keeps working.
function slugFor(db) {
  let s = String(getSetting(db, 'shop_slug', '') || '').trim();
  if (!s) {
    s = String(getSetting(db, 'restaurant_name', '') || '').toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 20) || 'rescafe';
    setSetting(db, 'shop_slug', s);
  }
  return s;
}
function shortLinkStale(db) {
  const s = storedLink(db);
  const at = String(getSetting(db, 'online_public_link_token', '') || '');
  return !!(s && at && at !== token(db));
}
function setPublicLink(db, link) {
  setSetting(db, 'online_public_link', String(link || ''));
  setSetting(db, 'online_public_link_token', link ? token(db) : '');
  return String(link || '');
}
async function shortenUrl(url, name) {
  const u = 'https://is.gd/create.php?format=simple&url=' + encodeURIComponent(url) + (name ? ('&shorturl=' + encodeURIComponent(name)) : '');
  const r = await fetch(u, { signal: AbortSignal.timeout(9000) });
  const t = (await r.text()).trim();
  if (/already exists/i.test(t)) { const e = new Error(t.slice(0, 100)); e.taken = true; throw e; }
  if (!r.ok || !/^https:\/\/is\.gd\/[A-Za-z0-9_-]+$/.test(t)) throw new Error(t.slice(0, 100) || ('HTTP ' + r.status));
  return t;
}
// after a token reset the old short link points at a menu that no longer exists, so make a new one
async function regeneratePublicLink(db) {
  const base = menuBase(db);
  const target = base ? base + '/m/' + token(db) : '';
  if (!target) { setPublicLink(db, ''); return { ok: false, error: 'مفيش عنوان للوركر', link: '' }; }
  const slug = slugFor(db);
  let last = '';
  for (const name of [slug, slug + '2', slug + '3', slug + '4', slug + '5']) {
    try { const short = await shortenUrl(target, name); setPublicLink(db, short); return { ok: true, link: short, name, target }; }
    catch (e) { last = e.message; if (!e.taken) break; }
  }
  try { const short = await shortenUrl(target); setPublicLink(db, short); return { ok: true, link: short, name: '', target }; }
  catch (e) { last = e.message; }
  setPublicLink(db, ''); return { ok: false, error: last, link: target, target };
}
// a shop with no short link yet gets one quietly, and never fails the shop if is.gd is down:
// the worker address stays the working link until a short one exists.
async function ensurePublicLink(db) {
  if (storedLink(db)) return { ok: true, link: storedLink(db), skipped: 'set' };
  try { return await regeneratePublicLink(db); } catch (e) { return { ok: false, error: e.message, link: publicMenuLink(db) }; }
}
function publicMenuLink(db) {
  const short = storedLink(db);
  if (short && !shortLinkStale(db)) return short;
  const base = menuBase(db);
  return base ? base + '/m/' + token(db) : '';
}
async function postWithKey(url, body, headers = {}) {
  const r = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body || {}),
    signal: AbortSignal.timeout(8000),
  });
  const text = await r.text();
  let out = {};
  try { out = JSON.parse(text); } catch { out = { error: text.slice(0, 120) }; }
  if (!r.ok) throw new Error(out.error || ('HTTP ' + r.status));
  return out;
}
async function pushMenu(db) {
  if (!featureOn(db, 'online_ordering')) return { ok: false, skipped: 'off', saved: 0 };
  const base = menuBase(db);
  if (!base) return { ok: false, skipped: 'no address', saved: 0 };
  const payload = menuFor(db);
  try {
    const out = await postWithKey(base + '/api/push/' + token(db), payload, { 'x-push-key': pushKey(db) });
    setSetting(db, 'menu_last_push', nowLocal());
    setSetting(db, 'menu_last_push_error', null);
    return { ok: true, items: out.items || (payload.items || []).length, at: nowLocal() };
  } catch (e) {
    setSetting(db, 'menu_last_push_error', e.message);
    return { ok: false, error: e.message };
  }
}
let pushTimer = null;
function schedulePush(db) {
  if (pushTimer) clearTimeout(pushTimer);
  pushTimer = setTimeout(() => { pushTimer = null; pushMenu(db).catch(() => {}); }, 2000);
  if (pushTimer.unref) pushTimer.unref();
}
function ensureMap(db) {
  db.prepare('CREATE TABLE IF NOT EXISTS menu_orders_map(menu_id INTEGER PRIMARY KEY, order_id INTEGER, pushed_progress TEXT, created_at TEXT)').run();
}
async function drainMenu(db) {
  if (!featureOn(db, 'online_ordering')) return { ok: false, skipped: 'off' };
  const base = menuBase(db);
  if (!base) return { ok: false, skipped: 'no address' };
  let pulled;
  try {
    pulled = await postWithKey(base + '/api/drain', { token: token(db) }, { 'x-push-key': pushKey(db) });
  } catch (e) {
    setSetting(db, 'menu_last_drain_error', e.message);
    return { ok: false, error: e.message, saved: 0 };
  }
  setSetting(db, 'menu_last_drain_error', null);
  setSetting(db, 'menu_last_drain', nowLocal());
  const saved = [];
  for (const o of (pulled && pulled.orders) || []) {
    const p = o.payload || {};
    const lines = (p.items || []).map((l) => ({ itemId: l.id != null ? l.id : l.itemId, qty: l.qty, note: l.note }));
    const r = submitOrder(db, { client_ref: p.client_ref, lines, note: p.note, phone: p.phone, name: p.name, address: p.address, type: p.type === 'delivery' ? 'delivery' : 'pickup' }, { requireAddress: true });
    if (r.status !== 200) continue;
    ensureMap(db);
    db.prepare('INSERT OR REPLACE INTO menu_orders_map(menu_id, order_id, pushed_progress, created_at) VALUES(?,?,?,?)')
      .run(Number(o.id), r.body.order.id, null, nowLocal());
    try { await postWithKey(base + '/api/ack', { id: o.id, order_number: r.body.order.number }, { 'x-push-key': pushKey(db) }); } catch (e) {}
    saved.push({ menuId: o.id, number: r.body.order.number });
  }
  let pushed = 0;
  try {
    ensureMap(db);
    const rows = db.prepare('SELECT menu_id, order_id, pushed_progress FROM menu_orders_map').all();
    for (const row of rows) {
      const progress = progressOf(db, row.order_id);
      if (!progress || progress === row.pushed_progress) continue;
      await postWithKey(base + '/api/progress', { id: row.menu_id, progress, state: 'accepted' }, { 'x-push-key': pushKey(db) }).catch(() => {});
      db.prepare('UPDATE menu_orders_map SET pushed_progress=? WHERE menu_id=?').run(progress, row.menu_id);
      pushed += 1;
    }
  } catch (e) {}
  return { ok: true, saved: saved.length, pushed };
}
function menuState(db) {
  const today = nowLocal().slice(0, 10);
  let count = 0;
  try { count = db.prepare("SELECT COUNT(*) c FROM online_orders WHERE created_at LIKE ?").get(today + '%').c; } catch (e) {}
  return {
    link: publicMenuLink(db),
    base: menuBase(db),
    short_link: storedLink(db),
    short_link_stale: shortLinkStale(db),
    short_link_default: DEFAULT_SHORT_LINK,
    last_push: getSetting(db, 'menu_last_push', null),
    last_push_error: getSetting(db, 'menu_last_push_error', null),
    last_drain: getSetting(db, 'menu_last_drain', null),
    last_drain_error: getSetting(db, 'menu_last_drain_error', null),
    orders_today: count,
  };
}

function credentials(db) {
  const license = require('./license');
  const dashboard = require('./dashboard');
  return { device: license.deviceCode(), secret: dashboard.secret(db) };
}

async function registerBranch(db, post = defaultPost) {
  const url = relayUrl(db);
  if (!url) throw new Error('مفيش رابط سيرفر للترخيص');
  const tok = token(db);
  const name = getSetting(db, 'restaurant_name', '') || '';
  const out = await post(url + '/api/order/branch', { ...credentials(db), token: tok, name });
  if (!out || out.error) throw new Error((out && out.error) || 'تسجيل الفرع مامشيش');
  setSetting(db, 'online_registered_at', nowLocal());
  return { token: tok, at: getSetting(db, 'online_registered_at', '') };
}

function progressOf(db, orderId) {
  const o = db.prepare('SELECT * FROM orders WHERE id=?').get(Number(orderId));
  if (!o) return null;
  // a cancelled order is its own thing: it must never read as fulfilled
  if (o.status === "void") return 'cancelled';

  // what the kitchen has actually done, which is the only thing that decides the stage
  const items = db.prepare("SELECT status FROM order_items WHERE order_id=? AND status<>'void'").all(o.id);
  const allReady = items.length > 0 && items.every((i) => i.status === 'ready' || i.status === 'served');
  const allServed = items.length > 0 && items.every((i) => i.status === 'served');
  const anyStarted = items.some((i) => i.status === 'preparing' || i.status === 'ready' || i.status === 'served');

  if (o.type === 'delivery') {
    // a delivery is only finished once it has been handed over; payment before that is just
    // the customer paying, not the food arriving
    // a delivery is finished only once every line has been handed over (served), not when the
    // customer has paid: paying early must never read as delivered
    if (allServed && o.status === 'paid') return 'done';
    if (o.driver_id && allReady) return 'on_the_way';
    return anyStarted ? (allReady ? 'ready' : 'preparing') : 'received';
  }

  // at the counter, payment closes an order that is actually ready; paid while it is still
  // being made stays where the kitchen is
  if (allReady) return o.status === 'paid' ? 'done' : 'ready';
  return anyStarted ? 'preparing' : 'received';
}

// ---------------------------------------------------------------- the developer API
// A partner's website talks to the API worker; the shop drains what it collected, saves each
// order through the same intake the QR page uses (so the system prices it and a repeat cannot
// make a second order), then answers with its own order number and total.
function apiBase(db) {
  return String(getSetting(db, 'api_base', '') || '').replace(/\/+$/, '');
}
function ensureApiMap(db) {
  db.prepare('CREATE TABLE IF NOT EXISTS api_orders_map(api_id TEXT PRIMARY KEY, order_id INTEGER, pushed_progress TEXT, created_at TEXT)').run();
}
async function drainApi(db) {
  if (!featureOn(db, 'online_ordering')) return { ok: false, skipped: 'off' };
  const base = apiBase(db);
  if (!base) return { ok: false, skipped: 'no address' };
  const shopToken = token(db);
  let pulled;
  try {
    pulled = await postWithKey(base + '/v1/shop/pull', { shop_token: shopToken }, { 'x-push-key': pushKey(db) });
  } catch (e) {
    setSetting(db, 'api_last_pull_error', e.message);
    return { ok: false, error: e.message };
  }
  setSetting(db, 'api_last_pull_error', null);
  setSetting(db, 'api_last_pull', nowLocal());
  ensureApiMap(db);

  const saved = [];
  for (const o of (pulled && pulled.orders) || []) {
    const lines = (o.lines || []).map((l) => ({ itemId: l.item_id, qty: l.qty, note: l.notes }));
    const type = (o.fulfilment && o.fulfilment.type) || 'pickup';
    const address = (o.fulfilment && o.fulfilment.address) || '';
    const r = submitOrder(db, {
      client_ref: 'api:' + o.id,
      lines,
      note: type === 'delivery' ? ('توصيل: ' + address) : '',
      phone: (o.customer && o.customer.phone) || '',
      type: type === 'delivery' ? 'delivery' : 'pickup',
    }, { hold: true });
    if (r.status !== 200) {
      await postWithKey(base + '/v1/shop/ack', { shop_token: shopToken, id: o.id, accepted: false, reason: (r.body && r.body.error) || 'مرفوض' }, { 'x-push-key': pushKey(db) }).catch(() => {});
      continue;
    }
    db.prepare('INSERT OR REPLACE INTO api_orders_map(api_id, order_id, pushed_progress, created_at) VALUES(?,?,?,?)')
      .run(String(o.id), r.body.order.id, null, nowLocal());
    // The partner is not told "confirmed" here: the restaurant still has to ring the customer.
    saved.push({ apiId: o.id, number: r.body.order.number });
  }

  let pushed = 0;
  try {
    const rows = db.prepare('SELECT api_id, order_id, pushed_progress FROM api_orders_map').all();
    for (const row of rows) {
      const progress = progressOf(db, row.order_id);
      if (!progress || progress === row.pushed_progress) continue;
      await postWithKey(base + '/v1/shop/status', { shop_token: shopToken, id: row.api_id, state: 'accepted', progress: JSON.parse(progress) }, { 'x-push-key': pushKey(db) }).catch(() => {});
      db.prepare('UPDATE api_orders_map SET pushed_progress=? WHERE api_id=?').run(progress, row.api_id);
      pushed += 1;
    }
  } catch (e) { /* progress is best effort */ }
  return { ok: true, saved: saved.length, pushed };
}
// ---- the confirmation screen: the restaurant rings the customer before anything is cooked
function confirmMinutes(db) {
  const n = Number(getSetting(db, 'online_confirm_minutes', 10));
  return Number.isFinite(n) && n > 0 ? n : 10;
}
function waiting(db) {
  const rows = db.prepare(`SELECT o.id, o.number, o.total, o.type, o.notes, o.created_at,
      oo.phone, oo.client_ref, oo.branch_id
    FROM orders o JOIN online_orders oo ON oo.order_id=o.id
    WHERE o.status='held' AND oo.confirm_state='waiting' ORDER BY o.created_at`).all();
  const minutes = confirmMinutes(db);
  return rows.map((r) => {
    const items = db.prepare("SELECT name, qty, unit_price, notes FROM order_items WHERE order_id=? AND status<>'void'").all(r.id);
    const ageMin = Math.max(0, (Date.now() - Date.parse(r.created_at)) / 60000);
    return {
      id: r.id, number: r.number, total: r.total, type: r.type,
      phone: r.phone || '', notes: r.notes || '',
      items, created_at: r.created_at,
      waiting_minutes: Math.round(ageMin * 10) / 10,
      minutes_left: Math.max(0, Math.round((minutes - ageMin) * 10) / 10),
      timeout_minutes: minutes,
    };
  });
}
async function decideApiOrder(db, orderId, accept, reason) {
  const row = db.prepare(`SELECT o.*, oo.phone, oo.client_ref FROM orders o JOIN online_orders oo ON oo.order_id=o.id
    WHERE o.id=? AND o.status='held' AND oo.confirm_state='waiting'`).get(Number(orderId));
  if (!row) return { ok: false, error: 'الطلب مش مستني تأكيد' };
  const now = nowLocal();
  const clientRef = String(row.client_ref || '');
  const apiId = clientRef.startsWith('api:') ? clientRef.slice(4) : null;

  if (accept) {
    db.prepare("UPDATE orders SET status='open' WHERE id=?").run(row.id);
    db.prepare("UPDATE online_orders SET confirm_state='confirmed' WHERE order_id=?").run(row.id);
    db.prepare("UPDATE order_items SET status='sent', sent_at=? WHERE order_id=? AND status='new'").run(now, row.id);
    notify(db, 'online_confirmed', 'تم تأكيد طلب أونلاين', `طلب ${row.number} اتأكد واتبعته للمطبخ`, row.id);
  } else {
    db.prepare("UPDATE orders SET status='void', notes=? WHERE id=?").run(`${row.notes || ''} — مرفوض: ${reason || 'بدون سبب'}`.trim(), row.id);
    db.prepare("UPDATE online_orders SET confirm_state='rejected' WHERE order_id=?").run(row.id);
    notify(db, 'online_rejected', 'طلب أونلاين اترفض', `طلب ${row.number} — ${reason || 'بدون سبب'}`, row.id);
  }

  const base = apiBase(db);
  if (apiId && base) {
    try {
      await postWithKey(base + '/v1/shop/ack', {
        shop_token: token(db), id: apiId, accepted: !!accept,
        order_number: accept ? row.number : undefined,
        total: accept ? row.total : undefined,
        currency: getSetting(db, 'currency', 'ج.م'),
        reason: accept ? undefined : (reason || 'رفضه المطعم'),
      }, { 'x-push-key': pushKey(db) });
      setSetting(db, 'api_last_ack_error', null);
    } catch (e) {
      setSetting(db, 'api_last_ack_error', e.message);
    }
  }
  return { ok: true, accepted: !!accept, number: row.number, api: !!apiId };
}
// Nobody answered in the minutes the shop allows: refuse it instead of leaving it hanging.
async function expireConfirmations(db) {
  const minutes = confirmMinutes(db);
  const cutoff = new Date(Date.now() - minutes * 60000).toISOString().slice(0, 19).replace('T', ' ');
  const stale = db.prepare(`SELECT o.id, o.number FROM orders o JOIN online_orders oo ON oo.order_id=o.id
    WHERE o.status='held' AND oo.confirm_state='waiting' AND o.created_at < ?`).all(cutoff);
  const done = [];
  for (const o of stale) {
    const r = await decideApiOrder(db, o.id, false, 'محدش رد على العميل');
    if (r.ok) done.push(o.number);
  }
  return done;
}

// Online orders that never became a sale: refused by the restaurant, or refused automatically
// because nobody answered the customer in time.
function refused(db, limit = 50) {
  const rows = db.prepare(`SELECT o.id, o.number, o.total, o.created_at, o.notes, oo.phone, oo.confirm_state
    FROM orders o JOIN online_orders oo ON oo.order_id=o.id
    WHERE o.status='void'
    ORDER BY o.created_at DESC LIMIT ?`).all(Number(limit) || 50);
  return rows.map((r) => {
    const m = String(r.notes || '').match(/مرفوض:\s*(.+)$/);
    return {
      id: r.id, number: r.number, phone: r.phone || '', total: r.total, at: r.created_at,
      reason: m ? m[1].trim() : (r.confirm_state === 'rejected' ? 'اترفض' : 'ملغي'),
      auto: /محدش رد/.test(String(r.notes || '')),
    };
  });
}
// ---- developer keys: the shop's screen asks the worker, which holds them
async function devKeys(db) {
  const base = apiBase(db);
  if (!base) return { ok: false, error: 'مفيش عنوان للـAPI', keys: [] };
  try {
    const r = await fetch(base + '/v1/shop/keys?shop_token=' + encodeURIComponent(token(db)), {
      headers: { 'x-push-key': pushKey(db) }, signal: AbortSignal.timeout(8000),
    });
    const out = await r.json();
    if (!r.ok) return { ok: false, error: (out && out.error && out.error.message) || ('HTTP ' + r.status), keys: [] };
    return { ok: true, keys: out.keys || [] };
  } catch (e) {
    return { ok: false, error: e.message, keys: [] };
  }
}
async function devKeyAction(db, action, body) {
  const base = apiBase(db);
  if (!base) return { ok: false, error: 'مفيش عنوان للـAPI' };
  try {
    const out = await postWithKey(base + '/v1/shop/keys' + action, { shop_token: token(db), ...body }, { 'x-push-key': pushKey(db) });
    return { ok: true, ...out };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}
function apiState(db) {
  return {
    base: apiBase(db),
    last_pull: getSetting(db, 'api_last_pull', null),
    last_pull_error: getSetting(db, 'api_last_pull_error', null),
    orders_today: (() => { try { return db.prepare("SELECT COUNT(*) c FROM online_orders WHERE created_at LIKE ? AND client_ref LIKE 'api:%'").get(nowLocal().slice(0, 10) + '%').c; } catch (e) { return 0; } })(),
  };
}

async function collectOnce(db, opts = {}) {
  const post = opts.post || defaultPost;
  if (!featureOn(db, 'online_ordering')) return { ok: false, skipped: 'off' };
  let menuOut = null;
  try { menuOut = await drainMenu(db); } catch (e) { setSetting(db, 'menu_last_drain_error', e.message); }
  let apiOut = null;
  try { apiOut = await drainApi(db); } catch (e) { setSetting(db, 'api_last_pull_error', e.message); }
  try { await expireConfirmations(db); } catch (e) { /* the screen also refuses them on demand */ }
  const url = relayUrl(db);
  if (!url) return { ok: true, saved: menuOut ? menuOut.saved : 0, menu: menuOut };
  const creds = credentials(db);

  let pulled;
  try { pulled = await post(url + '/api/order/pull', creds); }
  catch (e) { setSetting(db, 'online_last_error', e.message); return { ok: false, error: e.message }; }
  if (pulled && pulled.error) { setSetting(db, 'online_last_error', pulled.error); return { ok: false, error: pulled.error }; }
  setSetting(db, 'online_last_error', null);
  setSetting(db, 'online_last_pull', nowLocal());

  const saved = [];
  for (const o of (pulled && pulled.orders) || []) {
    const p = o.payload || {};
    const r = submitOrder(db, { client_ref: p.client_ref, lines: p.lines, note: p.note, phone: p.phone, type: p.type });
    if (r.status !== 200) continue;
    db.prepare('UPDATE online_orders SET relay_id=? WHERE order_id=?').run(String(o.id), r.body.order.id);
    saved.push({ relayId: o.id, number: r.body.order.number, orderId: r.body.order.id });
  }
  if (saved.length) {
    const numbers = {};
    for (const s of saved) numbers[s.relayId] = s.number;
    try { await post(url + '/api/order/ack', { ...creds, ids: saved.map((s) => s.relayId), numbers }); }
    catch (e) { setSetting(db, 'online_last_error', e.message); }
  }

  const rows = db.prepare('SELECT relay_id, order_id, pushed_progress FROM online_orders WHERE relay_id IS NOT NULL').all();
  const updates = [];
  for (const row of rows) {
    const progress = progressOf(db, row.order_id);
    if (!progress || progress === row.pushed_progress) continue;
    updates.push({ id: row.relay_id, progress });
    db.prepare('UPDATE online_orders SET pushed_progress=? WHERE relay_id=?').run(progress, row.relay_id);
  }
  if (updates.length) {
    try { await post(url + '/api/order/state', { ...creds, items: updates }); }
    catch (e) { setSetting(db, 'online_last_error', e.message); }
  }
  return { ok: true, saved: saved.length + (menuOut ? menuOut.saved : 0), pushed: updates.length, menu: menuOut };
}

let collector = null;
// The relay only knows a shop once something registers it. Registering the branch token is the
// cheapest path, so it happens at start-up: without it the assistant answers «مش مسموح» on a
// perfectly good licence, which reads to a shop as a broken assistant.
async function ensureShopRegistered(db) {
  const url = relayUrl(db);
  if (!url) return { ok: false, skipped: 'no relay' };
  if (getSetting(db, 'shop_registered_at', null)) return { ok: true, skipped: 'registered' };
  try {
    const r = await registerBranch(db);
    setSetting(db, 'shop_registered_at', nowLocal());
    return { ok: true, token: r && r.token };
  } catch (e) {
    setSetting(db, 'shop_register_error', e.message);
    return { ok: false, error: e.message };
  }
}

function start(db, opts = {}) {
  if (collector) return collector;
  if (featureOn(db, 'online_ordering')) {
    ensurePublicLink(db).catch(() => {});
    pushMenu(db).catch(() => {});
  }
  ensureShopRegistered(db).catch(() => {});
  collector = setInterval(() => { collectOnce(db, opts).catch(() => {}); }, opts.everyMs || 5000);
  if (collector.unref) collector.unref();
  return collector;
}
function stop() { if (collector) { clearInterval(collector); collector = null; } }

module.exports = {
  featureOn, token, menuFor, submitOrder, notify, listNotifications, markSeen, DEFAULTS,
  registerBranch, ensureShopRegistered, progressOf, collectOnce, start, stop, relayUrl,
  menuBase, DEFAULT_MENU_BASE, publicMenuLink, storedLink, setPublicLink, regeneratePublicLink, ensurePublicLink, slugFor, shortLinkStale, DEFAULT_SHORT_LINK, pushKey, pushMenu, schedulePush, drainMenu, menuState,
  apiBase, drainApi, apiState, waiting, decideApiOrder, expireConfirmations, confirmMinutes, refused, devKeys, devKeyAction,
};
