import { spawn, execSync } from 'node:child_process';
import { Rec, startScreen, stopScreen, sleep, x, W, H } from './recorder.mjs';
const BIN = '/downloads/smartrescafe/dist/linux-unpacked/smartrescafe';
const PORT = 9344;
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
rec.type = async (t) => { await rec.send('Input.insertText', { text: t }); await sleep(120); };
let wid = '';
for (let i = 0; i < 20 && !wid; i++) { try { wid = x('xdotool search --onlyvisible --name "Smart ResCafe" | head -1').trim(); } catch {} if (!wid) await sleep(300); }
x(`xdotool windowsize ${wid} ${W} ${H}`); x(`xdotool windowmove ${wid} 0 0`);
await sleep(1200);
await rec.js(`(async () => { const r = await api('/login', { method: 'POST', body: { userId: 1, pin: '1234' } }); S.token = r.token; S.user = r.user; sessionStorage.setItem('srcf_token', r.token); await boot(); go('#/home'); })()`);
await sleep(2000);
console.log('EXPENSE btns', await rec.js(`JSON.stringify([...document.querySelectorAll('[data-act="new-expense"]')].map(e=>({vis: e.offsetParent!==null, txt: e.innerText.trim()})))`));
console.log('CLICK', await rec.js(`(() => { const b=[...document.querySelectorAll('[data-act="new-expense"]')].find(e=>e.offsetParent!==null); if(!b) return 'none'; b.click(); return 'clicked'; })()`));
await sleep(1500);
console.log('MODAL', await rec.js(`JSON.stringify({modal: !!document.querySelector('.modal,.sheet,[role=dialog]'), inputs: [...document.querySelectorAll('input')].filter(e=>e.offsetParent!==null).map(e=>e.placeholder)})`));
console.log('SHIFT', await rec.js(`JSON.stringify([...document.querySelectorAll('[data-act="close-shift"]')].map(e=>({vis: e.offsetParent!==null})))`));
console.log('SETTINGS', await rec.js(`(async () => { await screenSettings('backup'); await new Promise(r=>setTimeout(r,1200)); const act=document.querySelector('[data-tab].active,.tab.active'); return JSON.stringify({active: act?act.innerText.trim():'none', hasRestore: !!document.querySelector('#restore-file')}); })()`));
try { child.kill('SIGKILL'); } catch {}
try { execSync('pkill -f linux-unpacked/smartrescafe'); } catch {}
await stopScreen();
process.exit(0);
