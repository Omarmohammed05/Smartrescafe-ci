// Adds the confirmation step to the app's online module: the orders waiting for a phone call,
// the two decisions, and the automatic refusal when nobody answers in time.
import fs from 'node:fs';

const p = '/downloads/smartrescafe/app/core/online.js';
let s = fs.readFileSync(p, 'utf8');

// 1) submitOrder can hold an order until the restaurant confirms it
s = s.replace('function submitOrder(db, body) {', 'function submitOrder(db, body, opts = {}) {');

const oldInsert = `  const info = db.prepare(\`INSERT INTO orders(number,branch_id,type,status,guests,notes,created_at)
    VALUES(?,?,?,'open',1,?,?)\`).run(number, branch ? branch.id : null, type, note, now);`;
const newInsert = `  // An online order waits in 'confirm' until the restaurant rings the customer and accepts it.
  // Nothing reaches the kitchen before that: its items stay 'new', and the kitchen only shows
  // items that were actually sent.
  const heldStatus = opts.hold ? 'confirm' : 'open';
  const info = db.prepare(\`INSERT INTO orders(number,branch_id,type,status,guests,notes,created_at)
    VALUES(?,?,?,?,1,?,?)\`).run(number, branch ? branch.id : null, type, heldStatus, note, now);`;
if (!s.includes(oldInsert)) throw new Error('insert block not found');
s = s.replace(oldInsert, newInsert);

// 2) drainApi holds the order and does not answer the partner yet
s = s.replace(`      type: type === 'delivery' ? 'delivery' : 'pickup',
    });`, `      type: type === 'delivery' ? 'delivery' : 'pickup',
    }, { hold: true });`);

const oldAck = `    db.prepare('INSERT OR REPLACE INTO api_orders_map(api_id, order_id, pushed_progress, created_at) VALUES(?,?,?,?)')
      .run(String(o.id), r.body.order.id, null, nowLocal());
    try {
      await postWithKey(base + '/v1/shop/ack', {
        shop_token: shopToken, id: o.id, accepted: true,
        order_number: r.body.order.number, total: r.body.order.total,
        currency: getSetting(db, 'currency', 'ج.م'),
      }, { 'x-push-key': pushKey(db) });
    } catch (e) { /* the order exists here; the ack can be retried next round */ }
    saved.push({ apiId: o.id, number: r.body.order.number });`;
const newAck = `    db.prepare('INSERT OR REPLACE INTO api_orders_map(api_id, order_id, pushed_progress, created_at) VALUES(?,?,?,?)')
      .run(String(o.id), r.body.order.id, null, nowLocal());
    // The partner is not told "confirmed" here: the restaurant still has to ring the customer.
    saved.push({ apiId: o.id, number: r.body.order.number });`;
if (!s.includes(oldAck)) throw new Error('ack block not found');
s = s.replace(oldAck, newAck);

// 3) the confirmation screen's side of the work
const anchor = 'function apiState(db) {';
const confirmation = `// ---- the confirmation screen: the restaurant rings the customer before anything is cooked
function confirmMinutes(db) {
  const n = Number(getSetting(db, 'online_confirm_minutes', 10));
  return Number.isFinite(n) && n > 0 ? n : 10;
}
function waiting(db) {
  const rows = db.prepare(\`SELECT o.id, o.number, o.total, o.type, o.notes, o.created_at,
      oo.phone, oo.client_ref, oo.branch_id
    FROM orders o JOIN online_orders oo ON oo.order_id=o.id
    WHERE o.status='confirm' ORDER BY o.created_at\`).all();
  const minutes = confirmMinutes(db);
  return rows.map((r) => {
    const items = db.prepare('SELECT name, qty, unit_price, notes FROM order_items WHERE order_id=? AND status<>\'void\'').all(r.id);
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
  const row = db.prepare(\`SELECT o.*, oo.phone FROM orders o JOIN online_orders oo ON oo.order_id=o.id
    WHERE o.id=? AND o.status='confirm'\`).get(Number(orderId));
  if (!row) return { ok: false, error: 'الطلب مش مستني تأكيد' };
  const now = nowLocal();
  const clientRef = String(row.client_ref || '');
  const apiId = clientRef.startsWith('api:') ? clientRef.slice(4) : null;

  if (accept) {
    db.prepare("UPDATE orders SET status='open' WHERE id=?").run(row.id);
    db.prepare("UPDATE order_items SET status='sent', sent_at=? WHERE order_id=? AND status='new'").run(now, row.id);
    notify(db, 'online_confirmed', 'تم تأكيد طلب أونلاين', \`طلب \${row.number} اتأكد واتبعته للمطبخ\`, row.id);
  } else {
    db.prepare("UPDATE orders SET status='void', notes=? WHERE id=?").run(\`\${row.notes || ''} — مرفوض: \${reason || 'بدون سبب'}\`.trim(), row.id);
    notify(db, 'online_rejected', 'طلب أونلاين اترفض', \`طلب \${row.number} — \${reason || 'بدون سبب'}\`, row.id);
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
  const stale = db.prepare("SELECT id, number FROM orders WHERE status='confirm' AND created_at < ?").all(cutoff);
  const done = [];
  for (const o of stale) {
    const r = await decideApiOrder(db, o.id, false, 'محدش رد على العميل');
    if (r.ok) done.push(o.number);
  }
  return done;
}

`;
if (!s.includes(anchor)) throw new Error('apiState anchor not found');
s = s.replace(anchor, confirmation + anchor);

// 4) run the expiry sweep with the collector, and export the new functions
s = s.replace(`  let apiOut = null;
  try { apiOut = await drainApi(db); } catch (e) { setSetting(db, 'api_last_pull_error', e.message); }`,
`  let apiOut = null;
  try { apiOut = await drainApi(db); } catch (e) { setSetting(db, 'api_last_pull_error', e.message); }
  try { await expireConfirmations(db); } catch (e) { /* the screen also refuses them on demand */ }`);

s = s.replace('  apiBase, drainApi, apiState,', '  apiBase, drainApi, apiState, waiting, decideApiOrder, expireConfirmations, confirmMinutes,');

fs.writeFileSync(p, s);
console.log('confirmation step added to online.js');
