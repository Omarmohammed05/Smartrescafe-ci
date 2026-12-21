// Scene 5 + 6 re-shoot, single run (serve() reseeds the db on every boot, so the day has to be
// built and both scenes filmed in one process).
//   scene 5: busy floor, hover across the tiles, then the app's OWN right-click menu on a table
//   scene 6: kitchen with tickets in all three states, one advancing preparing -> ready
import path from 'node:path';
import { Rec, startScreen, stopScreen, sleep, x } from './recorder.mjs';
const ROOT = path.resolve(import.meta.dirname, '..', '..');
const CLIPS = path.join(ROOT, 'clips');

const { prof } = await startScreen();
const rec = new Rec({ port: 4496, dbFile: '/tmp/scene56d.db', profile: prof });
await rec.boot('#/tables');
const base = `http://127.0.0.1:${rec.port}`;
const api = (p, opt = {}) => fetch(base + p + '?t=' + rec.token, { headers: { 'content-type': 'application/json' }, ...opt })
  .then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(p + ' ' + JSON.stringify(j).slice(0, 160)); return j; });
const shot = (f) => x(`scrot -o /downloads/${f}`);

const menu = await api('/api/menu');
const items = menu.categories.flatMap((c) => c.items).filter((i) => i.active !== 0);
const tdata = await api('/api/tables');
const tables = tdata.tables;
const areas = tdata.areas;
const byArea = {};
for (const t of tables) { const a = areas.find((v) => v.id === t.area_id); const k = a ? a.name : '(none)'; (byArea[k] = byArea[k] || []).push(t); }
const target = Object.entries(byArea).sort((a, b) => b[1].length - a[1].length)[0];
const areaName = target[0];
const areaTables = target[1];
console.log('AREAS', JSON.stringify(Object.fromEntries(Object.entries(byArea).map(([k, v]) => [k, v.length]))), 'TARGET', areaName);

const db = rec.db;
const p2 = (v) => String(v).padStart(2, '0');
const at = (m) => { const d = new Date(Date.now() - m * 60000); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`; };

const made = [];
let k = 0;
const openOrder = async ({ table, type = 'dine_in', guests = 2, lines = 3, minAgo = 40 }) => {
  const o = await api('/api/orders', { method: 'POST', body: JSON.stringify({ type, tableId: table ? table.id : null, guests }) });
  const id = o.order.id;
  for (let j = 0; j < lines; j++) {
    const it = items[(k + j * 7) % items.length];
    await api('/api/orders/' + id + '/items', { method: 'POST', body: JSON.stringify({ itemId: it.id, qty: 1 + (j % 2) }) });
  }
  await api('/api/orders/' + id + '/send', { method: 'POST', body: '{}' });
  db.prepare('UPDATE orders SET created_at=? WHERE id=?').run(at(minAgo), id);
  db.prepare("UPDATE order_items SET created_at=?, sent_at=? WHERE order_id=? AND status='sent'").run(at(minAgo), at(minAgo), id);
  made.push(id); k += 2;
  return id;
};
let mins = 112;
const want = Math.min(areaTables.length - 1, 5);
for (let i = 0; i < want; i++) {
  await openOrder({ table: areaTables[i], guests: 2 + (i % 4), lines: 2 + (i % 4), minAgo: mins });
  mins = Math.max(7, mins - 15);
}
const takeaway = await openOrder({ type: 'takeaway', guests: 1, lines: 2, minAgo: 12 });
const delivery = await openOrder({ type: 'delivery', guests: 1, lines: 3, minAgo: 6 });
const occ = (await api('/api/tables')).tables.filter((t) => t.status === 'occupied').length;
console.log('OCCUPIED', occ);

// kitchen: keep 4 tickets new, 3 preparing, 3 ready; everything else leaves the queue
const kitchen = async () => (await api('/api/kitchen')).tickets;
let tickets = await kitchen();
const setTicket = async (tid, status) => api('/api/kitchen/' + tid, { method: 'POST', body: JSON.stringify({ status }) });
const ids = tickets.map((t) => t.id);
console.log('TICKETS', ids.length);
const plan = {};
ids.forEach((id, i) => { plan[id] = i < 8 ? 'sent' : i < 14 ? 'preparing' : i < 20 ? 'ready' : 'served'; });
for (const id of ids) await setTicket(id, plan[id]);
tickets = await kitchen();
console.log('QUEUE', JSON.stringify(tickets.reduce((a, t) => (a[t.status] = (a[t.status] || 0) + 1, a), {})));

// two paid bills earlier in the day so the shift has revenue behind it
const paidIds = [];
const freeT = (await api('/api/tables')).tables.filter((t) => t.status === 'free').slice(0, 2);
for (const f of freeT) {
  const o = await api('/api/orders', { method: 'POST', body: JSON.stringify({ type: 'dine_in', tableId: f.id, guests: 2 }) });
  const id = o.order.id;
  for (let j = 0; j < 2; j++) await api('/api/orders/' + id + '/items', { method: 'POST', body: JSON.stringify({ itemId: items[(j * 11) % items.length].id, qty: 1 }) });
  await api('/api/orders/' + id + '/send', { method: 'POST', body: '{}' });
  const oo = (await api('/api/orders/' + id)).order;
  await api('/api/orders/' + id + '/pay', { method: 'POST', body: JSON.stringify({ method: 'cash', amount: oo.total, tendered: oo.total, print: false }) });
  db.prepare('UPDATE orders SET created_at=?, closed_at=? WHERE id=?').run(at(215), at(205), id);
  db.prepare('UPDATE payments SET created_at=? WHERE order_id=?').run(at(205), id);
  db.prepare("UPDATE order_items SET created_at=?, sent_at=? WHERE order_id=?").run(at(215), at(215), id);
  paidIds.push(id);
}
console.log('DAY', JSON.stringify({ open: (await api('/api/orders-list')).orders.length, occupied: (await api('/api/tables')).tables.filter((t) => t.status === 'occupied').length, paid: paidIds.length }));

// ---------------------------------------------------------------- scene 5
if (!process.env.SKIP5) {
await rec.goto('#/home', 900);
await rec.goto('#/tables', 2400);
await rec.js(`document.body.style.zoom='1.35'; 'ok'`);
await sleep(1200);
const tiles = await rec.js(`(() => {
  const t=[...document.querySelectorAll('.ttile')].map(e=>{const b=e.getBoundingClientRect();return {cls:e.className,x:Math.round(b.left+b.width/2),y:Math.round(b.top+b.height/2),txt:(e.innerText||'').replace(/\\n/g,' / ')};});
  return {count:t.length, busy:t.filter(e=>e.cls.includes('occupied')).length, tiles:t};
})()`);
console.log('TILES', JSON.stringify({ count: tiles.count, busy: tiles.busy, minTop: Math.min(...tiles.tiles.map(t=>t.y)), tiles }));
const busy = tiles.tiles.filter((t) => t.cls.includes('occupied'));
if (busy.length < 2) throw new Error('not enough busy tiles');
const hoverA = busy[0];
const card = busy[busy.length - 1];
await rec.startCapture(path.join(CLIPS, 'shot-05i.mp4'));
await sleep(300);
await rec.move(card.x - 120, card.y - 70, { steps: 10, ms: 340 });
await rec.move(hoverA.x, hoverA.y, { steps: 14, ms: 520 });
await sleep(250);
await rec.move(card.x - 30, card.y - 10, { steps: 8, ms: 300 });
await rec.move(card.x, card.y, { steps: 8, ms: 300 });
await sleep(250);
x('xdotool click 3');
await sleep(1300);
const menuState = await rec.js(`(() => { const m=document.querySelector('#menu-root .ctx'); if(!m) return 'NO MENU'; const b=m.getBoundingClientRect(); return {x:Math.round(b.left),y:Math.round(b.top),w:Math.round(b.width),h:Math.round(b.height),items:[...m.querySelectorAll('button')].map(e=>e.innerText.trim().replace(/\\n/g,' ')).slice(0,11)}; })()`);
console.log('MENU', JSON.stringify(menuState));
await shot('probe5-menu.png');
if (menuState !== 'NO MENU') {
  const pts = await rec.js(`(() => { const bs=[...document.querySelectorAll('#menu-root .ctx button')].slice(0,3).map(b=>{const r=b.getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2),label:b.innerText.trim()};}); return bs; })()`);
  console.log('ITEMS', JSON.stringify(pts));
  if (pts[0]) { await rec.move(pts[0].x - 60, pts[0].y + 40, { steps: 10, ms: 500 }); await sleep(600); await rec.move(pts[0].x, pts[0].y, { steps: 12, ms: 600 }); await sleep(1100); }
  if (pts[1]) { await rec.move(pts[1].x, pts[1].y, { steps: 10, ms: 500 }); await sleep(1300); }
}
await rec.key('Escape');
await sleep(900);
console.log('SCENE5', JSON.stringify(await rec.stopCapture()));
await shot('probe5-end.png');
}

// ---------------------------------------------------------------- scene 6
if (process.env.SKIP6) { await rec.shutdown(); await stopScreen(); process.exit(0); }
await rec.goto('#/kitchen', 2400);
await rec.js(`document.body.style.zoom='1'; window.scrollTo(0,0); 'ok'`);
await sleep(1200);
const kinfo = await rec.js(`(() => { const c=[...document.querySelectorAll('.kcol')].map(e=>({w:Math.round(e.getBoundingClientRect().width),cards:e.querySelectorAll('.kticket').length,bottom:Math.round(e.getBoundingClientRect().bottom)})); return {cols:c, vh:innerHeight}; })()`);
console.log('KITCHEN', JSON.stringify(kinfo));
await shot('probe6-start.png');
const startBtn = await rec.js(`(() => { const bs=[...document.querySelectorAll('button[data-advance]')].filter(b=>b.innerText.trim()==='ابدأ التجهيز'); if(!bs.length) return null; const b=bs[0].getBoundingClientRect(); return {x:Math.round(b.left+b.width/2),y:Math.round(b.top+b.height/2),id:bs[0].dataset.advance}; })()`);
console.log('STARTBTN', JSON.stringify(startBtn));
if (!startBtn) throw new Error('no start button');
const ticketId = startBtn.id;
await rec.startCapture(path.join(CLIPS, 'shot-06f.mp4'));
await sleep(1200);
await rec.move(startBtn.x - 70, startBtn.y - 50, { steps: 16, ms: 700 });
await sleep(500);
await rec.move(startBtn.x, startBtn.y, { steps: 18, ms: 800 });
await sleep(1000);
await rec.click(startBtn.x, startBtn.y);
await sleep(2500);
const readyBtn = await rec.js(`(() => { const b=document.querySelector('button[data-advance="'+${JSON.stringify(ticketId)}+'"]'); if(!b) return null; const r=b.getBoundingClientRect(); return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2),label:b.innerText.trim()}; })()`);
console.log('READYBTN', JSON.stringify(readyBtn));
if (readyBtn) { await rec.move(readyBtn.x - 50, readyBtn.y - 40, { steps: 14, ms: 600 }); await sleep(700); await rec.move(readyBtn.x, readyBtn.y, { steps: 14, ms: 600 }); await sleep(1000); await rec.click(readyBtn.x, readyBtn.y); }
await sleep(2400);
console.log('STRIP', await rec.js(`[...document.querySelectorAll('.strip .stat')].map(e=>e.innerText.replace(/\\n/g,' ')).slice(0,3).join(' | ')`));
await rec.move(960, 700, { steps: 20, ms: 800 });
await sleep(1400);
console.log('SCENE6', JSON.stringify(await rec.stopCapture()));
await shot('probe6-end.png');
await rec.shutdown(); await stopScreen(); process.exit(0);
