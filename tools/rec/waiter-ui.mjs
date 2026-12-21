// Drives the waiter page in a real browser against a local hub and a local main device, so the
// page is proven by pixels and by rows in the shop database, not by reading its code.
import { spawn, execSync } from 'node:child_process';
import fs from 'node:fs';
import crypto from 'node:crypto';
const Database = (await import('better-sqlite3')).default;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (k, v) => process.stdout.write(k + ' ' + String(v).slice(0, 240) + '\n');
const BID = 'wui' + crypto.randomBytes(4).toString('hex');
const HUB = 'http://127.0.0.1:8791';

for (const ext of ['', '-wal', '-shm']) { try { fs.copyFileSync('/tmp/blocks-data/smartrescafe.db' + ext, '/tmp/wui.db' + ext); } catch {} }
const A = new Database('/tmp/wui.db');
const setS = (k, v) => A.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k, String(v));
setS('branch_id', BID); setS('branch_hub', HUB); setS('branch_link', 'true'); setS('branch_role', 'main');
const salt = crypto.randomBytes(6).toString('hex');
A.prepare('UPDATE users SET pin_hash=? WHERE id=4').run('scrypt$' + salt + '$' + crypto.scryptSync('1234', salt, 32).toString('hex'));
A.close();

const hub = spawn('npx', ['wrangler', 'dev', '--port', '8791', '--local'], { cwd: '/downloads/smartrescafe/branch-worker', stdio: ['ignore', 'pipe', 'pipe'] });
let hlog = ''; hub.stdout.on('data', (d) => { hlog += d; }); hub.stderr.on('data', (d) => { hlog += d; });
let up = false;
for (let i = 0; i < 60; i++) { try { const r = await fetch(`${HUB}/w/${BID}`); if (r.ok) { up = true; break; } } catch {} await sleep(500); }
log('PAGE-SERVED', up);
const srv = spawn('node', ['app/server/standalone.js'], { cwd: '/downloads/smartrescafe', env: { ...process.env, SRCF_DB: '/tmp/wui.db', PORT: '4202', SRCF_HOST: '127.0.0.1' }, stdio: ['ignore', 'pipe', 'pipe'] });
let slog = ''; srv.stdout.on('data', (d) => { slog += d; }); srv.stderr.on('data', (d) => { slog += d; });
for (let i = 0; i < 40; i++) { try { const r = await fetch('http://127.0.0.1:4202/api/health'); if (r.ok) break; } catch {} await sleep(400); }

const bl = (await import('file:///downloads/smartrescafe/app/core/branchlink.js')).default;
const D = new Database('/tmp/wui.db');
await bl.startMain(D, { port: 4202, token: bl.internalToken(D) });
const { code } = await bl.newCode(D);
log('CODE', code);

const chrome = spawn('/usr/bin/google-chrome', ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--window-size=1200,900', '--remote-debugging-port=9333', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
let wsUrl = null;
for (let i = 0; i < 40; i++) {
  try { const v = await fetch('http://127.0.0.1:9333/json/version').then((r) => r.json()); wsUrl = v.webSocketDebuggerUrl; if (wsUrl) break; } catch {}
  await sleep(300);
}
log('CDP', Boolean(wsUrl));
const target = await fetch(`http://127.0.0.1:9333/json/new?${encodeURIComponent(`${HUB}/w/${BID}`)}`, { method: 'PUT' }).then((r) => r.json()).catch(() => ({}));
const pageWs = target.webSocketDebuggerUrl;
const ws = new WebSocket(pageWs);
await new Promise((r) => { ws.onopen = r; });
let id = 0; const pend = new Map();
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
const cmd = (method, params = {}) => new Promise((res) => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => (await cmd('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result?.result?.value;
const shot = async (name) => {
  const r = await cmd('Page.captureScreenshot', { format: 'png' });
  const p = '/downloads/' + name + '.png';
  fs.writeFileSync(p, Buffer.from(r.result.data, 'base64'));
  return p;
};
await cmd('Page.enable'); await cmd('Runtime.enable');
await sleep(2500);
await shot('waiter-1-code');
log('SHOT-1', 'code screen');

await ev(`document.getElementById('code').value='${code}'; document.getElementById('go-code').click(); 'ok'`);
await sleep(3000);
log('AFTER-CODE', await ev(`document.getElementById('s-login').className`));
await ev(`document.querySelector('#waiters .tile').click(); document.getElementById('pin').value='1234'; document.getElementById('go-login').click(); 'ok'`);
await sleep(3500);
log('AFTER-LOGIN', await ev(`({who: document.getElementById('who').textContent, tables: document.getElementById('tables').children.length, err: document.getElementById('e-login').textContent})`));
await shot('waiter-2-tables');

await ev(`document.querySelector('#tables .tile').click(); 'ok'`);
await sleep(3000);
log('AFTER-TABLE', await ev(`({title: document.getElementById('order-title').textContent, cats: document.getElementById('cats').children.length, items: document.getElementById('items').children.length})`));
await ev(`document.querySelector('#items .item').click(); 'ok'`);
await sleep(2000);
log('AFTER-ITEM', await ev(`({lines: document.getElementById('lines').textContent.trim().slice(0,60), sum: document.getElementById('sum').textContent})`));
await shot('waiter-3-order');

await ev(`document.getElementById('send').click(); 'ok'`);
await sleep(3000);
log('AFTER-SEND', await ev(`document.getElementById('banner').textContent`));
await shot('waiter-4-sent');

const chk = D.prepare("SELECT o.id,o.number,o.waiter_id,o.status,(SELECT COUNT(*) FROM order_items i WHERE i.order_id=o.id) lines FROM orders o WHERE o.waiter_id=4 ORDER BY o.id DESC LIMIT 1").get();
log('DB', JSON.stringify(chk));
const sent = D.prepare("SELECT status, COUNT(*) c FROM order_items WHERE order_id=? GROUP BY status").all(chk.id);
log('LINES', JSON.stringify(sent));
try { chrome.kill('SIGKILL'); } catch {}
try { srv.kill('SIGKILL'); } catch {}
try { hub.kill('SIGKILL'); } catch {}
try { execSync('pkill -f "wrangler dev"'); } catch {}
process.exit(0);
