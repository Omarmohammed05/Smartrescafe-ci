// Block 11, re-shot: quick cashier from the counter's point of view.
// Already signed in as الكاشير — no login card in the clip. The three shortcuts (الطاولات،
// الكاشير، الطلبات) are used with a live order, then the order is paid and printed.
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { Rec, startScreen, stopScreen, sleep } from './recorder.mjs';

const FILE = '/downloads/blocks/block-11.mp4';
const out = (s) => { fs.appendFileSync('/tmp/b11b.out', s + '\n'); process.stdout.write(s + '\n'); };
fs.writeFileSync('/tmp/b11b.out', 'start\n');

const { serve } = await import('./serve.mjs');
const dbFile = '/tmp/b11b-data/smartrescafe.db';
fs.rmSync('/tmp/b11b-data', { recursive: true, force: true });
fs.mkdirSync('/tmp/b11b-data', { recursive: true });
const s = await serve({ port: 4311, dbFile });
// the demo's receipt printer sits on a network address nobody answers here: print to a file instead
s.db.prepare("UPDATE printers SET transport='file' WHERE kind='receipt'").run();
const token = s.token;

await startScreen();
const prof = '/tmp/b11b-prof';
fs.rmSync(prof, { recursive: true, force: true });
fs.mkdirSync(prof + '/Default', { recursive: true });
fs.writeFileSync(prof + '/Default/Preferences', JSON.stringify({ translate: { enabled: false }, translate_blocked_languages: ['ar'], profile: { exit_type: 'Normal', exited_cleaned: true }, intl: { accept_languages: 'ar,en-US,en' } }));
const args = ['--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check', '--disable-translate', '--disable-features=Translate,TranslateUI,OptimizationHints,MediaRouter', '--window-position=0,0', '--window-size=1440,810'];
// signed in as كاشير ١ (user 3) before the first frame: the clip starts on the floor, not the login card
const login = await fetch('http://127.0.0.1:4311/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ userId: 3, pin: '3333' }) }).then((r) => r.json());
out('CASHIER ' + JSON.stringify({ name: login.user && login.user.name, role: login.user && login.user.role, ok: !!login.token }));
const chrome = spawn('/usr/bin/google-chrome', [...args, `--user-data-dir=${prof}`, `--app=http://127.0.0.1:4311/?t=${login.token}#/tables`, '--remote-debugging-port=9451'], { stdio: 'ignore', env: { ...process.env, DISPLAY: ':99' } });

const { WebSocket } = await import('ws');
let page = null;
for (let i = 0; i < 100 && !page; i++) {
  try {
    const list = await fetch('http://127.0.0.1:9451/json').then((r) => r.json());
    page = list.find((t) => t.type === 'page' && /127\.0\.0\.1:4311/.test(t.url));
  } catch {}
  if (!page) await sleep(300);
}
if (!page) throw new Error('no page');
const ws = new WebSocket(page.webSocketDebuggerUrl, { perMessageDeflate: false, maxPayload: 64 * 1024 * 1024 });
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pend = new Map();
ws.onmessage = (e) => { let m; try { m = JSON.parse(e.data || e); } catch { return; } if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
const cmd = (method, params = {}) => new Promise((res) => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (x) => (await cmd('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true })).result?.result?.value;

// a real click on a selector: the page gets a pressed/released pair at the element's own centre
const click = async (sel, nth = 0) => {
  const box = await ev(`(() => { const els = document.querySelectorAll(${JSON.stringify(sel)}); const el = els[${nth}]; if (!el) return null; el.scrollIntoView({ block: 'center' }); const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height, text: (el.innerText || '').replace(/\\s+/g, ' ').slice(0, 40) }; })()`);
  if (!box) throw new Error('no element ' + sel + ' #' + nth);
  for (const type of ['mousePressed', 'mouseReleased']) {
    await cmd('Input.dispatchMouseEvent', { type, x: box.x, y: box.y, button: 'left', clickCount: 1 });
  }
  return box;
};

await sleep(2500);
out('OPEN ' + await ev(`document.body.innerText.replace(/\\s+/g,' ').slice(0, 90)`));
out('TABS ' + JSON.stringify(await ev(`[...document.querySelectorAll('.tabs .tab')].map(b=>b.innerText)`)));

const rec = new Rec({ port: 4311, dbFile, profile: prof });
try { fs.rmSync(FILE, { force: true }); } catch {}
await sleep(700);
await rec.startCapture(FILE);
await sleep(1400);

// 1. the floor
out('T1 ' + JSON.stringify(await click('.ttile', 1)));   // طاولة ٢
await sleep(2200);
out('POS ' + await ev(`document.body.innerText.replace(/\\s+/g,' ').slice(0, 80)`));

// 2. three items off the grid
for (const n of [0, 3, 5]) { out('ITEM ' + JSON.stringify(await click('.items .item', n))); await sleep(900); }
await sleep(600);

// 3. the three shortcuts, with the order live
out('TAB-POS ' + JSON.stringify(await click('.tabs .tab', 1)));  // الكاشير
await sleep(1500);
out('TAB-ORDERS ' + JSON.stringify(await click('.tabs .tab', 2)));  // الطلبات
await sleep(1700);
out('TAB-TABLES ' + JSON.stringify(await click('.tabs .tab', 0)));  // الطاولات
await sleep(1700);

// 4. back into the order, pay it, print it
out('REOPEN ' + JSON.stringify(await click('.ttile', 1)));
await sleep(2000);
out('PAY ' + JSON.stringify(await click('[data-act="pay"]')));
await sleep(1600);
out('EXACT ' + JSON.stringify(await click('[data-quick="exact"]')));
await sleep(900);
out('CONFIRM ' + JSON.stringify(await click('#confirm')));
await sleep(2600);
out('AFTER ' + await ev(`[...document.querySelectorAll('#toast-root div')].map(t=>t.innerText).join(' | ')`));
await sleep(1600);

const cap = await rec.stopCapture();
out('CAPTURE ' + JSON.stringify(cap) + ' size=' + (fs.existsSync(FILE) ? fs.statSync(FILE).size : 0));
try { chrome.kill('SIGKILL'); } catch {}
try { stopScreen(); } catch {}
try { s.server.close(); } catch {}
process.exit(0);
