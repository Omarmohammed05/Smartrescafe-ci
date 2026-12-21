// Smoke test of the packaged 0.1.8 build: the app itself is the main device, the waiter page is
// opened in a browser, an order is taken and has to land on the packaged app's kitchen board.
import fs from 'node:fs';
import crypto from 'node:crypto';
import { spawn, execSync } from 'node:child_process';
import { execFileSync } from 'node:child_process';
const dbtool = (args) => execFileSync('/downloads/smartrescafe/dist/linux-unpacked/smartrescafe', ['/downloads/smartrescafe/tools/rec/dbtool.mjs', ...args], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, encoding: 'utf8' }).trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (k, v) => { const line = k + ' ' + String(v).slice(0, 320); fs.appendFileSync('/tmp/pkg18.out', line + '\n'); process.stdout.write(line + '\n'); };
const BIN = '/downloads/smartrescafe/dist/linux-unpacked/smartrescafe';
const DATA = '/tmp/pkg18-data';
const HUB = 'https://smartrescafe-branch.gym-software.workers.dev';

log('PREP', dbtool(['prep', DATA, HUB]));

const { startScreen, stopScreen } = await import('./recorder.mjs');
await startScreen();
fs.writeFileSync('/tmp/pkg18.out', 'begin\n');
const app = spawn(BIN, ['--no-sandbox', '--remote-debugging-port=9341'], { env: { ...process.env, DISPLAY: ':99', SRCF_DATA: DATA }, stdio: ['ignore', 'pipe', 'pipe'] });
let alog = ''; app.stdout.on('data', (d) => { alog += d; }); app.stderr.on('data', (d) => { alog += d; });
const { WebSocket } = await import('ws');
async function conn(port, match) {
  const t0 = Date.now();
  let said = false;
  while (Date.now() - t0 < 55000) {
    if (!said && Date.now() - t0 > 6000) { said = true; fs.appendFileSync('/tmp/pkg18.out', 'APPLOG ' + alog.split('\n').filter(Boolean).slice(-6).join(' | ').slice(0, 600) + '\n'); }
    try {
      const list = await fetch(`http://127.0.0.1:${port}/json`, { signal: AbortSignal.timeout(1500) }).then((r) => r.json());
      fs.appendFileSync('/tmp/pkg18.raw', 'JSON ' + JSON.stringify(list).slice(0, 400) + '\n');
      const pages = list.filter((t) => t.type === 'page');
      if (pages.length && !fs.existsSync('/tmp/pkg18.urls')) fs.writeFileSync('/tmp/pkg18.urls', pages.map((p) => p.url).join('\n'));
      const page = pages.find((t) => !match || match.test(t.url)) || pages[0];
      if (page) {
        const ws = new WebSocket(page.webSocketDebuggerUrl, { perMessageDeflate: false, maxPayload: 64 * 1024 * 1024 });
        await new Promise((res, rej) => { ws.on('open', res); ws.on('error', rej); });
        let id = 0; const pend = new Map();
        ws.on('message', (raw) => { const m = JSON.parse(raw.toString()); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } });
        const cmd = (method, params = {}) => new Promise((res) => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
        const ev = async (expr) => (await cmd('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result?.result?.value;
        const shot = async (name) => { const r = await cmd('Page.captureScreenshot', { format: 'png' }); if (r.result?.data) fs.writeFileSync('/downloads/' + name + '.png', Buffer.from(r.result.data, 'base64')); return Boolean(r.result?.data); };
        return { ev, shot, cmd };
      }
    } catch (e) { fs.appendFileSync('/tmp/pkg18.raw', 'ERR ' + String(e.message).slice(0, 80) + '\n'); }
    fs.writeFileSync('/tmp/pkg18.applog', alog);
    await sleep(400);
  }
  throw new Error('no debug target on ' + port);
}
const A = await conn(9341, null);
await A.cmd('Runtime.enable');
await sleep(1500);
log('APP-UP', await A.ev(`document.body.innerText.replace(/\\s+/g,' ').slice(0,60)`));
await A.ev(`document.querySelector('.user-card[data-id="1"]').click(); document.getElementById('pin').value='1234'; document.getElementById('go').click(); 'ok'`);
await sleep(2500);
await A.ev(`location.hash='#/settings'; 'ok'`);
await sleep(2500);
await A.ev(`document.querySelector('[data-tab="branch"]').click(); 'ok'`);
await sleep(2500);
await A.ev(`document.querySelector('#branch-hub').value='${HUB}'; document.querySelector('[data-act="branch-on"]').click(); 'ok'`);
await sleep(5000);
await A.ev(`document.querySelector('[data-act="branch-code"]').click(); 'ok'`);
await sleep(2500);
const panel = await A.ev(`({link: (document.querySelector('#waiter-url')||{}).value||'', code: (document.body.innerText.match(/\\b\\d{6}\\b/)||[''])[0], on: document.body.innerText.includes('شغال')})`);
log('SETTINGS-PANEL', JSON.stringify(panel));
await A.shot('pkg18-settings-branch');

const chrome = spawn('/usr/bin/google-chrome', ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--window-size=1200,900', '--remote-debugging-port=9342', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
for (let i = 0; i < 40; i++) { try { const v = await fetch('http://127.0.0.1:9342/json/version').then((r) => r.json()); if (v.webSocketDebuggerUrl) break; } catch {} await sleep(300); }
const t = await fetch(`http://127.0.0.1:9342/json/new?${encodeURIComponent(panel.link)}`, { method: 'PUT' }).then((r) => r.json());
const W = await (async () => {
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r) => { ws.onopen = r; });
  let id = 0; const pend = new Map();
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
  const cmd = (method, params = {}) => new Promise((res) => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
  await cmd('Page.enable'); await cmd('Runtime.enable');
  const ev = async (expr) => (await cmd('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result?.result?.value;
  const shot = async (name) => { const r = await cmd('Page.captureScreenshot', { format: 'png' }); if (r.result?.data) fs.writeFileSync('/downloads/' + name + '.png', Buffer.from(r.result.data, 'base64')); };
  return { ev, shot };
})();
await sleep(3000);
await W.ev(`document.getElementById('code').value='${panel.code}'; document.getElementById('go-code').click(); 'ok'`);
await sleep(3000);
log('WAITER-LOGIN-SCREEN', await W.ev(`document.getElementById('s-login').className`));
await W.ev(`document.querySelector('#waiters .tile').click(); document.getElementById('pin').value='1234'; document.getElementById('go-login').click(); 'ok'`);
await sleep(3000);
log('WAITER-SIGNED-IN', await W.ev(`document.getElementById('who').textContent`));
await W.ev(`document.querySelector('#tables .tile').click(); 'ok'`);
await sleep(2500);
await W.ev(`document.querySelector('#items .item').click(); 'ok'`);
await sleep(2000);
await W.ev(`document.getElementById('send').click(); 'ok'`);
await sleep(6500);
log('WAITER-SEND', await W.ev(`document.getElementById('banner').textContent`));
await W.shot('pkg18-waiter-page');

await A.ev(`location.hash='#/kitchen'; 'ok'`);
await sleep(4000);
const num = await A.ev(`(document.body.innerText.match(/#(00\\d\\d)/)||['',''])[1]`);
log('KITCHEN-SEES', JSON.stringify({ number: num, hasBoard: await A.ev(`document.body.innerText.includes('جديد')`) }));
await A.shot('pkg18-kitchen');
log('DB-LAST-ORDER', dbtool(['read', DATA]));
log('APP-LOG', alog.split('\n').filter((l) => /error|Error/.test(l)).slice(0, 3).join(' | '));
try { app.kill('SIGKILL'); } catch {}
try { chrome.kill('SIGKILL'); } catch {}
try { stopScreen(); } catch {}
try { execSync('pkill -f linux-unpacked/smartrescafe'); } catch {}
process.exit(0);
