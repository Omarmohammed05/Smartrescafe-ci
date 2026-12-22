// What a phone and a tablet actually get from 0.1.11: the LAN address the app prints, the same
// app in a browser, the waiter page, and what the internet path needs. Verified, not read.
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { startScreen, stopScreen, sleep } from './recorder.mjs';

const BIN = '/downloads/smartrescafe/dist/linux-unpacked/smartrescafe';
const DATA = '/tmp/remote-data';
fs.rmSync(DATA, { recursive: true, force: true }); fs.mkdirSync(DATA, { recursive: true });
const out = (s) => { fs.appendFileSync('/tmp/remote.out', s + '\n'); process.stdout.write(s + '\n'); };
fs.writeFileSync('/tmp/remote.out', 'start\n');

const { prof } = await startScreen();
const app = spawn(BIN, ['--no-sandbox', '--remote-debugging-port=9501'], { env: { ...process.env, DISPLAY: ':99', SRCF_DATA: DATA, SRCF_DEMO: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
let alog = ''; app.stdout.on('data', (d) => { alog += d; }); app.stderr.on('data', (d) => { alog += d; });
const { WebSocket } = await import('ws');
const attach = async (port, match) => {
  for (let i = 0; i < 90; i++) {
    try {
      const l = await fetch('http://127.0.0.1:' + port + '/json').then((r) => r.json());
      const p = l.find((t) => t.type === 'page' && (!match || match.test(t.url)));
      if (p) {
        const ws = new WebSocket(p.webSocketDebuggerUrl, { perMessageDeflate: false, maxPayload: 64 * 1024 * 1024 });
        await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
        let id = 0; const pend = new Map();
        ws.onmessage = (e) => { let m; try { m = JSON.parse(e.data || e); } catch { return; } if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
        const cmd = (method, params = {}) => new Promise((res) => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
        const ev = async (x) => (await cmd('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true })).result?.result?.value;
        const shot = async (name) => { const r = await cmd('Page.captureScreenshot', { format: 'png' }); if (r.result?.data) fs.writeFileSync('/downloads/' + name + '.png', Buffer.from(r.result.data, 'base64')); };
        await cmd('Runtime.enable'); await cmd('Page.enable');
        return { cmd, ev, shot };
      }
    } catch {}
    await sleep(500);
  }
  throw new Error('no target on ' + port);
};

const A = await attach(9501, null);
await sleep(4000);
await A.ev(`document.querySelector('.user-card[data-id="1"]').click(); document.getElementById('pin').value='1234'; document.getElementById('go').click(); 'ok'`);
await sleep(3000);

const lan = await A.ev(`(async () => { const t = sessionStorage.getItem('srcf_token'); const r = await fetch('/api/lan/servers', { headers: { 'x-token': t } }); return r.json(); })()`);
out('LAN ' + JSON.stringify(lan));
const port = lan && lan.self && lan.self.port;

// what the app itself shows on the devices screen
await A.ev(`location.hash='#/devices'; 'ok'`); await sleep(2200);
out('DEVICES-SCREEN ' + await A.ev(`document.body.innerText.replace(/\\s+/g,' ').slice(0, 400)`));
await A.shot('remote-1-devices');

// settings → branch tab: the waiter page link
await A.ev(`location.hash='#/settings'; 'ok'`); await sleep(2000);
await A.ev(`document.querySelector('[data-tab="branch"]').click(); 'ok'`); await sleep(1800);
await A.ev(`document.querySelector('#branch-hub').value='https://smartrescafe-branch.gym-software.workers.dev'; document.querySelector('[data-act="branch-on"]').click(); 'ok'`);
await sleep(6000);
await A.ev(`document.querySelector('[data-tab="branch"]').click(); 'ok'`); await sleep(2500);
await A.ev(`document.querySelector('[data-act="branch-code"]') && document.querySelector('[data-act="branch-code"]').click(); 'ok'`);
await sleep(2500);
const waiterUrl = await A.ev(`(document.querySelector('#waiter-url')||{}).value || ''`);
out('WAITER-URL ' + waiterUrl);
await A.shot('remote-2-branch');

// settings → remote tab: what the internet path needs
await A.ev(`document.querySelector('[data-tab="remote"]').click(); 'ok'`); await sleep(1800);
out('REMOTE-TAB ' + await A.ev(`document.body.innerText.replace(/\\s+/g,' ').slice(0, 500)`));
await A.shot('remote-3-remote');

// the same app in a plain browser on the LAN address
const chromeArgs = ['--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check', '--disable-translate', '--disable-features=Translate,TranslateUI', '--window-position=0,0', '--window-size=900,810'];
const profB = '/tmp/remote-prof-b';
fs.rmSync(profB, { recursive: true, force: true }); fs.mkdirSync(profB, { recursive: true });
const lanUrl = 'http://127.0.0.1:' + port + '/';
const B = spawn('/usr/bin/google-chrome', [...chromeArgs, '--user-data-dir=' + profB, '--app=' + lanUrl, '--remote-debugging-port=9502'], { stdio: 'ignore', env: { ...process.env, DISPLAY: ':99' } });
const P = await attach(9502, /127\.0\.0\.1:\d+/);
await sleep(3500);
out('LAN-PAGE ' + lanUrl + ' → ' + await P.ev(`document.body.innerText.replace(/\\s+/g,' ').slice(0, 140)`));
out('LAN-CARDS ' + await P.ev(`document.querySelectorAll('.user-card').length`));
await P.shot('remote-4-lan-browser');

// and the waiter page in a browser
let W = null;
if (waiterUrl) {
  const profC = '/tmp/remote-prof-c';
  fs.rmSync(profC, { recursive: true, force: true }); fs.mkdirSync(profC, { recursive: true });
  W = spawn('/usr/bin/google-chrome', [...chromeArgs, '--user-data-dir=' + profC, '--app=' + waiterUrl, '--remote-debugging-port=9503'], { stdio: 'ignore', env: { ...process.env, DISPLAY: ':99' } });
  const Q = await attach(9503, /workers\.dev/);
  await sleep(3500);
  out('WAITER-PAGE ' + await Q.ev(`document.body.innerText.replace(/\\s+/g,' ').slice(0, 200)`));
  await Q.shot('remote-5-waiter');
}

try { B.kill('SIGKILL'); } catch {}
try { if (W) W.kill('SIGKILL'); } catch {}
try { app.kill('SIGKILL'); } catch {}
try { stopScreen(); } catch {}
process.exit(0);
