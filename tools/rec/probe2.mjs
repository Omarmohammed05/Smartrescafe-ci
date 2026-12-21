import { spawn } from 'node:child_process';
import { startScreen, stopScreen, sleep } from '/downloads/smartrescafe/tools/rec/recorder.mjs';
const log = (...a) => process.stdout.write(a.join(' ') + '\n');
await startScreen();
const child = spawn(process.env.BIN, ['--no-sandbox', '--remote-debugging-port=9345'], { env: { ...process.env, DISPLAY: ':99', SRCF_DATA: '/tmp/blocks-data' }, stdio: ['ignore', 'pipe', 'pipe'] });
const { WebSocket } = await import('ws');
let page = null;
for (let i = 0; i < 60 && !page; i++) { try { const l = await fetch('http://127.0.0.1:9345/json').then((r) => r.json()); page = l.find((t) => t.type === 'page' && /127\.0\.0\.1:\d+/.test(t.url)); } catch {} if (!page) await sleep(300); }
const ws = new WebSocket(page.webSocketDebuggerUrl, { perMessageDeflate: false, maxPayload: 64 * 1024 * 1024 });
await new Promise((res, rej) => { ws.on('open', res); ws.on('error', rej); });
let id = 0; const pending = new Map();
ws.on('message', (raw) => { const m = JSON.parse(raw.toString()); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const js = async (e) => { const r = await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); return r.result && r.result.result ? r.result.result.value : undefined; };
for (let i = 0; i < 40; i++) { if (await js('document.querySelector("#app") && document.querySelector("#app").children.length > 0')) break; await sleep(250); }
await js(`(async () => { const r = await api('/login', { method: 'POST', body: { userId: 1, pin: '1234' } }); S.token = r.token; sessionStorage.setItem('srcf_token', r.token); await boot(); })()`);
await sleep(1500);
for (const h of (process.env.SCREENS||'#/kitchen').split(',')) {
  await js(`go('${h}')`);
  await sleep(2000);
  log(h + ' :: ' + await js(`JSON.stringify([...document.querySelectorAll('button')].map(b=>b.innerText.trim()).filter(Boolean).slice(0,14))`));
  log(h + ' cards :: ' + await js(`JSON.stringify([...document.querySelectorAll('div')].filter(e=>e.getBoundingClientRect().width>150 && e.getBoundingClientRect().width<420 && (e.innerText||'').length>8 && e.children.length>1).slice(0,4).map(e=>(e.innerText||'').replace(/\\s+/g,' ').slice(0,60)))`));
}
try { child.kill('SIGKILL'); } catch {}
await stopScreen();
process.exit(0);
