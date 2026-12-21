import { Rec, startScreen, stopScreen, sleep } from './recorder.mjs';
const routes = ['home','pos','tables','kitchen','menu','purchases','customers','delivery','reservations','reports','audit','staff','devices','license','receipt-designer','settings','roles','invoices','orders','callcenter','profit','printers','buy'];
const { prof } = await startScreen();
const rec = new Rec({ port: 4390, dbFile: '/tmp/probe.db', profile: prof });
await rec.boot('#/home');
const out = {};
for (const r of routes) {
  await rec.goto('#/' + r, 1200);
  out[r] = await rec.js(`(() => {
    const vis = e => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0; };
    const btn = [...document.querySelectorAll('button, a.btn, .btn')].filter(vis).slice(0, 26).map(e => (e.innerText || '').trim().replace(/\\s+/g,' ').slice(0, 34)).filter(Boolean);
    const inp = [...document.querySelectorAll('input, textarea, select')].filter(vis).slice(0, 14).map(e => (e.getAttribute('placeholder') || e.getAttribute('name') || e.type || e.tagName) + ':' + (e.value || '').slice(0,12));
    const h = [...document.querySelectorAll('h1,h2,.card h3,.sec-title')].filter(vis).slice(0, 8).map(e => (e.innerText||'').trim().slice(0,30));
    return { btn, inp, h, body: document.querySelector('#app').innerText.slice(0, 260).replace(/\\s+/g,' ') };
  })()`);
}
console.log(JSON.stringify(out, null, 1));
await rec.shutdown(); await stopScreen(); process.exit(0);
