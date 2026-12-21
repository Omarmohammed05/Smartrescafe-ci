// Block 27b: the moment the line promises — the code on the shop's screen, and a device entering it.
// Left: the settings tab with the code. Right: the waiter page typing that same code and getting in.
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { Rec, startScreen, stopScreen, sleep } from './recorder.mjs';

const HUB = 'https://smartrescafe-branch.gym-software.workers.dev';
const FILE = '/downloads/blocks/block-27c.mp4';
const out = (s) => { fs.appendFileSync('/tmp/b27c.out', s + '\n'); process.stdout.write(s + '\n'); };
fs.writeFileSync('/tmp/b27c.out', 'start\n');

const { serve } = await import('./serve.mjs');
const dbFile = '/tmp/b27c-data/smartrescafe.db';
fs.rmSync('/tmp/b27c-data', { recursive: true, force: true });
fs.mkdirSync('/tmp/b27c-data', { recursive: true });
const s = await serve({ port: 4307, dbFile });
{
  const crypto = await import('node:crypto');
  const salt = crypto.randomBytes(6).toString('hex');
  s.db.prepare('UPDATE users SET pin_hash=? WHERE id=4').run('scrypt$' + salt + '$' + crypto.scryptSync('1234', salt, 32).toString('hex'));
}
const token = s.token;
const api = async (path, opts = {}) => fetch(`http://127.0.0.1:4307/api${path}`, {
  method: opts.method || 'GET', headers: { 'content-type': 'application/json', 'x-token': token },
  body: opts.body ? JSON.stringify(opts.body) : undefined,
}).then((r) => r.json());
const st = await api('/branch/on', { method: 'POST', body: { hub: HUB } });
await sleep(2500);
const { code } = await api('/branch/code', { method: 'POST' });
out('CODE ' + code);

await startScreen();
const prefs = JSON.stringify({ translate: { enabled: false }, translate_blocked_languages: ['ar'], profile: { exit_type: 'Normal', exited_cleaned: true }, intl: { accept_languages: 'ar,en-US,en' } });
const profA = '/tmp/b27c-pa', profB = '/tmp/b27c-pb';
for (const pr of [profA, profB]) { fs.rmSync(pr, { recursive: true, force: true }); fs.mkdirSync(pr + '/Default', { recursive: true }); fs.writeFileSync(pr + '/Default/Preferences', prefs); }
const base = ['--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check', '--disable-translate', '--disable-features=Translate,TranslateUI,OptimizationHints,MediaRouter', '--window-position=0,0', '--window-size=980,810'];
const appWin = spawn('/usr/bin/google-chrome', [...base, `--user-data-dir=${profA}`, `--app=http://127.0.0.1:4307/?t=${token}#/settings`, '--remote-debugging-port=9441'], { stdio: 'ignore', env: { ...process.env, DISPLAY: ':99' } });
const waiterWin = spawn('/usr/bin/google-chrome', [...base, `--user-data-dir=${profB}`, `--app=${st.waiter_url}`, '--window-position=980,0', '--window-size=460,810', '--remote-debugging-port=9442'], { stdio: 'ignore', env: { ...process.env, DISPLAY: ':99' } });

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
        const ev = async (x) => (await cmd('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true })).result?.result?.value;
        return { cmd, ev };
      }
    } catch {}
    await sleep(300);
  }
  throw new Error('no page on ' + port);
}
const A = await attach(9441, /127\.0\.0\.1:4307/);
const B = await attach(9442, /workers\.dev/);
await sleep(2500);
// the shop's screen: the branch tab, with a code on it
await A.ev(`(async () => { const r = await api('/login', { method: 'POST', body: { userId: 1, pin: '1234' } }); S.token = r.token; S.user = r.user; sessionStorage.setItem('srcf_token', r.token); await boot(); go('#/settings'); })()`);
await sleep(1800);
await A.ev(`document.querySelector('[data-tab="branch"]').click(); 'ok'`);
await sleep(1800);
await A.ev(`document.querySelector('[data-act="branch-code"]').click(); 'ok'`);
await sleep(2200);
const shown = await A.ev(`(document.body.innerText.match(/\\b\\d{6}\\b/)||[''])[0]`);
out('SHOWN ' + shown + ' typed ' + code);

const rec = new Rec({ port: 0, dbFile, profile: profA });
try { fs.rmSync(FILE, { force: true }); } catch {}
await sleep(800);
await rec.startCapture(FILE);
// the code sits on the shop's screen for a beat before anyone types: the editor gets a still
await sleep(3000);
// the code goes in the way a person types it, then the page signs in
await B.cmd('Runtime.evaluate', { expression: `document.getElementById('code').focus(); 'ok'` });
for (const ch of shown) { await B.cmd('Input.insertText', { text: ch }); await sleep(300); }
await sleep(1000);
await B.ev(`document.getElementById('go-code').click(); 'ok'`);
await sleep(2800);
out('AFTER ' + await B.ev(`document.getElementById('s-login').className + ' | ' + document.querySelectorAll('#waiters .tile').length`));
await sleep(1600);
const cap = await rec.stopCapture();
out('CAPTURE ' + JSON.stringify(cap) + ' size=' + (fs.existsSync(FILE) ? fs.statSync(FILE).size : 0));
try { appWin.kill('SIGKILL'); } catch {}
try { waiterWin.kill('SIGKILL'); } catch {}
try { stopScreen(); } catch {}
try { s.server.close(); } catch {}
process.exit(0);
