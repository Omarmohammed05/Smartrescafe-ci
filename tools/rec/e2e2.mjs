// End to end without a screen manager: the app runs under xvfb-run, everything else is CDP.
import fs from 'node:fs';
import { spawn } from 'node:child_process';
const BIN = '/downloads/smartrescafe/dist/linux-unpacked/smartrescafe';
const PORT = 9370;
const BASE = 'https://smartrescafe-menu.gym-software.workers.dev';
const TOKEN = '3d2b25995a15f43aaf7d6cbc';
const REF = 'e2e' + Date.now().toString(36);
const app = spawn(BIN, ['--no-sandbox', `--remote-debugging-port=${PORT}`], { env: { ...process.env, SRCF_DATA: '/tmp/blocks-data' }, stdio: 'ignore' });
const { WebSocket } = await import('ws');
let page = null;
for (let i = 0; i < 80 && !page; i++) {
  try { const l = await fetch(`http://127.0.0.1:${PORT}/json`).then(r => r.json()); page = l.find(t => t.type === 'page' && /127\.0\.0\.1:\d+/.test(t.url)); } catch {}
  if (!page) await new Promise(r => setTimeout(r, 400));
}
if (!page) { console.log('NO PAGE'); process.exit(1); }
const ws = new WebSocket(page.webSocketDebuggerUrl, { perMessageDeflate: false, maxPayload: 64 * 1024 * 1024 });
await new Promise((res, rej) => { ws.on('open', res); ws.on('error', rej); });
let id = 0; const pending = new Map();
ws.on('message', (raw) => { const m = JSON.parse(raw.toString()); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const js = async (e) => { const r = await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 200)); return r.result?.result?.value; };
const shot = async (file) => { const s = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(file, Buffer.from(s.result.data, 'base64')); };
await js(`(async () => { const r = await api('/login', { method: 'POST', body: { userId: 1, pin: '1234' } }); S.token = r.token; S.user = r.user; sessionStorage.setItem('srcf_token', r.token); await boot(); go('#/tables'); })()`);
await new Promise(r => setTimeout(r, 3000));
console.log('STATE BEFORE', await js(`(async () => JSON.stringify(await api('/online/state')))()`));
const posted = await fetch(`${BASE}/api/menu/${TOKEN}/order`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ items: [{ id: 1, qty: 2 }, { id: 3, qty: 1 }], client_ref: REF, note: 'من غير سكر', phone: '01000000000' }) }).then(r => r.json());
console.log('CUSTOMER POSTED', JSON.stringify(posted), 'ref', REF);
let found = '';
for (let i = 0; i < 15 && !found; i++) {
  await new Promise(r => setTimeout(r, 2000));
  found = await js(`(async () => { const list = await api('/orders-list'); const o = list.orders.find(x => (x.notes||'').includes('من غير سكر')); return o ? JSON.stringify(o) : ''; })()`);
}
console.log('SHOP ORDER', found || 'NOT DRAINED');
console.log('CUSTOMER STATUS', JSON.stringify(await fetch(`${BASE}/api/menu/${TOKEN}/status?client_ref=${REF}`).then(r => r.json())));
await js(`go('#/tables')`); await new Promise(r => setTimeout(r, 2000)); await shot('/downloads/e2e-floor.png');
await js(`go('#/kitchen')`); await new Promise(r => setTimeout(r, 2000)); await shot('/downloads/e2e-kitchen.png');
await js(`go('#/settings')`); await new Promise(r => setTimeout(r, 1500));
await js(`(async () => { await screenSettings('online'); await new Promise(r => setTimeout(r, 2000)); })()`);
await new Promise(r => setTimeout(r, 1500)); await shot('/downloads/e2e-settings.png');
console.log('STATE AFTER', await js(`(async () => JSON.stringify(await api('/online/state')))()`));
try { app.kill('SIGKILL'); } catch {}
process.exit(0);
