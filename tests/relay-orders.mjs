// The relay half of customer ordering, exercised against the local relay core with an
// in-memory table. What is proved here is the gap between "the relay has it" and "the shop
// saved it": a shop that is off leaves orders pending, and a lost acknowledgement cannot
// make the shop save the same order twice.
import crypto from 'node:crypto';
import { orderRoute } from '../relay/core.mjs';
import { openDb, setSetting } from '../app/core/db.js';
import { seed } from '../app/core/seed.js';
import * as online from '../app/core/online.js';

const hash = async (v) => crypto.createHash('sha256').update(String(v)).digest('hex');

function memoryStore() {
  const tables = new Map();
  const bucket = (t) => { if (!tables.has(t)) tables.set(t, new Map()); return tables.get(t); };
  return {
    async get(t, k) { return bucket(t).get(k) || null; },
    async put(t, k, v) { bucket(t).set(k, v); },
    async del(t, k) { bucket(t).delete(k); },
    async list(t) { return [...bucket(t).values()]; },
  };
}

export async function relayOrderSuite({ eq, check }) {
  const store = memoryStore();
  const branchToken = 'brtoken1234567890';
  await store.put('branch_token', branchToken, { branch: 'shop-1', name: 'الفرع الرئيسي' });

  const db = openDb(':memory:');
  seed(db);
  setSetting(db, 'online_ordering', true);
  const item = db.prepare('SELECT id,name,price FROM items WHERE active=1 ORDER BY id LIMIT 1').get();

  const shopOf = async () => ({ device: 'shop-1' });
  const route = (path, method, body = {}, query = {}) =>
    orderRoute({ store, hash, body, path, method, query, shopOf });

  // ---- 1. a till that is switched off: the relay holds the order, the shop knows nothing
  const sent = await route('/api/order/' + branchToken, 'POST', {
    client_ref: 'ref-offline-1', branch: 'shop-1', lines: [{ itemId: item.id, qty: 2 }],
  });
  eq('relay: a submitted order answers pending, not accepted', sent.body.state, 'pending');
  const status1 = await route('/api/order/' + branchToken + '/status', 'GET', {}, { client_ref: 'ref-offline-1' });
  eq('relay: the customer page sees it pending while the shop is off', status1.body.state, 'pending');
  eq('relay: the shop database has no such order yet',
    db.prepare('SELECT COUNT(*) c FROM online_orders WHERE client_ref=?').get('ref-offline-1').c, 0);
  check('relay: pending carries no order number', status1.body.order_number === null, String(status1.body.order_number));

  // ---- 2. the shop comes back, collects, saves — and the acknowledgement is lost
  const pulled = await route('/api/order/pull', 'POST', { device: 'shop-1', secret: 'x' });
  eq('relay: the shop pulls what is waiting', pulled.body.orders.length, 1);
  const relayed = pulled.body.orders[0];
  eq('relay: the pulled order is the one that was sent', relayed.payload.client_ref, 'ref-offline-1');

  const saved = online.submitOrder(db, { client_ref: 'ref-offline-1', lines: relayed.payload.lines, type: 'pickup' });
  eq('relay: the shop saves it once', saved.status, 200);
  const firstId = saved.body.order.id;
  eq('relay: exactly one order row after saving', db.prepare('SELECT COUNT(*) c FROM orders').get().c, 1);

  const pulledAgain = await route('/api/order/pull', 'POST', { device: 'shop-1', secret: 'x' });
  eq('relay: an unacknowledged order is delivered again', pulledAgain.body.orders.length, 1);
  const savedAgain = online.submitOrder(db, { client_ref: 'ref-offline-1', lines: pulledAgain.body.orders[0].payload.lines, type: 'pickup' });
  eq('relay: the second save returns the same order', savedAgain.body.order.id, firstId);
  eq('relay: and it is flagged as a repeat', savedAgain.body.repeat, true);
  eq('relay: the shop still holds exactly one order', db.prepare('SELECT COUNT(*) c FROM orders').get().c, 1);
  eq('relay: and one line, not two', db.prepare('SELECT COUNT(*) c FROM order_items').get().c, 1);

  const ack = await route('/api/order/ack', 'POST', { ids: [relayed.id], numbers: { [relayed.id]: saved.body.order.number } });
  eq('relay: the acknowledgement is accepted', ack.body.acked, 1);
  const status2 = await route('/api/order/' + branchToken + '/status', 'GET', {}, { client_ref: 'ref-offline-1' });
  eq('relay: the customer page now shows accepted', status2.body.state, 'accepted');
  eq('relay: and the shop order number', status2.body.order_number, saved.body.order.number);
  const pulledAfter = await route('/api/order/pull', 'POST', { device: 'shop-1', secret: 'x' });
  eq('relay: an acknowledged order is not delivered again', pulledAfter.body.orders.length, 0);

  // ---- 3. the edges
  const noRef = await route('/api/order/' + branchToken, 'POST', { lines: [{ itemId: item.id, qty: 1 }] });
  eq('relay: an order without a client reference is refused', noRef.status, 400);
  const empty = await route('/api/order/' + branchToken, 'POST', { client_ref: 'x', lines: [] });
  eq('relay: an empty order is refused', empty.status, 400);
  const wrongBranch = await route('/api/order/nosuchtoken1234', 'POST', { client_ref: 'y', lines: [{ itemId: item.id, qty: 1 }] });
  eq('relay: a wrong branch token is refused', wrongBranch.status, 404);
  const noShop = await orderRoute({ store, hash, body: {}, path: '/api/order/pull', method: 'POST', query: {}, shopOf: async () => null });
  eq('relay: pulling without a paired shop is refused', noShop.status, 401);
  const repeatSend = await route('/api/order/' + branchToken, 'POST', { client_ref: 'ref-offline-1', lines: [{ itemId: item.id, qty: 2 }] });
  eq('relay: sending the same reference again does not make a second order', repeatSend.body.id, relayed.id);
  eq('relay: and it reports the state it already has', repeatSend.body.state, 'accepted');

  // ---- 4. tracking: the customer follows the shop's real state, not a separate one
  const beforeProgress = await route('/api/order/' + branchToken + '/status', 'GET', {}, { client_ref: 'ref-offline-1' });
  eq('relay: an accepted order starts as received', beforeProgress.body.progress, 'received');
  const push1 = await route('/api/order/state', 'POST', { device: 'shop-1', secret: 'x', items: [{ id: relayed.id, progress: 'preparing' }] });
  eq('relay: the shop can push progress', push1.body.updated, 1);
  const mid = await route('/api/order/' + branchToken + '/status', 'GET', {}, { client_ref: 'ref-offline-1' });
  eq('relay: the customer sees it being prepared', mid.body.progress, 'preparing');
  await route('/api/order/state', 'POST', { device: 'shop-1', secret: 'x', items: [{ id: relayed.id, progress: 'ready' }] });
  const ready = await route('/api/order/' + branchToken + '/status', 'GET', {}, { client_ref: 'ref-offline-1' });
  eq('relay: then ready', ready.body.progress, 'ready');
  await route('/api/order/state', 'POST', { device: 'shop-1', secret: 'x', items: [{ id: relayed.id, progress: 'done' }] });
  const done = await route('/api/order/' + branchToken + '/status', 'GET', {}, { client_ref: 'ref-offline-1' });
  eq('relay: then done', done.body.progress, 'done');
  eq('relay: the order number stays with it', done.body.order_number, saved.body.order.number);
  await route('/api/order/state', 'POST', { device: 'shop-1', secret: 'x', items: [{ id: relayed.id, progress: 'teleported' }] });
  const afterBad = await route('/api/order/' + branchToken + '/status', 'GET', {}, { client_ref: 'ref-offline-1' });
  eq('relay: an unknown progress value never reaches the customer', afterBad.body.progress, 'done');
  const strangerPush = await orderRoute({ store, hash, body: { items: [{ id: relayed.id, progress: 'received' }] }, path: '/api/order/state', method: 'POST', query: {}, shopOf: async () => null });
  eq('relay: only the shop can push progress', strangerPush.status, 401);
  const strangerPull = await orderRoute({ store, hash, body: {}, path: '/api/order/pull', method: 'POST', query: {}, shopOf: async () => null });
  eq('relay: and only the shop can collect', strangerPull.status, 401);

  // ---- 5. lookup by order number: the stage, and nothing else
  const byNumber = await route('/api/order/' + branchToken + '/find', 'GET', {}, { number: saved.body.order.number });
  eq('relay: a customer with only the number finds the order', byNumber.body.found, true);
  eq('relay: and sees its stage', byNumber.body.progress, 'done');
  const keys = Object.keys(byNumber.body).sort().join(',');
  check('relay: the lookup returns the stage only, no items, name or phone',
    keys === 'found,progress,state,updated', keys);
  const wrongNumber = await route('/api/order/' + branchToken + '/find', 'GET', {}, { number: '99999999' });
  eq('relay: a number that is not ours finds nothing', wrongNumber.status, 404);
  eq('relay: and the answer says only that', JSON.stringify(wrongNumber.body), '{"found":false}');
  const junkNumber = await route('/api/order/' + branchToken + '/find', 'GET', {}, { number: 'abc' });
  eq('relay: a number that is not a number is refused', junkNumber.status, 400);
  await store.put('branch_token', 'otherbranch123456', { branch: 'shop-2', name: 'فرع تاني' });
  const otherBranch = await route('/api/order/otherbranch123456/find', 'GET', {}, { number: saved.body.order.number });
  eq('relay: another branch cannot look our order up by number', otherBranch.status, 404);
}
