// End to end: the customer orders on the live page, the packaged app drains it, the shop sees it.
import fs from 'node:fs';
import { spawn, execSync } from 'node:child_process';
import { Rec, startScreen, stopScreen, sleep, x, W, H } from './recorder.mjs';
const BIN = '/downloads/smartrescafe/dist/linux-unpacked/smartrescafe';
const PORT = 9360;
const BASE = 'https://smartrescafe-menu.gym-software.workers.dev';
const TOKEN = '3d2b25995a15f43aaf7d6cbc';
const REF = 'e2e' + Date.now().toString(36);
const { prof } = await startScreen();
const app = spawn(BIN, ['--no-sandbox', `--remote-debugging-port=${PORT}`], { env: { ...process.env, DISPLAY: ':99', SRCF_DATA: '/tmp/blocks-data' }, stdio: 'ignore' });
await sleep(10000);
const { WebSocket } = await import('ws');
let page = null;
for (let i = 0; i < 60 && !page; i++) { try { const l = await fetch(`http://127.0.0.1:${PORT}/json`).then(r => r.json()); page = l.find(t => t.type === 'page' && /127\.0\.0\.1:\d+/.test(t.url)); } catch {} if (!page) await sleep(300); }
const ws = new WebSocket(page.webSocketDebuggerUrl, { perMessageDeflate: false, maxPayload: 64 * 1024 * 1024 });
await new Promise((res, rej) => { ws.on('open', res); ws.on('error', rej); });
let id = 0; const pending = new Map();
ws.on('message', (raw) => { const m = JSON.parse(raw.toString()); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const rec = new Rec({ port: 0, dbFile: '', profile: prof });
rec.ws = ws; rec.send = send;
rec.js = async (e) => { const r = await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 300)); return r.result?.result?.value; };
let wid = '';
for (let i = 0; i < 20 && !wid; i++) { try { wid = x('xdotool search --onlyvisible --name "Smart ResCafe" | head -1').trim(); } catch {} if (!wid) await sleep(300); }
x(`xdotool windowsize ${wid} ${W} ${H}`); x(`xdotool windowmove ${wid} 0 0`);
await rec.js(`(async () => { const r = await api('/login', { method: 'POST', body: { userId: 1, pin: '1234' } }); S.token = r.token; S.user = r.user; sessionStorage.setItem('srcf_token', r.token); await boot(); go('#/tables'); })()`);
await sleep(2500);
console.log('APP STATE', await rec.js(`(async () => JSON.stringify(await api('/online/state')))()`));

// the customer orders on the live page
const order = { items: [{ id: 1, qty: 2 }, { id: 3, qty: 1 }], client_ref: REF, note: 'من غير سكر', phone: '01000000000' };
const posted = await fetch(`${BASE}/api/menu/${TOKEN}/order`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(order) }).then(r => r.json());
console.log('CUSTOMER POSTED', JSON.stringify(posted));

// wait for the shop to drain it
let found = null;
for (let i = 0; i < 20 && !found; i++) {
  await sleep(2000);
  found = await rec.js(`(async () => { const list = await api('/orders-list'); const o = list.orders.find(x => (x.notes||'').includes('من غير سكر')); return o ? JSON.stringify(o) : ''; })()`);
}
console.log('SHOP ORDER', found || 'NOT DRAINED');
const status = await fetch(`${BASE}/api/menu/${TOKEN}/status?client_ref=${REF}`).then(r => r.json());
console.log('CUSTOMER STATUS', JSON.stringify(status));
x('scrot -o /downloads/e2e-floor.png');
await rec.js(`go('#/kitchen')`); await sleep(2500);
x('scrot -o /downloads/e2e-kitchen.png');
console.log('AFTER', await rec.js(`(async () => JSON.stringify(await api('/online/state')))()`));
try { app.kill('SIGKILL'); } catch {}
try { execSync('pkill -f linux-unpacked/smartrescafe'); } catch {}
await stopScreen();
process.exit(0);
