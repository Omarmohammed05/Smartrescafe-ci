// The waiter page, the real way: the packaged app turns its branch link on, asks the hub for a
// code, and a browser types that code into the page. Console and exceptions are captured, so a
// silent failure shows itself.
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { startScreen, stopScreen, sleep } from './recorder.mjs';

const BIN = '/downloads/smartrescafe/dist/linux-unpacked/smartrescafe';
const DATA = '/tmp/waiterstall-data';
const BASE = 'http://127.0.0.1:4173';
fs.rmSync(DATA, { recursive: true, force: true }); fs.mkdirSync(DATA, { recursive: true });
const out = (s) => { fs.appendFileSync('/tmp/waiterstall.out', s + '\n'); process.stdout.write(s + '\n'); };
fs.writeFileSync('/tmp/waiterstall.out', 'start\n');

const { prof } = await startScreen();
const HUB = 'https://smartrescafe-branch.gym-software.workers.dev';
const BID = 'stall' + Math.random().toString(16).slice(2, 10);
const { WebSocket } = await import('ws');
// a main device that is connected and never answers: the stale socket the shop really gets
const main = new WebSocket(HUB.replace('https', 'wss') + '/b/' + BID + '/ws?role=main');
await new Promise((res) => main.on('open', res));
out('FAKE-MAIN connected');
const codeR = await fetch(HUB + '/b/' + BID + '/code', { method: 'POST' }).then((r) => r.json());
out('CODE ' + JSON.stringify(codeR));
const url = HUB + '/w/' + BID;
const profB = '/tmp/waiterstall-prof';
fs.rmSync(profB, { recursive: true, force: true }); fs.mkdirSync(profB, { recursive: true });
const chrome = spawn('/usr/bin/google-chrome', ['--disable-gpu','--hide-scrollbars','--no-first-run','--no-default-browser-check','--window-position=0,0','--window-size=430,860','--user-data-dir=' + profB,'--remote-debugging-port=9641', url], { stdio: 'ignore', env: { ...process.env, DISPLAY: ':99' } });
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
const P = await attach(9641, /smartrescafe-branch/);
await sleep(3500);
await P.ev(`(() => { document.getElementById('code').value='${codeR.code}'; document.getElementById('go-code').click(); return 1; })()`);
await sleep(12000);
out('STALL text=' + String(await P.ev(`document.body.innerText.replace(/\\s+/g,' ').slice(0,200)`)));
out('STALL banner=' + String(await P.ev(`document.getElementById('banner').textContent`)));
out('STALL err=' + String(await P.ev(`document.getElementById('e-code').textContent`)));
out('STALL sections=' + String(await P.ev(`[...document.querySelectorAll('section')].filter(s=>!s.classList.contains('hide')).map(s=>s.id).join(',')`)));
out('STALL button=' + String(await P.ev(`document.getElementById('go-code').disabled`)));
out('EVENTS ' + JSON.stringify(P.events.slice(0, 6)));
await P.shot('waiter-f-stall');
try { main.close(); } catch {}
try { chrome.kill('SIGKILL'); } catch {}
try { stopScreen(); } catch {}
process.exit(0);
