import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { startScreen, stopScreen, sleep } from '/downloads/smartrescafe/tools/rec/recorder.mjs';

const log = (...a) => { process.stdout.write(a.join(' ') + '\n'); };
log('step startScreen');
const { prof } = await startScreen();
log('xvfb up');
const child = spawn(process.env.BIN || '/downloads/smartrescafe/dist/linux-unpacked/smartrescafe', ['--no-sandbox', '--remote-debugging-port=9341'], {
  env: { ...process.env, DISPLAY: ':99', SRCF_DATA: '/tmp/blocks-data' }, stdio: ['ignore', 'pipe', 'pipe'],
});
let applog = ''; child.stdout.on('data', (d) => { applog += d; }); child.stderr.on('data', (d) => { applog += d; });
log('app spawned pid ' + child.pid);
const { WebSocket } = await import('ws');
let page = null;
for (let i = 0; i < 60 && !page; i++) {
  try { const list = await fetch('http://127.0.0.1:9341/json').then((r) => r.json()); page = list.find((t) => t.type === 'page' && /127\.0\.0\.1:\d+/.test(t.url)); } catch {}
  if (!page) await sleep(300);
}
log('page: ' + (page ? page.url : 'NONE'));
if (page) {
  const ws = new WebSocket(page.webSocketDebuggerUrl, { perMessageDeflate: false, maxPayload: 64 * 1024 * 1024 });
  await new Promise((res, rej) => { ws.on('open', res); ws.on('error', rej); });
  let id = 0; const pending = new Map();
  ws.on('message', (raw) => { const m = JSON.parse(raw.toString()); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
  const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
  const js = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); return r.result && r.result.result ? r.result.result.value : undefined; };
  for (let i = 0; i < 40; i++) { if (await js('document.querySelector("#app") && document.querySelector("#app").children.length > 0')) break; await sleep(250); }
  log('app ready; title=' + (await js('document.title')));
  log('inner=' + (await js('JSON.stringify([innerWidth, innerHeight])')));
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync('/downloads/diag-app.png', Buffer.from(shot.result.data, 'base64'));
  log('screenshot written');
  // now test the frame grabber for 3 seconds while the app sits on the floor screen
  const grab = spawn('python3', ['/downloads/smartrescafe/tools/rec/grab.py', '--width', '1440', '--height', '810', '--fps', '10', '--cursor'], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, DISPLAY: ':99' } });
  let bytes = 0; let err = '';
  grab.stdout.on('data', (d) => { bytes += d.length; });
  grab.stderr.on('data', (d) => { err += d.toString(); });
  await sleep(3000);
  grab.kill('SIGTERM');
  await sleep(500);
  log('grab bytes in 3s: ' + bytes + ' (expect ~' + (1440 * 810 * 4 * 10 * 3) + ')' + (err ? ' err: ' + err.slice(0, 200) : ''));
}
log('APP LOG TAIL: ' + applog.split('\n').filter((l) => !/bus\.cc/.test(l)).slice(-6).join(' | '));
try { child.kill('SIGKILL'); } catch {}
await stopScreen();
process.exit(0);
