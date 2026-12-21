// Block 22: the customer's phone and the order landing on the shop's kitchen screen.
import fs from 'node:fs';
import { spawn, execSync } from 'node:child_process';
import { Rec, startScreen, stopScreen, sleep, x, W, H } from './recorder.mjs';

const BIN = '/downloads/smartrescafe/dist/linux-unpacked/smartrescafe';
const APPPORT = 9350, CHROME_DEBUG = 9399;
const { prof } = await startScreen();
const app = spawn(BIN, ['--no-sandbox', `--remote-debugging-port=${APPPORT}`], { env: { ...process.env, DISPLAY: ':99', SRCF_DATA: '/tmp/blocks-data' }, stdio: 'ignore' });
const srv = spawn('python3', ['-m', 'http.server', '4599', '--directory', '/tmp/phone-stage'], { stdio: 'ignore' });
await sleep(9000);

// connect to the app, sign in, park it on the kitchen screen
const { WebSocket } = await import('ws');
async function connect(port, match) {
  let page = null;
  for (let i = 0; i < 60 && !page; i++) { try { const l = await fetch(`http://127.0.0.1:${port}/json`).then(r => r.json()); page = l.find(t => t.type === 'page' && match.test(t.url)); } catch {} if (!page) await sleep(300); }
  if (!page) throw new Error('no target on ' + port);
  const ws = new WebSocket(page.webSocketDebuggerUrl, { perMessageDeflate: false, maxPayload: 64 * 1024 * 1024 });
  await new Promise((res, rej) => { ws.on('open', res); ws.on('error', rej); });
  let id = 0; const pending = new Map();
  ws.on('message', (raw) => { const m = JSON.parse(raw.toString()); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
  const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
  const js = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 200)); return r.result?.result?.value; };
  return { ws, send, js, page };
}
const A = await connect(APPPORT, /127\.0\.0\.1:\d+/);
await A.js(`(async () => { const r = await api('/login', { method: 'POST', body: { userId: 1, pin: '1234' } }); S.token = r.token; S.user = r.user; sessionStorage.setItem('srcf_token', r.token); await boot(); go('#/kitchen'); })()`);
await sleep(2500);
const appWin = x('xdotool search --onlyvisible --name "Smart ResCafe" | head -1').trim();
x(`xdotool windowsize ${appWin} ${W} ${H}`); x(`xdotool windowmove ${appWin} 0 0`);

// the phone, in a plain window on the same screen
const chrome = spawn('/usr/bin/google-chrome', ['--disable-gpu','--hide-scrollbars','--no-first-run','--no-default-browser-check',
  `--user-data-dir=${prof}`, '--app=http://127.0.0.1:4599/index.html', '--window-position=0,0', `--window-size=${W},${H}`,
  `--remote-debugging-port=${CHROME_DEBUG}`], { stdio: 'ignore', env: { ...process.env, DISPLAY: ':99' } });
await sleep(7000);
const C = await connect(CHROME_DEBUG, /4599/);
const chromeWin = x('xdotool search --onlyvisible --name "index.html" | tail -1').trim();
if (chromeWin) { x(`xdotool windowsize ${chromeWin} ${W} ${H}`); x(`xdotool windowmove ${chromeWin} 0 0`); x(`xdotool windowraise ${chromeWin}`); }
await sleep(1500);

const file = '/downloads/blocks/block-22.mp4';
await rec_start();
async function rec_start() {
  const rec = new Rec({ port: 0, dbFile: '', profile: prof });
  rec.ws = C.ws; rec.send = C.send; rec.js = C.js;
  globalThis.rec = rec;
  await rec.startCapture(file);
}
const rec = globalThis.rec;

// pick two items and send
const before = await A.js(`(async () => { const k = await api('/kitchen'); return k.tickets.length; })()`);
const pt = async (expr) => JSON.parse(await rec.js(expr));
const plus = await rec.js(`(() => { const b=[...document.querySelectorAll('button')].filter(e=>/^\\+$/.test((e.innerText||'').trim()) && e.getBoundingClientRect().width>10); return JSON.stringify(b.slice(0,3).map(e=>{const q=e.getBoundingClientRect();return {x:Math.round(q.left+q.width/2),y:Math.round(q.top+q.height/2)};})); })()`);
const pts = JSON.parse(plus);
console.log('PLUS buttons', pts.length);
for (const p of pts.slice(0, 2)) { await rec.move(p.x, p.y, { steps: 18, ms: 700 }); await sleep(250); await rec.click(p.x, p.y); await sleep(700); }
const sendBtn = await rec.js(`(() => { const b=[...document.querySelectorAll('button')].find(e=>/إرسال|أرسل|تأكيد|اطلب/.test(e.innerText||'')); if(!b) return 'none'; const q=b.getBoundingClientRect(); return JSON.stringify({x:Math.round(q.left+q.width/2),y:Math.round(q.top+q.height/2),t:b.innerText.trim()}); })()`);
console.log('SEND', sendBtn);
if (sendBtn !== 'none') { const s = JSON.parse(sendBtn); await rec.move(s.x, s.y, { steps: 18, ms: 800 }); await sleep(300); await rec.click(s.x, s.y); await sleep(1800); }
const after = await rec.js(`document.body.innerText.replace(/\\s+/g,' ').slice(-120)`);
console.log('PHONE AFTER SEND', after);
await sleep(1200);
// reveal the shop's kitchen with the new ticket
if (chromeWin) x(`xdotool windowunmap ${chromeWin}`);
x(`xdotool windowraise ${appWin}`);
await A.js(`(async () => { await screenKitchen(); })()`);
await sleep(4500);
const afterK = await A.js(`(async () => { const k = await api('/kitchen'); return k.tickets.length; })()`);
console.log('KITCHEN tickets before', before, 'after', afterK);
const out = await rec.stopCapture();
const motion = execSync(`python3 tools/rec/motion.py ${file}`).toString().trim();
console.log('REC 22', out.seconds.toFixed(1) + 's', motion);
try { chrome.kill('SIGKILL'); } catch {}
try { app.kill('SIGKILL'); } catch {}
try { srv.kill('SIGKILL'); } catch {}
try { execSync('pkill -f linux-unpacked/smartrescafe'); } catch {}
try { execSync('pkill -f "http.server 4599"'); } catch {}
await stopScreen();
process.exit(0);
