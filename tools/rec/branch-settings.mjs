// The settings screen a shop uses to hand out the waiter page: switch the link on, get the code,
// the link and its QR. Screenshot is the proof.
import { spawn, execSync } from 'node:child_process';
import fs from 'node:fs';
import crypto from 'node:crypto';
const Database = (await import('better-sqlite3')).default;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (k, v) => process.stdout.write(k + ' ' + String(v).slice(0, 300) + '\n');
const APP = 'http://127.0.0.1:4204';
const HUB = 'https://smartrescafe-branch.gym-software.workers.dev';

for (const ext of ['', '-wal', '-shm']) { try { fs.copyFileSync('/tmp/blocks-data/smartrescafe.db' + ext, '/tmp/wui4.db' + ext); } catch {} }
const A = new Database('/tmp/wui4.db');
const salt = crypto.randomBytes(6).toString('hex');
A.prepare('UPDATE users SET pin_hash=? WHERE id=1').run('scrypt$' + salt + '$' + crypto.scryptSync('1234', salt, 32).toString('hex'));
A.close();

const srv = spawn('node', ['app/server/standalone.js'], { cwd: '/downloads/smartrescafe', env: { ...process.env, SRCF_DB: '/tmp/wui4.db', PORT: '4204', SRCF_HOST: '127.0.0.1' }, stdio: ['ignore', 'pipe', 'pipe'] });
let slog = ''; srv.stdout.on('data', (d) => { slog += d; }); srv.stderr.on('data', (d) => { slog += d; });
for (let i = 0; i < 40; i++) { try { const r = await fetch(APP + '/api/health'); if (r.ok) break; } catch {} await sleep(400); }
const D = new Database('/tmp/wui4.db');
const bl = (await import('file:///downloads/smartrescafe/app/core/branchlink.js')).default;
const ownerToken = bl.internalToken(D);

const chrome = spawn('/usr/bin/google-chrome', ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--window-size=1200,900', '--remote-debugging-port=9335', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
for (let i = 0; i < 40; i++) { try { const v = await fetch('http://127.0.0.1:9335/json/version').then((r) => r.json()); if (v.webSocketDebuggerUrl) break; } catch {} await sleep(300); }
const t = await fetch(`http://127.0.0.1:9335/json/new?${encodeURIComponent(APP + '/')}`, { method: 'PUT' }).then((r) => r.json());
const ws = new WebSocket(t.webSocketDebuggerUrl);
await new Promise((r) => { ws.onopen = r; });
let id = 0; const pend = new Map();
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
const cmd = (method, params = {}) => new Promise((res) => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
await cmd('Page.enable'); await cmd('Runtime.enable');
const ev = async (expr) => (await cmd('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result?.result?.value;
const shot = async (name) => { const r = await cmd('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync('/downloads/' + name + '.png', Buffer.from(r.result.data, 'base64')); };

await sleep(2000);
await ev(`sessionStorage.setItem('srcf_token', ${JSON.stringify(ownerToken)}); 'ok'`);
await ev(`document.querySelector('.user-card[data-id="1"]').click(); document.getElementById('pin').value='1234'; document.getElementById('go').click(); 'ok'`);
await sleep(3500);
await ev(`location.hash='#/settings'; 'ok'`);
await sleep(2500);
await ev(`document.querySelector('[data-tab="branch"]').click(); 'ok'`);
await sleep(2000);
log('BEFORE', await ev(`document.body.innerText.replace(/\\s+/g,' ').match(/الجهاز الرئيسي[^ ]*/)?.[0] || 'no role'`));
await ev(`document.querySelector('[data-act="branch-on"]').click(); 'ok'`);
await sleep(5000);
log('AFTER-ON', JSON.stringify(await ev(`({link: (document.querySelector('#waiter-url')||{}).value || '', hasCodeBtn: !!document.querySelector('[data-act="branch-code"]')})`)));
await ev(`document.querySelector('[data-act="branch-code"]').click(); 'ok'`);
await sleep(3000);
const st = await ev(`({code: (document.body.innerText.match(/\\b\\d{6}\\b/)||[''])[0], link: (document.querySelector('#waiter-url')||{}).value || '', qr: !!document.querySelector('img[alt*="الويتر"]')})`);
log('PANEL', JSON.stringify(st));
await shot('settings-branch-link');
const live = D.prepare("SELECT key, value FROM settings WHERE key IN ('branch_id','branch_hub','branch_link','branch_role','branch_code')").all();
log('DB', JSON.stringify(live));
try { chrome.kill('SIGKILL'); } catch {}
try { srv.kill('SIGKILL'); } catch {}
try { execSync('pkill -f "PORT=4204"'); } catch {}
process.exit(0);
