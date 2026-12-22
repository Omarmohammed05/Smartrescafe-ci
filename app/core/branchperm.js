// What a device that is not the main one may ask the main device to do.
// The main device is the only judge: every frame from a second device passes through here before
// it reaches the API, so a waiter's iPad cannot widen its own reach by sending a different body.
const PRICE_KEYS = ['price', 'unitprice', 'unit_price', 'linetotal', 'line_total', 'subtotal', 'total', 'discount', 'cost'];
const VOID_KEYS = ['void', 'voided', 'cancelled', 'canceled', 'cancel'];

// routes a waiter needs to take an order on a tablet
const WAITER_ALLOW = [
  [/^\/menu$/, 'GET'], [/^\/categories$/, 'GET'], [/^\/items$/, 'GET'],
  [/^\/tables$/, 'GET'], [/^\/areas$/, 'GET'], [/^\/zones$/, 'GET'],
  [/^\/orders$/, 'POST'], [/^\/orders\/\d+$/, 'GET'], [/^\/orders\/\d+$/, 'PATCH'],
  [/^\/orders\/\d+\/items$/, 'POST'], [/^\/orders\/\d+\/send$/, 'POST'],
  [/^\/order-items\/\d+$/, 'PATCH'], [/^\/order-items\/\d+$/, 'DELETE'],
  [/^\/order-items\/\d+\/send$/, 'POST'],
  [/^\/customers$/, 'GET'], [/^\/logout$/, 'POST'],
];

function lowerKeys(obj, out = []) {
  if (!obj || typeof obj !== 'object') return out;
  if (Array.isArray(obj)) { for (const x of obj) lowerKeys(x, out); return out; }
  for (const [k, v] of Object.entries(obj)) {
    out.push([k.toLowerCase(), v]);
    if (v && typeof v === 'object') lowerKeys(v, out);
  }
  return out;
}

// modifiers are priced by the menu, not by whoever is holding the tablet
function pricedModifiers(body) {
  const mods = Array.isArray(body && body.modifiers) ? body.modifiers : [];
  return mods.some((m) => m && Number(m.price || 0) !== 0);
}

function deny(status, error) { return { ok: false, status, error }; }

function check(db, op, user) {
  const path = String(op.path || '');
  const method = String(op.method || 'GET').toUpperCase();
  const body = op.body && typeof op.body === 'object' ? op.body : {};

  // the owner and the shop's own staff devices keep the reach they have today
  if (!user || user.role !== 'waiter') return { ok: true };

  // a waiter never voids an order, never renames a price, never touches the shop's settings
  if (/\/void$/.test(path)) return deny(403, 'إلغاء الأوردر مش من صلاحيتك');
  for (const [k, v] of lowerKeys(body)) {
    if (VOID_KEYS.includes(k) && v) return deny(403, 'إلغاء الأصناف مش من صلاحيتك');
    if (PRICE_KEYS.includes(k) && v !== null && v !== undefined && v !== '') return deny(403, 'الأسعار مش من صلاحيتك');
  }
  if (pricedModifiers(body)) return deny(403, 'الإضافات المدفوعة بتتحدد من الكاشير');

  const hit = WAITER_ALLOW.some(([re, m]) => m === method && re.test(path));
  if (!hit) return deny(403, 'الصفحة دي مش من صلاحيتك');

  // a waiter edits and voids only the lines on his own orders
  const lineMatch = path.match(/^\/order-items\/(\d+)/);
  if (lineMatch) {
    const row = db.prepare('SELECT oi.id, oi.status, o.waiter_id FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE oi.id=?').get(Number(lineMatch[1]));
    if (!row) return deny(404, 'الصنف مش موجود');
    if (Number(row.waiter_id) !== Number(user.id)) return deny(403, 'الصنف ده مش بتاعك');
    // the waiter owns a line until the kitchen has it: after that, changing or dropping it is the
    // cashier's call, because the food is already being made
    if (method !== 'GET' && String(row.status) !== 'new') return deny(403, 'الصنف اتبعت للمطبخ — التعديل من الكاشير');
  }
  if ((method === 'POST' || method === 'PATCH') && /^\/orders\/\d+/.test(path)) {
    const om = path.match(/^\/orders\/(\d+)/);
    const o = om ? db.prepare('SELECT id, waiter_id FROM orders WHERE id=?').get(Number(om[1])) : null;
    if (o && o.waiter_id && Number(o.waiter_id) !== Number(user.id)) return deny(403, 'الأوردر ده مش بتاعك');
  }
  return { ok: true };
}

module.exports = { check, WAITER_ALLOW };
