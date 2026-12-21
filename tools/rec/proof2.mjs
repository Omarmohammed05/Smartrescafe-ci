import fs from 'node:fs';
import { spawn } from 'node:child_process';
const DISP = process.env.DISP || ':102';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const { WebSocket } = await import('ws');
async function cdp(port, match) {
  let page = null;
  for (let i = 0; i < 40 && !page; i++) { try { const l = await fetch(`http://127.0.0.1:${port}/json`).then(r => r.json()); page = l.find(t => t.type === 'page' && match.test(t.url)); } catch {} if (!page) await sleep(400); }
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
const srv = spawn('node', ['app/server/standalone.js'], { cwd: '/downloads/smartrescafe', env: { ...process.env, SRCF_DB: '/tmp/e2e-srv.db', PORT: '4189', SRCF_HOST: '127.0.0.1' }, stdio: 'ignore' });
await sleep(5000);
const prof = '/tmp/proof-prof2';
fs.mkdirSync(prof, { recursive: true });
const chrome = spawn('/usr/bin/google-chrome', ['--disable-gpu','--hide-scrollbars','--no-first-run','--no-default-browser-check', `--user-data-dir=${prof}`,
  '--app=http://127.0.0.1:4189/', '--window-position=0,0', '--window-size=1440,810', '--remote-debugging-port=9382'],
  { stdio: 'ignore', env: { ...process.env, DISPLAY: DISP } });
let A;
try {
  A = await cdp(9382, /127\.0\.0\.1:4189/);
  await A.js(`(async () => { const r = await api('/login', { method: 'POST', body: { userId: 1, pin: '1234' } }); S.token = r.token; S.user = r.user; sessionStorage.setItem('srcf_token', r.token); await boot(); go('#/tables'); })()`);
  await sleep(2500); await A.shot('/downloads/proof-floor.png'); console.log('FLOOR OK');
  await A.js(`go('#/kitchen')`); await sleep(2500); await A.shot('/downloads/proof-kitchen.png'); console.log('KITCHEN OK');
  await A.js(`(async () => { await screenSettings('online'); await new Promise(r => setTimeout(r, 2500)); })()`);
  await sleep(2000); await A.shot('/downloads/proof-settings.png'); console.log('SETTINGS OK');
} catch (e) { console.log('APP SHOTS FAILED', e.message); }
const chrome2 = spawn('/usr/bin/google-chrome', ['--disable-gpu','--hide-scrollbars','--no-first-run','--no-default-browser-check', '--user-data-dir=/tmp/proof-prof3',
  '--app=https://smartrescafe-menu.gym-software.workers.dev/m/3d2b25995a15f43aaf7d6cbc?ref=e2e1797873349', '--window-position=0,0', '--window-size=390,844', '--remote-debugging-port=9383'],
  { stdio: 'ignore', env: { ...process.env, DISPLAY: DISP } });
try {
  const C = await cdp(9383, /smartrescafe-menu/);
  await sleep(3500); await C.shot('/downloads/proof-customer.png'); console.log('CUSTOMER OK', await C.js('document.title'));
} catch (e) { console.log('CUSTOMER FAILED', e.message); }
try { srv.kill('SIGKILL'); } catch {}
try { chrome.kill('SIGKILL'); } catch {}
try { chrome2.kill('SIGKILL'); } catch {}
process.exit(0);
