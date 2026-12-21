// After the login-card crash fix: sign in and walk the screens that the shell draws,
// so the guard did not turn a working screen into a dead one.
import fs from 'node:fs';
import { spawn } from 'node:child_process';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const BIN = '/downloads/smartrescafe/dist/linux-unpacked/smartrescafe';
const DATA = '/tmp/diag-after';
fs.rmSync(DATA, { recursive: true, force: true }); fs.mkdirSync(DATA, { recursive: true });
const { startScreen } = await import('./recorder.mjs');
await startScreen();
const app = spawn(BIN, ['--no-sandbox', '--remote-debugging-port=9352'], { env: { ...process.env, DISPLAY: ':99', SRCF_DATA: DATA }, stdio: ['ignore', 'pipe', 'pipe'] });
let alog = ''; app.stdout.on('data', (d) => { alog += d; }); app.stderr.on('data', (d) => { alog += d; });
const { WebSocket } = await import('ws');
let ws = null; const t0 = Date.now();
while (!ws && Date.now() - t0 < 60000) {
  try {
    const list = await fetch('http://127.0.0.1:9352/json', { signal: AbortSignal.timeout(1500) }).then((r) => r.json());
    const page = list.filter((t) => t.type === 'page')[0];
    if (page) { ws = new WebSocket(page.webSocketDebuggerUrl, { perMessageDeflate: false, maxPayload: 64 * 1024 * 1024 }); await new Promise((res, rej) => { ws.on('open', res); ws.on('error', rej); }); }
  } catch {}
  if (!ws) await sleep(400);
}
if (!ws) { console.log('NO TARGET'); process.exit(1); }
let id = 0; const pend = new Map(); const errs = [];
ws.on('message', (raw) => {
  const m = JSON.parse(raw.toString());
  if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); return; }
  if (m.method === 'Runtime.exceptionThrown') errs.push((m.params.exceptionDetails.exception || {}).description || m.params.exceptionDetails.text);
  if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') errs.push('log: ' + m.params.entry.text + ' ' + (m.params.entry.url || ''));
});
const cmd = (method, params = {}) => new Promise((res) => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => (await cmd('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result?.result?.value;
const shot = async (name) => { const r = await cmd('Page.captureScreenshot', { format: 'png' }); if (r.result?.data) fs.writeFileSync('/downloads/' + name + '.png', Buffer.from(r.result.data, 'base64')); };
await cmd('Runtime.enable'); await cmd('Log.enable'); await cmd('Page.enable');
await sleep(6000);
const out = {};
out.login = await ev(`document.querySelector('.user-card[data-id="3"]').click(); document.getElementById('pin').value='3333'; document.getElementById('go').click(); 'sent'`);
await sleep(3500);
out.afterLogin = await ev(`document.body.innerText.replace(/\\s+/g,' ').slice(0,90)`);
await shot('fix-tables');
out.screens = {};
for (const [h, name] of [['#/pos', 'pos'], ['#/menu', 'menu'], ['#/tables', 'tables'], ['#/settings', 'settings'], ['#/kitchen', 'kitchen'], ['#/orders', 'orders']]) {
  await ev(`location.hash='${h}'; 'ok'`);
  await sleep(2200);
  out.screens[name] = await ev(`document.body.innerText.replace(/\\s+/g,' ').slice(0,70)`);
}
// F2 now that a session exists: the POS shortcut must still work
await ev(`location.hash='#/tables'; 'ok'`); await sleep(1200);
await cmd('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'F2', code: 'F2', windowsVirtualKeyCode: 113, nativeVirtualKeyCode: 113 });
await cmd('Input.dispatchKeyEvent', { type: 'keyUp', key: 'F2', code: 'F2', windowsVirtualKeyCode: 113, nativeVirtualKeyCode: 113 });
await sleep(1500);
out.afterF2 = await ev(`document.body.innerText.replace(/\\s+/g,' ').slice(0,80)`);
out.toasts = await ev(`[...document.querySelectorAll('#toast-root div')].map(t=>t.innerText).join(' | ')`);
out.errors = errs.slice(0, 8);
await shot('fix-pos');
console.log(JSON.stringify(out, null, 2).slice(0, 4000));
app.kill('SIGTERM'); await sleep(500); process.exit(0);
