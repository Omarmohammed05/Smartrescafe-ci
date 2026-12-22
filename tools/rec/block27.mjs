// Block 27: the settings tab hands out the waiter page — link, QR and code — and a second device
// joins while the camera runs, so the device counter goes from the main device alone to both.
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { Rec, startScreen, stopScreen, sleep, W, H } from './recorder.mjs';

const HUB = 'https://smartrescafe-branch.gym-software.workers.dev';
const OUT = '/downloads/blocks/block-27.mp4';
const out = (s) => { fs.appendFileSync('/tmp/b27.out', s + '\n'); process.stdout.write(s + '\n'); };
fs.writeFileSync('/tmp/b27.out', 'start\n');

await startScreen();
const prof = '/tmp/rec-profile';
const rec = new Rec({ port: 4302, dbFile: '/tmp/blocks-data/smartrescafe.db', profile: prof });
await rec.boot('#/settings');
await rec.js(`(async () => { const r = await api('/login', { method: 'POST', body: { userId: 1, pin: '1234' } }); S.token = r.token; S.user = r.user; sessionStorage.setItem('srcf_token', r.token); await boot(); go('#/settings'); })()`);
await sleep(2000);
const on = await rec.js(`(async () => { const r = await api('/branch/on', { method: 'POST', body: { hub: '${HUB}' } }); return JSON.stringify({ on: r.on, link: r.waiter_url }); })()`);
out('BRANCH-ON ' + on);
const link = JSON.parse(on).link;
await rec.goto('#/settings', 1500);
await rec.clickSel('[data-tab="branch"]');
await sleep(1800);
await rec.clickSel('[data-act="branch-code"]');
await sleep(2000);
const st = await rec.js(`JSON.stringify({ code: (document.body.innerText.match(/\\b\\d{6}\\b/)||[''])[0], devices: (document.querySelector('#branch-devices')||{}).textContent })`);
out('PANEL ' + st);
const code = JSON.parse(st).code;
if (!code) { out('NO CODE'); process.exit(1); }

// the second device: a browser that pairs while the camera runs
const { WebSocket } = await import('ws');
const profB = '/tmp/b27-prof-b';
fs.rmSync(profB, { recursive: true, force: true });
const dev = spawn('/usr/bin/google-chrome', ['--headless=new', '--no-sandbox', '--disable-gpu', `--user-data-dir=${profB}`, '--window-size=800,900', '--remote-debugging-port=9410', 'about:blank'], { stdio: 'ignore', env: { ...process.env, DISPLAY: ':99' } });
let W2 = null;
for (let i = 0; i < 60 && !W2; i++) {
  try {
    const l = await fetch('http://127.0.0.1:9410/json/version').then((r) => r.json());
    if (l.webSocketDebuggerUrl) {
      const t = await fetch(`http://127.0.0.1:9410/json/new?${encodeURIComponent(link)}`, { method: 'PUT' }).then((r) => r.json());
      const ws = new WebSocket(t.webSocketDebuggerUrl);
      await new Promise((res) => { ws.onopen = res; });
      let id = 0; const pend = new Map();
      ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
      const cmd = (method, params = {}) => new Promise((res) => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
      await cmd('Page.enable'); await cmd('Runtime.enable');
      W2 = { ev: async (x) => (await cmd('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true })).result?.result?.value };
    }
  } catch {}
  if (!W2) await sleep(400);
}
out('DEV-READY ' + Boolean(W2));

// camera on: the settings panel, the code, then the device joining and the counter changing
const file = OUT;
try { fs.rmSync(file, { force: true }); } catch {}
await rec.startCapture(file);
await sleep(1200);
await rec.hoverText('تابلت الويتر');
await sleep(1600);
await rec.hoverText('كود ربط جديد');
await sleep(1200);
const pairing = W2.ev(`document.getElementById('code').value='${code}'; document.getElementById('go-code').click(); 'ok'`);
await sleep(3500);
await pairing;
const joined = await W2.ev(`document.getElementById('s-login').className`);
out('JOINED ' + joined);
await rec.goto('#/settings', 800);
await rec.clickSel('[data-tab="branch"]');
await sleep(2600);
const devText = await rec.js(`(document.querySelector('#branch-devices')||{}).textContent || 'row not shown'`);
out('DEVICES ' + devText);
await sleep(1800);
const cap = await rec.stopCapture();
out('CAPTURE ' + JSON.stringify(cap) + ' size=' + (fs.existsSync(file) ? fs.statSync(file).size : 0));
try { dev.kill('SIGKILL'); } catch {}
try { await rec.shutdown(); } catch {}
try { stopScreen(); } catch {}
process.exit(0);
