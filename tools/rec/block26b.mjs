// Block 26, readable version: three full-frame beats in one window — the waiter page takes the
// order and sends it, the kitchen board shows the cards, the tables screen shows طاولة ١ مشغول.
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { Rec, startScreen, stopScreen, sleep, x } from './recorder.mjs';

const HUB = 'https://smartrescafe-branch.gym-software.workers.dev';
const FILE = '/downloads/blocks/block-26.mp4';
const out = (s) => { fs.appendFileSync('/tmp/b26b.out', s + '\n'); process.stdout.write(s + '\n'); };
fs.writeFileSync('/tmp/b26b.out', 'start\n');

const { serve } = await import('./serve.mjs');
const dbFile = '/tmp/b26b-data/smartrescafe.db';
fs.rmSync('/tmp/b26b-data', { recursive: true, force: true });
fs.mkdirSync('/tmp/b26b-data', { recursive: true });
const s = await serve({ port: 4306, dbFile });
{
  const crypto = await import('node:crypto');
  const salt = crypto.randomBytes(6).toString('hex');
  s.db.prepare('UPDATE users SET pin_hash=? WHERE id=4').run('scrypt$' + salt + '$' + crypto.scryptSync('1234', salt, 32).toString('hex'));
}
const token = s.token;
const api = async (path, opts = {}) => fetch(`http://127.0.0.1:4306/api${path}`, {
  method: opts.method || 'GET', headers: { 'content-type': 'application/json', 'x-token': token },
  body: opts.body ? JSON.stringify(opts.body) : undefined,
}).then((r) => r.json());
const st = await api('/branch/on', { method: 'POST', body: { hub: HUB } });
await sleep(2500);
const { code } = await api('/branch/code', { method: 'POST' });
out('BRANCH ' + JSON.stringify({ link: st.waiter_url, code, connected: st.connected }));

await startScreen();
const prof = '/tmp/b26b-prof';
fs.rmSync(prof, { recursive: true, force: true });
fs.mkdirSync(prof + '/Default', { recursive: true });
fs.writeFileSync(prof + '/Default/Preferences', JSON.stringify({ translate: { enabled: false }, translate_blocked_languages: ['ar'], profile: { exit_type: 'Normal', exited_cleaned: true }, intl: { accept_languages: 'ar,en-US,en' } }));
const chromeArgs = ['--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check', '--disable-translate', '--disable-features=Translate,TranslateUI,OptimizationHints,MediaRouter', '--window-position=0,0', '--window-size=1440,810'];
const chrome = spawn('/usr/bin/google-chrome', [...chromeArgs, `--user-data-dir=${prof}`, `--app=http://127.0.0.1:4306/?t=${token}#/kitchen`, '--remote-debugging-port=9431'], { stdio: 'ignore', env: { ...process.env, DISPLAY: ':99' } });
const profW = '/tmp/b26b-prof-w';
fs.rmSync(profW, { recursive: true, force: true });
fs.mkdirSync(profW + '/Default', { recursive: true });
fs.copyFileSync(prof + '/Default/Preferences', profW + '/Default/Preferences');
const waiterWin = spawn('/usr/bin/google-chrome', [...chromeArgs, `--user-data-dir=${profW}`, `--app=${st.waiter_url}`, '--remote-debugging-port=9432'], { stdio: 'ignore', env: { ...process.env, DISPLAY: ':99' } });
const raise = (name) => { try { const w = x(`xdotool search --name "${name}" | head -1`).trim(); if (w) x(`xdotool windowraise ${w}`); return w; } catch { return ''; } };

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
        return { cmd, ev, target: page.id, ws };
      }
    } catch {}
    await sleep(300);
  }
  throw new Error('no page on ' + port);
}
const A = await attach(9431, /127\.0\.0\.1:4306/);
await sleep(2500);
out('APP ' + await A.ev(`document.body.innerText.includes('المطبخ')`));

const B = await attach(9432, /workers\.dev/);
await sleep(2500);
const frontApp = () => raise('Smart ResCafe');
const frontWaiter = () => raise('الويتر');
out('WAITER ' + await B.ev(`!!document.getElementById('code')`));

const rec = new Rec({ port: 0, dbFile, profile: prof });
try { fs.rmSync(FILE, { force: true }); } catch {}
frontWaiter();
await sleep(1200);
await rec.startCapture(FILE);
await sleep(800);
await B.ev(`document.getElementById('code').value='${code}'; document.getElementById('go-code').click(); 'ok'`);
await sleep(3000);
await B.ev(`document.querySelector('#waiters .tile').click(); 'ok'`);
await sleep(400);
await B.ev(`document.getElementById('pin').value='1234'; document.getElementById('go-login').click(); 'ok'`);
await sleep(3000);
out('STEP2 ' + await B.ev(`document.getElementById('who').textContent`));
await B.ev(`document.querySelector('#tables .tile').click(); 'ok'`);
await sleep(2600);
await B.ev(`document.querySelectorAll('#items .item')[1].click(); 'ok'`);
await sleep(1800);
await B.ev(`document.querySelectorAll('#items .item')[3].click(); 'ok'`);
await sleep(1800);
await B.ev(`document.getElementById('send').click(); 'ok'`);
await sleep(4000);
out('STEP5 ' + await B.ev(`document.getElementById('banner').textContent`));
// beat two: the kitchen board, full frame
frontApp();
await A.ev(`location.hash='#/kitchen'; 'ok'`);
await sleep(3000);
const scrolled = await A.ev(`(() => { const c=[...document.querySelectorAll('*')].find(e=>e.children.length===0 && e.textContent.trim()==='#0008'); if (c) { c.scrollIntoView({block:'center'}); return 'scrolled'; } return 'not found'; })()`);
out('BOARD ' + scrolled);
await sleep(3500);
// beat three: the table is occupied
await A.ev(`location.hash='#/tables'; 'ok'`);
await sleep(4500);
out('TABLES ' + await A.ev(`document.body.innerText.replace(/\\s+/g,' ').slice(0,60)`));
const cap = await rec.stopCapture();
out('CAPTURE ' + JSON.stringify(cap) + ' size=' + (fs.existsSync(FILE) ? fs.statSync(FILE).size : 0));
try { chrome.kill('SIGKILL'); } catch {}
try { waiterWin.kill('SIGKILL'); } catch {}
try { stopScreen(); } catch {}
try { s.server.close(); } catch {}
process.exit(0);
