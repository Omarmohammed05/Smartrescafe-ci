// Records the explainer blocks from the packaged app itself: its own window at 1440x810,
// no browser chrome, its own right-click menus. BLOCKS=4,5 limits the run.
import fs from 'node:fs';
import { spawn, execSync } from 'node:child_process';
import { Rec, startScreen, stopScreen, sleep, x, W, H } from './recorder.mjs';

const BIN = process.env.BIN || '/downloads/smartrescafe/dist/linux-unpacked/smartrescafe';
const DATA = '/tmp/blocks-data';
const PORT = 9340;
const OUT = '/downloads/blocks';
fs.mkdirSync(OUT, { recursive: true });

const { prof } = await startScreen();
const child = spawn(BIN, ['--no-sandbox', `--remote-debugging-port=${PORT}`], {
  env: { ...process.env, DISPLAY: ':99', SRCF_DATA: DATA }, stdio: ['ignore', 'pipe', 'pipe'],
});
let log = ''; child.stdout.on('data', (d) => { log += d; }); child.stderr.on('data', (d) => { log += d; });

async function connect(timeoutMs = 30000) {
  const { WebSocket } = await import('ws');
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try {
      const list = await fetch(`http://127.0.0.1:${PORT}/json`).then((r) => r.json());
      const page = list.find((t) => t.type === 'page' && /127\.0\.0\.1:\d+/.test(t.url));
      if (page) {
        const ws = new WebSocket(page.webSocketDebuggerUrl, { perMessageDeflate: false, maxPayload: 64 * 1024 * 1024 });
        await new Promise((res, rej) => { ws.on('open', res); ws.on('error', rej); });
        let id = 0; const pending = new Map();
        ws.on('message', (raw) => { const m = JSON.parse(raw.toString()); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
        const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
        return { ws, send, page };
      }
    } catch { /* retry */ }
    await sleep(300);
  }
  throw new Error('no debug target');
}

const conn = await connect();
const rec = new Rec({ port: 0, dbFile: DATA, profile: prof });
rec.ws = conn.ws;
rec.send = conn.send;
rec.js = async (expr) => {
  const r = await rec.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 300));
  return r.result && r.result.result ? r.result.result.value : undefined;
};
// typing goes in as real text input on the focused field; the window has no window manager,
// so xdotool's synthetic keys have nowhere reliable to land
rec.type = async (text) => { await rec.send('Input.insertText', { text }); await sleep(120); };
// window exactly the film's size, top-left, undecorated because no window manager runs
// no window manager runs, so the window is undecorated and xdotool can size it exactly
let wid = '';
for (let i = 0; i < 20 && !wid; i++) { try { wid = x('xdotool search --onlyvisible --name "Smart ResCafe" | head -1').trim(); } catch {} if (!wid) await sleep(300); }
if (wid) {
  x(`xdotool windowsize ${wid} ${W} ${H}`);
  x(`xdotool windowmove ${wid} 0 0`);
  x(`xdotool windowfocus ${wid}`);
}
await sleep(1500);
await rec.js(`(async () => { const r = await api('/login', { method: 'POST', body: { userId: 1, pin: '1234' } }); S.token = r.token; S.user = r.user; sessionStorage.setItem('srcf_token', r.token); await boot(); go('#/home'); })()`);
await sleep(2000);
console.log('SIZE', await rec.js('JSON.stringify({inner:[innerWidth,innerHeight], screen:[screenX,screenY], dpr:devicePixelRatio})'));
const shot = await rec.send('Page.captureScreenshot', { format: 'png' });
fs.writeFileSync(`${OUT}/pkg-home.png`, Buffer.from(shot.result.data, 'base64'));

if (process.env.PROBE) {
  for (const [name, hash] of [['menu','#/menu'],['buy','#/buy'],['tables','#/tables'],['orders','#/orders'],['pos','#/pos'],['callcenter','#/callcenter'],['delivery','#/delivery'],['reservations','#/reservations'],['customers','#/customers'],['staff','#/staff'],['devices','#/devices'],['designer','#/receipt-designer'],['settings','#/settings'],['reports','#/reports'],['audit','#/audit']]) {
    await rec.goto(hash, 1300);
    const out = await rec.js("JSON.stringify({b:[...document.querySelectorAll('button,.btn')].map(b=>b.innerText.trim()).filter(Boolean).slice(0,10), first:[...document.querySelectorAll('tr,div')].filter(e=>e.getBoundingClientRect().width>300 && e.innerText && e.innerText.length>10).slice(0,2).map(e=>e.tagName+'|'+String(e.className).slice(0,40)+'|'+e.innerText.replace(/\\s+/g,' ').slice(0,80))})");
    console.log(name, '::', out);
  }
  try { child.kill('SIGKILL'); } catch {}
  try { execSync('pkill -f linux-unpacked/smartrescafe'); } catch {}
  await stopScreen();
  process.exit(0);
}
const B = JSON.parse(fs.readFileSync('/downloads/smartrescafe/tools/rec/blocks.json', 'utf8'));
const want = (process.env.BLOCKS || '').split(',').filter(Boolean);
const list = want.length ? want : Object.keys(B).sort((a, b) => Number(a) - Number(b));
const manifest = [];
for (const n of list) {
  const b = B[n];
  if (!b) continue;
  if (b.hash) await rec.goto(b.hash, 1400);
  const file = `${OUT}/block-${String(n).padStart(2, '0')}.mp4`;
  await rec.startCapture(file);
  const t0 = Date.now();
  let actRes = 'none';
  try { const fn = eval('(' + b.action + ')'); actRes = await fn(); } catch (e) { actRes = 'ERR ' + e.message; console.log('ACTION-ERR', n, e.message); }
  console.log('ACT', n, actRes);
  const left = b.secs * 1000 - (Date.now() - t0);
  if (left > 0) await sleep(left);
  const out = await rec.stopCapture();
  const motion = execSync(`python3 tools/rec/motion.py ${file}`).toString().trim();
  const ok = !/FLAT/.test(motion);
  manifest.push({ block: n, file, seconds: Number(out.seconds.toFixed(1)), motion, ok });
  console.log('REC', n, out.seconds.toFixed(1) + 's', motion, ok ? 'OK' : 'FLAT');
}
fs.writeFileSync(`${OUT}/manifest-${want.length ? want.join('-') : 'all'}.json`, JSON.stringify(manifest, null, 2));
try { child.kill('SIGKILL'); } catch {}
try { execSync('pkill -f linux-unpacked/smartrescafe'); } catch {}
await stopScreen();
process.exit(0);
