// The in-app confirmation dialog for «البدء من جديد», on the packaged build.
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { startScreen, stopScreen, sleep } from './recorder.mjs';

const BIN = '/downloads/smartrescafe/dist/linux-unpacked/smartrescafe';
const DATA = '/tmp/rdlg-data';
fs.rmSync(DATA, { recursive: true, force: true }); fs.mkdirSync(DATA, { recursive: true });
const { prof } = await startScreen();
const app = spawn(BIN, ['--no-sandbox', '--remote-debugging-port=9473'], { env: { ...process.env, DISPLAY: ':99', SRCF_DATA: DATA, SRCF_DEMO: '1' }, stdio: 'ignore' });
const { WebSocket } = await import('ws');
let ws = null;
for (let i = 0; i < 80 && !ws; i++) {
  try {
    const l = await fetch('http://127.0.0.1:9473/json').then((r) => r.json());
    const p = l.find((t) => t.type === 'page');
    if (p) { ws = new WebSocket(p.webSocketDebuggerUrl, { perMessageDeflate: false, maxPayload: 64 * 1024 * 1024 }); await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; }); }
  } catch {}
  if (!ws) await sleep(500);
}
if (!ws) { console.log('no target'); process.exit(1); }
let id = 0; const pend = new Map();
ws.onmessage = (e) => { let m; try { m = JSON.parse(e.data || e); } catch { return; } if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
const cmd = (method, params = {}) => new Promise((res) => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (x) => (await cmd('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true })).result?.result?.value;
await cmd('Runtime.enable'); await cmd('Page.enable');
await sleep(4000);
await ev(`document.querySelector('.user-card[data-id="1"]').click(); document.getElementById('pin').value='1234'; document.getElementById('go').click(); 'ok'`);
await sleep(3000);
await ev(`location.hash='#/settings'; 'ok'`); await sleep(2200);
await ev(`document.querySelector('[data-tab="profile"]').click(); 'ok'`); await sleep(1800);
await ev(`document.getElementById('reset-word').value='امسح'; document.querySelector('[data-act="reset-all"]').click(); 'ok'`);
await sleep(1500);
const png = (await cmd('Page.captureScreenshot', { format: 'png' })).result?.data;
if (png) fs.writeFileSync('/downloads/reset-4-dialog.png', Buffer.from(png, 'base64'));
console.log('MODAL ' + await ev(`document.querySelector('#modal-root').innerText.replace(/\\s+/g,' ').slice(0,180)`));
try { app.kill('SIGKILL'); } catch {}
try { stopScreen(); } catch {}
process.exit(0);
