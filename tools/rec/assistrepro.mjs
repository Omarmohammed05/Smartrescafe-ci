// Reproduce the assistant's «مش مسموح» on a packaged build with the state a fresh shop has:
// empty install, setup done, then ask the assistant a plain question. Prints the app's answer,
// then the same call straight at the relay, so the cause is the relay's own words.
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { startScreen, stopScreen, sleep } from './recorder.mjs';

const BIN = '/downloads/smartrescafe/dist/linux-unpacked/smartrescafe';
const DATA = '/tmp/assist-data';
fs.rmSync(DATA, { recursive: true, force: true }); fs.mkdirSync(DATA, { recursive: true });
const out = (s) => { fs.appendFileSync('/tmp/assist.out', s + '\n'); process.stdout.write(s + '\n'); };
fs.writeFileSync('/tmp/assist.out', 'start\n');
const RELAY = 'https://smartrescafe-licences.gym-software.workers.dev';

const { prof } = await startScreen();
const app = spawn(BIN, ['--no-sandbox', '--remote-debugging-port=9491'], { env: { ...process.env, DISPLAY: ':99', SRCF_DATA: DATA }, stdio: ['ignore', 'pipe', 'pipe'] });
let alog = ''; app.stdout.on('data', (d) => { alog += d; }); app.stderr.on('data', (d) => { alog += d; });
const { WebSocket } = await import('ws');
let ws = null;
for (let i = 0; i < 80 && !ws; i++) {
  try { const l = await fetch('http://127.0.0.1:9491/json').then((r) => r.json()); const p = l.find((t) => t.type === 'page'); if (p) { ws = new WebSocket(p.webSocketDebuggerUrl, { perMessageDeflate: false, maxPayload: 64 * 1024 * 1024 }); await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; }); } } catch {}
  if (!ws) await sleep(500);
}
if (!ws) { out('NO TARGET ' + alog.slice(-300)); process.exit(1); }
let id = 0; const pend = new Map();
ws.onmessage = (e) => { let m; try { m = JSON.parse(e.data || e); } catch { return; } if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
const cmd = (method, params = {}) => new Promise((res) => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (x) => (await cmd('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true })).result?.result?.value;
await cmd('Runtime.enable'); await cmd('Page.enable');
await sleep(4500);

// the same first run he had: setup, then the assistant
await ev(`document.getElementById('su-shop').value='مطعم الفحص'; document.getElementById('su-name').value='عمر'; document.getElementById('su-pin').value='1234'; document.getElementById('su-pin2').value='1234'; document.getElementById('su-go').click(); 'ok'`);
await sleep(4000);
out('AFTER-SETUP ' + await ev(`document.body.innerText.replace(/\\s+/g,' ').slice(0, 70)`));

const probe = await ev(`(async () => {
  const t = sessionStorage.getItem('srcf_token');
  const get = async (p) => { const r = await fetch('/api' + p, { headers: { 'x-token': t } }); return { status: r.status, body: await r.json().catch(() => null) }; };
  const ask = await fetch('/api/assistant/ask', { method: 'POST', headers: { 'content-type': 'application/json', 'x-token': t }, body: JSON.stringify({ prompt: 'hi' }) });
  const askBody = await ask.json().catch(() => null);
  const usage = await get('/assistant/usage');
  const lic = await get('/license');
  const boot = await get('/boot');
  return { ask: { status: ask.status, body: askBody }, usage, device: lic.body && lic.body.deviceCode, relayUrl: (boot.body && boot.body.settings || {}).license_relay_url, registered: (boot.body && boot.body.settings || {}).online_registered_at, regErr: (boot.body && boot.body.settings || {}).shop_register_error };
})()`);
out('APP-ASK ' + JSON.stringify(probe));

// and the relay's own answer to the same credentials the app just used
const direct = await ev(`(async () => {
  const t = sessionStorage.getItem('srcf_token');
  const b = await fetch('/api/boot', { headers: { 'x-token': t } }).then((r) => r.json());
  const creds = await fetch('/api/dashboard-phone/state', { headers: { 'x-token': t } }).then((r) => r.json()).catch(() => null);
  return { relay: b.settings.license_relay_url, device: b.license && b.license.deviceCode, creds };
})()`);
out('CREDS ' + JSON.stringify(direct).slice(0, 300));

try { app.kill('SIGKILL'); } catch {}
try { stopScreen(); } catch {}
process.exit(0);
