// First run on an empty install: the setup screen, then every screen a new shop can reach,
// with the counts behind them. Run against the dev harness started with SRCF_EMPTY=1.
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { startScreen, stopScreen, sleep } from './recorder.mjs';

const PORT = 4319;
const DATA = '/tmp/firstrun-data';
fs.rmSync(DATA, { recursive: true, force: true });
fs.mkdirSync(DATA, { recursive: true });
const out = (s) => { fs.appendFileSync('/tmp/firstrun.out', s + '\n'); process.stdout.write(s + '\n'); };
fs.writeFileSync('/tmp/firstrun.out', 'start\n');

const server = spawn('/downloads/smartrescafe/dist/linux-unpacked/smartrescafe', ['/downloads/smartrescafe/app/server/standalone.js'], {
  env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', SRCF_EMPTY: '1', SRCF_DB: DATA + '/smartrescafe.db', PORT: String(PORT), SRCF_HOST: '127.0.0.1' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let slog = ''; server.stdout.on('data', (d) => { slog += d; }); server.stderr.on('data', (d) => { slog += d; });

const up = async () => {
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(`http://127.0.0.1:${PORT}/api/health`).then((x) => x.json()); if (r.ok) return r; } catch {}
    await sleep(500);
  }
  return null;
};
const health = await up();
if (!health) { out('SERVER FAILED ' + slog.slice(-400)); process.exit(1); }
out('HEALTH ' + JSON.stringify(health));

const { prof } = await startScreen();
const args = ['--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check', '--disable-translate', '--disable-features=Translate,TranslateUI,OptimizationHints,MediaRouter', '--window-position=0,0', '--window-size=1440,810'];
const chrome = spawn('/usr/bin/google-chrome', [...args, `--user-data-dir=${prof}`, `--app=http://127.0.0.1:${PORT}/`, '--remote-debugging-port=9461'], { stdio: 'ignore', env: { ...process.env, DISPLAY: ':99' } });

const { WebSocket } = await import('ws');
let page = null;
for (let i = 0; i < 100 && !page; i++) {
  try {
    const list = await fetch('http://127.0.0.1:9461/json').then((r) => r.json());
    page = list.find((t) => t.type === 'page' && /127\.0\.0\.1:4319/.test(t.url));
  } catch {}
  if (!page) await sleep(300);
}
if (!page) { out('NO PAGE'); process.exit(1); }
const ws = new WebSocket(page.webSocketDebuggerUrl, { perMessageDeflate: false, maxPayload: 64 * 1024 * 1024 });
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pend = new Map(); const thrown = [];
ws.onmessage = (e) => {
  let m; try { m = JSON.parse(e.data || e); } catch { return; }
  if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); return; }
  if (m.method === 'Runtime.exceptionThrown') thrown.push((m.params.exceptionDetails.exception || {}).description || m.params.exceptionDetails.text);
};
const cmd = (method, params = {}) => new Promise((res) => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (x) => (await cmd('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true })).result?.result?.value;
const shot = async (name) => { const r = await cmd('Page.captureScreenshot', { format: 'png' }); if (r.result?.data) fs.writeFileSync('/downloads/' + name + '.png', Buffer.from(r.result.data, 'base64')); };
await cmd('Runtime.enable'); await cmd('Page.enable');

await sleep(3500);
out('FIRST-SCREEN ' + await ev(`document.body.innerText.replace(/\\s+/g,' ').slice(0,120)`));
out('HAS-SETUP ' + await ev(`!!document.getElementById('su-shop')`));
out('USER-CARDS ' + await ev(`document.querySelectorAll('.user-card').length`));
await shot('fr-setup');

// fill the setup screen the way a person would
await ev(`document.getElementById('su-shop').value='مطعم النخيل'; document.getElementById('su-name').value='أحمد'; document.getElementById('su-pin').value='4321'; document.getElementById('su-pin2').value='4321'; 'ok'`);
await ev(`document.getElementById('su-go').click(); 'sent'`);
await sleep(4000);
out('AFTER-SETUP ' + await ev(`document.body.innerText.replace(/\\s+/g,' ').slice(0,140)`));
await shot('fr-home');

const token = await ev(`sessionStorage.getItem('srcf_token')`);
const api = async (path) => fetch(`http://127.0.0.1:${PORT}/api${path}`, { headers: { 'x-token': token } }).then((r) => r.json());
const boot = await api('/boot');
const menu = await api('/menu');
const tables = await api('/tables');
const orders = await api('/orders-list');
const staff = await api('/staff');
const printers = await api('/printers');
out('COUNTS ' + JSON.stringify({
  users: (staff.staff || []).length, owner: (staff.staff || []).map((u) => u.name + '/' + u.role),
  shop: boot.settings.restaurant_name, categories: (menu.categories || []).length, items: (menu.items || []).length,
  areas: (tables.areas || []).length, tables: (tables.tables || []).length, openOrders: (orders.orders || []).length,
  printers: (printers.printers || []).length, shifts: (boot.shifts || []).length, license: boot.license && boot.license.mode,
}));

// every screen a new shop can reach, empty
const screens = {};
for (const [hash, name] of [['#/home', 'home'], ['#/tables', 'tables'], ['#/pos', 'pos'], ['#/menu', 'menu'], ['#/orders', 'orders'], ['#/kitchen', 'kitchen'], ['#/buy', 'stock'], ['#/profit', 'profit'], ['#/reports', 'reports'], ['#/purchases', 'purchases'], ['#/customers', 'customers'], ['#/reservations', 'reservations'], ['#/delivery', 'delivery'], ['#/staff', 'staff'], ['#/roles', 'roles'], ['#/audit', 'audit'], ['#/settings', 'settings'], ['#/printers', 'printers'], ['#/devices', 'devices'], ['#/license', 'license']]) {
  const before = thrown.length;
  await ev(`location.hash='${hash}'; 'ok'`);
  await sleep(1600);
  const txt = await ev(`document.body.innerText.replace(/\\s+/g,' ').slice(0, 90)`);
  const toasts = await ev(`[...document.querySelectorAll('#toast-root div')].map(t=>t.innerText).join(' | ')`);
  screens[name] = { text: txt, toasts, threw: thrown.slice(before) };
  if (['tables', 'menu', 'reports', 'staff', 'settings'].includes(name)) await shot('fr-' + name);
}
out('SCREENS ' + JSON.stringify(screens, null, 1));

// add a cashier from الموظفين, the way he will
await ev(`location.hash='#/staff'; 'ok'`); await sleep(1500);
await ev(`document.querySelector('[data-act="new-staff"]').click(); 'ok'`); await sleep(1200);
const modalFields = await ev(`[...document.querySelectorAll('#modal-root input, #modal-root select')].map(e=>e.id||e.name||e.tagName).join(',')`);
out('STAFF-FORM ' + modalFields);
await ev(`(() => { const f = document.querySelectorAll('#modal-root input'); f[0].value='سارة'; const sel = document.querySelector('#modal-root select'); if (sel) { sel.value='cashier'; sel.dispatchEvent(new Event('change',{bubbles:true})); } f[1].value='9876'; const btn = document.querySelector('#modal-root .foot .btn.green, #modal-root .btn.lime, #modal-root .btn.green'); btn.click(); return 'sent'; })()`);
await sleep(2500);
const staff2 = await api('/staff');
out('STAFF-AFTER ' + JSON.stringify((staff2.staff || []).map((u) => u.name + '/' + u.role)));

out('THREW ' + JSON.stringify(thrown.slice(0, 5)));
try { chrome.kill('SIGKILL'); } catch {}
try { server.kill('SIGKILL'); } catch {}
try { stopScreen(); } catch {}
process.exit(0);
