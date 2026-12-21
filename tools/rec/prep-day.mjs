// Builds a demo database with a full trading day: paid invoices from the morning and
// afternoon, a busy floor of open tables, and kitchen tickets spread across sent/preparing/ready.
import fs from 'node:fs';
import { serve } from './serve.mjs';

const DB = '/tmp/day-demo.db';
try { fs.rmSync(DB, { force: true }); } catch {}
const s = await serve({ port: 4480, dbFile: DB });
const db = s.db;
const base = 'http://127.0.0.1:4480', t = s.token;
const api = (p, opt = {}) => fetch(base + p + '?t=' + t, {
  headers: { 'content-type': 'application/json' }, ...opt,
}).then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(p + ' -> ' + JSON.stringify(j)); return j; });

const menu = await api('/api/menu');
const items = menu.categories.flatMap((c) => c.items).filter((i) => i.active !== 0);
const byName = (n) => items.find((i) => i.name === n);
const pick = (names) => names.map(byName).filter(Boolean);
const tables = (await api('/api/tables')).tables;
const zones = (await api('/api/zones').catch(() => ({ zones: [] }))).zones || [];
const customers = (await api('/api/customers').catch(() => ({ customers: [] }))).customers || [];

const local = (d) => {
  const p = (x) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
};
const now = new Date();
const at = (minAgo) => local(new Date(now.getTime() - minAgo * 60000));

const dishes = pick(['شاي', 'قهوة تركي', 'كابتشينو', 'عصير برتقال', 'مياه معدنية', 'كرواسون', 'توست', 'ساندوتش جبنة',
  'كفتة مشوية', 'فراخ مشوية (نص)', 'طاجن بطاطس باللحمة', 'شيش طاووق', 'بيتزا مارجريتا', 'برجر لحم', 'مكرونة بشاميل', 'سلطة خضراء']);
if (!dishes.length) throw new Error('no dishes matched the demo menu');

async function newOrder({ type = 'dine_in', tableId = null, guests = 2, zoneId = null, driverId = null, customerId = null }) {
  const o = await api('/api/orders', { method: 'POST', body: JSON.stringify({ type, tableId, guests, zoneId, driverId, customerId }) });
  return o.order.id;
}
async function addLines(id, count, seedIdx) {
  for (let k = 0; k < count; k++) {
    const it = dishes[(seedIdx + k * 3) % dishes.length];
    await api('/api/orders/' + id + '/items', { method: 'POST', body: JSON.stringify({ itemId: it.id, qty: 1 + (k % 2) }) });
  }
}
async function send(id) { return api('/api/orders/' + id + '/send', { method: 'POST', body: '{}' }); }
async function pay(id, method = 'cash') {
  const o = (await api('/api/orders/' + id)).order;
  return api('/api/orders/' + id + '/pay', { method: 'POST', body: JSON.stringify({ method, amount: o.total, tendered: o.total, print: false }) });
}
function retime(id, whenStr) {
  db.prepare('UPDATE orders SET created_at=? WHERE id=?').run(whenStr, id);
  db.prepare('UPDATE order_items SET created_at=?, sent_at=? WHERE order_id=? AND status<>\'void\'').run(whenStr, whenStr, id);
  db.prepare('UPDATE payments SET created_at=? WHERE order_id=?').run(whenStr, id);
  db.prepare('UPDATE orders SET closed_at=? WHERE id=?').run(whenStr, id);
}

// ---- the morning and early afternoon: invoices already closed, so reports and the
// dashboard have a day behind them rather than an empty screen
const paidPlan = [
  { type: 'dine_in', table: 1, guests: 2, lines: 4, minAgo: 330, method: 'cash' },
  { type: 'dine_in', table: 4, guests: 4, lines: 5, minAgo: 265, method: 'card' },
  { type: 'takeaway', guests: 1, lines: 2, minAgo: 200, method: 'cash' },
  { type: 'delivery', guests: 1, lines: 3, minAgo: 150, method: 'card' },
  { type: 'dine_in', table: 7, guests: 3, lines: 4, minAgo: 105, method: 'cash' },
];
let seedIdx = 0;
for (const p of paidPlan) {
  const tbl = p.table ? tables.find((x) => x.id === p.table) : null;
  const zone = p.type === 'delivery' ? zones[0] : null;
  const id = await newOrder({ type: p.type, tableId: tbl ? tbl.id : null, guests: p.guests, zoneId: zone ? zone.id : null, customerId: customers[0] ? customers[0].id : null });
  await addLines(id, p.lines, seedIdx); seedIdx += 2;
  await send(id);
  await pay(id, p.method);
  retime(id, at(p.minAgo));
}

// ---- the current rush: occupied tables, a takeaway and a delivery still on the way
const openPlan = [
  { type: 'dine_in', table: 2, guests: 2, lines: 3, minAgo: 74 },
  { type: 'dine_in', table: 3, guests: 4, lines: 5, minAgo: 61 },
  { type: 'dine_in', table: 5, guests: 1, lines: 2, minAgo: 43 },
  { type: 'dine_in', table: 8, guests: 3, lines: 4, minAgo: 28 },
  { type: 'takeaway', guests: 1, lines: 2, minAgo: 19 },
  { type: 'delivery', guests: 1, lines: 3, minAgo: 12, zone: 1 },
];
const openIds = [];
for (const p of openPlan) {
  const tbl = p.table ? tables.find((x) => x.id === p.table) : null;
  const zone = p.type === 'delivery' ? zones[1] || zones[0] : null;
  const id = await newOrder({ type: p.type, tableId: tbl ? tbl.id : null, guests: p.guests, zoneId: zone ? zone.id : null });
  await addLines(id, p.lines, seedIdx); seedIdx += 3;
  await send(id);
  db.prepare('UPDATE orders SET created_at=? WHERE id=?').run(at(p.minAgo), id);
  db.prepare("UPDATE order_items SET created_at=?, sent_at=? WHERE order_id=? AND status='sent'").run(at(p.minAgo), at(p.minAgo), id);
  openIds.push(id);
}

// ---- kitchen states: tickets waiting, two being cooked, one plated and waiting for the runner
const tickets = db.prepare(`SELECT oi.id, oi.order_id FROM order_items oi JOIN orders o ON o.id=oi.order_id
  WHERE o.status='open' AND oi.status='sent' ORDER BY oi.id`).all();
const setStatus = (id, st) => db.prepare('UPDATE order_items SET status=? WHERE id=?').run(st, id);
// the two oldest orders are the ones already on the stove
const busyOrders = openIds.slice(0, 2);
const readyOrder = openIds[2];
for (const tk of tickets) {
  if (busyOrders.includes(tk.order_id)) setStatus(tk.id, 'preparing');
}
const readyLines = db.prepare("SELECT id FROM order_items WHERE order_id=? AND status='preparing' ORDER BY id").all(readyOrder);
for (const l of readyLines.slice(0, 2)) setStatus(l.id, 'ready');
if (!readyLines.length) {
  const any = db.prepare("SELECT id FROM order_items WHERE order_id=? ORDER BY id LIMIT 2").all(readyOrder);
  for (const l of any) setStatus(l.id, 'ready');
}

const open = (await api('/api/orders-list')).orders;
const kit = (await api('/api/kitchen')).tickets;
const paid = db.prepare("SELECT COUNT(*) c, ROUND(SUM(total),2) s FROM orders WHERE status='paid'").get();
console.log(JSON.stringify({
  open_orders: open.length,
  occupied_tables: db.prepare("SELECT COUNT(*) c FROM tables WHERE status='occupied'").get().c,
  paid_today: paid,
  kitchen: kit.reduce((a, x) => (a[x.status] = (a[x.status] || 0) + 1, a), {}),
  open: open.map((o) => `${o.number} ${o.type} ${o.table_name || ''} ${o.total}`),
}, null, 1));
s.server.close();
process.exit(0);
