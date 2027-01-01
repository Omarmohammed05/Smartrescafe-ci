// Regression test for the 2027-01-01 sale blockers. Fresh empty DB, test data only.
// LIVE=1 also runs the public-worker cycle (push menu, order from outside, order while
// the app is closed, reopen and drain) against the deployed menu worker.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const LIVE = process.env.LIVE === '1';
const PORT = 4197;
const B = `http://127.0.0.1:${PORT}`;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rescafe-fix-'));
const dbFile = path.join(dir, 'test.db');
let tok = '';
let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { if (cond) { pass++; console.log('PASS', name); } else { fail++; console.log('FAIL', name, extra); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function req(method, p, body, auth = true) {
  const r = await fetch(B + p, { method, headers: { 'content-type': 'application/json', ...(auth && tok ? { 'x-token': tok } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t.slice(0, 300); }
  return { s: r.status, j };
}
function startServer() {
  const child = spawn('node', ['app/server/standalone.js'], {
    cwd: process.cwd(),
    env: { ...process.env, PORT: String(PORT), SRCF_DB: dbFile, SRCF_EMPTY: '1', SRCF_HOST: '127.0.0.1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stderr.on('data', (d) => process.stderr.write('[server] ' + d));
  return child;
}
async function waitUp() {
  for (let i = 0; i < 50; i++) { try { const r = await fetch(B + '/api/license'); if (r.status) return; } catch {} await sleep(300); }
  throw new Error('server did not start');
}

let server = startServer();
await waitUp();
let r = await req('POST', '/api/setup', { shopName: 'كافيه اختبار إصلاح', ownerName: 'مالك اختبار', pin: '1234' }, false);
tok = r.j.token;
ok('fresh setup', r.s === 200 && !!tok, JSON.stringify(r.j).slice(0, 200));
r = await req('POST', '/api/categories', { name: 'مشروبات' });
const cat = r.j.category.id;
r = await req('POST', '/api/items', { category_id: cat, name: 'قهوة اختبار', price: 50, cost: 15 });
const coffee = r.j.item.id;
r = await req('POST', '/api/items', { category_id: cat, name: 'شاي اختبار', price: 20, cost: 5 });
const tea = r.j.item.id;

// Blocker 1: public link exists from a fresh install, no URL typing
r = await req('GET', '/api/online/state');
ok('fresh install has public base', /smartrescafe-menu\.gym-software\.workers\.dev/.test(r.j.base || ''), JSON.stringify(r.j));
ok('fresh install has public link', /\/m\/[a-f0-9]+/.test(r.j.link || ''), r.j.link);
const pubLink = r.j.link;
const otok = pubLink.split('/m/')[1];

await req('PATCH', '/api/settings', { online_ordering: true });
await sleep(1500);
r = await req('GET', '/api/online/state');
console.log('online state after enable:', JSON.stringify(r.j));
if (LIVE) {
  ok('menu pushed to public worker', !!r.j.last_push && !r.j.last_push_error, JSON.stringify(r.j));
  const pub = await (await fetch(pubLink.replace('/m/', '/api/menu/'))).json();
  ok('public menu reachable from outside', Array.isArray(pub.items) && pub.items.length === 2, JSON.stringify(pub).slice(0, 300));
}

// Blockers 3+4+5: local customer order, delivery, tax, kitchen
r = await req('POST', `/api/menu/${otok}/order`, { client_ref: 'fix-1', type: 'delivery', name: 'عميل اختبار', phone: '01000000000', address: 'شارع الاختبار 1', lines: [{ itemId: coffee, qty: 2 }, { itemId: tea, qty: 1 }] }, false);
ok('online delivery order accepted', r.s === 200, JSON.stringify(r.j).slice(0, 300));
ok('online total includes 14% tax (120 -> 136.8)', r.j.order && Math.abs(r.j.order.total - 136.8) < 0.01, JSON.stringify(r.j.order));
const onlineId = r.j.order.id;
r = await req('GET', '/api/kitchen');
ok('online order reaches kitchen screen', (r.j.tickets || []).some((t) => t.order_id === onlineId), JSON.stringify(r.j).slice(0, 300));
r = await req('GET', `/api/orders/${onlineId}`);
ok('delivery address + name stored', r.j.order.delivery_address === 'شارع الاختبار 1' && /عميل اختبار/.test(r.j.order.notes || ''), JSON.stringify(r.j.order).slice(0, 300));
r = await req('POST', `/api/menu/${otok}/order`, { client_ref: 'fix-noaddr', type: 'delivery', name: 'x', phone: '01000000000', lines: [{ itemId: tea, qty: 1 }] }, false);
ok('delivery without address refused', r.s === 400, JSON.stringify(r.j));

// POS same items, same total
r = await req('POST', '/api/orders', { type: 'takeaway' });
const posId = r.j.order.id;
await req('POST', `/api/orders/${posId}/items`, { itemId: coffee, qty: 2 });
r = await req('POST', `/api/orders/${posId}/items`, { itemId: tea, qty: 1 });
ok('POS total matches website total', Math.abs(r.j.order.total - 136.8) < 0.01, JSON.stringify(r.j.order.total));

// Blocker 2: pay with no printer, overpay
r = await req('POST', `/api/orders/${posId}/pay`, { method: 'cash', amount: 200, tendered: 200 });
ok('payment succeeds without printer (no 500)', r.s === 200, r.s + ' ' + JSON.stringify(r.j).slice(0, 300));
ok('change calculated (200 - 136.8 = 63.2)', Math.abs((r.j.change || 0) - 63.2) < 0.01, JSON.stringify(r.j.change));
ok('print failure is a warning, not an error', !!r.j.print_warning, JSON.stringify(r.j.print));
r = await req('GET', `/api/orders/${posId}`);
ok('order paid with change_due stored', r.j.order.status === 'paid' && Math.abs(r.j.order.change_due - 63.2) < 0.01, JSON.stringify(r.j.order).slice(0, 200));

if (LIVE) {
  // order from outside the local network through the public worker
  const ref1 = 'fix-live-' + Date.now().toString(36);
  let pr = await fetch(pubLink.replace('/m/', '/api/menu/') + '/order', { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ client_ref: ref1, name: 'عميل خارجي', phone: '01000000001', type: 'pickup', items: [{ id: coffee, qty: 1 }], lines: [{ itemId: coffee, qty: 1 }] }) });
  ok('public order accepted by worker', pr.ok, pr.status + ' ' + (await pr.text()).slice(0, 200));
  let found = null;
  for (let i = 0; i < 20 && !found; i++) {
    await sleep(1000);
    const k = await req('GET', '/api/kitchen');
    found = (k.j.tickets || []).find((t) => t.name === 'قهوة اختبار' && t.order_id !== onlineId);
  }
  ok('public order drained into POS kitchen', !!found, JSON.stringify(found));

  // order while the app is closed, then reopen
  server.kill('SIGTERM'); await sleep(800);
  const ref2 = 'fix-closed-' + Date.now().toString(36);
  pr = await fetch(pubLink.replace('/m/', '/api/menu/') + '/order', { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ client_ref: ref2, name: 'عميل والبرنامج مقفول', phone: '01000000002', type: 'delivery', address: 'عنوان اختبار 2', items: [{ id: tea, qty: 3 }], lines: [{ itemId: tea, qty: 3 }] }) });
  ok('order while app closed accepted by worker', pr.ok, String(pr.status));
  server = startServer(); await waitUp();
  r = await req('POST', '/api/login', { pin: '1234' }, false).catch(() => null);
  if (r && r.j && r.j.token) tok = r.j.token;
  let found2 = null;
  for (let i = 0; i < 25 && !found2; i++) {
    await sleep(1000);
    const list = await req('GET', '/api/orders-list');
    const orders = list.j.orders || list.j || [];
    found2 = (Array.isArray(orders) ? orders : []).find((o) => /والبرنامج مقفول/.test(o.notes || ''));
    if (!found2) { const k = await req('GET', '/api/kitchen'); found2 = (k.j.tickets || []).find((t) => t.name === 'شاي اختبار' && t.qty === 3); }
  }
  ok('closed-app order arrives after reopen', !!found2, JSON.stringify(found2).slice(0, 300));
}

server.kill('SIGTERM');
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
