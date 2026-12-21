// Re-shoots scene 5 (tables with real state + right-click menu) and scene 6 (kitchen
// with tickets in different states, one moving from preparing to ready), both against
// a demo database that has a trading day in it.
import path from 'node:path';
import { Rec, startScreen, stopScreen, sleep } from './recorder.mjs';
const ROOT = path.resolve(import.meta.dirname, '..', '..');
const CLIPS = path.join(ROOT, 'clips');

const { prof } = await startScreen();
const rec = new Rec({ port: 4491, dbFile: '/tmp/scene56.db', profile: prof });
await rec.boot('#/tables');
const base = `http://127.0.0.1:${rec.port}`;
const api = (p, opt = {}) => fetch(base + p + '?t=' + rec.token, { headers: { 'content-type': 'application/json' }, ...opt })
  .then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(p + ' ' + JSON.stringify(j).slice(0, 160)); return j; });

// ---- put a day in the database through the app's own API
const menu = await api('/api/menu');
const items = menu.categories.flatMap((c) => c.items).filter((i) => i.active !== 0);
const tables = (await api('/api/tables')).tables;
const zones = (await api('/api/zones').catch(() => ({ zones: [] }))).zones || [];
const db = rec.db;
const p2 = (x) => String(x).padStart(2, '0');
const at = (minAgo) => { const d = new Date(Date.now() - minAgo * 60000); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`; };
const plan = [
  { type: 'dine_in', table: 2, guests: 2, lines: 3, minAgo: 96 },
  { type: 'dine_in', table: 3, guests: 4, lines: 5, minAgo: 74 },
  { type: 'dine_in', table: 5, guests: 1, lines: 2, minAgo: 51 },
  { type: 'dine_in', table: 8, guests: 3, lines: 4, minAgo: 33 },
  { type: 'takeaway', guests: 1, lines: 2, minAgo: 21 },
  { type: 'delivery', guests: 1, lines: 3, minAgo: 14, zone: true },
];
let k = 0;
const made = [];
for (const p of plan) {
  const tbl = p.table ? tables.find((t) => t.id === p.table) : null;
  const zone = p.zone ? (zones[0] || null) : null;
  const o = await api('/api/orders', { method: 'POST', body: JSON.stringify({ type: p.type, tableId: tbl ? tbl.id : null, guests: p.guests, zoneId: zone ? zone.id : null }) });
  const id = o.order.id;
  for (let j = 0; j < p.lines; j++) {
    const it = items[(k + j * 5) % items.length];
    await api('/api/orders/' + id + '/items', { method: 'POST', body: JSON.stringify({ itemId: it.id, qty: 1 + (j % 2) }) });
  }
  await api('/api/orders/' + id + '/send', { method: 'POST', body: '{}' });
  db.prepare('UPDATE orders SET created_at=? WHERE id=?').run(at(p.minAgo), id);
  db.prepare("UPDATE order_items SET created_at=?, sent_at=? WHERE order_id=? AND status='sent'").run(at(p.minAgo), at(p.minAgo), id);
  made.push(id); k += 3;
}
// two of the day's bills are already paid, so the day has revenue behind it
for (const id of made.slice(0, 2)) {
  const o = (await api('/api/orders/' + id)).order;
  await api('/api/orders/' + id + '/pay', { method: 'POST', body: JSON.stringify({ method: 'cash', amount: o.total, tendered: o.total, print: false }) });
  db.prepare('UPDATE orders SET created_at=?, closed_at=? WHERE id=?').run(at(190), at(180), id);
  db.prepare('UPDATE payments SET created_at=? WHERE order_id=?').run(at(180), id);
}
// kitchen: the two oldest open orders are already on the stove
const tickets = db.prepare(`SELECT oi.id, oi.order_id FROM order_items oi JOIN orders o ON o.id=oi.order_id
  WHERE o.status='open' AND oi.status='sent' ORDER BY oi.id`).all();
for (const t of tickets) if (made.slice(2, 4).includes(t.order_id)) db.prepare("UPDATE order_items SET status='preparing' WHERE id=?").run(t.id);
const stat = {
  open: (await api('/api/orders-list')).orders.length,
  occupied: db.prepare("SELECT COUNT(*) c FROM tables WHERE status='occupied'").get().c,
  kitchen: (await api('/api/kitchen')).tickets.reduce((a, x) => (a[x.status] = (a[x.status] || 0) + 1, a), {}),
};
console.log('DB', JSON.stringify(stat));

const cardPoint = (needle) => rec.js(`(() => {
  const els=[...document.querySelectorAll('div')].filter(e=>{const t=(e.innerText||'').trim(); return t.includes(${JSON.stringify(needle)}) && t.length<90 && e.offsetParent!==null;});
  const el=els.sort((a,b)=>(a.innerText||'').length-(b.innerText||'').length)[0];
  if(!el) return null; const b=el.getBoundingClientRect();
  return {x:Math.round(b.left+b.width/2),y:Math.round(b.top+b.height/2),txt:(el.innerText||'').trim()};
})()`);

// ---- scene 5: the floor, then the right-click menu on a busy table
await rec.goto('#/tables', 2200);
const card = await cardPoint('مشغول');
console.log('CARD', JSON.stringify(card));
if (!card) throw new Error('no busy table card found');
await rec.startCapture(path.join(CLIPS, 'shot-05.mp4'));
await sleep(900);
await rec.move(card.x, card.y, { steps: 26, ms: 900 });
await sleep(900);
await rec.move(card.x + 4, card.y + 2, { steps: 6, ms: 260 });
await sleep(500);
await rec.rightClickText(card.txt.split('\n').slice(0, 3).join('\n'), { tag: 'div' });
await sleep(1400);
console.log('MENU', (await rec.js(`[...document.querySelectorAll('div')].map(e=>(e.innerText||'').trim()).filter(t=>t&&t.length<120&&/طلب|تحصيل|نقل|إلغاء|تعديل/.test(t)).slice(0,6).join(' || ')`)));
await rec.move(card.x + 70, card.y + 60, { steps: 14, ms: 600 });
await sleep(1200);
await rec.move(card.x + 70, card.y + 110, { steps: 10, ms: 500 });
await sleep(1500);
await rec.key('Escape');
await sleep(700);
const s5 = await rec.stopCapture();
console.log('SCENE5', JSON.stringify(s5));

// ---- scene 6: the kitchen queue, one ticket moving from preparing to ready
await rec.goto('#/kitchen', 2600);
const startBtn = await rec.rectByText('ابدأ التجهيز', { tag: 'button' });
console.log('STARTBTN', JSON.stringify(startBtn));
await rec.startCapture(path.join(CLIPS, 'shot-06.mp4'));
await sleep(1200);
await rec.move(startBtn.x, startBtn.y, { steps: 24, ms: 800 });
await sleep(900);
await rec.click(startBtn.x, startBtn.y);
await sleep(2200);
const readyBtn = await rec.rectByText('جاهز', { tag: 'button' });
console.log('READYBTN', JSON.stringify(readyBtn));
if (readyBtn) { await rec.move(readyBtn.x, readyBtn.y, { steps: 18, ms: 700 }); await sleep(900); await rec.click(readyBtn.x, readyBtn.y); }
await sleep(2200);
const tabs = await rec.js(`[...document.querySelectorAll('div,button')].map(e=>(e.innerText||'').trim()).filter(t=>/^جاهز \\d|^بيتجهز \\d|^جديد \\d/.test(t)).slice(0,3).join(' | ')`);
console.log('TABS', tabs);
await sleep(900);
const s6 = await rec.stopCapture();
console.log('SCENE6', JSON.stringify(s6));
await rec.shutdown(); await stopScreen(); process.exit(0);
