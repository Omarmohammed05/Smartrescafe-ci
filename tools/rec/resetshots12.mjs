// The reset screen after the change: the note says the program keeps a copy, the dialog says
// where, and after the wipe the file name stays on screen instead of a toast that reloads away.
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { startScreen, stopScreen, sleep } from './recorder.mjs';

const BIN = '/downloads/smartrescafe/dist/linux-unpacked/smartrescafe';
const DATA = '/tmp/resetshots-data';
fs.rmSync(DATA, { recursive: true, force: true }); fs.mkdirSync(DATA, { recursive: true });
const out = (s) => { fs.appendFileSync('/tmp/resetshots.out', s + '\n'); process.stdout.write(s + '\n'); };
fs.writeFileSync('/tmp/resetshots.out', 'start\n');

const { prof } = await startScreen();
const app = spawn(BIN, ['--no-sandbox', '--remote-debugging-port=9531'], { env: { ...process.env, DISPLAY: ':99', SRCF_DATA: DATA, SRCF_DEMO: '1' }, stdio: 'ignore' });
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

const A = await attach(9531, null);
await sleep(4500);
await A.ev(`document.querySelector('.user-card[data-id="1"]').click(); document.getElementById('pin').value='1234'; document.getElementById('go').click(); 'ok'`);
await sleep(3500);
await A.ev(`location.hash='#/settings'; 'ok'`); await sleep(2500);
await A.ev(`(() => { const b=document.querySelector('[data-tab="profile"]'); if(b) b.click(); return 'ok'; })()`); await sleep(2000);
await A.ev(`(() => { const i=document.querySelector('#reset-word'); if(!i) return 'no field'; i.scrollIntoView({block:'center'}); return 'scrolled'; })()`).then((v) => out('SCROLL ' + v));
await sleep(1200);
await A.shot('reset12-1-note');
await A.ev(`(() => { const i=document.querySelector('#reset-word'); i.value='امسح'; document.querySelector('[data-act="reset-all"]').click(); return 'ok'; })()`);
await sleep(1800);
await A.shot('reset12-2-dialog');
out('DIALOG ' + String(await A.ev(`(document.querySelector('#modal-root')||document.body).innerText.replace(/\\s+/g,' ').slice(0,600)`)));
await A.ev(`(() => { const b=document.querySelector('#reset-confirm'); if(!b) return 'no confirm'; b.click(); return 'ok'; })()`);
await sleep(4000);
await A.shot('reset12-3-done');
out('DONE ' + String(await A.ev(`(document.querySelector('#modal-root')||document.body).innerText.replace(/\\s+/g,' ').slice(0,500)`)));
try { app.kill('SIGKILL'); } catch {}
try { stopScreen(); } catch {}
process.exit(0);
