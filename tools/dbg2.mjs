import { spawn } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import WebSocket from 'ws';
const require = createRequire(import.meta.url);
const { createServer } = require('../app/server/api.js');
const { demoData } = require('./demo-data.mjs');

const ROOT = path.resolve(import.meta.dirname, '..');
const PORT = 4177, CDP = 9344;
const dbFile = path.join(ROOT, 'data', 'dbg.db');
for (const f of [dbFile, dbFile + '-wal', dbFile + '-shm']) fs.rmSync(f, { force: true });
const r = demoData(dbFile);
const server = createServer({ db: r.db, outDir: path.join(ROOT, 'data', 'print-outs') });
await new Promise((res) => server.listen(PORT, '127.0.0.1', res));
const waiter = await fetch(`http://127.0.0.1:${PORT}/api/login`, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ userId: 4, pin: '4444' }),
}).then((x) => x.json());
console.log('waiter login', JSON.stringify(waiter).slice(0, 80));
const chrome = spawn('/usr/bin/google-chrome', ['--headless=new', '--no-sandbox', '--disable-gpu', `--remote-debugging-port=${CDP}`, 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r2) => setTimeout(r2, ms));
let ws, id = 0; const pending = new Map();
for (let i = 0; i < 40; i++) {
  try {
    const list = await fetch(`http://127.0.0.1:${CDP}/json`).then((x) => x.json());
    const page = list.find((t) => t.type === 'page');
    if (page) { ws = new WebSocket(page.webSocketDebuggerUrl, { maxPayload: 1e8 }); await new Promise((res, rej) => { ws.on('open', res); ws.on('error', rej); }); break; }
  } catch {}
  await sleep(250);
}
ws.on('message', (raw) => {
  const m = JSON.parse(raw.toString());
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === 'Runtime.exceptionThrown') console.log('EXC:', (m.params.exceptionDetails.exception || {}).description);
  if (m.method === 'Runtime.consoleAPICalled') console.log('LOG:', m.params.type, JSON.stringify(m.params.args.map((a) => a.value || a.description)).slice(0, 300));
});
const send = (method, params = {}) => new Promise((resolve) => { const i2 = ++id; pending.set(i2, resolve); ws.send(JSON.stringify({ id: i2, method, params })); });
const ev = async (expression) => {
  const res = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (res.result && res.result.exceptionDetails) return 'EXCEPTION: ' + (res.result.exceptionDetails.exception || {}).description;
  return res.result && res.result.result ? res.result.result.value : undefined;
};
await send('Page.enable'); await send('Runtime.enable');
await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/?t=${waiter.token}#/reports` });
await sleep(3200);
console.log('body text:', JSON.stringify(await ev('document.body.innerText.slice(0,300)')));
console.log('app html len:', await ev("document.querySelector('#app').innerHTML.length"));
console.log('boot perms:', await ev('JSON.stringify((window.S||{}).boot ? S.boot.perms : "no S")'));
console.log('route:', await ev('location.hash'));
ws.close(); chrome.kill('SIGKILL'); server.close(); process.exit(0);
