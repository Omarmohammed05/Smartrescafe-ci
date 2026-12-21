import fs from 'node:fs';
import { spawn, execSync } from 'node:child_process';
import { Rec, startScreen, stopScreen, sleep, x, W, H } from './recorder.mjs';
const BIN = '/downloads/smartrescafe/dist/linux-unpacked/smartrescafe';
const PORT = 9341;
const { prof } = await startScreen();
const child = spawn(BIN, ['--no-sandbox', `--remote-debugging-port=${PORT}`], { env: { ...process.env, DISPLAY: ':99', SRCF_DATA: '/tmp/blocks-data' }, stdio: 'ignore' });
const { WebSocket } = await import('ws');
let page = null;
for (let i = 0; i < 60 && !page; i++) {
  try { const l = await fetch(`http://127.0.0.1:${PORT}/json`).then(r => r.json()); page = l.find(t => t.type === 'page' && /127\.0\.0\.1:\d+/.test(t.url)); } catch {}
  if (!page) await sleep(300);
}
const ws = new WebSocket(page.webSocketDebuggerUrl, { perMessageDeflate: false, maxPayload: 64 * 1024 * 1024 });
await new Promise((res, rej) => { ws.on('open', res); ws.on('error', rej); });
let id = 0; const pending = new Map();
ws.on('message', (raw) => { const m = JSON.parse(raw.toString()); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const rec = new Rec({ port: 0, dbFile: '', profile: prof });
rec.ws = ws; rec.send = send;
rec.js = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 200)); return r.result?.result?.value; };
let wid = '';
for (let i = 0; i < 20 && !wid; i++) { try { wid = x('xdotool search --onlyvisible --name "Smart ResCafe" | head -1').trim(); } catch {} if (!wid) await sleep(300); }
x(`xdotool windowsize ${wid} ${W} ${H}`); x(`xdotool windowmove ${wid} 0 0`); x(`xdotool windowfocus ${wid}`);
await sleep(1200);
await rec.js(`(async () => { const r = await api('/login', { method: 'POST', body: { userId: 1, pin: '1234' } }); S.token = r.token; S.user = r.user; sessionStorage.setItem('srcf_token', r.token); await boot(); go('#/home'); })()`);
await sleep(1800);
console.log('WID', wid, 'FOCUS', x('xdotool getactivewindow 2>&1 || echo none').trim());
await rec.goto('#/pos', 1500);
console.log('POS INPUTS', await rec.js(`JSON.stringify([...document.querySelectorAll('input')].filter(e=>e.offsetParent!==null).map(e=>({ph:e.placeholder,type:e.type})))`));
await rec.js(`(() => { const i=[...document.querySelectorAll('input')].find(e=>e.offsetParent!==null); if(i){i.focus();} return !!i; })()`);
await rec.type('شاي', { delay: 120 });
await sleep(1200);
console.log('AFTER TYPE', await rec.js(`JSON.stringify([...document.querySelectorAll('input')].filter(e=>e.offsetParent!==null).map(e=>e.value))`));
await rec.key('Return');
await sleep(1500);
console.log('AFTER ENTER', (await rec.js(`document.body.innerText.replace(/\\s+/g,' ')`)).slice(0, 220));
await rec.goto('#/menu', 1500);
const b = await rec.js(`(() => { const b=[...document.querySelectorAll('button')].find(e=>e.innerText.trim()==='صنف جديد'); if(!b) return null; const r=b.getBoundingClientRect(); return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}; })()`);
console.log('NEWITEM BTN', JSON.stringify(b));
if (b) { await rec.click(b.x, b.y); await sleep(1800); }
console.log('AFTER NEW ITEM', await rec.js(`JSON.stringify({inputs:[...document.querySelectorAll('input')].filter(e=>e.offsetParent!==null).map(e=>e.placeholder||e.type), modal: !!document.querySelector('.modal,.sheet,dialog')})`));
const shot = await send('Page.captureScreenshot', { format: 'png' });
fs.writeFileSync('/downloads/dbg-menu.png', Buffer.from(shot.result.data, 'base64'));
try { child.kill('SIGKILL'); } catch {}
try { execSync('pkill -f linux-unpacked/smartrescafe'); } catch {}
await stopScreen();
process.exit(0);
