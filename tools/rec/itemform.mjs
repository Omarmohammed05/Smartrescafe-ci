// The item form with the weighed switch and the unit field, photographed.
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { startScreen, stopScreen, sleep } from './recorder.mjs';
const BIN = '/downloads/smartrescafe/dist/linux-unpacked/smartrescafe';
const DATA = '/tmp/itemform-data';
fs.rmSync(DATA, { recursive: true, force: true }); fs.mkdirSync(DATA, { recursive: true });
const { prof } = await startScreen();
const app = spawn(BIN, ['--no-sandbox', '--remote-debugging-port=9571'], { env: { ...process.env, DISPLAY: ':99', SRCF_DATA: DATA, SRCF_DEMO: '1' }, stdio: 'ignore' });
const { WebSocket } = await import('ws');
let page = null;
for (let i = 0; i < 90 && !page; i++) {
  try { const l = await fetch('http://127.0.0.1:9571/json').then((r) => r.json()); page = l.find((t) => t.type === 'page'); } catch {}
  if (!page) await sleep(500);
}
const ws = new WebSocket(page.webSocketDebuggerUrl, { perMessageDeflate: false });
await new Promise((r) => { ws.onopen = r; });
let id = 0; const pend = new Map();
ws.onmessage = (e) => { let m; try { m = JSON.parse(e.data || e); } catch { return; } if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
const cmd = (method, params = {}) => new Promise((res) => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (x) => (await cmd('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true })).result?.result?.value;
await cmd('Runtime.enable'); await cmd('Page.enable');
await sleep(4000);
await ev(`document.querySelector('.user-card[data-id="1"]').click(); document.getElementById('pin').value='1234'; document.getElementById('go').click(); 'ok'`);
await sleep(3500);
await ev(`location.hash='#/menu'; 'ok'`); await sleep(3000);
await ev(`document.querySelector('[data-act="new-item"]').click(); 'ok'`);
await sleep(2000);
await ev(`(() => { const i=document.querySelector('.overlay [data-f="name"]'); if (i) i.value='لحمة مشوية'; const w=document.querySelector('.overlay [data-f="weighed"]'); if (w) w.click(); const p=document.querySelector('.overlay [data-f="price"]'); if (p) p.value='15'; return 'filled'; })()`);
await sleep(800);
const r = await cmd('Page.captureScreenshot', { format: 'png' });
if (r.result?.data) fs.writeFileSync('/downloads/weighed-0-item-form.png', Buffer.from(r.result.data, 'base64'));
console.log('FORM ' + String(await ev(`(document.querySelector('.overlay .modal')||{}).innerText||''`)).replace(/\\s+/g, ' ').slice(0, 260));
try { app.kill('SIGKILL'); } catch {}
try { stopScreen(); } catch {}
process.exit(0);
