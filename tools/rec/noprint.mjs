// Paying without a receipt: the sale must land exactly like a printed one, with no print job
// and no error toast — tested against a demo shop whose receipt printer is a dead IP address.
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { startScreen, stopScreen, sleep } from './recorder.mjs';

const PORT = 4325;
const DATA = '/tmp/noprint-data';
fs.rmSync(DATA, { recursive: true, force: true }); fs.mkdirSync(DATA, { recursive: true });
const out = (s) => { fs.appendFileSync('/tmp/noprint.out', s + '\n'); process.stdout.write(s + '\n'); };
fs.writeFileSync('/tmp/noprint.out', 'start\n');

const server = spawn('/downloads/smartrescafe/dist/linux-unpacked/smartrescafe', ['/downloads/smartrescafe/app/server/standalone.js'], {
  env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', SRCF_DB: DATA + '/smartrescafe.db', PORT: String(PORT), SRCF_HOST: '127.0.0.1' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let slog = ''; server.stdout.on('data', (d) => { slog += d; }); server.stderr.on('data', (d) => { slog += d; });
let up = null;
for (let i = 0; i < 60 && !up; i++) { try { up = await fetch(`http://127.0.0.1:${PORT}/api/health`).then((r) => r.json()); } catch { await sleep(500); } }
if (!up) { out('SERVER FAILED ' + slog.slice(-300)); process.exit(1); }

const { prof } = await startScreen();
const args = ['--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check', '--disable-translate', '--disable-features=Translate,TranslateUI,OptimizationHints,MediaRouter', '--window-position=0,0', '--window-size=1440,810'];
const chrome = spawn('/usr/bin/google-chrome', [...args, `--user-data-dir=${prof}`, `--app=http://127.0.0.1:${PORT}/#/tables`, '--remote-debugging-port=9481'], { stdio: 'ignore', env: { ...process.env, DISPLAY: ':99' } });
const { WebSocket } = await import('ws');
let page = null;
for (let i = 0; i < 100 && !page; i++) {
  try { const list = await fetch('http://127.0.0.1:9481/json').then((r) => r.json()); page = list.find((t) => t.type === 'page' && /127\.0\.0\.1:4325/.test(t.url)); } catch {}
  if (!page) await sleep(300);
}
if (!page) { out('NO PAGE'); process.exit(1); }
const ws = new WebSocket(page.webSocketDebuggerUrl, { perMessageDeflate: false, maxPayload: 64 * 1024 * 1024 });
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pend = new Map(); const thrown = [];
ws.onmessage = (e) => { let m; try { m = JSON.parse(e.data || e); } catch { return; } if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); return; } if (m.method === 'Runtime.exceptionThrown') thrown.push((m.params.exceptionDetails.exception || {}).description || m.params.exceptionDetails.text); };
const cmd = (method, params = {}) => new Promise((res) => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (x) => (await cmd('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true })).result?.result?.value;
await cmd('Runtime.enable'); await cmd('Page.enable');
await sleep(3500);

// sign in as the cashier and open the order that is already on طاولة ٢
await ev(`document.querySelector('.user-card[data-id="3"]').click(); document.getElementById('pin').value='3333'; document.getElementById('go').click(); 'ok'`);
await sleep(3000);
await sleep(1500);
out('AFTER-LOGIN ' + await ev(`document.body.innerText.replace(/\\s+/g,' ').slice(0,120)`));
const token = await ev(`sessionStorage.getItem('srcf_token')`);
out('TOKEN ' + String(token).slice(0,8));
const api = async (path, opts = {}) => fetch(`http://127.0.0.1:${PORT}/api${path}`, { method: opts.method || 'GET', headers: { 'content-type': 'application/json', 'x-token': token }, body: opts.body ? JSON.stringify(opts.body) : undefined }).then((r) => r.json());
// a real order on a real table, with two items on it
const tables0 = await api('/tables');
const free = (tables0.tables || []).find((t) => !t.order);
const ord = await api('/orders', { method: 'POST', body: { tableId: free.id, type: 'dine_in', guests: 2 } });
const menu0 = await api('/menu');
const it1 = menu0.items[0];
const it2 = menu0.items[1];
await api('/order-items', { method: 'POST', body: { orderId: ord.order.id, itemId: it1.id, qty: 2 } });
await api('/order-items', { method: 'POST', body: { orderId: ord.order.id, itemId: it2.id, qty: 1 } });
const open = { number: ord.order.number, total: ord.order.total, tableId: free.id };
out('OPEN-ORDER ' + JSON.stringify(open));
const printsBefore = fs.existsSync(DATA + '/print-outs') ? fs.readdirSync(DATA + '/print-outs').length : 0;

// through the UI: the order, then the pay modal, then the no-print button
await ev(`location.hash='#/order/${ord.order.id}'; 'ok'`); await sleep(3000);
await ev(`document.querySelector('[data-act="pay"]').click(); 'ok'`);
await sleep(2000);
out('SCREEN ' + await ev(`document.body.innerText.replace(/\\s+/g,' ').slice(0,100)`));
out('MODAL-HTML ' + await ev(`(document.querySelector('#modal-root')||{}).innerHTML ? 'yes' : 'empty'`));
out('MODAL-BUTTONS ' + await ev(`[...document.querySelectorAll('#modal-root .foot .btn')].map(b=>b.innerText).join(' | ')`));
const png1 = (await cmd('Page.captureScreenshot', { format: 'png' })).result?.data;
if (png1) fs.writeFileSync('/downloads/noprint-1-modal.png', Buffer.from(png1, 'base64'));
await ev(`document.getElementById('confirm-noprint').click(); 'ok'`);
await sleep(3000);
out('TOAST ' + await ev(`[...document.querySelectorAll('#toast-root div')].map(t=>t.innerText).join(' | ')`));
const png2 = (await cmd('Page.captureScreenshot', { format: 'png' })).result?.data;
if (png2) fs.writeFileSync('/downloads/noprint-2-after.png', Buffer.from(png2, 'base64'));

const after = await api('/orders-list');
const paid = await api('/invoices?q=' + open.number);
const printsAfter = fs.existsSync(DATA + '/print-outs') ? fs.readdirSync(DATA + '/print-outs').length : 0;
const inv = (paid.invoices || [])[0] || {};
out('RESULT ' + JSON.stringify({
  stillOpen: (after.orders || []).some((o) => o.number === open.number),
  invoice: { number: inv.number, total: inv.total, paid: inv.paid, methods: inv.methods },
  printFiles: { before: printsBefore, after: printsAfter },
  threw: thrown.slice(0, 3),
}));
try { chrome.kill('SIGKILL'); } catch {}
try { server.kill('SIGKILL'); } catch {}
try { stopScreen(); } catch {}
process.exit(0);
