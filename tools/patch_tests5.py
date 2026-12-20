tests_block = r"""
// ------------------------------------------------------------------ phase 1: customers, loyalty, delivery, reservations, roles
const cust = await call('POST', '/api/customers', { name: 'أحمد سمير', phone: '01001112223', address: 'المعادي' }, tok);
eq('customer: created', cust.status, 200);
const custId = cust.body.customer.id;
eq('customer: duplicate phone refused', (await call('POST', '/api/customers', { name: 'تاني', phone: '01001112223' }, tok)).status, 400);
eq('customer: search by phone', (await call('GET', '/api/customers?q=0100111', null, tok)).body.customers.length, 1);
eq('customer: search misses cleanly', (await call('GET', '/api/customers?q=لايوجد', null, tok)).body.customers.length, 0);

// points are earned by the bill itself
const co1 = await call('POST', '/api/orders', { type: 'takeaway', customerId: custId }, tok);
await call('POST', `/api/orders/${co1.body.order.id}/items`, { itemId: tea.id, qty: 4 }, tok);
const pay1 = await call('POST', `/api/orders/${co1.body.order.id}/pay`, { method: 'cash', print: false }, tok);
const earned = Math.floor(pay1.body.order.total / 10);
const custAfter = (await call('GET', '/api/customers/' + custId, null, tok)).body;
eq('loyalty: points earned on the bill', custAfter.customer.points, earned);
eq('loyalty: the movement is recorded', custAfter.moves.filter((m) => m.kind === 'points' && m.order_id === co1.body.order.id).length, 1);

// points spent on the next bill
const co2 = await call('POST', '/api/orders', { type: 'takeaway', customerId: custId }, tok);
await call('POST', `/api/orders/${co2.body.order.id}/items`, { itemId: tea.id, qty: 1 }, tok);
const pay2 = await call('POST', `/api/orders/${co2.body.order.id}/pay`, { method: 'cash', print: false, points: 1 }, tok);
eq('loyalty: paying with points works', pay2.status, 200);
check('loyalty: the points show as their own payment line', pay2.body.order.payments.some((p) => p.method === 'points'), 'no points line');
const custAfter2 = (await call('GET', '/api/customers/' + custId, null, tok)).body;
eq('loyalty: points went down by what was used', custAfter2.customer.points < custAfter.customer.points, true);
eq('loyalty: more points than the customer has is refused',
  (await call('POST', '/api/orders/' + co2.body.order.id + '/pay', { method: 'cash', print: false, points: 99999 }, tok)).status, 400);

// credit goes on the account
const co3 = await call('POST', '/api/orders', { type: 'takeaway', customerId: custId }, tok);
await call('POST', `/api/orders/${co3.body.order.id}/items`, { itemId: tea.id, qty: 1 }, tok);
const pay3 = await call('POST', `/api/orders/${co3.body.order.id}/pay`, { method: 'credit', print: false }, tok);
eq('credit: sale accepted', pay3.status, 200);
const bal = (await call('GET', '/api/customers/' + custId, null, tok)).body.customer.balance;
near('credit: the balance carries the bill', bal, pay3.body.order.total, 0.02);
const freeOrder = await call('POST', '/api/orders', { type: 'takeaway' }, tok);
await call('POST', `/api/orders/${freeOrder.body.order.id}/items`, { itemId: tea.id, qty: 1 }, tok);
eq('credit: refused without a customer',
  (await call('POST', `/api/orders/${freeOrder.body.order.id}/pay`, { method: 'credit', print: false }, tok)).status, 400);
await call('POST', `/api/orders/${freeOrder.body.order.id}/pay`, { method: 'cash', print: false }, tok);

const move = await call('POST', `/api/customers/${custId}/move`, { kind: 'credit', amount: -5, reason: 'دفع جزء' }, tok);
eq('customer: a manual credit movement is accepted', move.status, 200);
near('customer: the balance moved', move.body.customer.balance, bal - 5, 0.02);
const stmt = await call('GET', '/api/customers/' + custId, null, tok);
check('customer: statement lists the bills', stmt.body.orders.length >= 3, 'orders ' + stmt.body.orders.length);
eq('customer: a customer with bills cannot be deleted', (await call('DELETE', '/api/customers/' + custId, null, tok)).status, 400);

// delivery: zones, fees, drivers
const zone = await call('POST', '/api/zones', { name: 'المعادي', fee: 20, min_order: 50, minutes: 35 }, tok);
eq('zone: created', zone.status, 200);
const zoneId = zone.body.zone.id;
const drv = await call('POST', '/api/drivers', { name: 'محمود', phone: '01000000000', zone_id: zoneId }, tok);
eq('driver: created', drv.status, 200);
const deliv = await call('POST', '/api/orders', { type: 'delivery', zoneId, customerId: custId, deliveryAddress: 'شارع ٩' }, tok);
await call('POST', `/api/orders/${deliv.body.order.id}/items`, { itemId: tea.id, qty: 1 }, tok);
const delivFull = (await call('GET', '/api/orders/' + deliv.body.order.id, null, tok)).body.order;
eq('delivery: the zone fee is on the order', delivFull.delivery_fee, 20);
eq('delivery: the zone name comes back', delivFull.zone_name, 'المعادي');
const noFee = await call('POST', '/api/orders', { type: 'takeaway' }, tok);
await call('POST', `/api/orders/${noFee.body.order.id}/items`, { itemId: tea.id, qty: 1 }, tok);
const noFeeFull = (await call('GET', '/api/orders/' + noFee.body.order.id, null, tok)).body.order;
near('delivery: the fee is added on top of the total', delivFull.total - noFeeFull.total, 20, 0.02);
const assigned = await call('PATCH', '/api/orders/' + deliv.body.order.id, { driverId: drv.body.driver.id }, tok);
eq('delivery: the driver is assigned', assigned.body.order.driver_name, 'محمود');
const board = (await call('GET', '/api/delivery', null, tok)).body;
eq('delivery: the board shows the open delivery', board.orders.some((o) => o.id === deliv.body.order.id), true);
eq('delivery: the board lists the drivers', board.drivers.length >= 1, true);
const delivReceipt = receipt.buildReceiptModel(db, deliv.body.order.id);
check('delivery: the receipt prints the delivery line', delivReceipt.totals.some((t) => t.label === 'توصيل'), 'no delivery line');
check('delivery: the receipt names the driver', delivReceipt.meta.some((m) => m.label === 'درايفر' && m.value.includes('محمود')), 'no driver line');
const zoneDel = await call('DELETE', '/api/zones/' + zoneId, null, tok);
eq('zone: a zone used by an order is archived, not erased', zoneDel.body.archived, true);
const drvDel = await call('DELETE', '/api/drivers/' + drv.body.driver.id, null, tok);
eq('driver: deleting deactivates instead of erasing', drvDel.status, 200);
eq('driver: gone from the active list', (await call('GET', '/api/delivery', null, tok)).body.drivers.some((d) => d.id === drv.body.driver.id), false);

// reservations
const res = await call('POST', '/api/reservations', { name: 'سارة', phone: '01112223344', at: '2026-12-21 21:30:00', party: 4, tableId: 1 }, tok);
eq('reservation: created', res.status, 200);
const resId = res.body.reservation.id;
eq('reservation: no name refused', (await call('POST', '/api/reservations', { at: '2026-12-21 20:00:00' }, tok)).status, 400);
eq('reservation: listed for its day', (await call('GET', '/api/reservations?date=2026-12-21', null, tok)).body.reservations.length, 1);
const seat = await call('POST', `/api/reservations/${resId}/status`, { status: 'seated' }, tok);
eq('reservation: seated', seat.body.reservation.status, 'seated');
eq('reservation: seating holds the table', db.prepare('SELECT status FROM tables WHERE id=1').get().status, 'reserved');
await call('POST', `/api/reservations/${resId}/status`, { status: 'done' }, tok);
eq('reservation: finishing frees the table', db.prepare('SELECT status FROM tables WHERE id=1').get().status, 'free');
eq('reservation: an unknown status is refused', (await call('POST', `/api/reservations/${resId}/status`, { status: 'maybe' }, tok)).status, 400);
eq('reservation: time can be changed', (await call('PATCH', '/api/reservations/' + resId, { at: '2026-12-21 22:00:00' }, tok)).body.reservation.at, '2026-12-21 22:00:00');
eq('reservation: deleted', (await call('DELETE', '/api/reservations/' + resId, null, tok)).status, 200);

// roles and permissions
const roles = (await call('GET', '/api/roles', null, tok)).body;
eq('roles: five built-in roles', roles.roles.filter((r) => r.builtin).length, 5);
check('roles: the permission list is exposed', Object.keys(roles.perms).length >= 18, 'perms ' + Object.keys(roles.perms).length);
check('roles: the owner holds every permission', roles.roles.find((r) => r.name === 'owner').perms.length === Object.keys(roles.perms).length, 'owner perms');
const custom = await call('POST', '/api/roles', { name: 'مشرف صالة', perms: ['pos', 'tables', 'reservations', 'nonsense'] }, tok);
eq('roles: a custom role is created', custom.status, 200);
eq('roles: unknown permission keys are dropped', custom.body.role.perms.length, 3);
const waiterLogin = await call('POST', '/api/login', { userId: 4, pin: '4444' });
eq('roles: the waiter logs in', waiterLogin.status, 200);
const wtok2 = waiterLogin.body.token;
eq('roles: a waiter cannot read the reports', (await call('GET', '/api/reports/summary', null, wtok2)).status, 403);
check('roles: the refusal names the missing permission', (await call('GET', '/api/reports/summary', null, wtok2)).body.error.includes('التقارير'), 'message');
eq('roles: a waiter still sees the menu', (await call('GET', '/api/menu', null, wtok2)).status, 200);
eq('roles: a waiter still opens an order', (await call('POST', '/api/orders', { type: 'takeaway' }, wtok2)).status, 200);
eq('roles: a waiter cannot change the settings', (await call('PATCH', '/api/settings', { tax_rate: 5 }, wtok2)).status, 403);
eq('roles: a waiter cannot reach the licence', (await call('GET', '/api/license', null, wtok2)).status, 403);
await call('PATCH', '/api/users/4', { role_id: custom.body.role.id }, tok);
eq('roles: a user can be moved to another role', db.prepare('SELECT role_id FROM users WHERE id=4').get().role_id, custom.body.role.id);
eq('roles: the new role takes effect (reports still blocked)', (await call('GET', '/api/reports/summary', null, wtok2)).status, 403);
eq('roles: the owner is never locked out', (await call('GET', '/api/reports/summary', null, tok)).status, 200);
eq('roles: a built-in role cannot be deleted', (await call('DELETE', '/api/roles/' + roles.roles.find((r) => r.name === 'owner').id, null, tok)).status, 400);
eq('roles: a role with users cannot be deleted', (await call('DELETE', '/api/roles/' + custom.body.role.id, null, tok)).status, 400);
await call('PATCH', '/api/users/4', { role_id: null }, tok);
const custom2 = await call('POST', '/api/roles', { name: 'مطبخ مساعد', perms: ['kitchen'] }, tok);
eq('roles: an unused custom role deletes cleanly', (await call('DELETE', '/api/roles/' + custom2.body.role.id, null, tok)).status, 200);

// backup
const backup = await call('POST', '/api/backup', null, tok);
eq('backup: written', backup.status, 200);
check('backup: the file has content', backup.body.backup.bytes > 1000, 'bytes ' + backup.body.backup.bytes);
eq('backup: listed', (await call('GET', '/api/backup', null, tok)).body.backups.length >= 1, true);

// settings drive the loyalty rate
await call('PATCH', '/api/settings', { loyalty_earn_per: 1 }, tok);
const pointsBefore = (await call('GET', '/api/customers/' + custId, null, tok)).body.customer.points;
const co4 = await call('POST', '/api/orders', { type: 'takeaway', customerId: custId }, tok);
await call('POST', `/api/orders/${co4.body.order.id}/items`, { itemId: tea.id, qty: 2 }, tok);
const pay4 = await call('POST', `/api/orders/${co4.body.order.id}/pay`, { method: 'cash', print: false }, tok);
const pointsAfter = (await call('GET', '/api/customers/' + custId, null, tok)).body.customer.points;
near('settings: the earn rate drives the points', pointsAfter - pointsBefore, Math.floor(pay4.body.order.total), 1);
await call('PATCH', '/api/settings', { loyalty_earn_per: 10 }, tok);
"""
p = 'tests/run.mjs'
s = open(p, encoding='utf-8').read()
anchor = "server.close();\n\n// ------------------------------------------------------------------ summary"
assert anchor in s
s = s.replace(anchor, tests_block + "\n" + anchor, 1)
open(p, 'w', encoding='utf-8').write(s)
print('tests added')
