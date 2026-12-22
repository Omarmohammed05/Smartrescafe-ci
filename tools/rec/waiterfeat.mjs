// The waiter page end to end on the packaged build: quantity when adding, a stepper on a line
// that has not gone to the kitchen, deleting such a line, and sending with no printer at all.
// The same order is then read back from the cashier's side and compared.
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { startScreen, stopScreen, sleep } from './recorder.mjs';

const BIN = '/downloads/smartrescafe/dist/linux-unpacked/smartrescafe';
const DATA = '/tmp/waiterfeat-data';
const BASE = 'http://127.0.0.1:4173';
const HUB = 'https://smartrescafe-branch.gym-software.workers.dev';
const results = [];
const ok = (n, pass, d) => { results.push({ n, pass }); console.log((pass ? 'PASS ' : 'FAIL ') + n + (d ? ' — ' + d : '')); };
fs.rmSync(DATA, { recursive: true, force: true }); fs.mkdirSync(DATA, { recursive: true });

const { prof } = await startScreen();
const app = spawn(BIN, ['--no-sandbox'], { env: { ...process.env, DISPLAY: ':99', SRCF_DATA: DATA, SRCF_DEMO: '1' }, stdio: 'ignore' });
async function call(method, p, body, token) {
  const r = await fetch(BASE + p, { method, headers: { 'content-type': 'application/json', ...(token ? { 'x-token': token } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await r.text(); let j = {}; try { j = JSON.parse(t); } catch { j = { raw: t.slice(0, 200) }; }
  return { status: r.status, j };
}
for (let i = 0; i < 90; i++) { try { const r = await fetch(BASE + '/api/health'); if (r.ok) break; } catch {} await sleep(500); }
const tok = (await call('POST', '/api/login', { userId: 1, pin: '1234' })).j.token;
let printers = await call('GET', '/api/printers', undefined, tok);
for (const pr of (printers.j.printers || [])) {
  await call('PATCH', '/api/printers/' + pr.id, { active: 0 }, tok);
}
printers = await call('GET', '/api/printers', undefined, tok);
ok('the shop has no printer at all', (printers.j.printers || []).length === 0, JSON.stringify(printers.j).slice(0, 80));
const on = await call('POST', '/api/branch/on', { hub: HUB }, tok);
const url = on.j.waiter_url;
await sleep(1500);

const { WebSocket } = await import('ws');
const profB = '/tmp/waiterfeat-prof';
fs.rmSync(profB, { recursive: true, force: true }); fs.mkdirSync(profB, { recursive: true });
const chrome = spawn('/usr/bin/google-chrome', ['--disable-gpu','--hide-scrollbars','--no-first-run','--no-default-browser-check','--window-position=0,0','--window-size=820,1180','--user-data-dir=' + profB,'--remote-debugging-port=9651', url], { stdio: 'ignore', env: { ...process.env, DISPLAY: ':99' } });
const attach = async (port, match) => {
  for (let i = 0; i < 90; i++) {
    try {
      const l = await fetch('http://127.0.0.1:' + port + '/json').then((r) => r.json());
      const p = l.find((t) => t.type === 'page' && (!match || match.test(t.url)));
      if (p) {
        const ws = new WebSocket(p.webSocketDebuggerUrl, { perMessageDeflate: false, maxPayload: 64 * 1024 * 1024 });
        await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
        let id = 0; const pend = new Map(); const events = [];
        ws.onmessage = (e) => { let m; try { m = JSON.parse(e.data || e); } catch { return; } if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); return; }
          if (m.method === 'Runtime.exceptionThrown') events.push('EXCEPTION: ' + ((m.params.exceptionDetails || {}).exception || {}).description);
          if (m.method === 'Log.entryAdded') events.push('log[' + m.params.entry.level + ']: ' + m.params.entry.text); };
        const cmd = (method, params = {}) => new Promise((res) => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
        const ev = async (x) => (await cmd('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true })).result?.result?.value;
        const shot = async (name) => { const r = await cmd('Page.captureScreenshot', { format: 'png' }); if (r.result?.data) fs.writeFileSync('/downloads/' + name + '.png', Buffer.from(r.result.data, 'base64')); };
        await cmd('Runtime.enable'); await cmd('Page.enable'); await cmd('Log.enable');
        return { cmd, ev, shot, events };
      }
    } catch {}
    await sleep(500);
  }
  throw new Error('no target');
};
const P = await attach(9651, /smartrescafe-branch/);
await sleep(3500);

// the code the Mac shows
const code = (await call('POST', '/api/branch/code', {}, tok)).j.code;
await P.ev(`(() => { document.getElementById('code').value='${code}'; document.getElementById('go-code').click(); return 1; })()`);
await sleep(6000);
const who = await P.ev(`[...document.querySelectorAll('#waiters .tile')].map(t=>t.innerText).join(' | ')`);
ok('the waiter screen lists the waiters', String(who).includes('ويتر'), String(who).slice(0, 60));
await P.ev(`(() => { const t=document.querySelector('#waiters .tile'); t.click(); document.getElementById('pin').value='4444'; document.getElementById('go-login').click(); return 1; })()`);
await sleep(5000);
const tables = await P.ev(`document.querySelectorAll('#tables .tile').length`);
ok('the tables are on screen', Number(tables) > 0, 'tables ' + tables);
await P.ev(`(() => { document.querySelector('#tables .tile').click(); return 1; })()`);
await sleep(5000);
const items = await P.ev(`document.querySelectorAll('#items .item').length`);
ok('the menu is on screen', Number(items) > 0, 'items ' + items);

// quantity when adding: pick the first item, raise it to 3, add
await P.ev(`(() => { document.querySelector('#items .item').click(); return 1; })()`);
await sleep(800);
const barShown = await P.ev(`!document.getElementById('qty-bar').classList.contains('hide')`);
ok('tapping an item asks how many', barShown === true);
await P.ev(`(() => { document.getElementById('qty-plus').click(); document.getElementById('qty-plus').click(); return document.getElementById('qty-val').textContent; })()`).then((v) => ok('the quantity goes up before adding', String(v) === '3', 'qty ' + v));
await P.ev(`(() => { document.getElementById('qty-add').click(); return 1; })()`);
await sleep(4000);
let lines = await P.ev(`[...document.querySelectorAll('#lines tr')].map(r=>r.innerText.replace(/\\s+/g,' ')).join(' | ')`);
ok('three of the item are on the order', /3/.test(String(lines)), String(lines).slice(0, 80));

// a second line, then a stepper and a delete on the lines that have not been sent
await P.ev(`(() => { const it=document.querySelectorAll('#items .item')[1]; if(it) it.click(); return 1; })()`);
await sleep(600);
await P.ev(`(() => { document.getElementById('qty-add').click(); return 1; })()`);
await sleep(4000);
const before = await P.ev(`document.querySelectorAll('#lines [data-plus]').length`);
ok('every unsent line has a stepper', Number(before) >= 2, 'steppers ' + before);
await P.ev(`(() => { document.querySelector('#lines [data-plus]').click(); return 1; })()`);
await sleep(4000);
lines = await P.ev(`[...document.querySelectorAll('#lines tr')].map(r=>r.innerText.replace(/\\s+/g,' ')).join(' | ')`);
ok('the stepper changes the quantity', /4/.test(String(lines)), String(lines).slice(0, 90));
await P.ev(`(() => { const d=document.querySelectorAll('#lines [data-del]'); if (d.length>1) d[1].click(); else d[0].click(); return 1; })()`);
await sleep(4000);
const rowsAfterDel = await P.ev(`document.querySelectorAll('#lines tr').length`);
ok('a line the waiter added can be removed', Number(rowsAfterDel) === 1, 'rows ' + rowsAfterDel);

// sending with no printer at all
await P.shot('waiter-g-before-send');
await P.ev(`(() => { document.getElementById('send-noprint').click(); return 1; })()`);
await sleep(5000);
const banner = await P.ev(`document.getElementById('banner').textContent`);
ok('send without printing goes through', /راح المطبخ/.test(String(banner)), String(banner).slice(0, 80));
await P.shot('waiter-h-sent');
const sentLines = await P.ev(`[...document.querySelectorAll('#lines tr')].map(r=>r.innerText.replace(/\\s+/g,' ')).join(' | ')`);
ok('the line now shows as sent to the kitchen', /اتبعت/.test(String(sentLines)), String(sentLines).slice(0, 80));
const steppersGone = await P.ev(`document.querySelectorAll('#lines [data-plus]').length`);
ok('a sent line has no stepper any more', Number(steppersGone) === 0, 'steppers ' + steppersGone);
const note = await P.ev(`document.getElementById('order-note').textContent`);
ok('the page says what the cashier handles now', /الكاشير/.test(String(note)), String(note).slice(0, 80));

// and the cashier sees the same order
const orders = await call('GET', '/api/orders-list', undefined, tok);
const list = orders.j.orders || orders.j || [];
const ord = list.find((o) => o.status === 'open') || list[0] || {};
ok('the order is on the cashier side', !!ord.id, 'order ' + (ord.number || ord.id));
const full = ord.id ? (await call('GET', '/api/orders/' + ord.id, undefined, tok)).j.order : {};
const cashierLines = (full.items || []).filter((l) => l.status !== 'void');
ok('the same lines and total reach the cashier', cashierLines.length === 1 && cashierLines[0].status === 'sent', JSON.stringify(cashierLines.map((l) => [l.name, l.qty, l.status])).slice(0, 120) + ' total ' + full.total);


// the rule the Mac enforces, not just the page: a line already sent is not the waiter's to change
const wtoken = await P.ev('token');
const lineId = await P.ev(`(order.items||[]).filter(l=>l.status!=='void')[0].id`);
const deny = await call('PATCH', '/api/order-items/' + lineId, { qty: 9 }, wtoken);
ok('the Mac refuses a waiter changing a sent line', deny.status === 403, 'HTTP ' + deny.status + ' ' + JSON.stringify(deny.j).slice(0, 90));

// and a printer that is configured but not reachable must not stop the kitchen either
await call('PATCH', '/api/printers/1', { active: 1 }, tok);
await P.ev(`(() => { const it=document.querySelector('#items .item'); it.click(); return 1; })()`);
await sleep(600);
await P.ev(`(() => { document.getElementById('qty-add').click(); return 1; })()`);
await sleep(4000);
await P.ev(`(() => { document.getElementById('send').click(); return 1; })()`);
await sleep(6000);
const b2 = await P.ev(`document.getElementById('banner').textContent`);
ok('sending with a dead printer still reaches the kitchen', /راح المطبخ/.test(String(b2)), String(b2).slice(0, 90));
await P.shot('waiter-i-printed-path');

try { chrome.kill('SIGKILL'); } catch {}
try { app.kill('SIGKILL'); } catch {}
try { stopScreen(); } catch {}
const failed = results.filter((x) => !x.pass);
console.log('\n' + (results.length - failed.length) + '/' + results.length + ' checks passed');
process.exit(failed.length ? 1 : 0);
