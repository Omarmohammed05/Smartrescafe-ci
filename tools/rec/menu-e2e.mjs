// The menu worker, locally: push a snapshot, open the page at phone size, order, drain, ack, status.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { startScreen, stopScreen, sleep, x } from './recorder.mjs';
const require = createRequire(path.resolve(import.meta.dirname, '..', '..', 'package.json'));
const Database = require('better-sqlite3');

try { fs.rmSync('/tmp/menu-e2e.db', { force: true }); } catch {}
const db = new Database('/tmp/menu-e2e.db');
db.exec(fs.readFileSync('menu-worker/schema.sql', 'utf8'));
const stmt = (sql) => { const s = { a: [], bind(...a) { s.a = a; return s; },
  async first() { return db.prepare(sql).get(...s.a) ?? null; },
  async all() { return { results: db.prepare(sql).all(...s.a) }; },
  async run() { return { meta: db.prepare(sql).run(...s.a) }; } }; return s; };
const env = { DB: { prepare: stmt } };
const { default: worker } = await import(path.resolve('menu-worker', 'worker.mjs'));
const server = http.createServer(async (req, res) => {
  const chunks = []; for await (const c of req) chunks.push(c);
  const body = chunks.length ? Buffer.concat(chunks) : null;
  const out = await worker.fetch(new Request('http://127.0.0.1:8791' + req.url, { method: req.method, headers: req.headers, body: body?.length ? body : undefined }), env);
  res.writeHead(out.status, Object.fromEntries(out.headers));
  res.end(Buffer.from(await out.arrayBuffer()));
});
await new Promise((r) => server.listen(8791, r));

const src = new Database('/tmp/blocks-data/smartrescafe.db', { readonly: true });
const shop = src.prepare("select value from settings where key='restaurant_name'").get().value;
const token = src.prepare("select value from settings where key='online_token'").get().value;
const cats = src.prepare('select id,name from categories where active=1').all();
const items = src.prepare('select id,name,price,category_id from items where active=1').all()
  .map((i) => ({ id: i.id, name: i.name, price: Number(i.price || 0), category_id: i.category_id }));
const KEY = 'b'.repeat(32);
const post = (p, body, hdr = {}) => fetch('http://127.0.0.1:8791' + p, { method: 'POST', headers: { 'content-type': 'application/json', ...hdr }, body: JSON.stringify(body) }).then(async (r) => ({ s: r.status, j: await r.json() }));
console.log('PUSH', JSON.stringify(await post('/api/push/' + token, { shop, currency: 'ج.م', categories: cats, items }, { 'x-push-key': KEY })));
console.log('BAD KEY', JSON.stringify(await post('/api/push/' + token, { shop, items }, { 'x-push-key': 'c'.repeat(32) })));

const { prof } = await startScreen();
const chrome = spawn('/usr/bin/google-chrome', ['--disable-gpu','--hide-scrollbars','--no-first-run','--no-default-browser-check',
  `--user-data-dir=${prof}`, `--app=http://127.0.0.1:8791/m/${token}`, '--window-position=0,0', '--window-size=390,844', '--remote-debugging-port=9222'],
  { stdio: 'ignore', env: { ...process.env, DISPLAY: ':99' } });
await sleep(6000);
const w = x('xdotool search --onlyvisible --name "." | tail -1').trim();
if (w) { x(`xdotool windowsize ${w} 390 844`); x(`xdotool windowmove ${w} 0 0`); x(`xdotool windowraise ${w}`); }
await sleep(2500);
x('scrot -o -a 0,0,390,844 /downloads/menu-390.png');
{
  const { WebSocket } = await import('ws');
  let page = null;
  for (let i = 0; i < 40 && !page; i++) { try { const l = await fetch('http://127.0.0.1:9222/json').then(r => r.json()); page = l.find(t => t.type === 'page' && /8791/.test(t.url)); } catch {} if (!page) await sleep(300); }
  if (page) {
    const ws = new WebSocket(page.webSocketDebuggerUrl, { perMessageDeflate: false });
    await new Promise((r) => ws.on('open', r));
    let id = 0; const pend = new Map();
    ws.on('message', (raw) => { const m = JSON.parse(raw.toString()); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } });
    const send = (method, params = {}) => new Promise((res) => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
    const js = async (e) => (await send('Runtime.evaluate', { expression: e, returnByValue: true })).result?.result?.value;
    console.log('WIDE', await js(`JSON.stringify([...document.querySelectorAll('*')].filter(e=>e.getBoundingClientRect().right>392||e.getBoundingClientRect().left<-2).slice(0,6).map(e=>e.tagName+'.'+String(e.className).slice(0,18)+' r='+Math.round(e.getBoundingClientRect().right)+' l='+Math.round(e.getBoundingClientRect().left)))`));
    console.log('METRICS', await js(`JSON.stringify({iw: innerWidth, sw: document.documentElement.scrollWidth, bar: (()=>{const b=document.querySelector('.cartbar'); const r=b.getBoundingClientRect(); return {l:Math.round(r.left), w:Math.round(r.width)};})(), btn: (()=>{const b=document.querySelector('.cartbar button'); const r=b.getBoundingClientRect(); return {l:Math.round(r.left), r:Math.round(r.right), w:Math.round(r.width), t:b.innerText.trim()};})()})`));
    ws.close();
  } else console.log('no debug page for metrics');
}
x('scrot -o /downloads/menu-full.png');
try { chrome.kill('SIGKILL'); } catch {}
await stopScreen();

// an order from the customer, then the shop's drain
const order = { items: [{ id: items[0].id, qty: 2 }, { id: items[1].id, qty: 1 }], client_ref: 'ctest1', note: 'من غير سكر', phone: '01000000000' };
console.log('ORDER', JSON.stringify(await post('/api/menu/' + token + '/order', order)));
console.log('ORDER AGAIN', JSON.stringify(await post('/api/menu/' + token + '/order', order)));
console.log('STATUS', JSON.stringify(await fetch('http://127.0.0.1:8791/api/menu/' + token + '/status?client_ref=ctest1').then(async (r) => ({ s: r.status, j: await r.json() }))));
const drain = await post('/api/drain', { token }, { 'x-push-key': KEY });
console.log('DRAIN', JSON.stringify(drain).slice(0, 220));
const id = drain.j.orders[0].id;
console.log('ACK', JSON.stringify(await post('/api/ack', { id, order_number: '0042' }, { 'x-push-key': KEY })));
console.log('STATUS AFTER', JSON.stringify(await fetch('http://127.0.0.1:8791/api/menu/' + token + '/status?client_ref=ctest1').then(async (r) => ({ s: r.status, j: await r.json() }))));
server.close();
process.exit(0);
