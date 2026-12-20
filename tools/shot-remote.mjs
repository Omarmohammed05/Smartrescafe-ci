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
const PORT = 4178, CDP = 9334;

const dbFile = path.join(ROOT, 'data', 'demo2.db');
for (const f of [dbFile, dbFile + '-wal', dbFile + '-shm']) fs.rmSync(f, { force: true });
const r = demoData(dbFile);
const server = createServer({ db: r.db, outDir: path.join(ROOT, 'data', 'print-outs') });
await new Promise((res) => server.listen(PORT, '0.0.0.0', res));
// the screenshot server announces itself on the shop network like the real app does
require('../app/core/lan.js').startBeacon({ fingerprint: 'shot-main-device', name: 'الجهاز الرئيسي', port: PORT, branch: 'الفرع الرئيسي' });

// the tunnel is started with a stand-in binary that prints the same line cloudflared prints,
// so the screen can be photographed without opening anything to the internet
const fake = '/tmp/fake-cloudflared.mjs';
fs.writeFileSync(fake, "process.stdout.write('INF Your quick Tunnel has been created! Visit it at:  https://quiet-river-8842.trycloudflare.com\\n'); setInterval(()=>{}, 1<<30); process.on('SIGTERM',()=>process.exit(0));\n");
const sh = '/tmp/cloudflared';
fs.writeFileSync(sh, `#!/bin/sh\nexec "${process.execPath}" "${fake}"\n`);
fs.chmodSync(sh, 0o755);
const { setSetting } = require('../app/core/db.js');
setSetting(r.db, 'tunnel_binary', sh);
setSetting(r.db, 'profile_done', true);
setSetting(r.db, 'restaurant_name', 'كافيه النخلة');
setSetting(r.db, 'restaurant_phone', '0100 555 7788');

const loginResp = await fetch(`http://127.0.0.1:${PORT}/api/login`, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ userId: 1, pin: '1234' }),
});
console.log('login status', loginResp.status);
const loginText = await loginResp.text();
console.log('login body', loginText.slice(0, 120));
const login = JSON.parse(loginText);
const token = login.token;
const api2 = (p2, body) => fetch(`http://127.0.0.1:${PORT}${p2}`, { method: body === undefined ? 'GET' : 'POST',
  headers: { 'content-type': 'application/json', 'x-token': token }, body: body === undefined ? undefined : JSON.stringify(body) }).then((x) => x.json());
await api2('/api/remote/start', {});
await new Promise((r2) => setTimeout(r2, 700));
await api2('/api/remote/code', {});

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
await evaluate(`(() => { const b=[...document.querySelectorAll('[data-tab]')].find(x=>x.textContent.includes('الوصول من بره')); if(b) b.click(); return !!b; })()`);
await sleep(1800);
await shot('55-remote-settings'); made.push('55-remote-settings');

await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/pair` });
await sleep(1400);
await shot('55b-pair-page'); made.push('55b-pair-page');

// pair a device the way the phone does: through the tunnel, with the live code
const st = await api2('/api/remote');
const liveCode = st.code;
await fetch(`http://127.0.0.1:${PORT}/api/pair`, { method: 'POST',
  headers: { 'content-type': 'application/json', 'cf-connecting-ip': '198.51.100.7' },
  body: JSON.stringify({ code: liveCode, name: 'لابتوب عمر — ماك بوك' }) });
await new Promise((r2) => setTimeout(r2, 400));

await send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 768, deviceScaleFactor: 2, mobile: false });
await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/?t=${token}#/settings` });
await sleep(2400);
await evaluate(`(() => { const b=[...document.querySelectorAll('[data-tab]')].find(x=>x.textContent.includes('الوصول من بره')); if(b) b.click(); return !!b; })()`);
await sleep(2000);
await shot('55c-remote-devices'); made.push('55c-remote-devices');

console.log(made.join('\n'));
ws.close();
chrome.kill('SIGKILL');
require('../app/core/tunnel.js').stop(null);
server.close();
process.exit(0);
