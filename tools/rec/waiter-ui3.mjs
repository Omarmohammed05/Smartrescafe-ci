// Kitchen ticket without money, the settings switch that turns prices back on, and the kitchen
// board checked for amounts. Everything is looked at as pixels, not read from code.
import { spawn, execSync } from 'node:child_process';
import fs from 'node:fs';
import crypto from 'node:crypto';
const Database = (await import('better-sqlite3')).default;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (k, v) => process.stdout.write(k + ' ' + String(v).slice(0, 300) + '\n');
const APP = 'http://127.0.0.1:4203';

for (const ext of ['', '-wal', '-shm']) { try { fs.copyFileSync('/tmp/blocks-data/smartrescafe.db' + ext, '/tmp/wui3.db' + ext); } catch {} }
const A = new Database('/tmp/wui3.db');
const salt = crypto.randomBytes(6).toString('hex');
A.prepare('UPDATE users SET pin_hash=? WHERE id=1').run('scrypt$' + salt + '$' + crypto.scryptSync('1234', salt, 32).toString('hex'));
A.prepare("INSERT INTO settings(key,value) VALUES('kitchen_show_prices','false') ON CONFLICT(key) DO UPDATE SET value='false'").run();
A.close();

const srv = spawn('node', ['app/server/standalone.js'], { cwd: '/downloads/smartrescafe', env: { ...process.env, SRCF_DB: '/tmp/wui3.db', PORT: '4203', SRCF_HOST: '127.0.0.1' }, stdio: ['ignore', 'pipe', 'pipe'] });
let slog = ''; srv.stdout.on('data', (d) => { slog += d; }); srv.stderr.on('data', (d) => { slog += d; });
for (let i = 0; i < 40; i++) { try { const r = await fetch(APP + '/api/health'); if (r.ok) break; } catch {} await sleep(400); }
const D = new Database('/tmp/wui3.db');
const bl = (await import('file:///downloads/smartrescafe/app/core/branchlink.js')).default;
const ownerToken = bl.internalToken(D);

const receipt = await import('file:///downloads/smartrescafe/app/core/receipt.js');
const receiptDesign = await import('file:///downloads/smartrescafe/app/core/receipt-design.js');
const order = D.prepare("SELECT o.id, o.number, COUNT(i.id) c FROM orders o JOIN order_items i ON i.order_id=o.id AND i.status<>'void' WHERE o.waiter_id IS NOT NULL AND o.table_id IS NOT NULL GROUP BY o.id ORDER BY c DESC, o.id DESC LIMIT 1").get();
log('ORDER', JSON.stringify(order));

function ticket(model) {
  const html = receipt.toHtml(model, { widthMm: 80, design: receiptDesign.getDesign(D) }).replace('</head>', '<link rel="stylesheet" href="/fonts/cairo.css"></head>');
  fs.writeFileSync('/tmp/ticket.html', html);
  return html;
}
const plain = receipt.buildReceiptModel(D, order.id, { kind: 'kitchen' });
plain.meta = [{ label: 'مطبخ', value: 'طلب جديد' }, ...plain.meta];
log('MODEL-NO-MONEY', JSON.stringify({ noMoney: plain.noMoney, totals: plain.totals.length, firstItem: plain.items[0] && { name: plain.items[0].name, unit: plain.items[0].unit, total: plain.items[0].total } }));
ticket(plain);
D.prepare("INSERT INTO settings(key,value) VALUES('kitchen_show_prices','true') ON CONFLICT(key) DO UPDATE SET value='true'").run();
const withMoney = receipt.buildReceiptModel(D, order.id, { kind: 'kitchen' });
withMoney.meta = [{ label: 'مطبخ', value: 'طلب جديد' }, ...withMoney.meta];
log('MODEL-WITH-MONEY', JSON.stringify({ noMoney: withMoney.noMoney, totals: withMoney.totals.length, firstItem: withMoney.items[0] && { unit: withMoney.items[0].unit } }));
D.prepare("INSERT INTO settings(key,value) VALUES('kitchen_show_prices','false') ON CONFLICT(key) DO UPDATE SET value='false'").run();

const chrome = spawn('/usr/bin/google-chrome', ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--window-size=1200,900', '--remote-debugging-port=9334', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
for (let i = 0; i < 40; i++) { try { const v = await fetch('http://127.0.0.1:9334/json/version').then((r) => r.json()); if (v.webSocketDebuggerUrl) break; } catch {} await sleep(300); }
async function tab(url) {
  const t = await fetch(`http://127.0.0.1:9334/json/new?${encodeURIComponent(url)}`, { method: 'PUT' }).then((r) => r.json());
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r) => { ws.onopen = r; });
  let id = 0; const pend = new Map();
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
  const cmd = (method, params = {}) => new Promise((res) => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
  await cmd('Page.enable'); await cmd('Runtime.enable');
  const ev = async (expr) => (await cmd('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result?.result?.value;
  const shot = async (name) => { const r = await cmd('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync('/downloads/' + name + '.png', Buffer.from(r.result.data, 'base64')); };
  return { ev, shot, cmd };
}

// the ticket as the kitchen would receive it, with no money on it
const tk = await tab('about:blank');
await tk.cmd('Page.navigate', { url: 'file:///tmp/ticket.html' });
await sleep(2500);
await tk.shot('ticket-no-money');
log('TICKET-TEXT', await tk.ev(`document.body.innerText.replace(/\\s+/g,' ').slice(0,240)`));

// the app: settings switch, then the kitchen board
const app = await tab(`${APP}/`);
await sleep(1500);
await app.ev(`sessionStorage.setItem('srcf_token', ${JSON.stringify(ownerToken)}); 'ok'`);
await app.ev(`document.querySelector('.user-card[data-id="1"]').click(); document.getElementById('pin').value='1234'; document.getElementById('go').click(); 'ok'`);
await sleep(3500);
await app.ev(`location.hash='#/settings'; 'ok'`);
await sleep(3000);
await app.ev(`(() => { const e=document.querySelector('[data-switch="kitchen_show_prices"]'); if (e) e.scrollIntoView({block:'center'}); return 'ok'; })()`);
await sleep(800);
await app.shot('settings-kitchen-prices');
log('SETTING-VALUE', await app.ev(`(() => { const e=document.querySelector('[data-switch="kitchen_show_prices"]'); return e ? e.textContent.trim() : 'switch not found'; })()`));
await app.ev(`location.hash='#/kitchen'; 'ok'`);
await sleep(5000);
const board = await app.ev(`document.body.innerText.replace(/\\s+/g,' ')`);
log('BOARD-MONEY', JSON.stringify({ hasCurrency: /ج\\.م|جنيه/.test(board), moneyLike: (board.match(/\\d+\\.\\d{2}/g) || []).slice(0, 5) }));
await app.shot('kitchen-board-no-money');
// flip the switch and read what the shop actually stored
await app.ev(`location.hash='#/settings'; 'ok'`);
await sleep(2500);
await app.ev(`(() => { const e=document.querySelector('[data-switch="kitchen_show_prices"]'); if (e) e.click(); return 'clicked'; })()`);
await sleep(2000);
log('AFTER-TOGGLE', JSON.stringify(D.prepare("SELECT value FROM settings WHERE key='kitchen_show_prices'").get()));
await app.ev(`(() => { const e=document.querySelector('[data-switch="kitchen_show_prices"]'); if (e) { e.scrollIntoView({block:'center'}); e.click(); } return 'reverted'; })()`);
await sleep(1500);
log('AFTER-REVERT', JSON.stringify(D.prepare("SELECT value FROM settings WHERE key='kitchen_show_prices'").get()));

try { chrome.kill('SIGKILL'); } catch {}
try { srv.kill('SIGKILL'); } catch {}
try { execSync('pkill -f "PORT=4203"'); } catch {}
process.exit(0);
