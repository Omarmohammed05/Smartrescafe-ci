// The packaged app, driven for real, with the online half under test:
// the settings tab must carry the shop's short address, the menu must push to the worker,
// and one order placed on the customer page must come back through the worker and land
// on the floor with the shop's own number written back.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { startScreen, stopScreen, sleep } from './recorder.mjs';

const BIN = process.env.BIN || '/downloads/smartrescafe/dist/linux-unpacked/smartrescafe';
const DATA = '/tmp/pkg-online';
const PORT = Number(process.env.PKG_PORT || 9334);
const WORKER = 'https://smartrescafe-menu.gym-software.workers.dev';

fs.rmSync(DATA, { recursive: true, force: true });
fs.mkdirSync(DATA, { recursive: true });
fs.copyFileSync('/tmp/blocks-data/smartrescafe.db', DATA + '/smartrescafe.db');
const Database = (await import('better-sqlite3')).default;
const db = new Database(DATA + '/smartrescafe.db');
const get = (k) => { const r = db.prepare('SELECT value FROM settings WHERE key=?').get(k); return r ? r.value : null; };
const set = (k, v) => db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k, String(v));
set('online_public_base', WORKER);
set('online_ordering', '1');
set('menu_push_key', 'e'.repeat(32));
const TOKEN = get('online_token');
const KEY = 'e'.repeat(32);
console.log('DB', JSON.stringify({ token: TOKEN, link: get('online_public_link'), base: get('online_public_base') }));

await startScreen();
const child = spawn(BIN, ['--no-sandbox', `--remote-debugging-port=${PORT}`], {
  env: { ...process.env, DISPLAY: ':99', SRCF_DATA: DATA }, stdio: ['ignore', 'pipe', 'pipe'],
});
let log = '';
child.stdout.on('data', (d) => { log += d; });
child.stderr.on('data', (d) => { log += d; });
console.log('LAUNCHED pid', child.pid);

async function connect(timeoutMs = 40000) {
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
        const waitFor = async (expr, ms = 25000) => { const s = Date.now(); while (Date.now() - s < ms) { try { if (await js(expr)) return true; } catch {} await sleep(200); } throw new Error('timeout: ' + expr); };
        const shot = async (file) => { const s = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(file, Buffer.from(s.result.data, 'base64')); return file; };
        return { send, js, waitFor, shot, url: page.url };
      }
    } catch { /* retry */ }
    await sleep(300);
  }
  throw new Error('no debug target');
}

const out = { ok: false };
try {
  const c = await connect();
  await c.waitFor('document.querySelector("#app") && document.querySelector("#app").children.length > 0');
  out.url = c.url;
  out.version = JSON.parse(fs.readFileSync('/downloads/smartrescafe/package.json', 'utf8')).version;

  const login = await c.js(`(async () => { const r = await api('/login', { method: 'POST', body: { userId: 1, pin: '1234' } }); S.token = r.token; S.user = r.user; sessionStorage.setItem('srcf_token', r.token); await boot(); go('#/home'); return JSON.stringify({ ok: !!S.token, name: (r.user||{}).name }); })()`);
  out.login = login;

  // the online tab must exist and carry the shop's address in full
  await c.js(`go('#/settings')`);
  await sleep(1200);
  await c.js(`(async () => { await screenSettings('online'); await new Promise(r => setTimeout(r, 1200)); return 1; })()`);
  await sleep(800);
  out.tab = await c.js(`JSON.stringify({ hasTab: !!document.querySelector('#menu-link'), link: (document.querySelector('#menu-link')||{}).value || null, state: (document.querySelector('#menu-state')||{}).innerText || null, qr: (document.querySelector('#menu-qr')||{}).src || null })`);
  out.settingsShot = await c.shot('/downloads/pkg-online-settings.png');

  // push the menu to the worker from the packaged app
  out.push = await c.js(`(async () => { try { const r = await api('/online/push', { method: 'POST' }); return JSON.stringify(r); } catch (e) { return 'ERR ' + e.message; } })()`);

  // the customer's side: what the worker is actually serving
  const menu = await fetch(`${WORKER}/api/menu/${TOKEN}`).then((r) => r.json());
  const item = (menu.items || [])[0];
  out.workerMenu = JSON.stringify({ shop: menu.shop, items: (menu.items || []).length, stale: !!menu.stale, first: item && { name: item.name, price: item.price } });
  const placed = await fetch(`${WORKER}/api/menu/${TOKEN}/order`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ customer: 'عميل أونلاين', phone: '01000000000', note: 'من غير سكر', type: 'takeaway', items: [{ id: item.id, qty: 1 }] }),
  }).then((r) => r.json());
  out.placed = JSON.stringify(placed);

  // the shop drains it within seconds; watch the state the panel shows
  const before = await c.js(`(async () => await api('/online/state'))()`);
  let after = before;
  for (let i = 0; i < 30; i++) {
    await sleep(1500);
    after = await c.js(`(async () => await api('/online/state'))()`);
    if (after.last_drain && after.last_drain !== before.last_drain) break;
  }
  out.state = JSON.stringify({ before: { drain: before.last_drain, today: before.orders_today }, after: { drain: after.last_drain, today: after.orders_today, push: after.last_push, pushError: after.last_push_error, drainError: after.last_drain_error } });

  // and it must be on the floor with the shop's own number
  await c.js(`go('#/orders')`);
  await sleep(2500);
  out.floor = await c.js(`(() => { const t = document.body.innerText.replace(/\\s+/g, ' '); const m = t.match(/أونلاين|من غير سكر/g); return JSON.stringify({ text: t.slice(0, 600), hits: m ? m.length : 0 }); })()`);
  out.floorShot = await c.shot('/downloads/pkg-online-floor.png');
  out.toasts = await c.js(`JSON.stringify([...document.querySelectorAll('.toast,.toasts *')].map(e => e.innerText).filter(Boolean).slice(0, 4))`);
  out.ok = true;
} catch (e) {
  out.error = e.message;
} finally {
  console.log('RESULT ' + JSON.stringify(out, null, 1));
  console.log('LOGTAIL ' + log.slice(-400));
  try { child.kill('SIGKILL'); } catch {}
  try { await stopScreen(); } catch {}
  process.exit(out.ok ? 0 : 1);
}
