// Phase 2 acceptance run: orders, opening hours, idempotency, the shop's pull/ack, webhooks.
// Every case is a real HTTP request against the worker; the webhook receiver below is a real
// HTTP server, so a webhook that never fires or fires unsigned fails the run.
import crypto from 'node:crypto';
import http from 'node:http';
import fs from 'node:fs';

const BASE = process.env.API_BASE || 'http://127.0.0.1:8787';
const keys = JSON.parse(fs.readFileSync(new URL('./key2.json', import.meta.url), 'utf8'));
const PUSH = keys.push_key;

const results = [];
const received = [];
const hex = (b) => Buffer.from(b).toString('hex');
const sha256 = (t) => hex(crypto.createHash('sha256').update(t).digest());

function sign(key, secret, method, path, body) {
  const ts = String(Math.floor(Date.now() / 1000));
  const nonce = crypto.randomBytes(12).toString('hex');
  const base = [method, path, ts, nonce, sha256(body || '')].join('\n');
  const sig = crypto.createHmac('sha256', secret).update(base).digest('hex');
  return { 'x-srcf-key': key, 'x-srcf-timestamp': ts, 'x-srcf-nonce': nonce, 'x-srcf-signature': sig, 'content-type': 'application/json' };
}

async function call(name, expect, { key = keys.open, method = 'GET', path, body = '', headers = {} } = {}) {
  const payload = body ? (typeof body === 'string' ? body : JSON.stringify(body)) : '';
  const auth = headers['x-push-key'] ? { 'x-push-key': headers['x-push-key'], 'content-type': 'application/json' } : sign(key.key_id, key.secret, method, path, payload);
  const res = await fetch(BASE + path, { method, headers: { ...auth, ...headers }, body: payload || undefined });
  const text = await res.text();
  let parsed = null;
  try { parsed = JSON.parse(text); } catch { parsed = null; }
  const code = parsed && parsed.error ? parsed.error.code : '';
  const ok = res.status === expect;
  results.push({ name, expect, got: res.status, code, ok, parsed });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name.padEnd(46)} expect ${expect} got ${res.status}${code ? ' (' + code + ')' : ''}`);
  return { status: res.status, body: parsed, text };
}

// A real webhook receiver on the address the key carries.
const server = http.createServer((req, res) => {
  let data = '';
  req.on('data', (c) => { data += c; });
  req.on('end', () => {
    received.push({ event: req.headers['x-srcf-event'], ts: req.headers['x-srcf-timestamp'], sig: req.headers['x-srcf-signature'], body: data });
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end('{"ok":true}');
  });
});
await new Promise((r) => server.listen(9099, '127.0.0.1', r));

// 1. an order on an open shop
const order = {
  items: [{ item_id: 101, qty: 2, notes: 'بدون مخلل' }, { item_id: 202, qty: 1 }],
  customer: { name: 'أحمد', phone: '01000000000' },
  fulfilment: { type: 'delivery', address: 'شارع الجيش، دمياط' },
  client_ref: 'site-order-1',
};
const created = await call('order waits for confirmation, not accepted', 202, { method: 'POST', path: '/v1/orders', body: order, headers: { 'idempotency-key': 'idem-1' } });
const orderId = created.body && created.body.id;
console.log(`      order ${orderId} · ${created.body.lines.length} lines · state ${created.body.state}`);
await new Promise((r) => setTimeout(r, 700));
const pendingHook = received.find((r) => r.event === 'order.pending_confirmation');
results.push({ name: 'webhook order.pending_confirmation arrived', expect: 1, got: pendingHook ? 1 : 0, code: pendingHook ? 'order.pending_confirmation' : 'none', ok: !!pendingHook });
console.log(`${pendingHook ? 'PASS' : 'FAIL'}  ${'webhook order.pending_confirmation arrived'.padEnd(46)} ${pendingHook ? 'yes' : 'no'}`);

// 2. the same order sent again
const again = await call('same idempotency key, second send', 202, { method: 'POST', path: '/v1/orders', body: order, headers: { 'idempotency-key': 'idem-1' } });
const sameId = again.body && again.body.id === orderId && again.body.duplicate === true;
results.push({ name: 'no second order was created', expect: 1, got: sameId ? 1 : 0, code: sameId ? 'same_id' : 'different_id', ok: sameId });
console.log(`${sameId ? 'PASS' : 'FAIL'}  ${'no second order was created'.padEnd(46)} same id returned (${again.body && again.body.id})`);

// 3. the shop pulls it
const pull = await call('shop pulls its waiting orders', 200, { method: 'POST', path: '/v1/shop/pull', body: { shop_token: keys.open.shop_token }, headers: { 'x-push-key': PUSH } });
const pulled = pull.body && pull.body.orders && pull.body.orders.find((o) => o.id === orderId);
console.log(`      pulled ${pull.body.orders.length} order(s), ours ${pulled ? 'present' : 'MISSING'}`);
results.push({ name: 'the order is in the pull', expect: 1, got: pulled ? 1 : 0, code: '', ok: !!pulled });

// 4. the shop accepts and prices it
await call('shop confirms with its own number and total', 200, { method: 'POST', path: '/v1/shop/ack', body: { shop_token: keys.open.shop_token, id: orderId, accepted: true, order_number: '1042', total: 190, currency: 'ج.م' }, headers: { 'x-push-key': PUSH } });
await new Promise((r) => setTimeout(r, 700));

// 5. the partner hears about it, signed
const accepted = received.find((r) => r.event === 'order.confirmed');
const sigOk = accepted && accepted.sig === crypto.createHmac('sha256', keys.open.secret).update(accepted.ts + '.' + accepted.body).digest('hex');
results.push({ name: 'webhook order.confirmed arrived', expect: 1, got: accepted ? 1 : 0, code: accepted ? 'order.confirmed' : 'none', ok: !!accepted });
console.log(`${accepted ? 'PASS' : 'FAIL'}  ${'webhook order.confirmed arrived'.padEnd(46)} ${accepted ? 'yes' : 'no'}`);
results.push({ name: 'webhook signature verifies', expect: 1, got: sigOk ? 1 : 0, code: sigOk ? 'verified' : 'bad', ok: !!sigOk });
console.log(`${sigOk ? 'PASS' : 'FAIL'}  ${'webhook signature verifies'.padEnd(46)} ${sigOk ? 'verified' : 'bad'}`);

// 6. the partner reads the order back
const read = await call('partner reads the order', 200, { path: `/v1/orders/${orderId}` });
const readOk = read.body && read.body.state === 'confirmed' && read.body.order_number === '1042' && read.body.total === 190;
results.push({ name: 'order shows confirmed, number and total', expect: 1, got: readOk ? 1 : 0, code: readOk ? 'accepted/1042/190' : 'mismatch', ok: !!readOk });
console.log(`${readOk ? 'PASS' : 'FAIL'}  ${'order shows confirmed, number and total'.padEnd(46)} ${read.body && read.body.state} ${read.body && read.body.order_number} ${read.body && read.body.total}`);

// 7. a kitchen update
await call('shop sends a kitchen update', 200, { method: 'POST', path: '/v1/shop/status', body: { shop_token: keys.open.shop_token, id: orderId, state: 'accepted', progress: { stage: 'kitchen', at: new Date().toISOString() } }, headers: { 'x-push-key': PUSH } });
await new Promise((r) => setTimeout(r, 700));
const statusHook = received.find((r) => r.event === 'order.status_changed');
results.push({ name: 'webhook order.status_changed arrived', expect: 1, got: statusHook ? 1 : 0, code: statusHook ? 'order.status_changed' : 'none', ok: !!statusHook });
console.log(`${statusHook ? 'PASS' : 'FAIL'}  ${'webhook order.status_changed arrived'.padEnd(46)} ${statusHook ? 'yes' : 'no'}`);

// 8. cancelling an order the shop already took
await call('cancel after the shop confirmed', 409, { method: 'POST', path: `/v1/orders/${orderId}/cancel`, body: {} });

// 9. an item that is not on the menu
await call('order with an unknown item', 422, { method: 'POST', path: '/v1/orders', body: { items: [{ item_id: 999, qty: 1 }], customer: { name: 'أحمد', phone: '01000000000' } } });

// 10. the closed shop refuses, with the next opening time
const closed = await call('order while the shop is closed', 409, { key: keys.closed, method: 'POST', path: '/v1/orders', body: order });
const nextOpenAt = closed.body && closed.body.error && closed.body.error.next_open_at;
const closedOk = closed.body && closed.body.error.code === 'shop_closed' && !!nextOpenAt;
results.push({ name: 'closed reply carries next_open_at', expect: 1, got: closedOk ? 1 : 0, code: nextOpenAt || 'missing', ok: !!closedOk });
console.log(`${closedOk ? 'PASS' : 'FAIL'}  ${'closed reply carries next_open_at'.padEnd(46)} ${nextOpenAt || 'missing'}`);

// 11. the closed shop's status endpoint says so too
const shopState = await call('shop status says closed', 200, { key: keys.closed, path: '/v1/shop' });
const stateOk = shopState.body && shopState.body.open === false && !!shopState.body.next_open_at;
results.push({ name: 'shop status: open=false + next_open_at', expect: 1, got: stateOk ? 1 : 0, code: stateOk ? 'closed' : 'wrong', ok: !!stateOk });
console.log(`${stateOk ? 'PASS' : 'FAIL'}  ${'shop status: open=false + next_open_at'.padEnd(46)} open=${shopState.body && shopState.body.open} next=${shopState.body && shopState.body.next_open_at}`);

// 12. a wrong push key cannot drain a shop
await call('pull with a wrong push key', 403, { method: 'POST', path: '/v1/shop/pull', body: { shop_token: keys.open.shop_token }, headers: { 'x-push-key': 'wrong-push-key-999999' } });

// 13. a shop that never answers: the order refuses itself after the window it allows
const slowOrder = await call('order at a shop that will not answer', 202, { key: keys.slow, method: 'POST', path: '/v1/orders', body: { ...order, client_ref: 'site-order-slow' } });
const slowId = slowOrder.body && slowOrder.body.id;
await new Promise((r) => setTimeout(r, 4200));
const expired = await call('unanswered order refuses itself', 200, { key: keys.slow, path: `/v1/orders/${slowId}` });
const expiredOk = expired.body && expired.body.state === 'rejected' && expired.body.reason === 'no_answer';
results.push({ name: 'auto-refused with reason no_answer', expect: 1, got: expiredOk ? 1 : 0, code: expired.body ? expired.body.state + '/' + expired.body.reason : '', ok: !!expiredOk });
console.log(`${expiredOk ? 'PASS' : 'FAIL'}  ${'auto-refused with reason no_answer'.padEnd(46)} ${expired.body && expired.body.state} / ${expired.body && expired.body.reason}`);
const rejectedHook = received.find((r) => r.event === 'order.rejected');
results.push({ name: 'webhook order.rejected arrived', expect: 1, got: rejectedHook ? 1 : 0, code: rejectedHook ? 'order.rejected' : 'none', ok: !!rejectedHook });
console.log(`${rejectedHook ? 'PASS' : 'FAIL'}  ${'webhook order.rejected arrived'.padEnd(46)} ${rejectedHook ? 'yes' : 'no'}`);

const passed = results.filter((r) => r.ok).length;
console.log(`\n${passed}/${results.length} cases passed`);
fs.writeFileSync(new URL('./test2-results.json', import.meta.url), JSON.stringify({ at: new Date().toISOString(), base: BASE, results, webhooks: received.map((r) => ({ event: r.event, ts: r.ts })) }, null, 2));
server.close();
