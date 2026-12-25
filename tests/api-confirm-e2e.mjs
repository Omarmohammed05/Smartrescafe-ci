// End-to-end for the confirmation step: an online order waits, the kitchen does not see it,
// the restaurant confirms, and only then does it reach the kitchen and the partner.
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
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name.padEnd(56)} ${detail}`);
};

function kitchenTickets() {
  return db.prepare(`SELECT oi.id FROM order_items oi JOIN orders o ON o.id=oi.order_id
    WHERE o.status IN ('open','held') AND oi.status IN ('sent','preparing','ready')`).all().length;
}

// a partner orders
const created = await api('POST', '/v1/orders', {
  items: [{ item_id: menu.items[2].id, qty: 3 }],
  customer: { name: 'هدى', phone: '01011112222' },
  fulfilment: { type: 'delivery', address: 'كورنيش النيل، دمياط' },
  client_ref: 'confirm-1',
});
check('the worker took the order', created.status === 202, created.body.state);
const apiId = created.body.id;

// the app pulls it
const drained = await online.drainApi(db);
check('the app pulled it', !!(drained && drained.saved === 1), JSON.stringify(drained));

// it is waiting for a phone call, and the kitchen has not seen it
const waiting = online.waiting(db);
check('it waits for confirmation', waiting.length === 1, `${waiting.length} waiting`);
const w = waiting[0];
check('the screen has the customer phone', !!(w && w.phone), w && w.phone);
check('with a countdown left', !!(w && w.minutes_left > 0), w && `${w.minutes_left} min left of ${w.timeout_minutes}`);
check('the kitchen sees nothing yet', kitchenTickets() === 0, `${kitchenTickets()} tickets`);

// the partner still reads pending_confirmation
const before = await api('GET', '/v1/orders/' + apiId);
check('the partner still reads pending_confirmation', before.body.state === 'pending_confirmation', before.body.state);

// the restaurant rings and confirms
const decided = await online.decideApiOrder(db, w.id, true);
check('confirming works', !!(decided && decided.ok && decided.accepted), JSON.stringify(decided));
check('the order is now open', db.prepare('SELECT status FROM orders WHERE id=?').get(w.id).status === 'open');
check('and the kitchen has it', kitchenTickets() === 1, `${kitchenTickets()} tickets`);

const after = await api('GET', '/v1/orders/' + apiId);
check('the partner reads confirmed', after.body.state === 'confirmed', after.body.state);
check('with the shop number', String(after.body.order_number) === String(w.number), `${after.body.order_number} / ${w.number}`);

// a second order, refused with a reason
const second = await api('POST', '/v1/orders', { items: [{ item_id: menu.items[3].id, qty: 1 }], customer: { name: 'كريم', phone: '01099998888' }, client_ref: 'confirm-2' });
await online.drainApi(db);
const w2 = online.waiting(db).find((x) => x.phone === '01099998888');
const refused = await online.decideApiOrder(db, w2.id, false, 'العميل مش بيرد');
check('refusing works', !!(refused && refused.ok && !refused.accepted), JSON.stringify(refused));
check('the refused order never reaches the kitchen', kitchenTickets() === 1, `${kitchenTickets()} tickets`);
const afterRefuse = await api('GET', '/v1/orders/' + second.body.id);
check('the partner reads rejected with the reason', afterRefuse.body.state === 'rejected' && afterRefuse.body.reason === 'العميل مش بيرد', `${afterRefuse.body.state} / ${afterRefuse.body.reason}`);

const passed = results.filter((r) => r.ok).length;
console.log(`\n${passed}/${results.length} confirmation cases passed`);
fs.writeFileSync('/tmp/e2e/confirm-result.json', JSON.stringify({ at: new Date().toISOString(), results, waiting: { number: w.number, phone: w.phone, minutes_left: w.minutes_left } }, null, 2));
server.close();
