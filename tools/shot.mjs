import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { createServer } = require('../app/server/api.js');
const { demoData } = require('./demo-data.mjs');

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT = process.env.SHOT_OUT || path.join(ROOT, 'shots');
fs.mkdirSync(OUT, { recursive: true });

const dbFile = process.env.SRCF_DB || path.join(ROOT, 'data', 'demo.db');
if (fs.existsSync(dbFile)) fs.rmSync(dbFile, { force: true });
const r = demoData(dbFile);
const db = r.db;

const server = createServer({ db, outDir: path.join(ROOT, 'data', 'print-outs') });
await new Promise((res) => server.listen(4174, '127.0.0.1', res));

const login = await fetch('http://127.0.0.1:4174/api/login', {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ userId: 1, pin: '1234' }),
}).then((x) => x.json());
const token = login.token;
const openOrderId = r.openOrder || db.prepare("SELECT id FROM orders WHERE status='open' ORDER BY id LIMIT 1").get().id;

// Real print attempts before the screens are taken, so the printer screen shows the
// app's own results: one on the file printer, one on a network printer that is not there.
const printers = await fetch('http://127.0.0.1:4174/api/printers', { headers: { 'x-token': token } }).then((x) => x.json());
const filePrinter = printers.printers.find((x) => x.transport === 'file');
const netPrinter = printers.printers.find((x) => x.transport === 'network');
const printResults = [];
for (const pr of [filePrinter, netPrinter]) {
  if (!pr) continue;
  const res = await fetch(`http://127.0.0.1:4174/api/printers/${pr.id}/test`, { method: 'POST', headers: { 'x-token': token } });
  printResults.push(`${pr.name}: ${res.status}`);
}
console.log('print attempts ->', printResults.join(' | '));

const CHROME = '/usr/bin/google-chrome';
const shots = [
  { name: '01-login', url: '/', wait: 1400 },
  { name: '02-tables', url: '/?t=' + token + '#/tables', wait: 1800 },
  { name: '03-pos', url: `/?t=${token}#/order/${openOrderId}`, wait: 2000 },
  { name: '04-orders', url: '/?t=' + token + '#/orders', wait: 1600 },
  { name: '05-menu', url: '/?t=' + token + '#/menu', wait: 1600 },
  { name: '06-printers', url: '/?t=' + token + '#/printers', wait: 1800 },
  { name: '07-license', url: '/?t=' + token + '#/license', wait: 1600 },
];

function shoot({ name, url, wait }, size = '1366,768') {
  return new Promise((resolve, reject) => {
    const file = path.join(OUT, name + '.png');
    const args = ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
      '--force-device-scale-factor=2', '--window-size=' + size,
      '--virtual-time-budget=' + wait, '--screenshot=' + file, 'http://127.0.0.1:4174' + url];
    const p = spawn(CHROME, args, { stdio: 'ignore' });
    p.on('exit', (code) => (fs.existsSync(file) ? resolve(file) : reject(new Error('no shot ' + name + ' code ' + code))));
  });
}

const made = [];
for (const s of shots) {
  const f = await shoot(s);
  made.push(`${path.basename(f)} ${Math.round(fs.statSync(f).size / 1024)}KB`);
}
const receiptFile = path.join(OUT, '08-receipt.png');
await new Promise((resolve, reject) => {
  const p = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
    '--force-device-scale-factor=1', '--window-size=596,700', '--virtual-time-budget=2500',
    '--screenshot=' + receiptFile, `http://127.0.0.1:4174/api/receipt/${openOrderId}.html?width=80&t=${token}`], { stdio: 'ignore' });
  p.on('exit', () => (fs.existsSync(receiptFile) ? resolve() : reject(new Error('no receipt shot'))));
});
made.push('08-receipt.png');
console.log(made.join('\n'));
server.close();
process.exit(0);
