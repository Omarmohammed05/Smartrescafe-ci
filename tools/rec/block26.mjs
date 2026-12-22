// Block 26: the waiter page on the right half of a 1440x810 frame, the shop's kitchen board on the
// left. The order is taken on the page and appears on the board while the camera runs.
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { Rec, startScreen, stopScreen, sleep, W, H } from './recorder.mjs';

const HUB = 'https://smartrescafe-branch.gym-software.workers.dev';
const FILE = '/downloads/blocks/block-26.mp4';
const out = (s) => { fs.appendFileSync('/tmp/b26.out', s + '\n'); process.stdout.write(s + '\n'); };
fs.writeFileSync('/tmp/b26.out', 'start\n');

const { serve } = await import('./serve.mjs');
const dbFile = '/tmp/b26-data/smartrescafe.db';
fs.rmSync('/tmp/b26-data', { recursive: true, force: true });
fs.mkdirSync('/tmp/b26-data', { recursive: true });
for (const ext of ['', '-wal', '-shm']) { try { fs.copyFileSync('/tmp/blocks-data/smartrescafe.db' + ext, dbFile + ext); } catch {} }
const s = await serve({ port: 4304, dbFile });
// the demo waiter needs a known PIN for the take (serve() rebuilds the database, so set it after)
{
  const crypto = await import('node:crypto');
  const salt = crypto.randomBytes(6).toString('hex');
  s.db.prepare('UPDATE users SET pin_hash=? WHERE id=4').run('scrypt$' + salt + '$' + crypto.scryptSync('1234', salt, 32).toString('hex'));
}
const token = s.token;
const api = async (path, opts = {}) => fetch(`http://127.0.0.1:4304/api${path}`, {
  method: opts.method || 'GET', headers: { 'content-type': 'application/json', 'x-token': token },
  body: opts.body ? JSON.stringify(opts.body) : undefined,
}).then((r) => r.json());
const st = await api('/branch/on', { method: 'POST', body: { hub: HUB } });
await sleep(2500);
const { code } = await api('/branch/code', { method: 'POST' });
out('BRANCH ' + JSON.stringify({ link: st.waiter_url, code, connected: st.connected }));

await startScreen();
const common = ['--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check', '--disable-translate', '--disable-features=Translate,TranslateUI,OptimizationHints,MediaRouter'];
const profA = '/tmp/b26-pa', profB = '/tmp/b26-pb';
for (const pr of [profA, profB]) {
  fs.rmSync(pr, { recursive: true, force: true });
  fs.mkdirSync(pr + '/Default', { recursive: true });
  fs.writeFileSync(pr + '/Default/Preferences', JSON.stringify({
    translate: { enabled: false }, translate_blocked_languages: ['ar'],
    profile: { exit_type: 'Normal', exited_cleaned: true },
    intl: { accept_languages: 'ar,en-US,en' },
  }));
}
const appWin = spawn('/usr/bin/google-chrome', [...common, `--user-data-dir=${profA}`, `--app=http://127.0.0.1:4304/?t=${token}#/tables`, '--window-position=0,0', '--window-size=860,810', '--remote-debugging-port=9421'], { stdio: 'ignore', env: { ...process.env, DISPLAY: ':99' } });
const waiterWin = spawn('/usr/bin/google-chrome', [...common, `--user-data-dir=${profB}`, `--app=${st.waiter_url}`, '--window-position=860,0', '--window-size=580,810', '--remote-debugging-port=9422'], { stdio: 'ignore', env: { ...process.env, DISPLAY: ':99' } });

const { WebSocket } = await import('ws');
async function attach(port, match) {
  for (let i = 0; i < 100; i++) {
    try {
      const list = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json());
      const page = list.find((t) => t.type === 'page' && (!match || match.test(t.url)));
      if (page) {
        const ws = new WebSocket(page.webSocketDebuggerUrl, { perMessageDeflate: false, maxPayload: 64 * 1024 * 1024 });
        await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
        let id = 0; const pend = new Map();
        ws.onmessage = (e) => { let m; try { m = JSON.parse(e.data || e); } catch { return; } if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
        const cmd = (method, params = {}) => new Promise((res) => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
        const ev = async (e) => (await cmd('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true })).result?.result?.value;
        return { cmd, ev };
      }
    } catch {}
    await sleep(300);
  }
  throw new Error('no page on ' + port);
}
const A = await attach(9421, /127\.0\.0\.1:4304/);
const B = await attach(9422, /workers\.dev/);
await sleep(3000);
out('A ' + await A.ev(`document.body.innerText.includes('المطبخ')`));
out('B ' + await B.ev(`!!document.getElementById('code')`));

const rec = new Rec({ port: 0, dbFile, profile: profA });
try { fs.rmSync(FILE, { force: true }); } catch {}
await rec.startCapture(FILE);
await sleep(1000);
await B.ev(`document.getElementById('code').value='${code}'; document.getElementById('go-code').click(); 'ok'`);
await sleep(3200);
out('STEP1 login=' + await B.ev(`document.getElementById('s-login').className`) + ' err=' + await B.ev(`document.getElementById('e-code').textContent`));
await B.ev(`document.querySelector('#waiters .tile').click(); 'ok'`);
await sleep(500);
await B.ev(`document.getElementById('pin').value='1234'; document.getElementById('go-login').click(); 'ok'`);
await sleep(3000);
out('STEP2 who=' + await B.ev(`document.getElementById('who').textContent`) + ' err=' + await B.ev(`document.getElementById('e-login').textContent`) + ' tables=' + await B.ev(`document.getElementById('tables').children.length`));
await B.ev(`document.querySelector('#tables .tile').click(); 'ok'`);
await sleep(3000);
out('STEP3 order=' + await B.ev(`document.getElementById('order-title').textContent`) + ' items=' + await B.ev(`document.getElementById('items').children.length`));
await B.ev(`document.querySelectorAll('#items .item')[1].click(); 'ok'`);
await sleep(2000);
await B.ev(`document.querySelectorAll('#items .item')[3].click(); 'ok'`);
await sleep(2000);
out('STEP4 lines=' + await B.ev(`document.getElementById('lines').textContent.replace(/\\s+/g,' ').slice(0,60)`));
await B.ev(`document.getElementById('send').click(); 'ok'`);
await sleep(4500);
out('STEP5 banner=' + await B.ev(`document.getElementById('banner').textContent`));
await sleep(1200);
await A.ev(`location.hash='#/kitchen'; 'ok'`);
await sleep(4500);
const scrolled = await A.ev(`(() => { const c=[...document.querySelectorAll('*')].find(e=>e.children.length===0 && e.textContent.trim()==='#0008'); if (c) { c.scrollIntoView({block:'center'}); return 'scrolled'; } return 'not found'; })()`);
out('BOARD-SCROLL ' + scrolled);
await sleep(3500);
const board = await A.ev(`document.body.innerText.replace(/\\s+/g,' ').slice(0,120)`);
out('BOARD ' + board);
await A.ev(`location.hash='#/tables'; 'ok'`);
await sleep(4000);
out('TABLES ' + await A.ev(`document.body.innerText.replace(/\\s+/g,' ').slice(0,80)`));
const cap = await rec.stopCapture();
out('CAPTURE ' + JSON.stringify(cap) + ' size=' + (fs.existsSync(FILE) ? fs.statSync(FILE).size : 0));
try { appWin.kill('SIGKILL'); } catch {}
try { waiterWin.kill('SIGKILL'); } catch {}
try { stopScreen(); } catch {}
try { s.server.close(); } catch {}
process.exit(0);
