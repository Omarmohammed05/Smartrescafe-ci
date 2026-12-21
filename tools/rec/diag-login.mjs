// What does the packaged app say when it opens on the login screen?
// Captures every renderer exception and console error for the first seconds, with a screenshot.
import fs from 'node:fs';
import { spawn } from 'node:child_process';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DEV = process.env.DIAG_DEV === '1';
const BIN = DEV ? '/downloads/smartrescafe/node_modules/.bin/electron' : '/downloads/smartrescafe/dist/linux-unpacked/smartrescafe';
const ARGS = DEV ? ['/downloads/smartrescafe', '--no-sandbox', '--remote-debugging-port=9351'] : ['--no-sandbox', '--remote-debugging-port=9351'];
const DATA = process.env.DIAG_DATA || '/tmp/diag-data';
fs.rmSync(DATA, { recursive: true, force: true });
fs.mkdirSync(DATA, { recursive: true });

const { startScreen } = await import('./recorder.mjs');
await startScreen();

const app = spawn(BIN, ARGS, { env: { ...process.env, DISPLAY: ':99', SRCF_DATA: DATA }, stdio: ['ignore', 'pipe', 'pipe'] });
let alog = ''; app.stdout.on('data', (d) => { alog += d; }); app.stderr.on('data', (d) => { alog += d; });

const { WebSocket } = await import('ws');
let ws = null;
const t0 = Date.now();
while (!ws && Date.now() - t0 < 60000) {
  try {
    const list = await fetch('http://127.0.0.1:9351/json', { signal: AbortSignal.timeout(1500) }).then((r) => r.json());
    const page = list.filter((t) => t.type === 'page')[0];
    if (page) {
      ws = new WebSocket(page.webSocketDebuggerUrl, { perMessageDeflate: false, maxPayload: 64 * 1024 * 1024 });
      await new Promise((res, rej) => { ws.on('open', res); ws.on('error', rej); });
    }
  } catch {}
  if (!ws) await sleep(400);
}
if (!ws) { console.log('NO TARGET', alog.slice(-800)); process.exit(1); }

let id = 0; const pend = new Map(); const events = [];
ws.on('message', (raw) => {
  const m = JSON.parse(raw.toString());
  if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); return; }
  if (m.method === 'Runtime.exceptionThrown') {
    const d = m.params.exceptionDetails;
    events.push({ t: Date.now() - t0, kind: 'exception', text: (d.exception && (d.exception.description || d.exception.value)) || d.text, url: d.url, line: d.lineNumber, col: d.columnNumber, stack: (d.stackTrace && d.stackTrace.callFrames || []).slice(0, 6).map((f) => `${f.functionName || '?'} ${f.url}:${f.lineNumber + 1}`) });
  }
  if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning', 'assert'].includes(m.params.type)) {
    events.push({ t: Date.now() - t0, kind: 'console.' + m.params.type, text: (m.params.args || []).map((a) => a.value ?? a.description ?? a.type).join(' ') });
  }
  if (m.method === 'Log.entryAdded' && ['error', 'warning'].includes(m.params.entry.level)) {
    events.push({ t: Date.now() - t0, kind: 'log.' + m.params.entry.level, text: m.params.entry.text, url: m.params.entry.url });
  }
});
const cmd = (method, params = {}) => new Promise((res) => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => (await cmd('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result?.result?.value;

await cmd('Runtime.enable'); await cmd('Log.enable'); await cmd('Page.enable');
await sleep(7000);
// press F2 on the login screen: the shortcut bar is supposed to do nothing before sign-in
await cmd('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'F2', code: 'F2', windowsVirtualKeyCode: 113, nativeVirtualKeyCode: 113 });
await cmd('Input.dispatchKeyEvent', { type: 'keyUp', key: 'F2', code: 'F2', windowsVirtualKeyCode: 113, nativeVirtualKeyCode: 113 });
await sleep(1200);
const afterF2 = {
  toasts: await ev(`[...document.querySelectorAll('#toast-root div')].map(t=>t.innerText).join(' | ')`),
  body: await ev(`document.body.innerText.replace(/\\s+/g,' ').slice(0,120)`),
  stack: await ev(`(() => { try { go('#/pos'); } catch(e) { return e.message; } return 'no throw'; })()`),
};
await sleep(600);

const shot = async (name) => { const r = await cmd('Page.captureScreenshot', { format: 'png' }); if (r.result?.data) fs.writeFileSync('/downloads/' + name + '.png', Buffer.from(r.result.data, 'base64')); };
await shot('diag-login');

const out = {
  afterF2,
  url: await ev('location.href'),
  hash: await ev('location.hash'),
  hasToken: await ev(`!!sessionStorage.getItem('srcf_token')`),
  boot: await ev(`typeof S !== 'undefined' ? JSON.stringify(S.boot === null ? 'null' : (S.boot ? Object.keys(S.boot) : 'undefined')) : 'no S'`),
  toasts: await ev(`[...document.querySelectorAll('.toast,.toast-root *')].map(t=>t.innerText).join(' | ')`),
  body: await ev(`document.body.innerText.replace(/\\s+/g,' ').slice(0,200)`),
  events,
  applog: alog.split('\n').filter(Boolean).slice(-15),
};
fs.writeFileSync('/tmp/diag-login.json', JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2).slice(0, 6000));
app.kill('SIGTERM');
await sleep(600);
process.exit(0);
