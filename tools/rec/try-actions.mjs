import { spawn, execSync } from 'node:child_process';
import { Rec, startScreen, stopScreen, sleep, x, W, H } from './recorder.mjs';
const BIN = '/downloads/smartrescafe/dist/linux-unpacked/smartrescafe';
const PORT = 9343;
const { prof } = await startScreen();
const child = spawn(BIN, ['--no-sandbox', `--remote-debugging-port=${PORT}`], { env: { ...process.env, DISPLAY: ':99', SRCF_DATA: '/tmp/blocks-data' }, stdio: 'ignore' });
const { WebSocket } = await import('ws');
let page = null;
for (let i = 0; i < 60 && !page; i++) { try { const l = await fetch(`http://127.0.0.1:${PORT}/json`).then(r => r.json()); page = l.find(t => t.type === 'page' && /127\.0\.0\.1:\d+/.test(t.url)); } catch {} if (!page) await sleep(300); }
const ws = new WebSocket(page.webSocketDebuggerUrl, { perMessageDeflate: false, maxPayload: 64 * 1024 * 1024 });
await new Promise((res, rej) => { ws.on('open', res); ws.on('error', rej); });
let id = 0; const pending = new Map();
ws.on('message', (raw) => { const m = JSON.parse(raw.toString()); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const rec = new Rec({ port: 0, dbFile: '', profile: prof });
rec.ws = ws; rec.send = send;
rec.js = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 300)); return r.result?.result?.value; };
rec.type = async (t) => { await rec.send('Input.insertText', { text: t }); await sleep(120); };
let wid = '';
for (let i = 0; i < 20 && !wid; i++) { try { wid = x('xdotool search --onlyvisible --name "Smart ResCafe" | head -1').trim(); } catch {} if (!wid) await sleep(300); }
x(`xdotool windowsize ${wid} ${W} ${H}`); x(`xdotool windowmove ${wid} 0 0`);
await sleep(1200);
await rec.js(`(async () => { const r = await api('/login', { method: 'POST', body: { userId: 1, pin: '1234' } }); S.token = r.token; S.user = r.user; sessionStorage.setItem('srcf_token', r.token); await boot(); go('#/home'); })()`);
await sleep(1800);
const click = async (sel) => {
  const r = await rec.js(`(() => { const b=document.querySelector(${JSON.stringify(sel)}); if(!b) return null; const r=b.getBoundingClientRect(); return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}; })()`);
  if (r) { await rec.move(r.x, r.y, { steps: 14, ms: 500 }); await rec.click(r.x, r.y); await sleep(1200); }
  return !!r;
};
await rec.goto('#/pos', 2000);
{
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  (await import('node:fs')).writeFileSync('/downloads/pos-check.png', Buffer.from(shot.result.data, 'base64'));
  console.log('POS DOM', (await rec.js(`JSON.stringify([...document.querySelectorAll('.pos *')].slice(0,40).map(e=>e.tagName+'.'+String(e.className).slice(0,22)+' '+(e.innerText||'').trim().replace(/\s+/g,' ').slice(0,26)))`)).slice(0,1200));
}
await rec.goto('#/pos', 1500);
console.log('POS search', await click('[data-act="search"]'));
console.log('POS inputs', await rec.js(`JSON.stringify([...document.querySelectorAll('input')].filter(e=>e.offsetParent!==null).map(e=>e.placeholder))`));
await rec.type('شاي');
await sleep(1200);
console.log('POS results', (await rec.js(`document.body.innerText.replace(/\\s+/g,' ')`)).slice(0,160));
await rec.key('Return');
await sleep(1500);
console.log('POS invoice', (await rec.js(`document.body.innerText.replace(/\\s+/g,' ')`)).slice(0,200));
await rec.goto('#/buy', 1500);
const rowRect = await rec.js(`(() => { const r=[...document.querySelectorAll('tbody tr')][0]; if(!r) return null; const b=r.getBoundingClientRect(); return {x:Math.round(b.left+120),y:Math.round(b.top+b.height/2)}; })()`);
console.log('BUY row', JSON.stringify(rowRect));
if (rowRect) { await rec.click(rowRect.x, rowRect.y); await sleep(1600); }
console.log('BUY after', (await rec.js(`document.body.innerText.replace(/\\s+/g,' ')`)).slice(0,200));
await rec.goto('#/orders', 1500);
const o = await rec.js(`(() => { const e=document.querySelector('[data-id]'); if(!e) return null; const b=e.getBoundingClientRect(); return {x:Math.round(b.left+b.width/2),y:Math.round(b.top+b.height/2),txt:e.innerText.slice(0,30)}; })()`);
console.log('ORDERS row', JSON.stringify(o));
if (o) { await rec.click(o.x, o.y); await sleep(1800); }
console.log('ORDERS after', await rec.js('location.hash'), (await rec.js(`document.body.innerText.replace(/\\s+/g,' ')`)).slice(0,120));
try { child.kill('SIGKILL'); } catch {}
try { execSync('pkill -f linux-unpacked/smartrescafe'); } catch {}
await stopScreen();
process.exit(0);
