p = 'tools/cdp-shot.mjs'
s = open(p, encoding='utf-8').read()
anchor = """await shot('30-pos-photos'); made.push('30-pos-photos');"""
assert anchor in s
extra = anchor + r"""

// ---- phase 1: customers and loyalty, bookings, delivery, roles, settings, points at the till
await goto('#/customers', 1700);
await shot('31-customers'); made.push('31-customers');
await rightClickText('[data-entity^="customer:"]', 'منى');
await shot('32-ctx-customer'); made.push('32-ctx-customer');
const stmtOpen = await clickMenu('كشف الحساب');
await shot('33-customer-statement'); made.push('33-customer-statement opened=' + stmtOpen);
await evaluate(`document.querySelector('#modal-root').innerHTML=''; 1`);

await goto('#/reservations', 1700);
await shot('34-reservations'); made.push('34-reservations');

await goto('#/delivery', 1700);
await shot('35-delivery'); made.push('35-delivery');

await goto('#/roles', 1700);
await shot('36-roles'); made.push('36-roles');

await goto('#/settings', 1700);
await shot('37-settings'); made.push('37-settings');

// points at the till: an order for a customer who has points, payment dialog open with points applied
const pid = await evaluate(`(async () => {
  const h = { 'content-type': 'application/json', 'x-token': S.token };
  const c = (await fetch('/api/customers', { headers: { 'x-token': S.token } }).then((x) => x.json())).customers.find((x) => x.points > 50);
  const r = await fetch('/api/orders', { method: 'POST', headers: h, body: JSON.stringify({ type: 'takeaway', customerId: c.id }) }).then((x) => x.json());
  const it = (await fetch('/api/menu', { headers: { 'x-token': S.token } }).then((x) => x.json())).items[0];
  await fetch('/api/orders/' + r.order.id + '/items', { method: 'POST', headers: h, body: JSON.stringify({ itemId: it.id, qty: 2 }) });
  return r.order.id;
})()`);
await goto('#/order/' + pid, 1900);
await evaluate(`document.querySelector('[data-act="pay"]').click(); 1`);
await sleep(1000);
await evaluate(`(() => { const i = document.querySelector('#pay-points'); if (i) { i.value = '20'; i.dispatchEvent(new Event('input')); } return true; })()`);
await sleep(500);
await shot('38-pay-points'); made.push('38-pay-points');
await evaluate(`document.querySelector('#modal-root').innerHTML=''; 1`);

// a role that may not open the reports: the app refuses it and says which permission is missing
const waiterLogin = await fetch(`http://127.0.0.1:${PORT}/api/login`, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ userId: 4, pin: '4444' }),
}).then((x) => x.json());
await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/?t=${waiterLogin.token}#/reports` });
await sleep(2800);
await shot('39-role-blocked'); made.push('39-role-blocked');"""
s = s.replace(anchor, extra, 1)
open(p, 'w', encoding='utf-8').write(s)
print('shots extended')
