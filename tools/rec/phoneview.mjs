// What a phone and a tablet actually get from a browser: the full app on the shop network.
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { startScreen, stopScreen, sleep } from './recorder.mjs';

const BIN = '/downloads/smartrescafe/dist/linux-unpacked/smartrescafe';
const DATA = '/tmp/phone-data';
fs.rmSync(DATA, { recursive: true, force: true }); fs.mkdirSync(DATA, { recursive: true });
const out = (s) => { fs.appendFileSync('/tmp/phone.out', s + '\n'); process.stdout.write(s + '\n'); };
fs.writeFileSync('/tmp/phone.out', 'start\n');

const { prof } = await startScreen();
const app = spawn(BIN, ['--no-sandbox', '--remote-debugging-port=9521'], { env: { ...process.env, DISPLAY: ':99', SRCF_DATA: DATA, SRCF_DEMO: '1' }, stdio: 'ignore' });

const { WebSocket } = await import('ws');
const attach = async (port, match) => {
  for (let i = 0; i < 80; i++) {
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

const A = await attach(9521, null);
await sleep(4000);
out('SELF ' + await A.ev(`fetch('/api/lan/servers').then(r=>r.json()).then(j=>JSON.stringify(j.self))`));

const profB = '/tmp/phone-prof-430';
fs.rmSync(profB, { recursive: true, force: true }); fs.mkdirSync(profB, { recursive: true });
const chrome = spawn('/usr/bin/google-chrome', ['--disable-gpu','--hide-scrollbars','--no-first-run','--no-default-browser-check','--window-position=0,0','--window-size=430,860','--user-data-dir=' + profB,'--remote-debugging-port=9611', 'http://127.0.0.1:4173/'], { stdio: 'ignore', env: { ...process.env, DISPLAY: ':99' } });
const P = await attach(9611, /127\.0\.0\.1:4173/);
await sleep(4500);
out('LOGIN W ' + await P.ev(`innerWidth + 'x' + innerHeight`));
out('LOGIN TEXT ' + String(await P.ev(`document.body.innerText.replace(/\\s+/g,' ').slice(0,240)`)));
await P.shot('phone-1-login');
await P.ev(`document.querySelector('.user-card[data-id="1"]').click(); document.getElementById('pin').value='1234'; document.getElementById('go').click(); 'ok'`);
await sleep(4000);
await P.shot('phone-2-inside');
out('INSIDE ' + String(await P.ev(`document.body.innerText.replace(/\\s+/g,' ').slice(0,240)`)));
try { chrome.kill('SIGKILL'); } catch {}
try { app.kill('SIGKILL'); } catch {}
try { stopScreen(); } catch {}
process.exit(0);
