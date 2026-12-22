// Block 26: the waiter page takes an order on the right half of a 1440x810 frame while the
// shop's kitchen board fills in on the left. One continuous screen recording, two real windows.
import { spawn, execSync } from 'node:child_process';
import fs from 'node:fs';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = (s) => { fs.appendFileSync('/tmp/b26.out', s + '\n'); process.stdout.write(s + '\n'); };
fs.writeFileSync('/tmp/b26.out', 'start\n');
const HUB = 'https://smartrescafe-branch.gym-software.workers.dev';
const FFMPEG = '/opt/instinct/media/bin/ffmpeg';
const DATA = '/tmp/b26-data';

// fresh shop data with the branch link already on
fs.rmSync(DATA, { recursive: true, force: true });
fs.mkdirSync(DATA, { recursive: true });
for (const ext of ['', '-wal', '-shm']) { try { fs.copyFileSync('/tmp/blocks-data/smartrescafe.db' + ext, DATA + '/smartrescafe.db' + ext); } catch {} }

const { serve } = await import('./serve.mjs');
const s = await serve({ port: 4301, dbFile: DATA + '/smartrescafe.db' });
const token = s.token;
const api = async (path, opts = {}) => fetch(`http://127.0.0.1:4301/api${path}`, {
  method: opts.method || 'GET',
  headers: { 'content-type': 'application/json', 'x-token': token },
  body: opts.body ? JSON.stringify(opts.body) : undefined,
}).then((r) => r.json());
await api('/branch/on', { method: 'POST', body: { hub: HUB } });
await sleep(2500);
const st = await api('/branch');
const { code } = await api('/branch/code', { method: 'POST' });
out('BRANCH ' + JSON.stringify({ link: st.waiter_url, code, connected: st.connected }));

// two windows on a 1440x810 screen
const { startScreen, stopScreen } = await import('./recorder.mjs');
await startScreen();
const profA = '/tmp/b26-prof-a', profB = '/tmp/b26-prof-b';
fs.rmSync(profA, { recursive: true, force: true }); fs.rmSync(profB, { recursive: true, force: true });
const common = ['--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check', '--disable-translate', '--disable-features=Translate,TranslateUI,OptimizationHints,MediaRouter'];
const appWin = spawn('/usr/bin/google-chrome', [...common, `--user-data-dir=${profA}`, `--app=http://127.0.0.1:4301/?t=${token}#/kitchen`, '--window-position=0,0', '--window-size=720,810', '--remote-debugging-port=9401'], { stdio: 'ignore', env: { ...process.env, DISPLAY: ':99' } });
const waiterWin = spawn('/usr/bin/google-chrome', [...common, `--user-data-dir=${profB}`, `--app=${st.waiter_url}`, '--window-position=720,0', '--window-size=720,810', '--remote-debugging-port=9402'], { stdio: 'ignore', env: { ...process.env, DISPLAY: ':99' } });

const { WebSocket } = await import('ws');
async function attach(port, match) {
  for (let i = 0; i < 100; i++) {
    try {
      const list = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json());
      const page = list.find((t) => t.type === 'page' && (!match || match.test(t.url)));
      if (page) {
        const ws = new WebSocket(page.webSocketDebuggerUrl, { perMessageDeflate: false, maxPayload: 64 * 1024 * 1024 });
        await new Promise((res, rej) => { ws.on('open', res); ws.on('error', rej); });
        let id = 0; const pend = new Map();
        ws.on('message', (raw) => { const m = JSON.parse(raw.toString()); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } });
        const cmd = (method, params = {}) => new Promise((res) => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
        const ev = async (e) => (await cmd('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true })).result?.result?.value;
        return { cmd, ev };
      }
    } catch {}
    await sleep(300);
  }
  throw new Error('no page on ' + port);
}
const A = await attach(9401, /127\.0\.0\.1:4301/);
const B = await attach(9402, /workers\.dev/);
await sleep(2500);
out('A-READY ' + await A.ev(`document.body.innerText.includes('المطبخ')`));
out('B-READY ' + await B.ev(`!!document.getElementById('code')`));

// record the whole 1440x810 screen while the waiter works
const recPath = '/downloads/blocks/block-26.mp4';
try { fs.rmSync(recPath, { force: true }); } catch {}
const ff = spawn(FFMPEG, ['-y', '-f', 'x11grab', '-video_size', '1440x810', '-framerate', '30', '-i', ':99', '-t', '26', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', recPath], { stdio: 'ignore' });
await sleep(1500);

const clickEl = async (W, sel) => W.ev(`(() => { const e=document.querySelector('${sel}'); if(!e) return false; e.click(); return true; })()`);
await B.ev(`document.getElementById('code').value='${code}'; document.getElementById('go-code').click(); 'ok'`);
await sleep(3000);
await clickEl(B, '#waiters .tile');
await B.ev(`document.getElementById('pin').value='1234'; document.getElementById('go-login').click(); 'ok'`);
await sleep(2500);
await clickEl(B, '#tables .tile');
await sleep(2500);
await B.ev(`document.querySelectorAll('#items .item')[0].click(); 'ok'`);
await sleep(2200);
await B.ev(`document.querySelectorAll('#items .item')[2].click(); 'ok'`);
await sleep(2200);
await B.ev(`document.getElementById('send').click(); 'ok'`);
await sleep(5000);
out('B-BANNER ' + await B.ev(`document.getElementById('banner').textContent`));
await sleep(2000);
try { ff.kill('SIGINT'); } catch {}
await sleep(2500);
out('RECORDED ' + (fs.existsSync(recPath) ? fs.statSync(recPath).size : 0));
try { appWin.kill('SIGKILL'); } catch {}
try { waiterWin.kill('SIGKILL'); } catch {}
try { stopScreen(); } catch {}
try { s.server.close(); } catch {}
execSync('pkill -f "user-data-dir=/tmp/b26-prof" || true');
process.exit(0);
