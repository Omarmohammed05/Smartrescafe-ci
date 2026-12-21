// Re-shoots scene 5 (busy floor + the app's own right-click menu on a table tile) and
// scene 6 (kitchen queue with tickets in all three states, one advancing preparing -> ready).
// Fixes: right-click now lands on the .ttile element itself (data-entity="table:id"),
// the busiest area is selected, and the kitchen frame is zoomed so the columns fill it.
import path from 'node:path';
import { Rec, startScreen, stopScreen, sleep, x } from './recorder.mjs';
const ROOT = path.resolve(import.meta.dirname, '..', '..');
const CLIPS = path.join(ROOT, 'clips');
const FFMPEG = '/opt/instinct/media/bin/ffmpeg';

const { prof } = await startScreen();
const rec = new Rec({ port: 4493, dbFile: '/tmp/scene56b.db', profile: prof });
await rec.boot('#/tables');
const base = `http://127.0.0.1:${rec.port}`;
const api = (p, opt = {}) => fetch(base + p + '?t=' + rec.token, { headers: { 'content-type': 'application/json' }, ...opt })
  .then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(p + ' ' + JSON.stringify(j).slice(0, 160)); return j; });
const shot = (file) => x(`${FFMPEG} -y -loglevel error -f x11grab -video_size 1920x1080 -i :99 -frames:v 1 /downloads/${file}`);

const menu = await api('/api/menu');
const items = menu.categories.flatMap((c) => c.items).filter((i) => i.active !== 0);
const tdata = await api('/api/tables');
const tables = tdata.tables;
const areas = tdata.areas;
const byArea = {};
for (const t of tables) { const a = areas.find((x) => x.id === t.area_id); const k = a ? a.name : '(none)'; (byArea[k] = byArea[k] || []).push(t); }
console.log('AREAS', JSON.stringify(Object.fromEntries(Object.entries(byArea).map(([k, v]) => [k, v.length]))));
const target = Object.entries(byArea).sort((a, b) => b[1].length - a[1].length)[0];
const areaName = target[0];
const areaTables = target[1];
console.log('TARGET', areaName, areaTables.length);

const db = rec.db;
const p2 = (v) => String(v).padStart(2, '0');
const at = (minAgo) => { const d = new Date(Date.now() - minAgo * 60000); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`; };

// occupy all but two tables of the busiest area, plus one takeaway and one delivery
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
let mins = 118;
for (let i = 0; i < areaTables.length - 2; i++) {
  await openOrder({ table: areaTables[i], guests: 2 + (i % 4), lines: 2 + (i % 4), minAgo: mins });
  mins = Math.max(6, mins - 13);
}
await openOrder({ type: 'takeaway', guests: 1, lines: 2, minAgo: 11 });
await openOrder({ type: 'delivery', guests: 1, lines: 3, minAgo: 5 });

// kitchen: spread the open orders across the three columns
const tickets = db.prepare(`SELECT oi.id, oi.order_id FROM order_items oi JOIN orders o ON o.id=oi.order_id
  WHERE o.status='open' AND oi.status='sent' ORDER BY oi.id`).all();
const perOrder = {};
for (const t of tickets) (perOrder[t.order_id] = perOrder[t.order_id] || []).push(t.id);
const orderIds = Object.keys(perOrder);
const setState = (oid, status) => { for (const tid of perOrder[oid]) db.prepare('UPDATE order_items SET status=? WHERE id=?').run(status, tid); };
orderIds.slice(0, 3).forEach((oid) => setState(Number(oid), 'preparing'));
orderIds.slice(3, 5).forEach((oid) => setState(Number(oid), 'ready'));
// a couple of paid bills earlier in the day, so the day has revenue behind it
for (const id of made.slice(-2)) {
  const o = (await api('/api/orders/' + id)).order;
  await api('/api/orders/' + id + '/pay', { method: 'POST', body: JSON.stringify({ method: 'cash', amount: o.total, tendered: o.total, print: false }) });
  db.prepare('UPDATE orders SET created_at=?, closed_at=? WHERE id=?').run(at(200), at(190), id);
  db.prepare('UPDATE payments SET created_at=? WHERE order_id=?').run(at(190), id);
}
const kt = (await api('/api/kitchen')).tickets.reduce((a, t2) => (a[t2.status] = (a[t2.status] || 0) + 1, a), {});
console.log('DB', JSON.stringify({ open: (await api('/api/orders-list')).orders.length, occupied: db.prepare("SELECT COUNT(*) c FROM tables WHERE status='occupied'").get().c, kitchen: kt }));

// ---------------------------------------------------------------- scene 5: the floor
await rec.goto('#/tables', 2200);
// pick the busiest area in the UI
const picked = await rec.js(`(() => {
  const b=[...document.querySelectorAll('[data-area]')].find(e=>e.dataset.area===${JSON.stringify(areaName)});
  if(!b) return 'no tab'; b.click(); return 'clicked ' + b.dataset.area;
})()`);
console.log('AREA TAB', picked);
await sleep(1800);
const tiles = await rec.js(`(() => {
  const t=[...document.querySelectorAll('.ttile')].map(e=>{const b=e.getBoundingClientRect();return {cls:e.className,x:Math.round(b.left+b.width/2),y:Math.round(b.top+b.height/2),txt:(e.innerText||'').replace(/\\n/g,' / ')};});
  return {count:t.length, tiles:t};
})()`);
console.log('TILES', JSON.stringify(tiles).slice(0, 900));
const busy = tiles.tiles.filter((t) => t.cls.includes('occupied'));
if (!busy.length) throw new Error('no occupied tile');
const card = busy[Math.min(2, busy.length - 1)];
await rec.startCapture(path.join(CLIPS, 'shot-05b.mp4'));
await sleep(1000);
await rec.move(card.x - 90, card.y - 40, { steps: 18, ms: 700 });
await sleep(500);
await rec.move(card.x, card.y, { steps: 22, ms: 800 });
await sleep(900);
await rec.move(card.x + 3, card.y + 2, { steps: 5, ms: 220 });
await sleep(400);
x('xdotool click 3');
await sleep(1200);
const menuState = await rec.js(`(() => { const m=document.querySelector('#menu-root .ctx'); if(!m) return 'NO MENU'; const b=m.getBoundingClientRect(); return {x:Math.round(b.left),y:Math.round(b.top),w:Math.round(b.width),h:Math.round(b.height),items:[...m.querySelectorAll('button')].map(e=>e.innerText.trim().replace(/\\n/g,' ')).slice(0,10)}; })()`);
console.log('MENU', JSON.stringify(menuState));
await shot('probe-menu.png');
if (menuState && menuState !== 'NO MENU') {
  const first = await rec.js(`(() => { const b=document.querySelector('#menu-root .ctx button'); const r=b.getBoundingClientRect(); return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2),label:b.innerText.trim()}; })()`);
  console.log('FIRST ITEM', JSON.stringify(first));
  await rec.move(first.x - 30, first.y + 26, { steps: 12, ms: 600 });
  await sleep(900);
  await rec.move(first.x, first.y, { steps: 12, ms: 600 });
  await sleep(1600);
}
await rec.key('Escape');
await sleep(800);
const s5 = await rec.stopCapture();
console.log('SCENE5', JSON.stringify(s5));
await shot('probe-tables.png');

// ---------------------------------------------------------------- scene 6: the kitchen
await rec.goto('#/kitchen', 2400);
await rec.js(`document.body.style.zoom='1.22'; window.scrollTo(0,0); 'ok'`);
await sleep(900);
const kstate = await rec.js(`(() => { const c=[...document.querySelectorAll('.kcol')].map(e=>{const b=e.getBoundingClientRect();return {x:Math.round(b.left),y:Math.round(b.top),w:Math.round(b.width),h:Math.round(b.height),cards:e.querySelectorAll('.kticket').length};}); return {cols:c, vh:innerHeight, sh:document.documentElement.scrollHeight}; })()`);
console.log('KITCHEN', JSON.stringify(kstate));
await shot('probe-kitchen.png');
const startBtn = await rec.rectByText('ابدأ التجهيز', { tag: 'button' });
console.log('STARTBTN', JSON.stringify(startBtn));
if (!startBtn) throw new Error('no start button');
await rec.startCapture(path.join(CLIPS, 'shot-06b.mp4'));
await sleep(1100);
await rec.move(startBtn.x - 60, startBtn.y - 60, { steps: 16, ms: 700 });
await sleep(500);
await rec.move(startBtn.x, startBtn.y, { steps: 18, ms: 800 });
await sleep(900);
await rec.click(startBtn.x, startBtn.y);
await sleep(2400);
const readyBtn = await rec.js(`(() => { const bs=[...document.querySelectorAll('button[data-advance]')].filter(b=>b.innerText.trim()==='جاهز'); if(!bs.length) return null; const b=bs[0].getBoundingClientRect(); return {x:Math.round(b.left+b.width/2),y:Math.round(b.top+b.height/2)}; })()`);
console.log('READYBTN', JSON.stringify(readyBtn));
if (readyBtn) { await rec.move(readyBtn.x - 40, readyBtn.y - 40, { steps: 14, ms: 600 }); await sleep(700); await rec.move(readyBtn.x, readyBtn.y, { steps: 14, ms: 600 }); await sleep(900); await rec.click(readyBtn.x, readyBtn.y); }
await sleep(2000);
console.log('TABS', await rec.js(`[...document.querySelectorAll('.strip .stat')].map(e=>e.innerText.replace(/\\n/g,' ')).slice(0,3).join(' | ')`));
await sleep(700);
const s6 = await rec.stopCapture();
console.log('SCENE6', JSON.stringify(s6));
await rec.shutdown(); await stopScreen(); process.exit(0);
