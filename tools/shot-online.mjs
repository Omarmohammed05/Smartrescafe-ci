// Screenshots for the online-ordering stage: the settings tab with the three switches and the
// QR, and the printable table card. Runs the real server and the real renderer.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import WebSocket from 'ws';
const require = createRequire(import.meta.url);
const { createServer } = require('../app/server/api.js');
const { demoData } = require('./demo-data.mjs');
const { openDb, setSetting } = require('../app/core/db.js');

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT = path.join(ROOT, 'shots');
fs.mkdirSync(OUT, { recursive: true });
const PORT = 4179, CDP = 9336;

const dbFile = path.join(ROOT, 'data', 'online-demo.db');
for (const f of [dbFile, dbFile + '-wal', dbFile + '-shm']) fs.rmSync(f, { force: true });
const r = demoData(dbFile);
setSetting(r.db, 'online_ordering', true);
setSetting(r.db, 'notifications', true);
setSetting(r.db, 'online_public_base', 'https://smartrescafe.pages.dev');
// the shop has to look set up, otherwise the first-run screen takes over instead of settings
setSetting(r.db, 'restaurant_name', 'كافيه ريزيدنس');
setSetting(r.db, 'profile_done', true);
setSetting(r.db, 'phone', '01097860960');
setSetting(r.db, 'address', 'القاهرة');

const server = createServer({ db: r.db, outDir: path.join(ROOT, 'data', 'print-outs') });
await new Promise((res) => server.listen(PORT, '0.0.0.0', res));
const login = await fetch(`http://127.0.0.1:${PORT}/api/login`, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ userId: 1, pin: '1234' }),
}).then((x) => x.json());

const chrome = spawn('/usr/bin/google-chrome', ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
  `--remote-debugging-port=${CDP}`, '--window-size=1366,900', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r2) => setTimeout(r2, ms));
let ws, msgId = 0; const pending = new Map();
async function connect() {
  for (let i = 0; i < 40; i++) {
    try {
      const list = await fetch(`http://127.0.0.1:${CDP}/json`).then((x) => x.json());
      const page = list.find((t) => t.type === 'page');
      if (page) {
        ws = new WebSocket(page.webSocketDebuggerUrl, { perMessageDeflate: false, maxPayload: 200 * 1024 * 1024 });
        await new Promise((res, rej) => { ws.on('open', res); ws.on('error', rej); });
        ws.on('message', (raw) => { const m = JSON.parse(raw.toString()); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
        return;
      }
    } catch { /* retry */ }
    await sleep(250);
  }
  throw new Error('no chrome page');
}
const send = (method, params = {}) => new Promise((resolve) => { const id = ++msgId; pending.set(id, resolve); ws.send(JSON.stringify({ id, method, params })); });
async function shot(name, opts = {}) {
  const res = await send('Page.captureScreenshot', { format: 'png', ...opts });
  fs.writeFileSync(path.join(OUT, name + '.png'), Buffer.from(res.result.data, 'base64'));
  console.log('shot', name);
}

await connect();
await send('Page.enable');
await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 2, mobile: false });
await fetch(`http://127.0.0.1:${PORT}/api/branches`, {
  method: 'POST', headers: { 'content-type': 'application/json', 'x-token': login.token },
  body: JSON.stringify({ name: 'فرع المعادي', phone: '01000000000', address: 'المعادي' }),
});
await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/?t=${login.token}#/settings` });
await sleep(3000);
const tabInfo = await send('Runtime.evaluate', { expression: `(() => {
  const tabs=[...document.querySelectorAll('[data-tab]')].map(b=>b.dataset.tab);
  const b=[...document.querySelectorAll('[data-tab]')].find(x=>x.dataset.tab==='online');
  if (b) b.click();
  return JSON.stringify({tabs, clicked: !!b});
})()`, awaitPromise: true, returnByValue: true });
console.log('tabs:', tabInfo.result && tabInfo.result.result && tabInfo.result.result.value);
const txt = await send('Runtime.evaluate', { expression: 'document.body.innerText.slice(0,240)', returnByValue: true });
console.log('page:', txt.result && txt.result.result && txt.result.result.value);
await sleep(2500);
await shot('65-settings-online-switches');

await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/?t=${login.token}#/home` });
await sleep(2600);
await shot('67-branch-switcher');
await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/?t=${login.token}#/settings` });
await sleep(2400);
for (let i = 0; i < 3; i++) {
  const r = await send('Runtime.evaluate', { expression: `(() => { const b=[...document.querySelectorAll('[data-tab]')].find(x=>x.dataset.tab==='online'); if(b) b.click(); return document.querySelector('.panel h3') ? document.querySelector('.panel h3').textContent : ''; })()`, awaitPromise: true, returnByValue: true });
  console.log('tab click', i, r.result && r.result.result && r.result.result.value);
  await sleep(1800);
}
await shot('65-settings-online-switches');
await send('Emulation.setDeviceMetricsOverride', { width: 420, height: 620, deviceScaleFactor: 2, mobile: true });
await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/card` });
await sleep(2000);
await shot('66-table-card');

server.close();
chrome.kill('SIGKILL');
process.exit(0);
