// Screenshots for the assistant: the floating button, a typed question, a photographed
// supplier invoice, the approval card, and the purchase that only exists after approval.
// The app runs for real against the local relay harness (no provider key offline, so the
// harness answers with a fixed invoice). The write path and the screens are the real ones.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import WebSocket from 'ws';
const require = createRequire(import.meta.url);
const { createServer } = require('../app/server/api.js');
const { demoData } = require('./demo-data.mjs');
const { setSetting } = require('../app/core/db.js');
const dash = require('../app/core/dashboard.js');
const license = require('../app/core/license.js');
// a fixed demo device code, so this harness can pair once and keep its licence on the relay
license.deviceCode = () => 'SRCF-DEMO-2345-6789-2345';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT = path.join(ROOT, 'shots');
const PORT = 4182, CDP = 9338, RELAY = 'https://smartrescafe-licences.gym-software.workers.dev';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const dbFile = path.join(ROOT, 'data', 'assistant-live2.db');
// the same database is reused between runs so the paired device keeps its secret
if (!fs.existsSync(dbFile)) for (const f of [dbFile + '-wal', dbFile + '-shm']) fs.rmSync(f, { force: true });
const r = demoData(dbFile);
setSetting(r.db, 'restaurant_name', 'كافيه ريزيدنس');
setSetting(r.db, 'profile_done', true);
setSetting(r.db, 'assistant_enabled', true);
setSetting(r.db, 'license_relay_url', RELAY);

try { await dash.newCode(r.db, 1); console.log('shop registered on the live relay'); }
catch (e) { console.log('shop already paired:', e.message); }

const server = createServer({ db: r.db, outDir: path.join(ROOT, 'data', 'print-outs') });
await new Promise((res) => server.listen(PORT, '0.0.0.0', res));
const login = await fetch(`http://127.0.0.1:${PORT}/api/login`, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ userId: 1, pin: '1234' }),
}).then((x) => x.json());

const chrome = spawn('/usr/bin/google-chrome', ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
  `--remote-debugging-port=${CDP}`, '--window-size=1366,900', 'about:blank'], { stdio: 'ignore' });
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
async function shot(name) {
  const res = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUT, name + '.png'), Buffer.from(res.result.data, 'base64'));
  console.log('shot', name);
}
async function evalJs(expression) {
  const out = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  return out.result && out.result.result && out.result.result.value;
}
async function clickSel(sel) {
  return evalJs(`(() => { const b = document.querySelector(${JSON.stringify(sel)}); if (!b) return 'missing'; b.click(); return 'ok'; })()`);
}

await connect();
await send('Page.enable');
await send('Runtime.enable');
await send('DOM.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 2, mobile: false });

await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/?t=${login.token}#/home` });
await sleep(4200);
console.log('fab:', await evalJs(`!!document.querySelector('#assist-fab')`));
await shot('75-live-button');

await clickSel('#assist-fab');
await sleep(900);
console.log('panel:', await evalJs(`document.querySelector('.as-quota') ? document.querySelector('.as-quota').textContent : 'no panel'`));
await shot('76-live-open');

await evalJs(`(() => { const t = document.querySelector('#as-text'); t.value = 'إيه أكتر مادة خلصت من المخزن النهاردة؟'; return t.value.length; })()`);
await clickSel('#as-send');
await sleep(22000);
console.log('messages:', await evalJs(`document.querySelectorAll('.as-msg').length`));
await shot('77-live-answer');

await clickSel('#as-cam');
await sleep(700);
const doc = await send('DOM.getDocument', { depth: -1, pierce: true });
const node = await send('DOM.querySelector', { nodeId: doc.result.root.nodeId, selector: 'input[type=file]' });
console.log('file input node:', node.result && node.result.nodeId);
await send('DOM.setFileInputFiles', { nodeId: node.result.nodeId, files: [path.join(ROOT, 'data', 'invoice-photo.jpg')] });
await sleep(1600);
console.log('photo ready:', await evalJs(`document.querySelector('.as-photo') ? document.querySelector('.as-photo span').textContent : 'none'`));
await shot('78-live-photo');

await clickSel('#as-send');
await sleep(26000);
console.log('card:', await evalJs(`document.querySelector('.as-card-h') ? document.querySelector('.as-card-h').textContent : 'no card'`));
await shot('79-live-approval-card');

await clickSel('[data-as-ok]');
await sleep(2200);
console.log('after approve:', await evalJs(`document.querySelector('.as-card.done') ? document.querySelector('.as-card.done').innerText.replace(/\\n/g,' | ') : 'not approved'`));
await shot('80-live-approved');

await clickSel('#as-close');
await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/?t=${login.token}#/purchases` });
await sleep(2600);
await shot('81-live-purchases');

const purchases = await fetch(`http://127.0.0.1:${PORT}/api/purchases`, { headers: { 'x-token': login.token } }).then((x) => x.json());
console.log('purchases in the database:', purchases.purchases.length, JSON.stringify(purchases.purchases[0] && {
  id: purchases.purchases[0].id, supplier: purchases.purchases[0].supplier_name, total: purchases.purchases[0].total,
  lines: (purchases.purchases[0].lines || []).map((l) => l.name + ' ' + l.qty + 'x' + l.unit_cost),
}));

server.close(); chrome.kill('SIGKILL');
process.exit(0);
