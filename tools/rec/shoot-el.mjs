// Element screenshot: node tools/rec/shoot-el.mjs site-full a "#install" shots/el.png 1440
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const [dirName, pageName, selector, outPath, widthArg] = process.argv.slice(2);
const DIR = path.join(ROOT, dirName);
const W = Number(widthArg || 1440);
const PORT = 4488;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: DIR, stdio: 'ignore' });
await sleep(800);
const chrome = spawn('/usr/bin/google-chrome', ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
  '--no-default-browser-check', '--force-device-scale-factor=1', `--window-size=${W},1000`, '--remote-debugging-port=9556', 'about:blank'], { stdio: 'ignore' });
await sleep(2200);
const list = await fetch('http://127.0.0.1:9556/json').then((r) => r.json());
const page = list.find((t) => t.type === 'page');
const { WebSocket } = await import('ws');
const ws = new WebSocket(page.webSocketDebuggerUrl, { perMessageDeflate: false, maxPayload: 128 * 1024 * 1024 });
await new Promise((res) => ws.on('open', res));
let id = 0; const pending = new Map();
ws.on('message', (raw) => { const m = JSON.parse(raw.toString()); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const js = async (e) => (await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true })).result.result.value;

await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: W, height: 1000, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/${pageName === '-' ? '' : pageName + '/'}index.html` });
await sleep(1400);
await js('document.fonts.ready.then(()=>true)');
const box = await js(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return null;
  const r = el.getBoundingClientRect(); return { x: r.left + window.scrollX, y: r.top + window.scrollY, width: r.width, height: r.height }; })()`);
if (!box) { console.log('no element', selector); process.exit(1); }
const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true,
  clip: { x: 0, y: Math.max(0, box.y - 40), width: W, height: Math.min(box.height + 80, 4000), scale: 1 } });
fs.writeFileSync(outPath, Buffer.from(shot.result.data, 'base64'));
console.log(outPath, Math.round(box.height));
chrome.kill('SIGKILL'); server.kill('SIGKILL');
process.exit(0);
