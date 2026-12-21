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


  await sleep(1000);
  const PLUS = `(() => { const el=[...document.querySelectorAll('button')].find(e=>(e.innerText||'').trim()==='+' && e.offsetParent!==null); if(!el) return null; const r=el.getBoundingClientRect(); return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}; })()`;
  const b = await js(PLUS);
  if (b) { await send('Input.dispatchMouseEvent',{type:'mousePressed',x:b.x,y:b.y,button:'left',clickCount:1}); await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:b.x,y:b.y,button:'left',clickCount:1}); }
  await sleep(1200);
  console.log('CARTBAR ' + await js(`(() => { const el=[...document.querySelectorAll('*')].find(e=>/صنف في السلة/.test(e.innerText||'') && e.getBoundingClientRect().height<200 && e.getBoundingClientRect().height>20); if(!el) return 'none'; return el.tagName+'|'+String(el.className)+'|'+el.outerHTML.replace(/\\s+/g,' ').slice(0,500); })()`));

try { chrome.kill('SIGKILL'); } catch {}
try { app.kill('SIGKILL'); } catch {}
try { execSync('pkill -f squashfs-root/smartrescafe'); } catch {}
await stopScreen();
process.exit(0);
