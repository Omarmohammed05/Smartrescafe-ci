// Block 22a: the customer's menu at phone size, recorded from the page the table QR opens.
import { spawn, execSync } from 'node:child_process';
import fs from 'node:fs';
import { startScreen, stopScreen, sleep, x, W, H } from './recorder.mjs';

const BIN = process.env.BIN || '/tmp/art/squashfs-root/smartrescafe';
const OUT = '/downloads/blocks';
const DATA = '/tmp/blocks-data';
fs.mkdirSync(OUT, { recursive: true });
const Database = (await import('better-sqlite3')).default;
const db = new Database(DATA + '/smartrescafe.db', { readonly: true });
const tok = db.prepare("SELECT value FROM settings WHERE key='online_token'").get().value;
const on = db.prepare("SELECT value FROM settings WHERE key='online_ordering'").get();
console.log('token', tok, 'online_ordering', on && on.value, 'size', W + 'x' + H);

const { prof } = await startScreen();
const app = spawn(BIN, ['--no-sandbox'], { env: { ...process.env, DISPLAY: ':99', SRCF_DATA: DATA }, stdio: 'ignore' });
await sleep(8000);
const url = `http://127.0.0.1:4173/m/${tok}`;
const chrome = spawn('/usr/bin/google-chrome', ['--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check', '--disable-translate',
  `--user-data-dir=${prof}`, `--app=${url}`, '--window-position=0,0', `--window-size=${W},${H}`, '--remote-debugging-port=9350'],
{ stdio: 'ignore', env: { ...process.env, DISPLAY: ':99' } });

const { WebSocket } = await import('ws');
let page = null;
for (let i = 0; i < 60 && !page; i++) {
  try { const l = await fetch('http://127.0.0.1:9350/json').then((r) => r.json()); page = l.find((t) => t.type === 'page' && t.url.includes('/m/')); } catch {}
  if (!page) await sleep(300);
}
console.log('page', page ? page.url : 'NONE');
if (page) {
  const w = x('xdotool search --onlyvisible --name "." | tail -1').trim();
  if (w) { x(`xdotool windowsize ${w} ${W} ${H}`); x(`xdotool windowmove ${w} 0 0`); x(`xdotool windowraise ${w}`); }
  await sleep(1500);
  const ws = new WebSocket(page.webSocketDebuggerUrl, { perMessageDeflate: false, maxPayload: 64 * 1024 * 1024 });
  await new Promise((res, rej) => { ws.on('open', res); ws.on('error', rej); });
  let id = 0; const pending = new Map();
  ws.on('message', (raw) => { const m = JSON.parse(raw.toString()); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
  const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
  const js = async (e) => { const r = await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); return r.result && r.result.result ? r.result.result.value : undefined; };
  console.log('body', (await js('document.body.innerText')).replace(/\s+/g, ' ').slice(0, 240));
  console.log('buttons', await js(`JSON.stringify([...document.querySelectorAll('button')].map(b=>b.innerText.trim()).filter(Boolean).slice(0,12))`));

  const file = `${OUT}/block-22a.mp4`;
  const grab = spawn('python3', ['/downloads/smartrescafe/tools/rec/grab.py', '--width', String(W), '--height', String(H), '--fps', '30', '--cursor'], { stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, DISPLAY: ':99' } });
  const ff = spawn('/opt/instinct/media/bin/ffmpeg', ['-y', '-f', 'rawvideo', '-pix_fmt', 'bgra', '-s', `${W}x${H}`, '-r', '30', '-i', '-',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', file], { stdio: ['pipe', 'ignore', 'ignore'] });
  grab.stdout.pipe(ff.stdin);
  const t0 = Date.now();

  const wheel = async (dy, times = 1) => { for (let i = 0; i < times; i++) { await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: Math.round(W / 2), y: Math.round(H / 2), deltaX: 0, deltaY: dy }); await sleep(320); } };
  const tap = async (sel) => {
    const r = await js(`(() => { const el=document.querySelector(${JSON.stringify(sel)}); if(!el) return null; el.scrollIntoView({block:'center'}); const b=el.getBoundingClientRect(); return {x:Math.round(b.left+b.width/2),y:Math.round(b.top+b.height/2)}; })()`);
    if (!r) return null;
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: r.x, y: r.y });
    await sleep(120);
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: r.x, y: r.y, button: 'left', clickCount: 1 });
    await sleep(60);
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: r.x, y: r.y, button: 'left', clickCount: 1 });
    return r;
  };
  await sleep(1200);
  await wheel(300, 1);
  await sleep(500);
  const tapBtn = async (expr) => {
    const b = await js(expr);
    if (!b) return null;
    await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:b.x,y:b.y}); await sleep(120);
    await send('Input.dispatchMouseEvent',{type:'mousePressed',x:b.x,y:b.y,button:'left',clickCount:1}); await sleep(50);
    await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:b.x,y:b.y,button:'left',clickCount:1});
    return b;
  };
  const PLUS = `(() => { const el=[...document.querySelectorAll('button')].find(e=>(e.innerText||'').trim()==='+' && e.offsetParent!==null); if(!el) return null; el.scrollIntoView({block:'center'}); const r=el.getBoundingClientRect(); return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}; })()`;
  console.log('plus', JSON.stringify(await tapBtn(PLUS)));
  await sleep(900);
  console.log('after plus', await js(`document.body.innerText.replace(/\\s+/g,' ').slice(-150)`));
  const CART = `(() => { const el=document.querySelector('.cartbar button'); if(!el) return null; const r=el.getBoundingClientRect(); return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2),t:(el.innerText||'').trim().slice(0,30)}; })()`;
  console.log('cart', JSON.stringify(await tapBtn(CART)));
  await sleep(900);
  console.log('sheet open', await js(`!!document.querySelector('.sheet.on')`));
  await sleep(3200);
  const OK = `(() => { const el=[...document.querySelectorAll('button')].filter(e=>/تأكيد|اطلب|أكد/.test((e.innerText||'').trim()) && e.getBoundingClientRect().width>60 && e.getBoundingClientRect().height>20).pop(); if(!el) return null; el.scrollIntoView({block:'center'}); const r=el.getBoundingClientRect(); return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2),t:(el.innerText||'').trim().slice(0,24)}; })()`;
  console.log('confirm', JSON.stringify(await tapBtn(OK)));
  await sleep(2800);
  console.log('end text', await js(`document.body.innerText.replace(/\\s+/g,' ').slice(-200)`));
  const left = 17000 - (Date.now() - t0);
  if (left > 0) await sleep(left);
  try { grab.kill('SIGTERM'); } catch {}
  await new Promise((res) => { ff.on('exit', res); setTimeout(res, 6000); });
  console.log('captured', file, ((Date.now() - t0) / 1000).toFixed(1) + 's');
}
try { chrome.kill('SIGKILL'); } catch {}
try { app.kill('SIGKILL'); } catch {}
try { execSync('pkill -f squashfs-root/smartrescafe'); } catch {}
await stopScreen();
process.exit(0);
