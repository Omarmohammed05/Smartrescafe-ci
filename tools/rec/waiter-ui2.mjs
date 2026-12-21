// The waiter page end to end in a real browser: sign in, open a table, add an item, send it, and
// then look at the kitchen board of the app itself plus the ticket the send produced.
import { spawn, execSync } from 'node:child_process';
import fs from 'node:fs';
import crypto from 'node:crypto';
const Database = (await import('better-sqlite3')).default;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (k, v) => process.stdout.write(k + ' ' + String(v).slice(0, 300) + '\n');
const BID = 'wui' + crypto.randomBytes(4).toString('hex');
const HUB = 'http://127.0.0.1:8791', APP = 'http://127.0.0.1:4202';

for (const ext of ['', '-wal', '-shm']) { try { fs.copyFileSync('/tmp/blocks-data/smartrescafe.db' + ext, '/tmp/wui2.db' + ext); } catch {} }
const A = new Database('/tmp/wui2.db');
const setS = (k, v) => A.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k, String(v));
setS('branch_id', BID); setS('branch_hub', HUB); setS('branch_link', 'true'); setS('branch_role', 'main');
const salt = crypto.randomBytes(6).toString('hex');
const pinHash = 'scrypt$' + salt + '$' + crypto.scryptSync('1234', salt, 32).toString('hex');
A.prepare('UPDATE users SET pin_hash=? WHERE id IN (1,4)').run(pinHash);
if (!A.prepare("SELECT id FROM printers WHERE kind='kitchen' AND active=1").get()) {
  A.prepare("INSERT INTO printers(name,kind,transport,host,port,width_mm,active,is_default) VALUES('مطبخ','kitchen','file','127.0.0.1',9100,80,1,1)").run();
}
A.close();

const hub = spawn('npx', ['wrangler', 'dev', '--port', '8791', '--local'], { cwd: '/downloads/smartrescafe/branch-worker', stdio: ['ignore', 'pipe', 'pipe'] });
let hlog = ''; hub.stdout.on('data', (d) => { hlog += d; }); hub.stderr.on('data', (d) => { hlog += d; });
let up = false;
for (let i = 0; i < 60; i++) { try { const r = await fetch(`${HUB}/w/${BID}`); if (r.ok) { up = true; break; } } catch {} await sleep(500); }
log('PAGE-SERVED', up);
const srv = spawn('node', ['app/server/standalone.js'], { cwd: '/downloads/smartrescafe', env: { ...process.env, SRCF_DB: '/tmp/wui2.db', PORT: '4202', SRCF_HOST: '127.0.0.1' }, stdio: ['ignore', 'pipe', 'pipe'] });
let slog = ''; srv.stdout.on('data', (d) => { slog += d; }); srv.stderr.on('data', (d) => { slog += d; });
for (let i = 0; i < 40; i++) { try { const r = await fetch(APP + '/api/health'); if (r.ok) break; } catch {} await sleep(400); }

const bl = (await import('file:///downloads/smartrescafe/app/core/branchlink.js')).default;
const D = new Database('/tmp/wui2.db');
const ownerToken = bl.internalToken(D);
await bl.startMain(D, { port: 4202, token: ownerToken });
const { code } = await bl.newCode(D);
log('CODE', code);

const chrome = spawn('/usr/bin/google-chrome', ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--window-size=1200,900', '--remote-debugging-port=9333', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
for (let i = 0; i < 40; i++) { try { const v = await fetch('http://127.0.0.1:9333/json/version').then((r) => r.json()); if (v.webSocketDebuggerUrl) break; } catch {} await sleep(300); }

async function tab(url) {
  const t = await fetch(`http://127.0.0.1:9333/json/new?${encodeURIComponent(url)}`, { method: 'PUT' }).then((r) => r.json());
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r) => { ws.onopen = r; });
  let id = 0; const pend = new Map();
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
  const cmd = (method, params = {}) => new Promise((res) => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
  await cmd('Page.enable'); await cmd('Runtime.enable');
  const ev = async (expr) => (await cmd('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result?.result?.value;
  const shot = async (name) => { const r = await cmd('Page.captureScreenshot', { format: 'png' }); const p = '/downloads/' + name + '.png'; fs.writeFileSync(p, Buffer.from(r.result.data, 'base64')); return p; };
  return { ev, shot, cmd };
}

// ---- the waiter's tablet
const w = await tab(`${HUB}/w/${BID}`);
await sleep(2500);
await w.shot('waiter-1-code');
await w.ev(`document.getElementById('code').value='${code}'; document.getElementById('go-code').click(); 'ok'`);
await sleep(3000);
log('LOGIN-SCREEN', await w.ev(`document.getElementById('s-login').className`));
await w.ev(`document.querySelector('#waiters .tile').click(); document.getElementById('pin').value='1234'; document.getElementById('go-login').click(); 'ok'`);
await sleep(3500);
log('SIGNED-IN', await w.ev(`document.getElementById('who').textContent`));
await w.shot('waiter-2-tables');
await w.ev(`document.querySelector('#tables .tile').click(); 'ok'`);
await sleep(3000);
await w.ev(`document.querySelector('#items .item').click(); 'ok'`);
await sleep(2000);
log('BEFORE-SEND', await w.ev(`({lines: document.getElementById('lines').textContent.trim().slice(0,40), sum: document.getElementById('sum').textContent})`));
await w.shot('waiter-3-order');
await w.ev(`document.getElementById('send').click(); 'ok'`);
await sleep(5200);
log('AFTER-SEND', await w.ev(`document.getElementById('banner').textContent`));
log('SEND-LINES', JSON.stringify(D.prepare("SELECT oi.status, oi.name, o.number FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE o.waiter_id=4 ORDER BY oi.id DESC LIMIT 1").get()));
await w.shot('waiter-4-sent');
const lastOrder = D.prepare('SELECT o.id, o.number FROM orders o WHERE o.waiter_id=4 ORDER BY o.id DESC LIMIT 1').get();
log('PRINT-JOB', JSON.stringify(D.prepare('SELECT id, kind, status, substr(text,1,60) t FROM print_jobs WHERE order_id=? ORDER BY id DESC LIMIT 1').get(lastOrder.id)));

// ---- the kitchen board of the app itself
const k = await tab(`${APP}/`);
await sleep(1500);
await k.ev(`sessionStorage.setItem('srcf_token', ${JSON.stringify(ownerToken)}); 'ok'`);
await k.ev(`document.querySelector('.user-card[data-id="1"]').click(); document.getElementById('pin').value='1234'; document.getElementById('go').click(); 'ok'`);
await sleep(4000);
await k.ev(`location.hash='#/kitchen'; 'ok'`);
await sleep(6000);
log('FOUND-ON-BOARD', await k.ev(`(() => { const c=[...document.querySelectorAll('*')].find(e=>e.children.length===0 && e.textContent.trim()==='#0022'); if(!c) return 'not found'; c.scrollIntoView({block:'center'}); return 'scrolled'; })()`));
await sleep(1200);
await k.shot('waiter-5-kitchen');
log('KITCHEN-TEXT', await k.ev(`document.body.innerText.replace(/\\s+/g,' ').slice(0,180)`));

// ---- the ticket the send produced, rendered with the app's own ticket renderer
const receipt = await import('file:///downloads/smartrescafe/app/core/receipt.js');
const receiptDesign = await import('file:///downloads/smartrescafe/app/core/receipt-design.js');
const model = receipt.buildReceiptModel(D, lastOrder.id, { kind: 'kitchen' });
model.meta = [{ label: 'مطبخ', value: 'طلب جديد' }, ...model.meta];
const html = receipt.toHtml(model, { widthMm: 80, design: receiptDesign.getDesign(D) }).replace('</head>', '<link rel="stylesheet" href="/fonts/cairo.css"></head>');
fs.writeFileSync('/tmp/ticket.html', html);
const tk = await tab(`${APP}/api/health`);
await tk.cmd('Page.navigate', { url: 'file:///tmp/ticket.html' });
await sleep(2500);
await tk.shot('waiter-6-ticket');
log('TICKET-BYTES', html.length);

try { chrome.kill('SIGKILL'); } catch {}
try { srv.kill('SIGKILL'); } catch {}
try { hub.kill('SIGKILL'); } catch {}
try { execSync('pkill -f "wrangler dev"'); } catch {}
process.exit(0);
