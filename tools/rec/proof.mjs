// Captures the proof: the shop's floor and kitchen with the drained order, the settings tab,
// and the customer's page with the same order's number.
import fs from 'node:fs';
import { spawn } from 'node:child_process';
const DISP = ':101';
const BIN = '/downloads/smartrescafe/dist/linux-unpacked/smartrescafe';
const { WebSocket } = await import('ws');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
async function cdp(port, match) {
  let page = null;
  for (let i = 0; i < 50 && !page; i++) { try { const l = await fetch(`http://127.0.0.1:${port}/json`).then(r => r.json()); page = l.find(t => t.type === 'page' && match.test(t.url)); } catch {} if (!page) await sleep(400); }
  if (!page) throw new Error('no target ' + port);
  const ws = new WebSocket(page.webSocketDebuggerUrl, { perMessageDeflate: false, maxPayload: 64 * 1024 * 1024 });
  await new Promise((res, rej) => { ws.on('open', res); ws.on('error', rej); });
  let id = 0; const pending = new Map();
  ws.on('message', (raw) => { const m = JSON.parse(raw.toString()); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
  const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
  const js = async (e) => { const r = await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 200)); return r.result?.result?.value; };
  const shot = async (f) => { const s = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(f, Buffer.from(s.result.data, 'base64')); };
  return { js, shot };
}
const app = spawn(BIN, ['--no-sandbox', '--remote-debugging-port=9380'], { env: { ...process.env, DISPLAY: DISP, SRCF_DATA: '/tmp/blocks-data' }, stdio: 'ignore' });
let A = null;
try { A = await cdp(9380, /127\.0\.0\.1:\d+/); } catch (e) { console.log('ELECTRON CDP FAILED', e.message); }
if (A) {
  await A.js(`(async () => { const r = await api('/login', { method: 'POST', body: { userId: 1, pin: '1234' } }); S.token = r.token; S.user = r.user; sessionStorage.setItem('srcf_token', r.token); await boot(); go('#/tables'); })()`);
  await sleep(2500); await A.shot('/downloads/proof-floor.png');
  await A.js(`go('#/kitchen')`); await sleep(2500); await A.shot('/downloads/proof-kitchen.png');
  await A.js(`(async () => { await screenSettings('online'); await new Promise(r => setTimeout(r, 2200)); })()`);
  await sleep(2000); await A.shot('/downloads/proof-settings.png');
  console.log('ELECTRON SHOTS DONE');
}
// the customer's own page with the order it was given
const chrome = spawn('/usr/bin/google-chrome', ['--disable-gpu','--hide-scrollbars','--no-first-run','--no-default-browser-check',
  '--user-data-dir=/tmp/proof-prof', '--app=https://smartrescafe-menu.gym-software.workers.dev/m/3d2b25995a15f43aaf7d6cbc?ref=e2e1797873349',
  '--window-position=0,0', '--window-size=390,844', '--remote-debugging-port=9381'], { stdio: 'ignore', env: { ...process.env, DISPLAY: DISP } });
try {
  const C = await cdp(9381, /smartrescafe-menu/);
  await sleep(3000);
  await C.shot('/downloads/proof-customer.png');
  console.log('CUSTOMER SHOT DONE', await C.js('document.title'));
} catch (e) { console.log('CHROME FAILED', e.message); }
try { app.kill('SIGKILL'); } catch {}
try { chrome.kill('SIGKILL'); } catch {}
process.exit(0);
