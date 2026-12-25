// End-to-end: a partner's order goes through the real worker, the app pulls it, prices it,
// saves it and answers back. Nothing is stubbed except the partner and the shop's clock.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { openDb } = require('../app/core/db.js');
const online = require('../app/core/online.js');
const { createServer } = require('../app/server/api.js');

const BASE = process.env.API_BASE || 'http://127.0.0.1:8787';
const key = JSON.parse(fs.readFileSync('/tmp/e2e/key.json', 'utf8'));
const menu = JSON.parse(fs.readFileSync('/tmp/e2e/menu.json', 'utf8'));

const db = openDb('/tmp/e2e/app.db');
const server = createServer({ db });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const appPort = server.address().port;

const hex = (b) => Buffer.from(b).toString('hex');
const sha256 = (t) => hex(crypto.createHash('sha256').update(t).digest());

async function api(method, p, body) {
  const text = body ? JSON.stringify(body) : '';
  const ts = String(Math.floor(Date.now() / 1000));
  const nonce = crypto.randomBytes(12).toString('hex');
  const base = [method, p, ts, nonce, sha256(text)].join('\n');
  const sig = crypto.createHmac('sha256', key.secret).update(base).digest('hex');
  const res = await fetch(BASE + p, {
    method,
    headers: { 'x-srcf-key': key.key_id, 'x-srcf-timestamp': ts, 'x-srcf-nonce': nonce, 'x-srcf-signature': sig, 'content-type': 'application/json' },
    body: text || undefined,
  });
  return { status: res.status, body: await res.json() };
}

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name.padEnd(52)} ${detail}`);
};

// A partner's site orders two of the shop's own items.
const first = menu.items[0];
const second = menu.items[1];
const created = await api('POST', '/v1/orders', {
  items: [{ item_id: first.id, qty: 2 }, { item_id: second.id, qty: 1 }],
  customer: { name: 'منى', phone: '01097860960' },
  fulfilment: { type: 'delivery', address: 'شارع الجيش، دمياط' },
  client_ref: 'e2e-1',
});
check('the worker took the order', created.status === 202, `${created.status} ${created.body.state || ''}`);
const orderId = created.body && created.body.id;

// The app's own collector does the work: pull, price, save, answer back.
const drained = await online.drainApi(db);
check('the app pulled and saved it', !!(drained && drained.ok && drained.saved === 1), JSON.stringify(drained));

const saved = db.prepare("SELECT o.id, o.number, o.total, o.type, o.status FROM orders o JOIN online_orders oo ON oo.order_id=o.id WHERE oo.client_ref=?").get('api:' + orderId);
check('it exists in the app as an order', !!saved, saved ? `#${saved.number} total ${saved.total}` : 'missing');

const expected = first.price * 2 + second.price;
check('the app priced it from its own data', saved && Math.abs(Number(saved.total) - expected) < 0.01, `app ${saved && saved.total} vs expected ${expected}`);

// Since the confirmation step, the app holds the order until the shop accepts it: the
// partner must still read pending_confirmation before that and confirmed after it.
const beforeConfirm = await api('GET', '/v1/orders/' + orderId);
check('the partner reads pending_confirmation until the shop answers', beforeConfirm.body && beforeConfirm.body.state === 'pending_confirmation', beforeConfirm.body && beforeConfirm.body.state);
const decided = await online.decideApiOrder(db, saved.id, true);
check('the shop confirms the order', !!(decided && decided.ok), JSON.stringify(decided));

const afterAck = await api('GET', '/v1/orders/' + orderId);
check('the partner sees it confirmed', afterAck.body && afterAck.body.state === 'confirmed', afterAck.body && afterAck.body.state);
check('with the shop\'s own order number', !!(afterAck.body && saved && String(afterAck.body.order_number) === String(saved.number)), `${afterAck.body && afterAck.body.order_number} / ${saved && saved.number}`);

const lines = db.prepare('SELECT name, qty, unit_price FROM order_items WHERE order_id=?').all(saved.id);
check('the lines are the shop\'s items at the shop\'s prices', lines.length === 2 && Number(lines[0].unit_price) === first.price, JSON.stringify(lines));

// A second order for an item that is not on the shop's menu is refused, not saved.
const bad = await api('POST', '/v1/orders', { items: [{ item_id: 999999, qty: 1 }], customer: { name: 'منى', phone: '01000000000' } });
check('an off-menu item is refused by the worker', bad.status === 422 && bad.body.error.code === 'item_unavailable', `${bad.status} ${bad.body.error && bad.body.error.code}`);

const passed = results.filter((r) => r.ok).length;
console.log(`\n${passed}/${results.length} end-to-end cases passed`);
fs.writeFileSync('/tmp/e2e/result.json', JSON.stringify({ at: new Date().toISOString(), results, order: { id: orderId, number: saved && saved.number, total: saved && saved.total, expected } }, null, 2));
server.close();
