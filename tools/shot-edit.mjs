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
// the shop has already been set up on this demo copy, so the screens show instead of the
// first-run profile form
await fetch(`http://127.0.0.1:${PORT}/api/settings`, {
  method: 'PATCH', headers: { 'content-type': 'application/json', 'x-token': token },
  body: JSON.stringify({ profile_done: true, restaurant_name: 'كافيه النخلة', restaurant_phone: '0100 555 7788', restaurant_address: '١٢ شارع الجيش، المنصورة' }),
});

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
await send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 768, deviceScaleFactor: 2, mobile: false });
await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/?t=${token}#/menu` });
await sleep(2600);

const made = [];

// 1. every record answers a right click with the three new entries
await rightClick('[data-entity^="item:"]', 1);
await shot('52-ctx-edit-all'); made.push('52-ctx-edit-all');

// 2. the dialog with every field of the record
await clickMenu('تعديل كل الحقول');
await sleep(900);
await shot('52b-edit-dialog'); made.push('52b-edit-dialog');

// 3. change a price and a note through that dialog, the way the owner would
await evaluate(`(() => {
  const set = (k, v) => { const i = document.querySelector('#modal-root [data-f="' + k + '"]'); if (!i) return false; i.value = v; i.dispatchEvent(new Event('input')); return true; };
  set('price', '27.5'); set('notes', 'اتعدل من شاشة التعديل الكامل');
  return true; })()`);
await sleep(300);
await evaluate(`document.querySelector('#modal-root #fm-save').click(); 1`);
await sleep(1800);
await shot('52c-edit-saved'); made.push('52c-edit-saved');

// 4. the record's own history: who changed what, old value next to the new one
await rightClick('[data-entity^="item:"]', 1);
await clickMenu('سجل التعديلات');
await sleep(900);
await shot('52d-record-history'); made.push('52d-record-history');
await evaluate(`document.querySelector('#modal-root').innerHTML=''; 1`);

// 5. archive a customer that has invoices: the screen says archived, not deleted
await evaluate(`window.confirm = () => true; 1`);
await goto('#/customers', 1800);
await rightClick('[data-entity^="customer:"]', 1);
await shot('52e-ctx-delete'); made.push('52e-ctx-delete');
await clickMenu('حذف / أرشفة');
await sleep(1600);
await shot('52f-archived-toast'); made.push('52f-archived-toast');
await evaluate(`(() => { const b = document.querySelector('[data-act="show-archived"]'); if (b) b.click(); return true; })()`);
await sleep(1400);
await shot('52g-customer-archived'); made.push('52g-customer-archived');

// 6. the audit log screen itself
await goto('#/audit', 2000);
await shot('53-audit-log'); made.push('53-audit-log');
await evaluate(`(() => { const b = document.querySelector('[data-audit-open]'); if (b) b.click(); return true; })()`);
await sleep(800);
await shot('53b-audit-detail'); made.push('53b-audit-detail');
await evaluate(`document.querySelector('#modal-root').innerHTML=''; 1`);
await evaluate(`(() => { const s = document.querySelector('#au-entity'); if (!s) return false; s.value = 'item'; s.dispatchEvent(new Event('change')); document.querySelector('[data-act="apply"]').click(); return true; })()`);
await sleep(1400);
await shot('53c-audit-filter'); made.push('53c-audit-filter');

// one opened audit row whose change line carries a phone number
await evaluate(`(() => { const s = document.querySelector('#au-entity'); if (!s) return false; s.value = 'settings'; document.querySelector('[data-act="apply"]').click(); return true; })()`);
await sleep(1400);
await evaluate(`(() => { const b = document.querySelector('[data-audit-open]'); if (b) b.click(); return true; })()`);
await sleep(900);
await shot('53d-audit-detail-phone'); made.push('53d-audit-detail-phone');
await evaluate(`document.querySelector('#modal-root').innerHTML=''; 1`);

// 7. an archived material stays out of the way but readable, and the stock screen says so
await goto('#/buy', 1800);
await shot('52h-stock-screen'); made.push('52h-stock-screen');

console.log(made.join('\n'));
ws.close();
chrome.kill('SIGKILL');
server.close();
process.exit(0);
