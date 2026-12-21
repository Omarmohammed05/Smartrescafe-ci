// The packaged app, driven for real: backup, add orders, full replace from the panel, and
// watch whether the shell restarts itself and comes back on the restored data.
import { spawn, execSync } from 'node:child_process';
import fs from 'node:fs';
import { startScreen, stopScreen, sleep, x } from './recorder.mjs';

const BIN = '/downloads/smartrescafe/dist/linux-unpacked/smartrescafe';
const DATA = '/tmp/pkg-data';
const PORT = 9333;

const { prof } = await startScreen();
fs.rmSync(DATA, { recursive: true, force: true });

let child = spawn(BIN, ['--no-sandbox', `--remote-debugging-port=${PORT}`], {
  env: { ...process.env, DISPLAY: ':99', SRCF_DATA: DATA }, stdio: ['ignore', 'pipe', 'pipe'],
});
let log = '';
child.stdout.on('data', (d) => { log += d; });
child.stderr.on('data', (d) => { log += d; });
const firstPid = child.pid;
console.log('LAUNCHED pid', firstPid);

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
        const js = async (expr) => {
          const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
          if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 300));
          return r.result && r.result.result ? r.result.result.value : undefined;
        };
        const waitFor = async (expr, ms = 20000) => { const s = Date.now(); while (Date.now() - s < ms) { try { if (await js(expr)) return true; } catch {} await sleep(200); } throw new Error('timeout: ' + expr); };
        const realClick = async (x, y) => {
          await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', clickCount: 0 });
          await sleep(80);
          await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
          await sleep(60);
          await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
          await sleep(150);
        };
        return { ws, js, waitFor, realClick, url: page.url };
      }
    } catch { /* retry */ }
    await sleep(300);
  }
  throw new Error('no debug target');
}

let c = await connect();
await c.waitFor('document.querySelector("#app") && document.querySelector("#app").children.length > 0');
console.log('URL', c.url, 'TITLE', await c.js('document.title'));
console.log('GLOBALS', await c.js('typeof api + "/" + typeof go + "/" + typeof S'));

// sign in as the owner, then get the shop into a known state
// sign in the way a person does: the owner card, then the keypad
const clickText = async (want) => {
  const r = await c.js(`(() => { const b=[...document.querySelectorAll('button')].find(e=>e.innerText.trim().split('\\n')[0]===${JSON.stringify(want)}); if(!b) return null; const r=b.getBoundingClientRect(); return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}; })()`);
  if (!r) return false;
  x(`xdotool mousemove ${r.x} ${r.y} && xdotool click 1`);
  await sleep(400);
  return true;
};
const login = await c.js(`(async () => { const r = await api('/login', { method: 'POST', body: { userId: 1, pin: '1234' } }); S.token = r.token; S.user = r.user; sessionStorage.setItem('srcf_token', r.token); await boot(); go('#/home'); return JSON.stringify({ token: !!S.token, user: (r.user||{}).name }); })()`);
await sleep(2000);
console.log('LOGIN', login, await c.js('location.hash'));
const MODE0 = process.env.MODE || 'replace';
const BACKUP_DIR = '/downloads/smartrescafe/data/backups';
const addOrders = (n) => c.js("(async () => { const m = await api('/menu'); const it = m.categories.flatMap(c=>c.items)[0]; for (let i=0;i<" + n + ";i++){ const o = await api('/orders',{method:'POST',body:{type:'takeaway',guests:1}}); await api('/orders/'+o.order.id+'/items',{method:'POST',body:{itemId:it.id,qty:1}}); } const r = await api('/orders-list'); return r.orders.length; })()");
if (MODE0 === 'merge') console.log('PRE-BACKUP orders', await addOrders(2));
const bk = await c.js(`(async () => { const r = await api('/backup', { method: 'POST', body: {} }); return r.backup.file; })()`);
if (MODE0 === 'merge') {
  const out = execSync(`python3 tools/rec/add-fake-order.py ${JSON.stringify(BACKUP_DIR + '/' + bk)}`).toString().trim();
  console.log('FIXTURE', out, bk);
}
console.log('BACKUP', bk);
const before = await c.js(`(async () => { const r = await api('/orders-list'); return r.orders.length; })()`);
const menu = await c.js(`(async () => { const m = await api('/menu'); const it = m.categories.flatMap(c=>c.items)[0]; for (let i=0;i<2;i++){ const o = await api('/orders',{method:'POST',body:{type:'takeaway',guests:1}}); await api('/orders/'+o.order.id+'/items',{method:'POST',body:{itemId:it.id,qty:1}}); } const r = await api('/orders-list'); return r.orders.length; })()`);
console.log('ORDERS before', before, 'after adding 2:', menu);

// now do it from the panel, with real clicks
await c.js(`go('#/settings')`);
await sleep(1500);
const tab = await c.js(`(async () => { await screenSettings('backup'); await new Promise(r=>setTimeout(r,1200)); return {x:1,y:1}; })()`);
console.log('TAB', JSON.stringify(tab), 'BUTTONS', await c.js(`JSON.stringify([...document.querySelectorAll('button')].map(b=>b.innerText.trim()).filter(Boolean).slice(0,20))`), 'HASH', await c.js('location.hash'));
if (!tab) { console.log('NO TAB'); try { execSync('pkill -f linux-unpacked/smartrescafe'); } catch {} await stopScreen(); process.exit(0); }

await sleep(2000);
const picked = await c.js(`(() => { const s=document.querySelector('#restore-file'); if(!s) return 'no select'; const o=[...s.options].find(o=>o.value.includes(${JSON.stringify(bk)})); if(!o) return 'no option'; s.value=o.value; s.dispatchEvent(new Event('change')); return o.value; })()`);
console.log('PICKED', picked);
const chk = await c.js(`(() => { const b=[...document.querySelectorAll('button')].find(e=>e.innerText.trim()==='افحص الملف'); if(!b) return null; const r=b.getBoundingClientRect(); return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}; })()`);
await c.realClick(chk.x, chk.y);
await sleep(2500);
console.log('PANEL', await c.js(`(() => { const i=document.querySelector('#restore-info')||document.querySelector('#restore-panel'); return i ? i.innerText.replace(/\s+/g,' ').slice(0,200) : 'no panel'; })()`));
console.log('TOASTS', await c.js(`JSON.stringify([...document.querySelectorAll('.toast,.toasts *')].map(e=>e.innerText).filter(Boolean).slice(0,3))`));
const MODE = process.env.MODE || 'replace';
const wantLabel = MODE === 'merge' ? 'دمج مع البيانات الحالية' : 'استبدال كامل';
const repExpr = "(() => { const b=[...document.querySelectorAll('button')].find(e=>e.innerText.trim()===" + JSON.stringify(wantLabel) + "); if(!b) return null; const r=b.getBoundingClientRect(); return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}; })()";
const rep = await c.js(repExpr);
console.log('REPLACE-BTN', JSON.stringify(rep));
await c.realClick(rep.x, rep.y);
await sleep(1200);
if (MODE === 'replace') await c.js(`(() => { const i=document.querySelector('#restore-word'); i.value='استبدال'; i.dispatchEvent(new Event('input')); return i.value; })()`);
const go1 = MODE === 'merge' ? rep : await c.js(`(() => { const b=document.querySelector('[data-act="restore-do-replace"]'); if(!b) return null; const r=b.getBoundingClientRect(); return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}; })()`);
console.log('GO', JSON.stringify(go1));
c.realClick(go1.x, go1.y).catch(() => {}); // the window may close mid-click

// watch the shell
const oldPid = child.pid;
let died = false, newPid = null;
for (let i = 0; i < 40; i++) {
  await sleep(400);
  try { process.kill(oldPid, 0); } catch { died = true; }
  const kids = execSync(`pgrep -f "linux-unpacked/smartrescafe" || true`).toString().trim().split('\n').filter(Boolean);
  if (died && kids.length && !kids.includes(String(oldPid))) { newPid = kids[0]; break; }
}
console.log('RESTART old pid', oldPid, 'died', died, 'new pid', newPid);
await sleep(9000);
x(`scrot -o /downloads/pkg-after-${MODE}.png`);
try {
  c = await connect(20000);
  const state = await c.js(`(async () => { const note = !!document.getElementById('restart-note'); const r = await api('/login', { method: 'POST', body: { userId: 1, pin: '1234' } }); S.token = r.token; S.user = r.user; const orders = await api('/orders-list'); return JSON.stringify({ url: location.hash, orders: orders.orders.length, note }); })()`);
  console.log('AFTER-RESTART', state);
} catch (e) { console.log('AFTER-RESTART connect failed', e.message); }
console.log('LOGTAIL', log.split('\n').slice(-6).join(' | '));
try { child.kill('SIGKILL'); } catch {}
try { execSync('pkill -f linux-unpacked/smartrescafe'); } catch {}
await stopScreen();
process.exit(0);
