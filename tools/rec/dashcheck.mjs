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

// the «الوصول من بره» tab, in full
await A.ev(`location.hash='#/settings'; 'ok'`); await sleep(2000);
await A.ev(`document.querySelector('[data-tab="remote"]').click(); 'ok'`); await sleep(2000);
out('REMOTE-TAB ' + await A.ev(`(document.querySelector('main')||document.body).innerText.replace(/\\s+/g,' ').slice(0, 700)`));
await A.shot('remote-6-tunnel');

// the owner dashboard: a code from the app, then the relay page on the phone
await A.ev(`document.querySelector('[data-tab="dash"]').click(); 'ok'`); await sleep(2000);
out('DASH-TAB ' + await A.ev(`(document.querySelector('main')||document.body).innerText.replace(/\\s+/g,' ').slice(0, 400)`));
const hasCodeBtn = await A.ev(`!!document.querySelector('[data-act="dash-code"]')`);
out('DASH-CODE-BUTTON ' + hasCodeBtn);
if (hasCodeBtn) {
  await A.ev(`document.querySelector('[data-act="dash-code"]').click(); 'ok'`);
  await sleep(3000);
  const code = await A.ev(`(document.body.innerText.match(/\\b\\d{6}\\b/)||[''])[0]`);
  out('DASH-CODE ' + code);
  await A.shot('remote-7-dash-tab');
  if (code) {
    const profB = '/tmp/dash-prof-b';
    fs.rmSync(profB, { recursive: true, force: true }); fs.mkdirSync(profB, { recursive: true });
    const args = ['--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check', '--disable-translate', '--window-position=0,0', '--window-size=430,860'];
    const phone = spawn('/usr/bin/google-chrome', [...args, '--user-data-dir=' + profB, '--app=' + RELAY + '/d', '--remote-debugging-port=9512'], { stdio: 'ignore', env: { ...process.env, DISPLAY: ':99' } });
    const P = await attach(9512, /workers\.dev/);
    await sleep(3000);
    out('PHONE-PAGE ' + await P.ev(`document.body.innerText.replace(/\\s+/g,' ').slice(0, 200)`));
    await P.shot('remote-8-dash-page');
    const filled = await P.ev(`(() => { const i = document.querySelector('input'); if (!i) return 'no input'; i.value = '${code}'; const b = document.querySelector('button'); if (b) b.click(); return 'sent'; })()`);
    out('PAIR ' + filled);
    await sleep(5000);
    out('AFTER-PAIR ' + await P.ev(`document.body.innerText.replace(/\\s+/g,' ').slice(0, 240)`));
    await P.shot('remote-9-dash-after');
    try { phone.kill('SIGKILL'); } catch {}
  }
}

try { app.kill('SIGKILL'); } catch {}
try { stopScreen(); } catch {}
process.exit(0);
