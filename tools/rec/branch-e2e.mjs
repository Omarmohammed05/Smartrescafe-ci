// Two app databases, one hub: the second device reads the menu through the main device, sells
// through it, and is told plainly when the main device closes.
import { spawn, execSync } from 'node:child_process';
import fs from 'node:fs';
import crypto from 'node:crypto';
const log = (k, v) => process.stdout.write(k + ' ' + String(v).slice(0, 300) + '\n');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const Database = (await import('better-sqlite3')).default;
const BID = 'br' + crypto.randomBytes(4).toString('hex');

for (const f of ['/tmp/br-a.db', '/tmp/br-b.db']) { try { fs.rmSync(f, { force: true }); } catch {} }
for (const f of ['/tmp/br-a.db', '/tmp/br-b.db']) {
  for (const ext of ['', '-wal', '-shm']) {
    try { fs.copyFileSync('/tmp/blocks-data/smartrescafe.db' + ext, f + ext); } catch {}
  }
}
const setS = (file, k, v) => {
  const db = new Database(file);
  db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k, String(v));
  db.close();
};
for (const f of ['/tmp/br-a.db', '/tmp/br-b.db']) {
  setS(f, 'branch_id', BID);
  setS(f, 'branch_hub', (process.env.HUB_BASE || 'http://127.0.0.1:8790'));
  setS(f, 'branch_link', 'true');
  setS(f, 'branch_role', 'main');
}

const LOCAL = !process.env.HUB_BASE;
const hub = LOCAL ? spawn('npx', ['wrangler', 'dev', '--port', '8790', '--local'], { cwd: '/downloads/smartrescafe/branch-worker', stdio: ['ignore', 'pipe', 'pipe'] }) : { kill() {}, stdout: { on() {} }, stderr: { on() {} } };
let hlog = ''; hub.stdout.on('data', (d) => { hlog += d; }); hub.stderr.on('data', (d) => { hlog += d; });
for (let i = 0; i < 60; i++) { try { const r = await fetch(`${process.env.HUB_BASE || 'http://127.0.0.1:8790'}/b/${BID}/health`); if (r.ok) break; } catch {} await sleep(500); }
log('HUB', 'up');

const srv = spawn('node', ['app/server/standalone.js'], { cwd: '/downloads/smartrescafe', env: { ...process.env, SRCF_DB: '/tmp/br-a.db', PORT: '4201', SRCF_HOST: '127.0.0.1' }, stdio: ['ignore', 'pipe', 'pipe'] });
let slog = ''; srv.stdout.on('data', (d) => { slog += d; }); srv.stderr.on('data', (d) => { slog += d; });
for (let i = 0; i < 40; i++) { try { const r = await fetch('http://127.0.0.1:4201/api/health'); if (r.ok) break; } catch {} await sleep(400); }

const bl = (await import('file:///downloads/smartrescafe/app/core/branchlink.js')).default || await import('file:///downloads/smartrescafe/app/core/branchlink.js');
const A = new Database('/tmp/br-a.db');
const B = new Database('/tmp/br-b.db');
try {
  await bl.startMain(A, { port: 4201, token: bl.internalToken(A) });
  log('MAIN', 'socket open');
  const { code } = await bl.newCode(A);
  log('CODE', code);
  const pr = await bl.pair(B, { code });
  log('PAIR', JSON.stringify(pr));
  const menu = await bl.call(B, { method: 'GET', path: '/menu' });
  log('MENU-VIA-B', JSON.stringify({ status: menu.status, cats: (menu.body.categories || []).length, items: (menu.body.categories || []).flatMap((c) => c.items).length }));

  // sell from the second device: open an order and add a line, both executed by the main device
  const o = await bl.call(B, { method: 'POST', path: '/orders', body: { type: 'takeaway', guests: 1 } });
  log('ORDER-VIA-B', JSON.stringify({ status: o.status, number: o.body && o.body.order && o.body.order.number }));
  const itemId = (menu.body.categories || []).flatMap((c) => c.items)[0].id;
  const line = await bl.call(B, { method: 'POST', path: `/orders/${o.body.order.id}/items`, body: { itemId, qty: 2 } });
  log('LINE-VIA-B', JSON.stringify({ status: line.status }));
  const check = A.prepare('SELECT o.number, o.total, COUNT(i.id) lines FROM orders o LEFT JOIN order_items i ON i.order_id=o.id WHERE o.id=?').get(o.body.order.id);
  log('IN-MAIN-DB', JSON.stringify(check));

  // ---- a waiter's iPad on the same link: signs in with his PIN, and the main device decides
  const salt = crypto.randomBytes(6).toString('hex');
  const pinHash = 'scrypt$' + salt + '$' + crypto.scryptSync('1234', salt, 32).toString('hex');
  A.prepare("UPDATE users SET pin_hash=? WHERE id=4").run(pinHash);
  A.prepare("INSERT OR IGNORE INTO users(id,name,role,pin_hash,active) VALUES(6,'ويتر ٢','waiter',?,1)").run(pinHash);
  const lg1 = await bl.call(B, { method: 'POST', path: '/login', body: { userId: 4, pin: '1234' } });
  const w1 = lg1.body && lg1.body.token;
  log('WAITER-LOGIN', JSON.stringify({ status: lg1.status, user: lg1.body && lg1.body.user }));
  const wmenu = await bl.call(B, { method: 'GET', path: '/menu', token: w1 });
  log('WAITER-MENU', JSON.stringify({ status: wmenu.status, items: (wmenu.body.categories || []).flatMap((c) => c.items).length }));
  const wo = await bl.call(B, { method: 'POST', path: '/orders', body: { type: 'dine_in', tableId: 1, guests: 2 }, token: w1, opId: 'w-' + crypto.randomBytes(4).toString('hex') });
  const woId = wo.body && wo.body.order && wo.body.order.id;
  log('WAITER-ORDER', JSON.stringify({ status: wo.status, number: wo.body && wo.body.order && wo.body.order.number, waiter_id: wo.body && wo.body.order && wo.body.order.waiter_id }));
  const wline = await bl.call(B, { method: 'POST', path: `/orders/${woId}/items`, body: { itemId, qty: 1 }, token: w1 });
  const lineId = wline.body && wline.body.itemId;
  log('WAITER-LINE', JSON.stringify({ status: wline.status, lineId }));
  const t0 = Date.now();
  const wsend = await bl.call(B, { method: 'POST', path: `/orders/${woId}/send`, body: {}, token: w1 });
  log('WAITER-SEND', JSON.stringify({ status: wsend.status, ms: Date.now() - t0, error: wsend.body && wsend.body.error, print: wsend.body && wsend.body.print && { ok: wsend.body.print.ok, via: wsend.body.print.via } }));
  log('WAITER-SEND-LINES', JSON.stringify(A.prepare('SELECT status, COUNT(*) c FROM order_items WHERE order_id=? GROUP BY status').all(woId)));
  const priceTry = await bl.call(B, { method: 'PATCH', path: `/order-items/${lineId}`, body: { qty: 1, unit_price: 1 }, token: w1 });
  log('WAITER-PRICE-CHANGE', JSON.stringify({ status: priceTry.status, error: priceTry.body && priceTry.body.error }));
  const voidTry = await bl.call(B, { method: 'POST', path: `/orders/${woId}/void`, body: {}, token: w1 });
  log('WAITER-VOID-ORDER', JSON.stringify({ status: voidTry.status, error: voidTry.body && voidTry.body.error }));
  const lg2 = await bl.call(B, { method: 'POST', path: '/login', body: { userId: 6, pin: '1234' } });
  const w2 = lg2.body && lg2.body.token;
  const otherTry = await bl.call(B, { method: 'DELETE', path: `/order-items/${lineId}`, token: w2 });
  log('WAITER-OTHER-LINE', JSON.stringify({ status: otherTry.status, error: otherTry.body && otherTry.body.error }));
  const settingsTry = await bl.call(B, { method: 'GET', path: '/settings', token: w1 });
  log('WAITER-SETTINGS', JSON.stringify({ status: settingsTry.status, error: settingsTry.body && settingsTry.body.error }));
  const ownQty = await bl.call(B, { method: 'PATCH', path: `/order-items/${lineId}`, body: { qty: 3 }, token: w1 });
  log('WAITER-OWN-QTY', JSON.stringify({ status: ownQty.status, qty: (ownQty.body && ownQty.body.order && ownQty.body.order.items || []).find((x) => x.id === lineId)?.qty }));
  log('WAITER-ORDER-UNTOUCHED', JSON.stringify(A.prepare('SELECT o.status, o.total, COUNT(i.id) lines FROM orders o LEFT JOIN order_items i ON i.order_id=o.id WHERE o.id=?').get(woId)));

  // the main device closes: the second device must be told, not hang
  bl.stopMain();
  await sleep(800);
  let offline = 'no error';
  try { await bl.call(B, { method: 'GET', path: '/menu' }); } catch (e) { offline = e.message; }
  log('MAIN-CLOSED', offline);

  const before = A.prepare('SELECT COALESCE(MAX(id),0) m FROM orders').get().m;
  const opId = 'op-' + crypto.randomBytes(4).toString('hex');
  let queued = '';
  try { await bl.call(B, { method: 'POST', path: '/orders', body: { type: 'takeaway', guests: 1 }, opId }); }
  catch (e) { queued = e.message; }
  log('QUEUED-OFFLINE', queued);
  await bl.startMain(A, { port: 4201, token: bl.internalToken(A) });
  await sleep(1500);
  log('OUTBOX-BEFORE-FLUSH', JSON.stringify(B.prepare('SELECT id, sent_at FROM branch_outbox').all()));
  try { await bl.flush(B); } catch (e) { log('FLUSH-ERR', e.message); }
  await sleep(1200);
  log('OUTBOX-AFTER-FLUSH', JSON.stringify(B.prepare('SELECT id, sent_at FROM branch_outbox').all()));
  const after = A.prepare('SELECT COUNT(*) c FROM orders WHERE id > ?').get(before).c;
  const outbox = B.prepare('SELECT COUNT(*) c FROM branch_outbox WHERE sent_at IS NULL').get().c;
  log('REPLAY', JSON.stringify({ newOrdersInMain: after, stillQueued: outbox }));

  let dup = '';
  try { const r = await bl.call(B, { method: 'POST', path: '/orders', body: { type: 'takeaway', guests: 1 }, opId }); dup = JSON.stringify(r.body); }
  catch (e) { dup = e.message; }
  await sleep(1200);
  const after2 = A.prepare('SELECT COUNT(*) c FROM orders WHERE id > ?').get(before).c;
  log('DUPLICATE', JSON.stringify({ response: String(dup).slice(0, 80), newOrdersInMain: after2 }));

  // a waiter's order taken while the link was down reaches the kitchen once, and only once
  const beforeW = A.prepare('SELECT COUNT(*) c FROM orders WHERE waiter_id=4').get().c;
  bl.stopMain();
  await sleep(800);
  const wOp = 'wq-' + crypto.randomBytes(4).toString('hex');
  let wQueued = '';
  try { await bl.call(B, { method: 'POST', path: '/orders', body: { type: 'dine_in', tableId: 2, guests: 2 }, token: w1, opId: wOp }); }
  catch (e) { wQueued = e.message; }
  log('WAITER-QUEUED-OFFLINE', wQueued);
  await bl.startMain(A, { port: 4201, token: bl.internalToken(A) });
  await sleep(1500);
  try { await bl.flush(B); } catch (e) { log('W-FLUSH-ERR', e.message); }
  await sleep(1200);
  log('WAITER-REPLAY', JSON.stringify({ newWaiterOrders: A.prepare('SELECT COUNT(*) c FROM orders WHERE waiter_id=4').get().c - beforeW, stillQueued: B.prepare('SELECT COUNT(*) c FROM branch_outbox WHERE sent_at IS NULL').get().c }));
  let wDup = '';
  try { const r = await bl.call(B, { method: 'POST', path: '/orders', body: { type: 'dine_in', tableId: 2, guests: 2 }, token: w1, opId: wOp }); wDup = JSON.stringify(r.body); } catch (e) { wDup = e.message; }
  await sleep(1000);
  log('WAITER-DUPLICATE', JSON.stringify({ response: String(wDup).slice(0, 60), newWaiterOrders: A.prepare('SELECT COUNT(*) c FROM orders WHERE waiter_id=4').get().c - beforeW }));

  const sess = B.prepare("SELECT value FROM settings WHERE key='branch_session'").get().value;
  const rev = await bl.revoke(A, JSON.parse(sess)).catch((e) => ({ error: e.message }));
  log('REVOKE', JSON.stringify(rev));
  await sleep(800);
  let afterRevoke = 'still working';
  try { await bl.call(B, { method: 'GET', path: '/menu' }); } catch (e) { afterRevoke = e.message; }
  log('AFTER-REVOKE', afterRevoke);

  bl.stopMain();
  B.prepare("UPDATE settings SET value='main' WHERE key='branch_role'").run();
  await sleep(500);
  await bl.startMain(B, { port: 4201, token: bl.internalToken(B) }).catch((e) => log('PROMOTE-ERR', e.message));
  const health = await fetch(`${process.env.HUB_BASE || 'http://127.0.0.1:8790'}/b/${BID}/health`).then((r) => r.json());
  log('PROMOTE', JSON.stringify(health));
} catch (e) {
  log('FAIL', e.message);
  log('SRVLOG', slog.split('\n').slice(-3).join(' | '));
  log('HUBLOG', hlog.split('\n').slice(-3).join(' | '));
} finally {
  try { srv.kill('SIGKILL'); } catch {}
  try { hub.kill('SIGKILL'); } catch {}
  try { execSync('pkill -f "wrangler dev"'); } catch {}
  process.exit(0);
}
