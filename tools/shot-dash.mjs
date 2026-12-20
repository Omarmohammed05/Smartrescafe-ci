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

// a local copy of the licence relay, the same code that gets deployed, plus the app talking
// to it: the phone page only ever sees the relay
import crypto from 'node:crypto';
const { startRelay } = await import('../relay/local.mjs');
const keys = crypto.generateKeyPairSync('ed25519');
const { server: relayServer } = startRelay({ privateKey: keys.privateKey, adminToken: 'adm' });
await new Promise((r2) => relayServer.listen(4179, '127.0.0.1', r2));
const RELAY = 'http://127.0.0.1:4179';
const { setSetting } = require('../app/core/db.js');
setSetting(r.db, 'license_relay_url', RELAY);
setSetting(r.db, 'profile_done', true);
setSetting(r.db, 'restaurant_name', 'كافيه النخلة');
setSetting(r.db, 'restaurant_phone', '0100 555 7788');
const dash = require('../app/core/dashboard.js');
dash.start(r.db, { everyMs: 400 });

const login = await fetch(`http://127.0.0.1:${PORT}/api/login`, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ userId: 1, pin: '1234' }),
}).then((x) => x.json());
const token = login.token;
const codeRes = await fetch(`http://127.0.0.1:${PORT}/api/dashboard-phone/code`, {
  method: 'POST', headers: { 'content-type': 'application/json', 'x-token': token },
}).then((x) => x.json());
const pairCode = codeRes.code;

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
await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/?t=${token}#/settings` });
await sleep(2600);
const made = [];

await evaluate(`(() => { const b=[...document.querySelectorAll('[data-tab]')].find(x=>x.textContent.includes('لوحة المالك')); if(b) b.click(); return !!b; })()`);
await sleep(1600);
await shot('54-dash-settings'); made.push('54-dash-settings');

await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await send('Page.navigate', { url: RELAY + '/d' });
await sleep(1600);
await shot('54b-dash-pair'); made.push('54b-dash-pair');

await evaluate(`(() => { const i=document.querySelector('#code'); i.value=${JSON.stringify(pairCode)}; i.dispatchEvent(new Event('input')); return true; })()`);
await evaluate(`document.querySelector('#dopair').click(); 1`);
await sleep(4000);
await shot('54c-dash-summary'); made.push('54c-dash-summary');

await evaluate(`(() => { const b=[...document.querySelectorAll('[data-tab]')].find(x=>x.dataset.tab==='orders'); if(b) b.click(); return true; })()`);
await sleep(3000);
await shot('54d-dash-orders'); made.push('54d-dash-orders');
await evaluate(`(() => { const b=[...document.querySelectorAll('[data-tab]')].find(x=>x.dataset.tab==='stock'); if(b) b.click(); return true; })()`);
await sleep(3000);
await shot('54e-dash-stock'); made.push('54e-dash-stock');

await send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 768, deviceScaleFactor: 2, mobile: false });
await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/?t=${token}#/settings` });
await sleep(2400);
await evaluate(`(() => { const b=[...document.querySelectorAll('[data-tab]')].find(x=>x.textContent.includes('لوحة المالك')); if(b) b.click(); return !!b; })()`);
await sleep(2200);
await shot('54f-dash-paired'); made.push('54f-dash-paired');

console.log(made.join('\n'));
ws.close();
chrome.kill('SIGKILL');
dash.stop();
relayServer.close();
server.close();
process.exit(0);
