import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createRequire } from 'node:module';
import WebSocket from 'ws';
const require = createRequire(import.meta.url);
const { createServer } = require('../app/server/api.js');
const { demoData } = require('./demo-data.mjs');

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT = path.join(ROOT, 'shots');
fs.mkdirSync(OUT, { recursive: true });
const PORT = 4176, CDP = 9333;

const dbFile = path.join(ROOT, 'data', 'demo2.db');
for (const f of [dbFile, dbFile + '-wal', dbFile + '-shm']) fs.rmSync(f, { force: true });
const r = demoData(dbFile);
const server = createServer({ db: r.db, outDir: path.join(ROOT, 'data', 'print-outs') });
await new Promise((res) => server.listen(PORT, '0.0.0.0', res));
// the screenshot server announces itself on the shop network like the real app does
require('../app/core/lan.js').startBeacon({ fingerprint: 'shot-main-device', name: 'الجهاز الرئيسي', port: PORT, branch: 'الفرع الرئيسي' });
const login = await fetch(`http://127.0.0.1:${PORT}/api/login`, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ userId: 1, pin: '1234' }),
}).then((x) => x.json());
const token = login.token;
const orderId = r.openOrder;

const chrome = spawn('/usr/bin/google-chrome', [
  '--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
  `--remote-debugging-port=${CDP}`, '--window-size=1366,768', 'about:blank',
], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r2) => setTimeout(r2, ms));

let ws, msgId = 0;
const pending = new Map();
async function connect() {
  for (let i = 0; i < 40; i++) {
    try {
      const list = await fetch(`http://127.0.0.1:${CDP}/json`).then((x) => x.json());
      const page = list.find((t) => t.type === 'page');
      if (page) {
        ws = new WebSocket(page.webSocketDebuggerUrl, { perMessageDeflate: false, maxPayload: 200 * 1024 * 1024 });
        await new Promise((res, rej) => { ws.on('open', res); ws.on('error', rej); });
        ws.on('message', (raw) => {
          const m = JSON.parse(raw.toString());
          if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
        });
        return;
      }
    } catch { /* retry */ }
    await sleep(250);
  }
  throw new Error('chrome did not expose a page');
}
function send(method, params = {}) {
  return new Promise((resolve) => {
    const id = ++msgId;
    pending.set(id, resolve);
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function evaluate(expression) {
  const res = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (res.result && res.result.exceptionDetails) throw new Error(res.result.exceptionDetails.text + ' :: ' + expression.slice(0, 80));
  return res.result && res.result.result ? res.result.result.value : undefined;
}
async function goto(hash, wait = 1400) {
  await evaluate(`location.hash=${JSON.stringify(hash)}; 1`);
  await sleep(wait);
}
async function rightClickText(selector, text) {
  const box = await evaluate(`(() => { const e=[...document.querySelectorAll(${JSON.stringify(selector)})].find(x=>x.textContent.includes(${JSON.stringify(text)})); if(!e) return null; const r=e.getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2}; })()`);
  if (!box) throw new Error('no element with text ' + text);
  const base = { x: Math.round(box.x), y: Math.round(box.y), button: 'right', buttons: 2, clickCount: 1 };
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...base });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...base, buttons: 0 });
  await sleep(600);
}
async function rightClick(selector, nth = 0) {
  const box = await evaluate(`(() => { const els=[...document.querySelectorAll(${JSON.stringify(selector)})]; const e=els[${nth}]; if(!e) return null; const r=e.getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2}; })()`);
  if (!box) throw new Error('no element for ' + selector);
  const base = { x: Math.round(box.x), y: Math.round(box.y), button: 'right', buttons: 2, clickCount: 1 };
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...base });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...base, buttons: 0 });
  await sleep(600);
}
async function clickMenu(text) {
  const ok = await evaluate(`(() => { const b=[...document.querySelectorAll('#menu-root .ctx button')].find(x=>x.textContent.includes(${JSON.stringify(text)})); if(!b) return false; b.click(); return true; })()`);
  await sleep(800);
  return ok;
}
async function shot(name) {
  const res = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUT, name + '.png'), Buffer.from(res.result.data, 'base64'));
}

await connect();
await send('Page.enable');
await send('Runtime.enable');
// a second real copy of the app on the same machine and network, so the discovery panel
// has something true to show by the time the devices screen is photographed
let second = null;
try {
  second = spawn(process.execPath, [path.join(ROOT, 'app', 'server', 'standalone.js')], {
    env: { ...process.env, PORT: '4180', SRCF_DB: path.join(os.tmpdir(), 'srcf-second-device.sqlite') },
    stdio: 'ignore',
  });
} catch { /* the screenshot still works without it */ }

await send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 768, deviceScaleFactor: 2, mobile: false });
await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/?t=${token}#/tables` });
await sleep(2600);

const made = [];
await goto('#/license', 1800);
await shot('41-licence-relay'); made.push('41-licence-relay');
await goto('#/home', 2000);
await shot('42-home'); made.push('42-home');
await evaluate(`document.querySelector('[data-filter="unpaid"]').click(); 1`);
await sleep(1200);
await shot('42b-home-list'); made.push('42b-home-list');
await goto('#/tables', 1400);
await rightClick('.ttile.occupied', 0);
await shot('11-ctx-table'); made.push('11-ctx-table');
const opened = await clickMenu('تعديل الطاولة');
await shot('12-edit-table'); made.push('12-edit-table opened=' + opened);
await evaluate(`document.querySelector('#modal-root').innerHTML=''; 1`);

await goto('#/menu', 1800);
await shot('44-menu-import'); made.push('44-menu-import');
await rightClick('[data-entity^="item:"]', 2);
await shot('13-ctx-item'); made.push('13-ctx-item');
const openedItem = await clickMenu('تعديل الصنف');
await shot('14-edit-item'); made.push('14-edit-item opened=' + openedItem);
await evaluate(`document.querySelector('#modal-root').innerHTML=''; 1`);

await goto(`#/order/${orderId}`, 2400);
await rightClick('#rows .row', 0);
await shot('15-ctx-line'); made.push('15-ctx-line');
await evaluate(`document.querySelector('#menu-root').innerHTML=''; 1`);
await evaluate(`(() => { const rows=[...document.querySelectorAll('#rows .row')]; rows[0].click(); rows[1] && rows[1].click(); return rows.length; })()`);
await shot('16-pos-selected'); made.push('16-pos-selected');

await goto('#/orders', 1800);
await rightClick('.olist-row', 0);
await shot('17-ctx-order'); made.push('17-ctx-order');
await evaluate(`document.querySelector('#menu-root').innerHTML=''; 1`);

await goto('#/tables', 1600);
await evaluate(`(() => { const b=document.querySelector('[data-act="new-delivery"]'); if(!b) return false; b.click(); return true; })()`);
await sleep(700);
await shot('19-delivery'); made.push('19-delivery');
await evaluate(`document.querySelector('#modal-root').innerHTML=''; 1`);

await goto('#/staff', 1800);
await shot('18-staff'); made.push('18-staff');

// stage 3: kitchen, stock, profit, recipe
await goto('#/kitchen', 2000);
await shot('20-kitchen'); made.push('20-kitchen');
await goto('#/buy', 1800);
await shot('21-stock'); made.push('21-stock');
await goto('#/profit', 1800);
await shot('22-profit'); made.push('22-profit');
await goto('#/menu', 1800);
await rightClickText('[data-entity^="item:"]', 'لاتيه');
const rec = await clickMenu('الوصفة والتكلفة');
await shot('23-recipe'); made.push('23-recipe opened=' + rec);
await evaluate(`document.querySelector('#modal-root').innerHTML=''; 1`);
await shot('24-menu-margins'); made.push('24-menu-margins');
await rightClickText('[data-entity^="item:"]', 'شاورما فراخ');
const modOpened = await clickMenu('الإضافات');
await shot('25-modifiers'); made.push('25-modifiers opened=' + modOpened);
await evaluate(`document.querySelector('#modal-root').innerHTML=''; 1`);

// stage 4: reports, closing, purchases, photos in the cashier
await goto('#/reports', 2200);
await shot('26-reports'); made.push('26-reports');
await evaluate(`document.querySelector('[data-act="close-day"]').click(); 1`);
await sleep(700);
await sleep(600);
await shot('27-closing'); made.push('27-closing');
await evaluate(`(() => { const i=document.querySelector('#modal-root [data-f="countedCash"]'); if(i){i.value='980'; i.dispatchEvent(new Event('input'));} return true; })()`);
await sleep(500);
await shot('27b-closing-diff'); made.push('27b-closing-diff');
await evaluate(`document.querySelector('#modal-root #fm-save').click(); 1`);
await sleep(2400);
await shot('28-closed'); made.push('28-closed');
await goto('#/purchases', 1800);
await evaluate(`(() => { const n=document.querySelector('#pu-no'); if(n) n.value='INV-2026-114';
  const q=document.querySelector('[data-lq="0"]'); if(q){ q.value='12'; q.dispatchEvent(new Event('change')); } return true; })()`);
await sleep(500);
await evaluate(`(() => { const c=document.querySelector('[data-lc="0"]'); if(c){ c.value='14'; c.dispatchEvent(new Event('change')); } return true; })()`);
await sleep(500);
await evaluate(`document.querySelector('#pu-add').click(); 1`);
await sleep(400);
await evaluate(`(() => { const sel=document.querySelector('[data-li="1"]'); if(sel){ sel.selectedIndex=Math.min(3, sel.options.length-1); sel.dispatchEvent(new Event('change')); } return true; })()`);
await sleep(500);
await evaluate(`(() => { const q=document.querySelector('[data-lq="1"]'); if(q){ q.value='5'; q.dispatchEvent(new Event('change')); } return true; })()`);
await sleep(500);
await evaluate(`(() => { const c=document.querySelector('[data-lc="1"]'); if(c){ c.value='60'; c.dispatchEvent(new Event('change')); } return true; })()`);
await sleep(500);
await shot('29-purchases'); made.push('29-purchases');
await evaluate(`document.querySelector('#pu-save').click(); 1`);
await sleep(1600);
await shot('29b-purchases-saved'); made.push('29b-purchases-saved');
await goto(`#/order/${orderId}`, 2200);
await evaluate(`(() => { const b=[...document.querySelectorAll('[data-cat]')].find(x=>x.textContent.includes('مشروبات ساخنة')); if(b) b.click(); return true; })()`);
await sleep(900);
await shot('30-pos-photos'); made.push('30-pos-photos');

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

// a shop logo drawn on a canvas, saved through the same endpoint the picker uses
await evaluate(`(async () => {
  const c = document.createElement('canvas'); c.width = 160; c.height = 160;
  const g = c.getContext('2d');
  g.fillStyle = '#0E2A47'; g.fillRect(0, 0, 160, 160);
  g.fillStyle = '#F2C230'; g.beginPath(); g.arc(80, 66, 34, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#0E2A47'; g.font = 'bold 34px sans-serif'; g.textAlign = 'center'; g.fillText('RC', 80, 78);
  g.fillStyle = '#ffffff'; g.font = 'bold 15px sans-serif'; g.fillText('RES CAFE', 80, 132);
  await fetch('/api/settings', { method: 'PATCH', headers: { 'content-type': 'application/json', 'x-token': S.token },
    body: JSON.stringify({ logo_data: c.toDataURL('image/png'), restaurant_name: 'كافيه النخلة', restaurant_phone: '0100 555 7788', restaurant_address: 'شارع الجمهورية، المنصورة', profile_done: true }) });
  await boot(); return true;
})()`);
// the settings screen is already on screen, so bounce off it: a hashchange to the same
// route does not re-render and the shot would show the old name and no logo
await goto('#/home', 700);
await goto('#/settings', 1800);
await shot('45-settings-profile'); made.push('45-settings-profile');
await evaluate(`(() => { const b = [...document.querySelectorAll('[data-tab]')].find((x) => x.dataset.tab === 'sub'); if (b) b.click(); return true; })()`);
await sleep(1500);
await shot('45b-settings-sub'); made.push('45b-settings-sub');

// call centre: look up a number that has history, then log a call from the screen
await goto('#/callcenter', 1900);
await evaluate(`(() => { const i = document.querySelector('#cc-phone'); if (i) i.value = '01223334445'; const b = document.querySelector('[data-act="lookup"]'); if (b) b.click(); return true; })()`);
await sleep(1900);
await evaluate(`(() => { const b = [...document.querySelectorAll('[data-log]')].find((x) => x.dataset.log === 'ordered'); if (b) b.click(); return true; })()`);
await sleep(1700);
await shot('48-callcenter'); made.push('48-callcenter');

// a second device signs in on the same branch, so the registry shows a real pair
await fetch(`http://127.0.0.1:${PORT}/api/login`, {
  method: 'POST',
  headers: { 'content-type': 'application/json', 'x-device-id': 'device-waiter-shop', 'x-device-name': encodeURIComponent('جهاز الويتر') },
  body: JSON.stringify({ userId: 4, pin: '4444' }),
});
await goto('#/devices', 2200);
await shot('50-devices'); made.push('50-devices');

// the second copy started at the top of this run is on the shop network by now
await evaluate(`(() => { const b = document.querySelector('[data-act="refresh"]'); if (b) b.click(); return true; })()`);
await sleep(1800);
await shot('50c-devices-network'); made.push('50c-devices-network');
if (second) second.kill('SIGKILL');

// ---- the kitchen device: its own login, its own screen
const kitchenLogin = await fetch(`http://127.0.0.1:${PORT}/api/login`, {
  method: 'POST',
  headers: { 'content-type': 'application/json', 'x-device-id': 'device-kitchen', 'x-device-name': encodeURIComponent('جهاز المطبخ') },
  body: JSON.stringify({ userId: 5, pin: '5555' }),
}).then((r) => r.json());
await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/?t=${kitchenLogin.token}#/kitchen` });
await sleep(2600);
// clear whatever was already waiting, so the next ticket is genuinely new
await evaluate(`(() => { const b = document.querySelector('[data-act="ack"]'); if (b) b.click(); return true; })()`);
await sleep(900);
// the counter sends a fresh order while the kitchen is watching
const kOrderId = await (async () => {
  const h = { 'content-type': 'application/json', 'x-token': token, 'x-device-id': 'device-counter' };
  const o = await fetch(`http://127.0.0.1:${PORT}/api/orders`, { method: 'POST', headers: h, body: JSON.stringify({ type: 'takeaway' }) }).then((r) => r.json());
  const menu = await fetch(`http://127.0.0.1:${PORT}/api/menu`, { headers: { 'x-token': token } }).then((r) => r.json());
  for (const it of menu.items.slice(0, 2)) {
    await fetch(`http://127.0.0.1:${PORT}/api/orders/${o.order.id}/items`, { method: 'POST', headers: h, body: JSON.stringify({ itemId: it.id, qty: 1 }) });
  }
  await fetch(`http://127.0.0.1:${PORT}/api/orders/${o.order.id}/send`, { method: 'POST', headers: h, body: '{}' });
  return o.order.id;
})();
await sleep(5200);
await shot('51-kitchen-new-order'); made.push('51-kitchen-new-order');

// the kitchen starts the ticket, then the counter looks at the same order
const kTickets = await fetch(`http://127.0.0.1:${PORT}/api/kitchen`, { headers: { 'x-token': kitchenLogin.token } }).then((r) => r.json());
const kTicket = kTickets.tickets.find((t) => t.order_id === kOrderId);
if (kTicket) {
  await fetch(`http://127.0.0.1:${PORT}/api/kitchen/${kTicket.id}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-token': kitchenLogin.token }, body: JSON.stringify({ status: 'preparing' }) });
}
await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/?t=${token}#/order/${kOrderId}` });
await sleep(2600);
if (kTicket) {
  await fetch(`http://127.0.0.1:${PORT}/api/kitchen/${kTicket.id}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-token': kitchenLogin.token }, body: JSON.stringify({ status: 'ready' }) });
}
await sleep(5200);
await shot('51b-counter-status'); made.push('51b-counter-status');

// the kitchen asking for a screen outside its role
await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/?t=${kitchenLogin.token}#/reports` });
await sleep(2600);
await shot('51c-kitchen-blocked'); made.push('51c-kitchen-blocked');

// back to the owner's device for the rest of the shots
await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/?t=${token}#/home` });
await sleep(1800);

// invoice search: the whole list, then narrowed to one item name
await goto('#/invoices', 1900);
await shot('46-invoices'); made.push('46-invoices');
await evaluate(`(() => { const i = document.querySelector('#inv-q'); if (i) { i.value = 'شاي'; } const b = document.querySelector('[data-act="search"]'); if (b) b.click(); return true; })()`);
await sleep(1600);
await shot('46b-invoices-search'); made.push('46b-invoices-search');

// receipt designer: the default layout, then an edit through the real controls
await goto('#/receipt-designer', 2400);
await shot('49-designer'); made.push('49-designer');
await evaluate(`(() => {
  const clickAlign = () => document.querySelector('[data-line="shop_name"] [data-align]').click();
  clickAlign(); clickAlign();
  return true;
})()`);
await evaluate(`(() => {
  const sel = document.querySelector('[data-line="shop_name"] [data-size]');
  if (sel) { sel.value = 'xl'; sel.dispatchEvent(new Event('change')); }
  const cash = document.querySelector('[data-field="cashier"]');
  if (cash) { cash.checked = false; cash.dispatchEvent(new Event('change')); }
  const tax = document.querySelector('[data-show="tax"]');
  if (tax) tax.click();
  return true;
})()`);
await sleep(1800);
await shot('49b-designer-edited'); made.push('49b-designer-edited');
// drag the footer line above the invoice data, through the same handlers the mouse uses
await evaluate(`(() => {
  const host = document.querySelector('#rd-lines');
  const rows = [...host.querySelectorAll('[data-line]')];
  const from = rows.find((r) => r.dataset.line === 'footer');
  const to = rows.find((r) => r.dataset.line === 'meta');
  if (!from || !to) return false;
  const dt = new DataTransfer();
  from.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }));
  to.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }));
  to.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
  return true;
})()`);
await sleep(1600);
await shot('49c-designer-reordered'); made.push('49c-designer-reordered');
// a narrower window: the preview has to keep every line whole there too
await send('Emulation.setDeviceMetricsOverride', { width: 1100, height: 800, deviceScaleFactor: 2, mobile: false });
await sleep(1400);
await shot('49d-designer-narrow'); made.push('49d-designer-narrow');
await send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 768, deviceScaleFactor: 2, mobile: false });
await sleep(1200);
await evaluate(`document.querySelector('[data-act="save"]').click(); 1`);
await sleep(1400);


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
await shot('43-pos-pad'); made.push('43-pos-pad');
await evaluate(`(() => { const t=document.querySelector('[data-type="takeaway"]'); if(t) t.click(); return true; })()`);
await sleep(1500);
await shot('43b-pos-type'); made.push('43b-pos-type');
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
await shot('39-role-blocked'); made.push('39-role-blocked');
await goto('#/tables', 2200);
await shot('40-waiter-nav'); made.push('40-waiter-nav');

// the printed receipt as the HTML path renders it: shop phone, tax number, logo
const paidId = await fetch(`http://127.0.0.1:${PORT}/api/invoices?limit=1`, { headers: { 'x-token': token } })
  .then((r) => r.json()).then((d) => d.invoices[0].id);
await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/api/receipt/${paidId}.html?width=80&t=${token}` });
await sleep(2400);
await shot('47-receipt'); made.push('47-receipt');

// the second-device screen when the main device is off: point this copy at a dead address
await fetch(`http://127.0.0.1:${PORT}/api/settings`, {
  method: 'PATCH',
  headers: { 'content-type': 'application/json', 'x-token': token, 'x-device-id': 'device-shot', 'x-device-name': 'shot' },
  body: JSON.stringify({ device_role: 'client', main_server_url: 'http://127.0.0.1:59999' }),
});
await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/?t=${token}` });
await sleep(4000);
await shot('50b-main-off'); made.push('50b-main-off');
// put this copy back to main so the next run starts clean
await fetch(`http://127.0.0.1:${PORT}/api/settings`, {
  method: 'PATCH',
  headers: { 'content-type': 'application/json', 'x-token': token, 'x-device-id': 'device-shot', 'x-device-name': 'shot' },
  body: JSON.stringify({ device_role: 'main', main_server_url: '' }),
});

console.log(made.join('\n'));
ws.close();
chrome.kill('SIGKILL');
server.close();
process.exit(0);
