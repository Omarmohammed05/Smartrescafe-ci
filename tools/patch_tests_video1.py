p = 'tests/run.mjs'
s = open(p, encoding='utf-8').read()
anchor = "console.log(`\\n${pass} passed, ${fail} failed`);"
assert anchor in s

block = r"""
// ------------------------------------------------------------------ home dashboard, order types, number pad
const dash0 = await call('GET', '/api/dashboard', null, tok);
eq('dashboard: reachable', dash0.status, 200);
check('dashboard: six counters', Object.keys(dash0.body.counts).length === 6, JSON.stringify(Object.keys(dash0.body.counts)));
check('dashboard: today strip has the drawer figures',
  ['sales', 'cash', 'credit', 'credit_settled', 'purchases', 'expenses'].every((k) => typeof dash0.body.today[k] === 'number'), 'missing key');

const openBefore = dash0.body.counts.unpaid;
const dOrder = await call('POST', '/api/orders', { type: 'dine_in', tableId: freeTable.id, guests: 2 }, tok);
await call('POST', `/api/orders/${dOrder.body.order.id}/items`, { itemId: tea.id, qty: 2 }, tok);
const dash1 = await call('GET', '/api/dashboard', null, tok);
eq('dashboard: an open order raises the unpaid counter', dash1.body.counts.unpaid, openBefore + 1);
const unpaidList = await call('GET', '/api/dashboard/list?of=unpaid', null, tok);
check('dashboard: the unpaid list carries the order', unpaidList.body.rows.some((r) => r.id === dOrder.body.order.id), 'not listed');

// the type tabs change the charges and free the table
const asDine = (await call('GET', '/api/orders/' + dOrder.body.order.id, null, tok)).body.order;
check('type: a sit-down order carries service', asDine.service_total > 0, 'service ' + asDine.service_total);
const asTake = (await call('PATCH', '/api/orders/' + dOrder.body.order.id, { type: 'takeaway' }, tok)).body.order;
eq('type: takeaway drops the service charge', asTake.service_total, 0);
eq('type: takeaway frees the table', db.prepare('SELECT status FROM tables WHERE id=?').get(freeTable.id).status, 'free');
eq('type: takeaway clears the table from the order', asTake.table_id, null);
const zoneForType = db.prepare('SELECT id, fee FROM zones WHERE active=1 LIMIT 1').get();
const asDeliv = (await call('PATCH', '/api/orders/' + dOrder.body.order.id, { type: 'delivery', zoneId: zoneForType.id, deliveryAddress: 'شارع ٥' }, tok)).body.order;
eq('type: switching to delivery adds the zone fee', asDeliv.delivery_fee, zoneForType.fee);
eq('type: an unknown type is refused', (await call('PATCH', '/api/orders/' + dOrder.body.order.id, { type: 'teleport' }, tok)).status, 400);
await call('PATCH', '/api/orders/' + dOrder.body.order.id, { type: 'dine_in' }, tok);

// the number pad: qty, price, line discount
const line = (await call('GET', '/api/orders/' + dOrder.body.order.id, null, tok)).body.order.items[0];
const qtyUp = (await call('PATCH', '/api/order-items/' + line.id, { qty: 3 }, tok)).body.order;
near('pad: qty key sets the quantity', qtyUp.items.find((i) => i.id === line.id).line_total, line.unit_price * 3, 0.02);
const priced = (await call('PATCH', '/api/order-items/' + line.id, { unit_price: 12 }, tok)).body.order;
near('pad: price key sets the unit price', priced.items.find((i) => i.id === line.id).line_total, 36, 0.02);
const discounted = (await call('PATCH', '/api/order-items/' + line.id, { discount: 6 }, tok)).body.order;
near('pad: discount key comes off the line', discounted.items.find((i) => i.id === line.id).line_total, 30, 0.02);
near('pad: the order subtotal follows the line', discounted.subtotal, 30, 0.02);
const capped = (await call('PATCH', '/api/order-items/' + line.id, { discount: 9999 }, tok)).body.order;
near('pad: a discount cannot exceed the line', capped.items.find((i) => i.id === line.id).line_total, 0, 0.02);
await call('PATCH', '/api/order-items/' + line.id, { discount: 0, unit_price: 25 }, tok);

// complaints feed the dashboard counter and can be closed
const comp = await call('POST', '/api/complaints', { name: 'عميل', phone: '0100', text: 'الطلب اتأخر' }, tok);
eq('complaints: created', comp.status, 200);
eq('complaints: empty text refused', (await call('POST', '/api/complaints', { name: 'x' }, tok)).status, 400);
const dashC = await call('GET', '/api/dashboard', null, tok);
eq('complaints: counted on the dashboard', dashC.body.counts.complaints >= 1, true);
eq('complaints: listed for the counter', (await call('GET', '/api/dashboard/list?of=complaints', null, tok)).body.rows.length >= 1, true);
const closed = await call('PATCH', '/api/complaints/' + comp.body.complaint.id, { status: 'closed', resolution: 'اعتذرنا وخصمنا' }, tok);
eq('complaints: can be closed', closed.body.complaint.status, 'closed');
eq('complaints: closed ones leave the open counter',
  (await call('GET', '/api/dashboard', null, tok)).body.counts.complaints, dashC.body.counts.complaints - 1);
eq('complaints: deleted', (await call('DELETE', '/api/complaints/' + comp.body.complaint.id, null, tok)).status, 200);

// cash expenses show in the today strip
const exp = await call('POST', '/api/expenses', { amount: 45.5, category: 'نقل', note: 'تاكسي' }, tok);
eq('expenses: recorded', exp.status, 200);
eq('expenses: a zero amount is refused', (await call('POST', '/api/expenses', { amount: 0 }, tok)).status, 400);
const dashE = await call('GET', '/api/dashboard', null, tok);
near('expenses: counted in today cash out', dashE.body.today.expenses, 45.5, 0.02);
const expList = await call('GET', '/api/expenses', null, tok);
near('expenses: listed with a total', expList.body.total, 45.5, 0.02);
eq('expenses: deleted', (await call('DELETE', '/api/expenses/' + exp.body.expense.id, null, tok)).status, 200);
near('expenses: gone from today', (await call('GET', '/api/dashboard', null, tok)).body.today.expenses, 0, 0.02);

// the riders counter means free riders, not every rider
const riders = await call('GET', '/api/dashboard/list?of=riders', null, tok);
eq('dashboard: riders list is reachable', riders.status, 200);
check('dashboard: an assigned rider is not listed as available',
  riders.body.rows.every((r) => r.id !== drv.body.driver.id), 'assigned rider still listed');

await call('POST', `/api/orders/${dOrder.body.order.id}/void`, { reason: 'اختبار' }, tok).catch(() => {});
"""

s = s.replace(anchor, block + "\n" + anchor, 1)
open(p, 'w', encoding='utf-8').write(s)
print('video-1 tests added')
