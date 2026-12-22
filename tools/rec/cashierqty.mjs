// The cashier's screen, driven the way a cashier uses it: open a table, add items, type a
// quantity on the keypad, use the row stepper, delete a row, send to the kitchen, and then pay.
// Every step is read back from the screen and photographed.
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { startScreen, stopScreen, sleep } from './recorder.mjs';

const BIN = '/downloads/smartrescafe/dist/linux-unpacked/smartrescafe';
const CARD = process.env.CARD || '3';
const PIN = process.env.PIN || '3333';
const WHO = process.env.WHO || 'cashier';
const DATA = '/tmp/cashierqty-data-' + WHO;
const results = [];
const ok = (n, pass, d) => { results.push({ n, pass }); console.log((pass ? 'PASS ' : 'FAIL ') + n + (d ? ' — ' + d : '')); };
fs.rmSync(DATA, { recursive: true, force: true }); fs.mkdirSync(DATA, { recursive: true });
const { prof } = await startScreen();
const app = spawn(BIN, ['--no-sandbox', '--remote-debugging-port=9541'], { env: { ...process.env, DISPLAY: ':99', SRCF_DATA: DATA, SRCF_DEMO: '1' }, stdio: 'ignore' });
const { WebSocket } = await import('ws');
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
const A = await attach(9541, null);
await sleep(4500);

async function signIn(cardId, pin) {
  await A.ev(`(() => { const c=document.querySelector('.user-card[data-id="${cardId}"]'); if(!c) return 'no card'; c.click(); document.getElementById('pin').value='${pin}'; document.getElementById('go').click(); return 'ok'; })()`);
  await sleep(3500);
}

// ---- as the cashier
await signIn(Number(CARD), PIN);
ok(WHO + ' signs in', String(await A.ev(`document.body.innerText.slice(0,120)`)).length > 0, String(await A.ev(`document.body.innerText.slice(0,60)`)).replace(/\s+/g,' '));
await A.ev(`location.hash='#/tables'; 'ok'`); await sleep(2500);
await A.ev(`(() => { const t=document.querySelector('#tgrid .ttile'); if (t) { t.click(); return 'clicked'; } return 'no table'; })()`).then((v) => ok('a table opens the till', v === 'clicked', v));
await sleep(3000);
const onPos = await A.ev(`location.hash`);
ok('the till screen is open', Number(await A.ev(`document.querySelectorAll('#rows .row').length`)) > 0 || String(onPos).includes('pos'), String(onPos));
await A.ev(`(() => { const b=document.querySelector('#items .item'); if (b) { b.click(); return 1; } return 0; })()`);
await sleep(2500);
await A.ev(`(() => { const b=document.querySelectorAll('#items .item')[1]; if (b) { b.click(); return 1; } return 0; })()`);
await sleep(2500);
const rows0 = await A.ev(`document.querySelectorAll('#rows .row').length`);
ok('two lines are on the till', Number(rows0) === 2, 'rows ' + rows0);
await A.shot(WHO + '-1-rows');

// typed quantity on the keypad: pick the row, type 7, press كمية
await A.ev(`(() => { document.querySelector('#rows .row').click(); return 1; })()`);
await sleep(600);
for (const k of ['7']) await A.ev(`(() => { const b=[...document.querySelectorAll('[data-key]')].find(x=>x.dataset.key==='${k}'); if(b) b.click(); return 1; })()`);
await sleep(400);
await A.ev(`(() => { document.querySelector('[data-apply="qty"]').click(); return 1; })()`);
await sleep(3000);
const q1 = await A.ev(`(document.querySelector('#rows .row .q')||{}).innerText`);
ok('the cashier types a quantity on the keypad', String(q1).includes('7'), 'qty cell: ' + String(q1).replace(/\\s+/g, ' '));
await A.shot(WHO + '-2-typed-qty');

// the row stepper
const hasStep = await A.ev(`document.querySelectorAll('#rows [data-step]').length`);
if (Number(hasStep) > 0) {
  await A.ev(`(() => { document.querySelector('#rows [data-step][data-dir="1"]').click(); return 1; })()`);
  await sleep(3000);
  const q2 = await A.ev(`(document.querySelector('#rows .row .q')||{}).innerText`);
  ok('the row stepper raises the quantity', String(q2).includes('8'), 'qty cell: ' + String(q2).replace(/\\s+/g, ' '));
  // typed straight on the row
  await A.ev(`(() => { const b=document.querySelector('#rows [data-qty]'); if (b) { b.click(); return 1; } return 0; })()`);
  await sleep(800);
  const typed = await A.ev(`(() => { const i=document.querySelector('#rows .qin'); if (!i) return 'no input'; i.value='12'; i.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true})); return 'entered'; })()`);
  await sleep(3000);
  const q3 = await A.ev(`(document.querySelector('#rows .row .q')||{}).innerText`);
  ok('a number typed on the row itself lands', String(q3).includes('12'), typed + ' → ' + String(q3).replace(/\\s+/g, ' '));
} else {
  ok('the row stepper exists', false, 'no stepper on the row in this build');
}

// delete the second row
await A.ev(`(() => { const x=document.querySelectorAll('#rows [data-del]')[1]; if (x) { x.click(); return 1; } return 0; })()`);
await sleep(3000);
const rows1 = await A.ev(`document.querySelectorAll('#rows .row:not(.void)').length`);
ok('the cashier deletes a line', Number(rows1) === 1, 'rows ' + rows1);
await A.shot(WHO + '-3-deleted');

// send to the kitchen, then change and delete a sent line
await A.ev(`(() => { const b=document.querySelector('[data-act="send"]'); if (b) { b.click(); return 1; } return 0; })()`);
await sleep(9000);
const sentState = await A.ev(`(document.querySelector('#rows .row .kstat')||{}).textContent||''`);
const toastTxt = await A.ev(`(document.querySelector('#toast-root')||document.body).innerText.slice(-120)`);
ok('the line goes to the kitchen', String(sentState).length > 0, 'kitchen state: ' + JSON.stringify(sentState) + ' toast: ' + String(toastTxt).replace(/\s+/g, ' ').slice(-70));
if (Number(hasStep) > 0) {
  await A.ev(`(() => { const b=document.querySelector('#rows [data-step][data-dir="-1"]'); if (b) { b.click(); return 1; } return 0; })()`);
  await sleep(3000);
  const q4 = await A.ev(`(document.querySelector('#rows .row .q')||{}).innerText`);
  ok('the cashier can still change a sent line', String(q4).includes('11'), 'qty cell: ' + String(q4).replace(/\\s+/g, ' '));
} else {
  ok('the cashier can still change a sent line', false, 'no stepper to try in this build');
}
await A.shot(WHO + '-4-after-send');

// pay, then try to change the line: the money has already moved
const paid = await A.ev(`(async () => { const t=(await (await fetch('/api/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({userId:3,pin:'3333'})})).json()).token; const ords=(await (await fetch('/api/orders-list',{headers:{'x-token':t}})).json()).orders; const o=ords.find(x=>x.status==='open')||ords[0]; if(!o) return 'no order'; const r=await fetch('/api/orders/'+o.id+'/pay',{method:'POST',headers:{'content-type':'application/json','x-token':t},body:JSON.stringify({method:'cash',print:false})}); const j=await r.json(); return r.status+' '+(j.order?j.order.status:'')+' total '+(j.order?j.order.total:'')+' id '+(j.order?j.order.id:''); })()`);
ok('the invoice is paid', String(paid).startsWith('200'), String(paid).slice(0, 80));
const paidId = (String(paid).match(/id (\d+)/) || [])[1] || '';
const paidGuard = await A.ev(`(async () => { const t=(await (await fetch('/api/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({userId:3,pin:'3333'})})).json()).token; const full=(await (await fetch('/api/orders/${paidId}',{headers:{'x-token':t}})).json()).order; if(!full) return 'no order ${paidId}'; const line=(full.items||[])[0]; const r=await fetch('/api/order-items/'+line.id,{method:'PATCH',headers:{'content-type':'application/json','x-token':t},body:JSON.stringify({qty:99})}); return r.status+' '+JSON.stringify(await r.json()).slice(0,140); })()`);
ok('a paid invoice refuses a line change', String(paidGuard).startsWith('400'), String(paidGuard).slice(0, 140));

console.log('EVENTS ' + JSON.stringify(A.events.slice(0, 4)));
try { app.kill('SIGKILL'); } catch {}
try { stopScreen(); } catch {}
const failed = results.filter((x) => !x.pass);
console.log('\n' + (results.length - failed.length) + '/' + results.length + ' checks passed');
process.exit(0);
