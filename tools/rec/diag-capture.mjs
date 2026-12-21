// Is the X framebuffer actually changing, and does the capture pipeline keep the change?
import fs from 'node:fs';
import { spawn, execSync } from 'node:child_process';
import { Rec, startScreen, stopScreen, sleep, x, W, H } from './recorder.mjs';
const BIN = '/downloads/smartrescafe/dist/linux-unpacked/smartrescafe';
const PORT = 9345;
const { prof } = await startScreen();
const child = spawn(BIN, ['--no-sandbox', `--remote-debugging-port=${PORT}`], { env: { ...process.env, DISPLAY: ':99', SRCF_DATA: '/tmp/blocks-data' }, stdio: 'ignore' });
const { WebSocket } = await import('ws');
let page = null;
for (let i = 0; i < 60 && !page; i++) { try { const l = await fetch(`http://127.0.0.1:${PORT}/json`).then(r => r.json()); page = l.find(t => t.type === 'page' && /127\.0\.0\.1:\d+/.test(t.url)); } catch {} if (!page) await sleep(300); }
const ws = new WebSocket(page.webSocketDebuggerUrl, { perMessageDeflate: false, maxPayload: 64 * 1024 * 1024 });
await new Promise((res, rej) => { ws.on('open', res); ws.on('error', rej); });
let id = 0; const pending = new Map();
ws.on('message', (raw) => { const m = JSON.parse(raw.toString()); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const rec = new Rec({ port: 0, dbFile: '', profile: prof });
rec.ws = ws; rec.send = send;
rec.js = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 300)); return r.result?.result?.value; };
let wid = '';
for (let i = 0; i < 20 && !wid; i++) { try { wid = x('xdotool search --onlyvisible --name "Smart ResCafe" | head -1').trim(); } catch {} if (!wid) await sleep(300); }
x(`xdotool windowsize ${wid} ${W} ${H}`); x(`xdotool windowmove ${wid} 0 0`);
await sleep(1500);
await rec.js(`(async () => { const r = await api('/login', { method: 'POST', body: { userId: 1, pin: '1234' } }); S.token = r.token; S.user = r.user; sessionStorage.setItem('srcf_token', r.token); await boot(); go('#/kitchen'); })()`);
await sleep(2500);
// 1. does the X framebuffer change on its own? (kitchen timers tick)
x('scrot -o /tmp/x1.png'); await sleep(6000); x('scrot -o /tmp/x2.png');
// 2. does the capture pipeline keep that change?
const file = '/tmp/diag.mp4';
await rec.startCapture(file);
await sleep(8000);
await rec.stopCapture();
try { child.kill('SIGKILL'); } catch {}
try { execSync('pkill -f linux-unpacked/smartrescafe'); } catch {}
await stopScreen();
process.exit(0);
