// Release guard: a packaged build must actually start, must not crash on its own login card,
// and must draw Arabic in the font it ships.
//
// History this covers:
//  - a native module built for the wrong ABI (better-sqlite3 against Node instead of Electron)
//    used to die before the window opened, and nothing caught it;
//  - the router and the F-key shortcuts were live on the login card, so pressing F2 before
//    signing in drew a shell with no boot behind it and threw "Cannot read properties of null
//    (reading 'license')" as a red bar on the login screen of a shipped build;
//  - cairo.css pointed at fonts/cairo-*.woff2 from inside /fonts/, so every Arabic face 404'd
//    and the app silently fell back to the system font.
//
// usage: node tools/rec/packaged-boot-check.mjs [binary] [timeoutSeconds]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const BIN = process.argv[2] || 'dist/linux-unpacked/smartrescafe';
const LIMIT = Number(process.argv[3] || 120);
const dataDir = path.join(os.tmpdir(), 'packaged-boot-data-' + Date.now());
const errFile = path.join(os.tmpdir(), 'smartrescafe-startup-error.log');
const PORT = 9400 + Math.floor(Math.random() * 90);
fs.mkdirSync(dataDir, { recursive: true });
try { fs.rmSync(errFile, { force: true }); } catch {}

const fail = (msg, extra) => {
  console.error('BOOT-CHECK FAILED: ' + msg);
  if (extra) console.error(String(extra).split('\n').filter((l) => l && !/bus\.cc|dbus|Fontconfig/.test(l)).slice(-8).join('\n'));
  process.exit(1);
};

if (!fs.existsSync(BIN)) fail('no binary at ' + BIN);

const child = spawn(BIN, ['--no-sandbox', '--remote-debugging-port=' + PORT], {
  // no SRCF_SHOT: that mode photographs the window and quits, and the checks below need it alive
  env: { ...process.env, SRCF_DATA: dataDir, ELECTRON_ENABLE_LOGGING: '1' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let log = '';
child.stdout.on('data', (d) => { log += d; });
child.stderr.on('data', (d) => { log += d; });
let exited = null;
child.on('exit', (code) => { exited = code; });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const started = Date.now();
let ws = null;
for (let i = 0; i < LIMIT && !ws; i++) {
  if (fs.existsSync(errFile)) fail('the packaged app threw while starting', fs.readFileSync(errFile, 'utf8'));
  if (exited !== null) fail('the packaged app exited with code ' + exited + ' before opening a window', log);
  try {
    const list = await fetch('http://127.0.0.1:' + PORT + '/json', { signal: AbortSignal.timeout(1500) }).then((r) => r.json());
    const page = list.find((t) => t.type === 'page');
    if (page) {
      const { WebSocket } = await import('ws');
      ws = new WebSocket(page.webSocketDebuggerUrl, { perMessageDeflate: false, maxPayload: 32 * 1024 * 1024 });
      await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    }
  } catch { ws = null; }
  if (!ws) await sleep(1000);
}
if (!ws) fail('the app never opened a window with a debug target within ' + LIMIT + 's', log);

let id = 0; const pend = new Map(); const thrown = [];
ws.onmessage = (e) => {
  let m; try { m = JSON.parse(e.data || e); } catch { return; }
  if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); return; }
  if (m.method === 'Runtime.exceptionThrown') {
    const d = m.params.exceptionDetails;
    thrown.push((d.exception && (d.exception.description || d.exception.value)) || d.text);
  }
};
const cmd = (method, params = {}) => new Promise((res) => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => (await cmd('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result?.result?.value;
await cmd('Runtime.enable');

// --- a fresh install has to come up empty, on the setup screen
let shop = false;
for (let i = 0; i < 40 && !shop; i++) { shop = Boolean(await ev(`!!document.getElementById('su-shop')`)); if (!shop) await sleep(500); }
const cardsAtStart = Number(await ev(`document.querySelectorAll('.user-card').length`)) || 0;
if (!shop) { try { child.kill('SIGKILL'); } catch {} fail('a fresh install did not open on the setup screen'); }
if (cardsAtStart) { try { child.kill('SIGKILL'); } catch {} fail('a fresh install showed ' + cardsAtStart + ' login cards instead of the setup screen'); }

// F2 is the POS shortcut: before the shop is set up it must do nothing at all
const pressF2 = async () => {
  for (const type of ['rawKeyDown', 'keyUp']) await cmd('Input.dispatchKeyEvent', { type, key: 'F2', code: 'F2', windowsVirtualKeyCode: 113, nativeVirtualKeyCode: 113 });
  await sleep(1200);
  return ev(`[...document.querySelectorAll('#toast-root div')].map((t) => t.innerText).join(' | ')`);
};
const toastOnSetup = await pressF2();
if (toastOnSetup) { try { child.kill('SIGKILL'); } catch {} fail('a shortcut on the setup screen raised "' + toastOnSetup + '"'); }
if (!(await ev(`!!document.getElementById('su-shop')`))) { try { child.kill('SIGKILL'); } catch {} fail('a shortcut on the setup screen replaced the screen'); }

const png = (await cmd('Page.captureScreenshot', { format: 'png' })).result?.data;
if (!png || Buffer.from(png, 'base64').length < 1000) { try { child.kill('SIGKILL'); } catch {} fail('the window never painted'); }
const kb = Math.round(Buffer.from(png, 'base64').length / 1024);

// the Arabic face the app ships must be the one on screen, not a system fallback
const font = await ev(`(async () => {
  await document.fonts.ready;
  const faces = [...document.fonts].filter((f) => /cairo/i.test(f.family));
  const loaded = faces.filter((f) => f.status === 'loaded').map((f) => f.weight + ' ' + f.family);
  return { faces: faces.length, loaded: loaded.slice(0, 4), check: document.fonts.check('400 16px Cairo', 'طاولة ١') };
})()`);
if (!font || !font.faces || !font.loaded || !font.loaded.length || !font.check) {
  try { child.kill('SIGKILL'); } catch {}
  fail('the Arabic face did not load: ' + JSON.stringify(font));
}

// --- finish the setup the way the owner will, then read what the shop actually has
await ev(`document.getElementById('su-shop').value='مطعم الفحص'; document.getElementById('su-name').value='فحص'; document.getElementById('su-pin').value='1234'; document.getElementById('su-pin2').value='1234'; document.getElementById('su-go').click(); 'ok'`);
let home = false;
for (let i = 0; i < 30 && !home; i++) { await sleep(500); home = Boolean(await ev(`!!document.querySelector('.topbar') && !!document.querySelector('.sidebar')`)); }
if (!home) { try { child.kill('SIGKILL'); } catch {} fail('the app did not open after the setup screen'); }
await sleep(1200);
const counts = await ev(`(async () => {
  const t = sessionStorage.getItem('srcf_token');
  const get = async (p) => fetch('/api' + p, { headers: { 'x-token': t } }).then((r) => r.json());
  const [menu, tables, orders, staff, printers, boot] = await Promise.all([get('/menu'), get('/tables'), get('/orders-list'), get('/staff'), get('/printers'), get('/boot')]);
  return {
    users: (staff.staff || []).length, ownerRole: (staff.staff || []).map((u) => u.role).join(','),
    items: (menu.items || []).length, categories: (menu.categories || []).length,
    tables: (tables.tables || []).length, areas: (tables.areas || []).length,
    orders: (orders.orders || []).length, printers: (printers.printers || []).length,
    shop: boot.settings.restaurant_name,
  };
})()`);
const want = { users: 1, items: 0, categories: 0, tables: 0, areas: 0, orders: 0, printers: 0 };
const wrong = Object.entries(want).filter(([k, v]) => counts[k] !== v).map(([k, v]) => k + '=' + counts[k] + ' (want ' + v + ')');
if (wrong.length) { try { child.kill('SIGKILL'); } catch {} fail('a fresh install is not empty: ' + wrong.join(', '), JSON.stringify(counts)); }
if (counts.ownerRole !== 'owner') { try { child.kill('SIGKILL'); } catch {} fail('the setup user is not the owner: ' + counts.ownerRole); }

// --- and the login card, once users exist, still survives its own shortcuts
await ev(`(async () => { const t = sessionStorage.getItem('srcf_token'); await fetch('/api/logout', { method: 'POST', headers: { 'x-token': t } }); sessionStorage.removeItem('srcf_token'); location.reload(); })()`);
let cards = 0;
for (let i = 0; i < 30 && !cards; i++) { await sleep(500); cards = Number(await ev(`document.querySelectorAll('.user-card').length`)) || 0; }
if (cards !== 1) { try { child.kill('SIGKILL'); } catch {} fail('after the setup the login card shows ' + cards + ' users instead of 1'); }
const toastOnLogin = await pressF2();
if (toastOnLogin) { try { child.kill('SIGKILL'); } catch {} fail('a shortcut on the login card raised "' + toastOnLogin + '"'); }
if (thrown.length) { try { child.kill('SIGKILL'); } catch {} fail('the renderer threw: ' + thrown.slice(0, 3).join(' | ')); }

try { child.kill('SIGKILL'); } catch {}
console.log('BOOT-CHECK ok: window rendered (' + kb + ' KB), fresh install opened empty on the setup screen, finished setup gave 1 owner and 0 items/tables/orders/printers, login card survived F2 with no toast and no exception, Cairo loaded (' + font.loaded.join(', ') + '), in ' + Math.round((Date.now() - started) / 1000) + 's');
try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch {}
process.exit(0);
