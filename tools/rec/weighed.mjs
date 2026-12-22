// A weighed item, end to end on the packaged build: the item form, the till taking 1.4 kg,
// the money for the three cases he named, a mixed bill, and the receipt that prints it.
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { startScreen, stopScreen, sleep } from './recorder.mjs';

const BIN = '/downloads/smartrescafe/dist/linux-unpacked/smartrescafe';
const DATA = '/tmp/weighed-data';
const BASE = 'http://127.0.0.1:4173';
const results = [];
const ok = (n, pass, d) => { results.push({ n, pass }); console.log((pass ? 'PASS ' : 'FAIL ') + n + (d ? ' — ' + d : '')); };
fs.rmSync(DATA, { recursive: true, force: true }); fs.mkdirSync(DATA, { recursive: true });
const { prof } = await startScreen();
const app = spawn(BIN, ['--no-sandbox', '--remote-debugging-port=9561'], { env: { ...process.env, DISPLAY: ':99', SRCF_DATA: DATA, SRCF_DEMO: '1' }, stdio: 'ignore' });
const { WebSocket } = await import('ws');
async function call(method, p, body, token) {
  const r = await fetch(BASE + p, { method, headers: { 'content-type': 'application/json', ...(token ? { 'x-token': token } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await r.text(); let j = {}; try { j = JSON.parse(t); } catch { j = { raw: t.slice(0, 200) }; }
  return { status: r.status, j };
}
for (let i = 0; i < 90; i++) { try { const r = await fetch(BASE + '/api/health'); if (r.ok) break; } catch {} await sleep(500); }
const tok = (await call('POST', '/api/login', { userId: 1, pin: '1234' })).j.token;

const attach = async (port) => {
  for (let i = 0; i < 90; i++) {
    try {
      const l = await fetch('http://127.0.0.1:' + port + '/json').then((r) => r.json());
      const p = l.find((t) => t.type === 'page');
      if (p) {
        const ws = new WebSocket(p.webSocketDebuggerUrl, { perMessageDeflate: false, maxPayload: 64 * 1024 * 1024 });
        await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
        let id = 0; const pend = new Map(); const events = [];
        ws.onmessage = (e) => { let m; try { m = JSON.parse(e.data || e); } catch { return; } if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); return; }
          if (m.method === 'Runtime.exceptionThrown') events.push('EXCEPTION: ' + ((m.params.exceptionDetails || {}).exception || {}).description); };
        const cmd = (method, params = {}) => new Promise((res) => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
        const ev = async (x) => (await cmd('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true })).result?.result?.value;
        const shot = async (name) => { const r = await cmd('Page.captureScreenshot', { format: 'png' }); if (r.result?.data) fs.writeFileSync('/downloads/' + name + '.png', Buffer.from(r.result.data, 'base64')); };
        await cmd('Runtime.enable'); await cmd('Page.enable');
        return { cmd, ev, shot, events };
      }
    } catch {}
    await sleep(500);
  }
  throw new Error('no target');
};
const A = await attach(9561);
await sleep(4500);
await A.ev(`document.querySelector('.user-card[data-id="1"]').click(); document.getElementById('pin').value='1234'; document.getElementById('go').click(); 'ok'`);
await sleep(3500);

// ---- the money he named, straight through the API on the real database
const menu0 = (await call('GET', '/api/menu', undefined, tok)).j;
const cat0 = (menu0.categories || [])[0] || {};
const mk = async (name, price, weighed, unit) => {
  const r = await call('POST', '/api/items', { name, price, weighed, unit, category_id: cat0.id }, tok);
  return (r.j.item || {}).id;
};
const kg = await mk('لحمة مشوية', 15.00, 1, 'كجم');
const kg2 = await mk('جبنة', 22.50, 1, 'كجم');
const kg3 = await mk('مكسرات', 12.99, 1, 'كجم');
const pc = await mk('شاي', 25.00, 0, 'حبة');
ok('a weighed item is saved with its unit', !!kg, 'id ' + kg);
const menu1 = (await call('GET', '/api/menu', undefined, tok)).j;
const flat = (menu1.categories || []).flatMap((c) => c.items || []);
const savedKg = flat.find((i) => i.id === kg) || {};
ok('the menu carries the weighed flag and the unit', Number(savedKg.weighed) === 1 && savedKg.unit === 'كجم', JSON.stringify({ weighed: savedKg.weighed, unit: savedKg.unit, seen: flat.length }));

const ord = (await call('POST', '/api/orders', { type: 'takeaway' }, tok)).j.order;
const addLine = async (itemId, qty) => (await call('POST', '/api/orders/' + ord.id + '/items', { itemId, qty }, tok)).j.order;
let o = await addLine(kg, 1.4);
o = await addLine(kg2, 0.75);
o = await addLine(kg3, 2.35);
o = await addLine(pc, 2);
const byName = (n) => (o.items || []).filter((l) => l.name === n)[0] || {};
ok('1.4 × 15.00 = 21.00', Number(byName('لحمة مشوية').line_total) === 21.00, String(byName('لحمة مشوية').line_total));
ok('0.75 × 22.50 = 16.88', Number(byName('جبنة').line_total) === 16.88, String(byName('جبنة').line_total));
ok('2.35 × 12.99 = 30.53', Number(byName('مكسرات').line_total) === 30.53, String(byName('مكسرات').line_total));
ok('the counted line is 2 × 25.00 = 50.00', Number(byName('شاي').line_total) === 50.00, String(byName('شاي').line_total));
const sum = 21.00 + 16.88 + 30.53 + 50.00;
ok('the mixed bill sums the rounded lines', Math.abs(Number(o.subtotal) - sum) < 0.005, 'subtotal ' + o.subtotal + ' expected ' + sum.toFixed(2));
ok('the weighed line carries its unit to the screen', byName('لحمة مشوية').unit === 'كجم' && Number(byName('لحمة مشوية').weighed) === 1, JSON.stringify({ unit: byName('لحمة مشوية').unit, weighed: byName('لحمة مشوية').weighed }));

// ---- the till: the menu tile says the price per unit, and tapping asks for the weight
await A.ev(`(async () => { S.order = (await api('/orders/${ord.id}')).order; location.hash='#/pos'; return 'ok'; })()`);
await sleep(3000);
const onTill = await A.ev(`document.querySelectorAll('#rows .row').length`);
ok('the till shows the bill it was given', Number(onTill) === 4, 'rows ' + onTill);
const tile = await A.ev(`(() => { const b=[...document.querySelectorAll('#items .item')].find(x=>x.innerText.includes('لحمة مشوية')); return b ? b.innerText.replace(/\\s+/g,' ') : 'not found'; })()`);
ok('the menu tile reads the price per kilo', String(tile).includes('/ كجم'), String(tile).slice(0, 60));
await A.shot('weighed-1-menu');
await A.ev(`(() => { const b=[...document.querySelectorAll('#items .item')].find(x=>x.innerText.includes('لحمة مشوية')); if (b) { b.click(); return 1; } return 0; })()`);
await sleep(1500);
const modal = await A.ev(`(document.querySelector('.overlay .modal')||{}).innerText||''`);
ok('tapping it asks for the weight', /الكمية/.test(String(modal)) && /كجم/.test(String(modal)), String(modal).replace(/\\s+/g, ' ').slice(0, 70));
await A.shot('weighed-2-weight-form');
await A.ev(`(() => { const i=document.querySelector('.overlay [data-f="qty"]'); if (!i) return 0; i.value='1.4'; document.getElementById('fm-save').click(); return 1; })()`);
await sleep(3500);
const row = await A.ev(`(() => { const r=[...document.querySelectorAll('#rows .row')].find(x=>x.innerText.includes('لحمة مشوية')); return r ? r.innerText.replace(/\\s+/g,' ') : 'no row'; })()`);
ok('the till line shows 1.4 كجم and 21.00', String(row).includes('1.4 كجم') && String(row).includes('21.00'), String(row).slice(0, 70));
await A.shot('weighed-3-till-line');

// ---- the receipt: preview it and read what it prints
// the receipt as the shop sees it: the till's own preview, photographed
await A.ev(`(() => { const b=document.querySelector('[data-act="receipt"]'); if (b) { b.click(); return 1; } return 0; })()`);
await sleep(3000);
const prev = await A.ev(`(() => { const f=document.querySelector('.overlay iframe'); if (f && f.contentDocument) return f.contentDocument.body.innerText.replace(/\\s+/g,' '); const m=document.querySelector('.overlay .modal'); return m ? m.innerText.replace(/\\s+/g,' ') : ''; })()`);
ok('the receipt preview opens', String(prev).length > 20, String(prev).slice(0, 90));
ok('the receipt prints 1.4 with its unit', /1\.4/.test(String(prev)) && /كجم/.test(String(prev)), String(prev).slice(0, 140));
await A.shot('weighed-4-receipt');
const receiptTotal = (String(prev).match(/الإجمالي\s*([\d.]+)/g) || []).join(' | ');
ok('the receipt carries its totals', /إجمالي الأصناف/.test(String(prev)) && /ضريبة/.test(String(prev)) && /\d+\.\d\d/.test(String(prev)), receiptTotal || String(prev).slice(-120));

try { app.kill('SIGKILL'); } catch {}
try { stopScreen(); } catch {}
const failed = results.filter((x) => !x.pass);
console.log('EVENTS ' + JSON.stringify(A.events.slice(0, 3)));
console.log('\n' + (results.length - failed.length) + '/' + results.length + ' checks passed');
process.exit(0);
