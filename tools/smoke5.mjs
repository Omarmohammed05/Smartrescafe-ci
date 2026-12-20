// Smoke test for the phase-1 additions: customers/loyalty, delivery, reservations, roles, backup.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const path = require('node:path');
const fs = require('node:fs');
const { createServer } = require('../app/server/api.js');
const { demoData } = require('./demo-data.mjs');

(async () => {
  const f = '/tmp/smoke5.db';
  fs.rmSync(f, { force: true });
  const r = demoData(f);
  const db = r.db;
  const srv = createServer({ db, outDir: '/tmp/smoke5out', dataDir: '/tmp/smoke5data' });
  await new Promise((res) => srv.listen(4197, '127.0.0.1', res));
  const base = 'http://127.0.0.1:4197';
  const call = async (method, p, body, token) => {
    const res = await fetch(base + p, { method, headers: { 'content-type': 'application/json', ...(token ? { 'x-token': token } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, body: await res.json().catch(() => ({})) };
  };
  const login = await call('POST', '/api/login', { userId: 1, pin: '1234' });
  const tok = login.body.token;
  console.log('login', login.status, !!tok);

  // customers
  const c = await call('POST', '/api/customers', { name: 'أحمد سمير', phone: '01001112223' }, tok);
  console.log('customer create', c.status, c.body.customer && c.body.customer.id);
  const cid = c.body.customer.id;
  const cl = await call('GET', '/api/customers?q=أحمد', null, tok);
  console.log('customer search', cl.status, cl.body.customers.length);

  // order with customer + loyalty earn
  const o = await call('POST', '/api/orders', { type: 'takeaway', customerId: cid }, tok);
  const menu = await call('GET', '/api/menu', null, tok);
  const item = menu.body.items[0];
  await call('POST', '/api/orders/' + o.body.order.id + '/items', { itemId: item.id, qty: 2 }, tok);
  const pay = await call('POST', '/api/orders/' + o.body.order.id + '/pay', { method: 'cash', print: false }, tok);
  console.log('pay', pay.status, 'total', pay.body.order && pay.body.order.total);
  const after = await call('GET', '/api/customers/' + cid, null, tok);
  console.log('points earned', after.body.customer.points, 'moves', after.body.moves.length);

  // points redemption
  const o2 = await call('POST', '/api/orders', { type: 'takeaway', customerId: cid }, tok);
  await call('POST', '/api/orders/' + o2.body.order.id + '/items', { itemId: item.id, qty: 1 }, tok);
  const pay2 = await call('POST', '/api/orders/' + o2.body.order.id + '/pay', { method: 'cash', print: false, points: 2 }, tok);
  console.log('pay with points', pay2.status, pay2.body.order && pay2.body.order.payments.map((p) => p.method + ':' + p.amount).join(','));

  // credit
  const o3 = await call('POST', '/api/orders', { type: 'takeaway', customerId: cid }, tok);
  await call('POST', '/api/orders/' + o3.body.order.id + '/items', { itemId: item.id, qty: 1 }, tok);
  const pay3 = await call('POST', '/api/orders/' + o3.body.order.id + '/pay', { method: 'credit', print: false }, tok);
  const after3 = await call('GET', '/api/customers/' + cid, null, tok);
  console.log('credit pay', pay3.status, 'balance', after3.body.customer.balance);

  // zones + drivers + delivery order
  const z = await call('POST', '/api/zones', { name: 'المعادي', fee: 20, min_order: 50, minutes: 35 }, tok);
  console.log('zone', z.status, z.body.zone && z.body.zone.fee);
  const d = await call('POST', '/api/drivers', { name: 'محمود', phone: '01000000000', zone_id: z.body.zone.id }, tok);
  console.log('driver', d.status);
  const od = await call('POST', '/api/orders', { type: 'delivery', zoneId: z.body.zone.id, customerId: cid, deliveryAddress: 'شارع 9' }, tok);
  await call('POST', '/api/orders/' + od.body.order.id + '/items', { itemId: item.id, qty: 1 }, tok);
  const odFull = await call('GET', '/api/orders/' + od.body.order.id, null, tok);
  console.log('delivery order fee', odFull.body.order.delivery_fee, 'total', odFull.body.order.total, 'zone', odFull.body.order.zone_name);
  const board = await call('GET', '/api/delivery', null, tok);
  console.log('delivery board', board.status, board.body.orders.length, board.body.drivers.length);
  const asg = await call('PATCH', '/api/orders/' + od.body.order.id, { driverId: d.body.driver.id }, tok);
  console.log('assign driver', asg.status, asg.body.order.driver_name);

  // reservations
  const rv = await call('POST', '/api/reservations', { name: 'سارة', phone: '0111', at: '2026-12-20 21:30:00', party: 4, tableId: 1 }, tok);
  console.log('reservation', rv.status, rv.body.reservation && rv.body.reservation.status);
  const seat = await call('POST', '/api/reservations/' + rv.body.reservation.id + '/status', { status: 'seated' }, tok);
  console.log('seated', seat.status, seat.body.reservation.status);
  const list = await call('GET', '/api/reservations?date=2026-12-20', null, tok);
  console.log('reservations today', list.body.reservations.length);

  // roles
  const roles = await call('GET', '/api/roles', null, tok);
  console.log('roles', roles.status, roles.body.roles.length, 'perms', Object.keys(roles.body.perms).length);
  const nr = await call('POST', '/api/roles', { name: 'مشرف صالة', perms: ['pos', 'tables', 'reservations'] }, tok);
  console.log('role create', nr.status);
  const up = await call('PATCH', '/api/roles/' + nr.body.role.id, { perms: ['pos', 'tables'] }, tok);
  console.log('role perms', up.status, JSON.parse(up.body.role.perms).length);
  await call('PATCH', '/api/users/4', { role_id: nr.body.role.id }, tok);

  // permission gate: a waiter (role waiter) must not reach the reports
  const wlogin = await call('POST', '/api/login', { userId: 4, pin: '4444' });
  const wtok = wlogin.body.token;
  const denied = await call('GET', '/api/reports/summary', null, wtok);
  console.log('waiter reports blocked', denied.status, denied.body.error);
  const allowed = await call('GET', '/api/menu', null, wtok);
  console.log('waiter menu allowed', allowed.status);

  // backup
  const bk = await call('POST', '/api/backup', null, tok);
  console.log('backup', bk.status, bk.body.backup && bk.body.backup.file, bk.body.backup && bk.body.backup.bytes);
  const bkl = await call('GET', '/api/backup', null, tok);
  console.log('backup list', bkl.body.backups.length);

  srv.close();
  process.exit(0);
})();
