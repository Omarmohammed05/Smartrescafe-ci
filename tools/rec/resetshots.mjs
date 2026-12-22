// Three shots of «البدء من جديد» on a real packaged install that already has data:
// the block in settings, the confirmation with the word typed, and the setup screen it returns to.
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { startScreen, stopScreen, sleep } from './recorder.mjs';

const BIN = '/downloads/smartrescafe/dist/linux-unpacked/smartrescafe';
const DATA = '/tmp/reset-shots-data';
fs.rmSync(DATA, { recursive: true, force: true }); fs.mkdirSync(DATA, { recursive: true });
const out = (s) => { fs.appendFileSync('/tmp/resetshots.out', s + '\n'); process.stdout.write(s + '\n'); };
fs.writeFileSync('/tmp/resetshots.out', 'start\n');

const { prof } = await startScreen();
// SRCF_DEMO=1 gives this run the demo café, so the install looks like his Mac does today
const app = spawn(BIN, ['--no-sandbox', '--remote-debugging-port=9471'], { env: { ...process.env, DISPLAY: ':99', SRCF_DATA: DATA, SRCF_DEMO: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
let alog = ''; app.stdout.on('data', (d) => { alog += d; }); app.stderr.on('data', (d) => { alog += d; });

const { WebSocket } = await import('ws');
let ws = null;
for (let i = 0; i < 80 && !ws; i++) {
  try {
    const list = await fetch('http://127.0.0.1:9471/json', { signal: AbortSignal.timeout(1500) }).then((r) => r.json());
    const page = list.find((t) => t.type === 'page');
    if (page) { ws = new WebSocket(page.webSocketDebuggerUrl, { perMessageDeflate: false, maxPayload: 64 * 1024 * 1024 }); await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; }); }
  } catch { ws = null; }
  if (!ws) await sleep(500);
}
if (!ws) { out('NO TARGET ' + alog.slice(-300)); process.exit(1); }
let id = 0; const pend = new Map();
ws.onmessage = (e) => { let m; try { m = JSON.parse(e.data || e); } catch { return; } if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
const cmd = (method, params = {}) => new Promise((res) => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (x) => (await cmd('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true })).result?.result?.value;
const shot = async (name) => { const r = await cmd('Page.captureScreenshot', { format: 'png' }); if (r.result?.data) fs.writeFileSync('/downloads/' + name + '.png', Buffer.from(r.result.data, 'base64')); };
await cmd('Runtime.enable'); await cmd('Page.enable');
await sleep(4000);

// sign in as the owner of the demo shop
out('LOGIN ' + await ev(`document.querySelector('.user-card[data-id="1"]').click(); document.getElementById('pin').value='1234'; document.getElementById('go').click(); 'sent'`));
await sleep(3000);
await ev(`location.hash='#/settings'; 'ok'`); await sleep(2500);
await ev(`document.querySelector('[data-tab="profile"]').click(); 'ok'`); await sleep(2000);
out('PANEL ' + await ev(`!!document.querySelector('[data-act="reset-all"]')`));
// bring the block into view, the way he would find it by scrolling the tab
await ev(`(() => { const b = document.querySelector('[data-act="reset-all"]'); b.scrollIntoView({ block: 'center' }); const m = document.querySelector('main') || document.scrollingElement; if (m) m.scrollTop = m.scrollHeight; return 'ok'; })()`);
await sleep(1200);
await shot('reset-1-block');

// type the word the button asks for
await ev(`document.getElementById('reset-word').value='امسح'; document.getElementById('reset-word').focus(); 'ok'`);
await sleep(900);
await shot('reset-2-word');
out('WORD ' + await ev(`document.getElementById('reset-word').value`));

// the same request the button makes, then the screen the app returns to
const res = await ev(`(async () => { const t = sessionStorage.getItem('srcf_token'); const r = await fetch('/api/reset', { method: 'POST', headers: { 'content-type': 'application/json', 'x-token': t }, body: JSON.stringify({ confirm: 'امسح' }) }); return r.status + ' ' + (await r.text()).slice(0, 80); })()`);
out('RESET ' + res);
await ev(`sessionStorage.removeItem('srcf_token'); location.reload(); 'ok'`);
await sleep(5000);
out('AFTER ' + await ev(`document.body.innerText.replace(/\\s+/g,' ').slice(0, 100)`));
await shot('reset-3-setup');

try { app.kill('SIGKILL'); } catch {}
try { stopScreen(); } catch {}
process.exit(0);
