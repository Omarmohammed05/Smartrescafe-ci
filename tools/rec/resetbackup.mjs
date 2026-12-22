// «البدء من جديد» on a disposable shop: the program copies everything by itself before it
// wipes, the copy opens, the shop comes back from it, old sessions and pairings die, and the
// licence on this machine stays exactly as it was.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { startScreen, stopScreen } from './recorder.mjs';

const BIN = '/downloads/smartrescafe/dist/linux-unpacked/smartrescafe';
const DATA = '/tmp/reset-data';
const BASE = 'http://127.0.0.1:4173';
const SHOP = 'مطعم الاختبار';
const results = [];
const ok = (name, pass, detail) => { results.push({ name, pass, detail }); console.log((pass ? 'PASS ' : 'FAIL ') + name + (detail ? ' — ' + detail : '')); };

fs.rmSync(DATA, { recursive: true, force: true }); fs.mkdirSync(DATA, { recursive: true });
const { prof } = await startScreen();
const app = spawn(BIN, ['--no-sandbox'], { env: { ...process.env, DISPLAY: ':99', SRCF_DATA: DATA }, stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function call(method, p, body, token) {
  const r = await fetch(BASE + p, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { 'x-token': token } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const t = await r.text();
  let j = {};
  try { j = JSON.parse(t); } catch { j = { raw: t.slice(0, 160) }; }
  return { status: r.status, j };
}
async function up() {
  for (let i = 0; i < 90; i++) {
    try { const r = await fetch(BASE + '/api/health'); if (r.ok) return await r.json(); } catch {}
    await sleep(500);
  }
  throw new Error('the app never answered');
}
const dbFile = path.join(DATA, 'smartrescafe.db');
const TABLES = ['users', 'sessions', 'devices', 'remote_devices', 'items', 'orders', 'order_items', 'payments', 'shifts', 'customers', 'stock_items', 'purchases', 'settings'];
function counts() {
  const d = new DatabaseSync(dbFile, { readOnly: true });
  const out = {};
  for (const t of TABLES) { try { out[t] = d.prepare(`SELECT COUNT(*) c FROM "${t}"`).get().c; } catch { out[t] = -1; } }
  out.__license = JSON.stringify(d.prepare('SELECT * FROM license_state').all());
  d.close();
  return out;
}

const health = await up();
console.log('version ' + health.version);
await sleep(1500);

// ---- a disposable shop with a real trading day behind it
let r = await call('POST', '/api/setup', { shopName: SHOP, ownerName: 'عمر', pin: '1234' });
ok('first run sets the shop up', r.status === 200, JSON.stringify(r.j).slice(0, 120));
r = await call('POST', '/api/login', { userId: 1, pin: '1234' });
const t1 = r.j.token;
ok('owner signs in', r.status === 200 && !!t1);

r = await call('POST', '/api/items', { name: 'شاي', price: 25 }, t1);
const itemId = (r.j.item || {}).id || r.j.id;
ok('an item exists', r.status === 200, 'item ' + itemId);

r = await call('POST', '/api/shifts/open', {}, t1);
ok('a shift is open', r.status === 200, JSON.stringify(r.j).slice(0, 100));

r = await call('POST', '/api/orders', { type: 'dine_in', guests: 2 }, t1);
const orderId = (r.j.order || {}).id;
ok('an order is open', r.status === 200 && !!orderId, 'order ' + orderId);

r = await call('POST', '/api/orders/' + orderId + '/items', { itemId, qty: 2 }, t1);
ok('two teas on it', r.status === 200);

r = await call('POST', '/api/orders/' + orderId + '/pay', { method: 'cash', tendered: 200, print: false }, t1);
const paidTotal = (r.j.order || {}).total;
ok('the sale is paid', r.status === 200 && (r.j.order || {}).status === 'paid', 'total ' + paidTotal + ' ' + JSON.stringify(r.j).slice(0, 140));

// a waiter, because a restore has to be judged on the staff too
r = await call('POST', '/api/staff', { name: 'ويتر الاختبار', role: 'waiter', pin: '4444' }, t1);
console.log('WAITER-CREATE ' + r.status + ' ' + JSON.stringify(r.j).slice(0, 120));

// a paired outside device and a second live session, both of which must die with the reset
r = await call('POST', '/api/remote/code', {}, t1);
r = await call('POST', '/api/pair', { code: r.j.code, name: 'تابلت الويتر' });
ok('a device is paired from outside', r.status === 200 && !!r.j.id, JSON.stringify(r.j).slice(0, 80));
r = await call('POST', '/api/login', { userId: 1, pin: '1234' });
const t2 = r.j.token;
ok('a second session is live', r.status === 200 && !!t2);

const before = counts();
const licBefore = (await call('GET', '/api/license', undefined, t1)).j;
const invBefore = (await call('GET', '/api/invoices', undefined, t1)).j;
console.log('BEFORE ' + JSON.stringify({ orders: before.orders, payments: before.payments, shifts: before.shifts, sessions: before.sessions, remote: before.remote_devices }));

// ---- the reset itself
const t0 = Date.now();
r = await call('POST', '/api/reset', { confirm: 'امسح' }, t1);
const bk = r.j.backup || {};
ok('the reset runs', r.status === 200 && r.j.ok === true, ((Date.now() - t0) / 1000).toFixed(1) + 's');
ok('it names a copy before wiping', !!bk.file, bk.file);
const bkPath = bk.file ? path.join(DATA, 'backups', bk.file) : '';
ok('the copy is on disk', !!bkPath && fs.existsSync(bkPath) && fs.statSync(bkPath).size > 0, bkPath ? fs.statSync(bkPath).size + ' bytes' : 'none');
ok('the copy carries the shop name', !!bk.file && bk.file.includes('مطعم-الاختبار'), bk.file);
// the copy has to open, not just exist
let opened = null;
try {
  const d = new DatabaseSync(bkPath, { readOnly: true });
  opened = { orders: d.prepare('SELECT COUNT(*) c FROM orders').get().c, payments: d.prepare('SELECT COUNT(*) c FROM payments').get().c, items: d.prepare('SELECT COUNT(*) c FROM items').get().c };
  d.close();
} catch (e) { opened = { error: e.message }; }
ok('the copy opens and holds the day', opened && opened.orders === 1 && opened.payments === 1 && opened.items === 1, JSON.stringify(opened));

const after = counts();
ok('old sessions are dead', after.sessions === 0, 'sessions ' + after.sessions);
ok('old pairings are gone', after.remote_devices === 0, 'remote_devices ' + after.remote_devices);
ok('the shop data is wiped', after.orders === 0 && after.payments === 0 && after.items === 0 && after.shifts === 0 && after.users === 0, JSON.stringify({ orders: after.orders, payments: after.payments, items: after.items, shifts: after.shifts, users: after.users }));
const licA = JSON.parse(before.__license)[0] || {};
const licB = JSON.parse(after.__license)[0] || {};
const changed = Object.keys({ ...licA, ...licB }).filter((k) => JSON.stringify(licA[k]) !== JSON.stringify(licB[k]));
const heartbeat = new Set(['last_seen', 'last_ok', 'checked_at', 'updated_at', 'refreshed_at', 'last_check', 'last_poll', 'last_seen_at']);
const realChanges = changed.filter((k) => !heartbeat.has(k));
ok('the licence row survives the reset', realChanges.length === 0, 'changed: ' + (changed.join(', ') || 'nothing'));
r = await call('GET', '/api/boot', undefined, t1);
ok('an old session token is refused', r.status === 401, 'HTTP ' + r.status);
r = await call('GET', '/api/boot', undefined, t2);
ok('the second old token is refused', r.status === 401, 'HTTP ' + r.status);
r = await call('POST', '/api/setup', { shopName: SHOP, ownerName: 'عمر', pin: '1234' });
ok('the program is back at first run', r.status === 200, JSON.stringify(r.j).slice(0, 80));

// ---- the copy is the way back
r = await call('POST', '/api/login', { userId: 1, pin: '1234' });
const t3 = r.j.token;
r = await call('POST', '/api/restore/check', { file: bk.file }, t3);
ok('the copy passes the check', r.status === 200, JSON.stringify((r.j.backup || {})).slice(0, 120));
r = await call('POST', '/api/restore', { file: bk.file, mode: 'replace', confirm: 'استبدال' }, t3);
ok('the copy restores', r.status === 200, JSON.stringify(r.j.restored || r.j).slice(0, 160));
const back = counts();
const same = ['orders', 'order_items', 'payments', 'shifts', 'items'].every((k) => back[k] === before[k]);
ok('the whole shop is back', same, JSON.stringify(Object.fromEntries(['orders', 'order_items', 'payments', 'shifts', 'items'].map((k) => [k, before[k] + '→' + back[k]]))));
console.log('USERS before ' + before.users + ' after reset ' + after.users + ' after restore ' + back.users);
const invAfter = (await call('GET', '/api/invoices', undefined, t3)).j;
ok('the invoice and its total are back', invAfter.count === invBefore.count && invAfter.total === invBefore.total, 'count ' + invAfter.count + ' total ' + invAfter.total);
const licAfter = (await call('GET', '/api/license', undefined, t3)).j;
ok('the licence is still the same licence', JSON.stringify(licAfter) === JSON.stringify(licBefore), JSON.stringify(licAfter).slice(0, 100));

try { app.kill('SIGKILL'); } catch {}
try { stopScreen(); } catch {}
const failed = results.filter((x) => !x.pass);
console.log('\n' + (results.length - failed.length) + '/' + results.length + ' checks passed');
process.exit(failed.length ? 1 : 0);
