// The owner on his phone, over the internet: the dashboard page on the relay, paired with a code
// from the app. Also what the «الوصول من بره» tab says it needs.
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { startScreen, stopScreen, sleep } from './recorder.mjs';

const BIN = '/downloads/smartrescafe/dist/linux-unpacked/smartrescafe';
const DATA = '/tmp/dash-data';
fs.rmSync(DATA, { recursive: true, force: true }); fs.mkdirSync(DATA, { recursive: true });
const out = (s) => { fs.appendFileSync('/tmp/dash.out', s + '\n'); process.stdout.write(s + '\n'); };
fs.writeFileSync('/tmp/dash.out', 'start\n');
const RELAY = 'https://smartrescafe-licences.gym-software.workers.dev';

const { prof } = await startScreen();
const app = spawn(BIN, ['--no-sandbox', '--remote-debugging-port=9511'], { env: { ...process.env, DISPLAY: ':99', SRCF_DATA: DATA, SRCF_DEMO: '1' }, stdio: 'ignore' });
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

const A = await attach(9511, null);
await sleep(4000);
await A.ev(`document.querySelector('.user-card[data-id="1"]').click(); document.getElementById('pin').value='1234'; document.getElementById('go').click(); 'ok'`);
await sleep(3000);

// --- Q2: what the tunnel does on a packaged build with nothing installed
await A.ev(`location.hash='#/settings'; 'ok'`); await sleep(2000);
await A.ev(`document.querySelector('[data-tab="remote"]').click(); 'ok'`); await sleep(2000);
const before = await A.ev(`(document.querySelector('main')||document.body).innerText.replace(/\\s+/g,' ')`);
out('TUN-BEFORE ' + String(before).slice(0, 300));
await A.ev(`(() => { const b=document.querySelector('[data-act="tun-start"]'); if(!b) return 'no button'; b.click(); return 'clicked'; })()`).then((v)=>out('TUN-CLICK '+v));
await sleep(9000);
out('TUN-AFTER ' + String(await A.ev(`(document.querySelector('main')||document.body).innerText.replace(/\\s+/g,' ')`)).slice(0, 500));
out('TUN-TOAST ' + String(await A.ev(`(document.querySelector('.toast')||document.body.lastElementChild||{}).innerText||''`)).slice(0,200));
out('TUN-API ' + JSON.stringify(await A.ev(`fetch('/api/remote').then(r=>r.json()).then(j=>JSON.stringify(j))`)).slice(0,300));
await A.shot('remote-6b-tunnel-start');

// --- Q2b: owner dashboard on the phone
await A.ev(`document.querySelector('[data-tab="dash"]').click(); 'ok'`); await sleep(2000);
await A.ev(`(() => { const b=document.querySelector('[data-act="dash-code"]'); if(!b) return 'no code btn'; b.click(); return 'clicked'; })()`).then((v)=>out('DASH-CLICK '+v));
await sleep(4000);
const code = await A.ev(`(document.body.innerText.match(/\\b\\d{6}\\b/)||[''])[0]`);
out('DASH-CODE ' + code);
await A.shot('remote-7-dash-tab');
if (code) {
  const profB = '/tmp/dash-prof-b';
  fs.rmSync(profB, { recursive: true, force: true }); fs.mkdirSync(profB, { recursive: true });
  const args = ['--disable-gpu','--hide-scrollbars','--no-first-run','--no-default-browser-check','--disable-translate','--window-position=0,0','--window-size=430,860'];
  const phone = spawn('/usr/bin/google-chrome', [...args, '--user-data-dir='+profB, '--app='+RELAY+'/d', '--remote-debugging-port=9512'], { stdio: 'ignore', env: { ...process.env, DISPLAY: ':99' } });
  const P = await attach(9512, /workers\\.dev/);
  await sleep(3000);
  out('PHONE-PAGE ' + await P.ev(`document.body.innerText.replace(/\\s+/g,' ').slice(0, 200)`));
  await P.shot('remote-8-dash-page');
  out('PAIR ' + await P.ev(`(() => { const i=document.getElementById('code'); if(!i) return 'no input'; i.value='${code}'; i.dispatchEvent(new Event('input')); const b=document.getElementById('dopair'); b.click(); return 'clicked'; })()`));
  await sleep(6000);
  out('AFTER-PAIR ' + await P.ev(`document.body.innerText.replace(/\\s+/g,' ').slice(0, 300)`));
  out('PAIR-MSG ' + await P.ev(`(document.getElementById('pair-msg')||{}).innerText||''`));
  await P.shot('remote-9-dash-after');
  try { phone.kill('SIGKILL'); } catch {}
}

try { app.kill('SIGKILL'); } catch {}
try { stopScreen(); } catch {}
process.exit(0);
