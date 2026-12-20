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
const DEFAULTS = { online_ordering: false, remote_access: false, notifications: true };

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
  return {
    shop: getSetting(db, 'shop_name', '') || (branch ? branch.name : ''),
    currency: getSetting(db, 'currency', 'ج.م'),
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

function submitOrder(db, body) {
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
  const now = nowLocal();
  const number = nextOrderNumber(db, branch ? branch.id : null);
  const note = String(body.note || '').slice(0, 300) || null;
  const info = db.prepare(`INSERT INTO orders(number,branch_id,type,status,guests,notes,created_at)
    VALUES(?,?,?,'open',1,?,?)`).run(number, branch ? branch.id : null, type, note, now);
  const orderId = info.lastInsertRowid;

  for (const l of priced) {
    const line = r2(l.item.price * l.qty);
    db.prepare(`INSERT INTO order_items(order_id,item_id,name,qty,unit_price,notes,line_subtotal,line_total,status,printer_id,created_at)
      VALUES(?,?,?,?,?,?,?,?,'new',?,?)`)
      .run(orderId, l.item.id, l.item.name, l.qty, r2(l.item.price), l.note || null, line, line, l.item.kitchen_printer_id, now);
  }
  recalc(db, orderId);

  db.prepare('INSERT INTO online_orders(order_id,branch_id,client_ref,phone,note,created_at) VALUES(?,?,?,?,?,?)')
    .run(orderId, branch ? branch.id : null, clientRef || null, String(body.phone || '').slice(0, 30) || null, note, now);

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

module.exports = { featureOn, token, menuFor, submitOrder, notify, listNotifications, markSeen, DEFAULTS };
