// The waiter page, the real way: the packaged app turns its branch link on, asks the hub for a
// code, and a browser types that code into the page. Console and exceptions are captured, so a
// silent failure shows itself.
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { startScreen, stopScreen, sleep } from './recorder.mjs';

const BIN = '/downloads/smartrescafe/dist/linux-unpacked/smartrescafe';
const DATA = '/tmp/waiterfail-data';
const BASE = 'http://127.0.0.1:4173';
fs.rmSync(DATA, { recursive: true, force: true }); fs.mkdirSync(DATA, { recursive: true });
const out = (s) => { fs.appendFileSync('/tmp/waiterfail.out', s + '\n'); process.stdout.write(s + '\n'); };
fs.writeFileSync('/tmp/waiterfail.out', 'start\n');

const { prof } = await startScreen();
const app = spawn(BIN, ['--no-sandbox'], { env: { ...process.env, DISPLAY: ':99', SRCF_DATA: DATA, SRCF_DEMO: '1' }, stdio: 'ignore' });

async function call(method, p, body, token) {
  const r = await fetch(BASE + p, { method, headers: { 'content-type': 'application/json', ...(token ? { 'x-token': token } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await r.text();
  let j = {}; try { j = JSON.parse(t); } catch { j = { raw: t.slice(0, 200) }; }
  return { status: r.status, j };
}
for (let i = 0; i < 90; i++) { try { const r = await fetch(BASE + '/api/health'); if (r.ok) break; } catch {} await sleep(500); }
const login = await call('POST', '/api/login', { userId: 1, pin: '1234' });
const tok = login.j.token;
out('LOGIN ' + login.status);
const on = await call('POST', '/api/branch/on', { hub: 'https://smartrescafe-branch.gym-software.workers.dev' }, tok);
out('BRANCH-ON ' + on.status + ' ' + JSON.stringify(on.j).slice(0, 300));
const st = await call('GET', '/api/branch', undefined, tok);
out('BRANCH-STATE ' + JSON.stringify(st.j).slice(0, 400));
const cd = await call('POST', '/api/branch/code', {}, tok);
out('CODE ' + cd.status + ' ' + JSON.stringify(cd.j).slice(0, 200));
const code = (cd.j.code || '').trim();
const url = (st.j.waiter_url || (st.j.branch && st.j.branch.waiter_url) || '');
out('WAITER-URL ' + url);
const h1 = await call('GET', '/api/branch/health', undefined, tok);
out('HEALTH-AFTER-ON ' + JSON.stringify(h1.j).slice(0, 200));

if (!url || !code) { out('NO URL OR CODE — stopping'); try { app.kill('SIGKILL'); } catch {}; try { stopScreen(); } catch {}; process.exit(1); }

// a browser, the way a tablet would open it
const profB = '/tmp/waiterfail-prof';
fs.rmSync(profB, { recursive: true, force: true }); fs.mkdirSync(profB, { recursive: true });
const chrome = spawn('/usr/bin/google-chrome', ['--disable-gpu','--hide-scrollbars','--no-first-run','--no-default-browser-check','--window-position=0,0','--window-size=430,860','--user-data-dir=' + profB,'--remote-debugging-port=9631', url], { stdio: 'ignore', env: { ...process.env, DISPLAY: ':99' } });
const { WebSocket } = await import('ws');
const attach = async (port, match) => {
  for (let i = 0; i < 90; i++) {
    try {
      const l = await fetch('http://127.0.0.1:' + port + '/json').then((r) => r.json());
      const p = l.find((t) => t.type === 'page' && (!match || match.test(t.url)));
      if (p) {
        const ws = new WebSocket(p.webSocketDebuggerUrl, { perMessageDeflate: false, maxPayload: 64 * 1024 * 1024 });
        await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
        let id = 0; const pend = new Map(); const events = [];
        ws.onmessage = (e) => {
          let m; try { m = JSON.parse(e.data || e); } catch { return; }
          if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); return; }
          if (m.method === 'Runtime.consoleAPICalled') events.push('console: ' + (m.params.args || []).map((a) => a.value || a.description || '').join(' '));
          if (m.method === 'Runtime.exceptionThrown') events.push('EXCEPTION: ' + ((m.params.exceptionDetails || {}).exception || {}).description);
          if (m.method === 'Log.entryAdded') events.push('log[' + m.params.entry.level + ']: ' + m.params.entry.text);
        };
        const cmd = (method, params = {}) => new Promise((res) => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
        const ev = async (x) => (await cmd('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true })).result?.result?.value;
        const shot = async (name) => { const r = await cmd('Page.captureScreenshot', { format: 'png' }); if (r.result?.data) fs.writeFileSync('/downloads/' + name + '.png', Buffer.from(r.result.data, 'base64')); };
        await cmd('Runtime.enable'); await cmd('Page.enable'); await cmd('Log.enable');
        return { cmd, ev, shot, events };
      }
    } catch {}
    await sleep(500);
  }
  throw new Error('no target on ' + port);
};
const P = await attach(9631, /smartrescafe-branch/);
await sleep(3500);
await P.ev(`(() => { document.getElementById('code').value='111111'; document.getElementById('go-code').click(); return 1; })()`);
await sleep(3000);
out('WRONG-CODE text=' + String(await P.ev(`document.body.innerText.replace(/\\s+/g,' ').slice(0,160)`)));
out('WRONG-CODE err=' + String(await P.ev(`document.getElementById('e-code').textContent`)));
await P.shot('waiter-c-wrong');

await call('POST', '/api/branch/off', {}, tok);
await sleep(1500);
const offCode = await call('POST', '/api/branch/code', {}, tok);
out('OFF-CODE ' + offCode.status + ' ' + JSON.stringify(offCode.j).slice(0, 120));
if (offCode.j.code) {
  await P.ev(`(() => { document.getElementById('code').value='${offCode.j.code}'; document.getElementById('go-code').click(); return 1; })()`);
  await sleep(4000);
  out('MAIN-OFF text=' + String(await P.ev(`document.body.innerText.replace(/\\s+/g,' ').slice(0,200)`)));
  out('MAIN-OFF banner=' + String(await P.ev(`document.getElementById('banner').textContent`)));
  await P.shot('waiter-d-mainoff');
}

await call('POST', '/api/branch/on', { hub: 'https://smartrescafe-branch.gym-software.workers.dev' }, tok);
await sleep(1500);
const c3 = await call('POST', '/api/branch/code', {}, tok);
out('ON-CODE ' + JSON.stringify(c3.j).slice(0, 80));
await P.cmd('Page.reload', {});
await sleep(3500);
await P.ev(`(() => { document.getElementById('code').value='${c3.j.code || ''}'; document.getElementById('go-code').click(); return 1; })()`);
await sleep(5000);
out('ON-AGAIN text=' + String(await P.ev(`document.body.innerText.replace(/\\s+/g,' ').slice(0,200)`)));
out('EVENTS ' + JSON.stringify(P.events.slice(0, 8)));
await P.shot('waiter-e-again');
try { chrome.kill('SIGKILL'); } catch {}
try { app.kill('SIGKILL'); } catch {}
try { stopScreen(); } catch {}
process.exit(0);
