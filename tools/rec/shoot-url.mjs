// Full-page screenshots of a live URL at a given width: node shoot-url.mjs <url> <width> <prefix> [mobile]
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const [url, widthArg, prefix, mobileArg] = process.argv.slice(2);
const W = Number(widthArg || 1440);
const MOBILE = mobileArg === 'mobile';
const OUT = path.join(path.resolve(import.meta.dirname, '..', '..'), 'shots');
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const chrome = spawn('/usr/bin/google-chrome', [
  '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
  '--force-device-scale-factor=1', `--window-size=${W},1200`, '--remote-debugging-port=9577', 'about:blank',
], { stdio: 'ignore' });
await sleep(2500);

const list = await fetch('http://127.0.0.1:9577/json').then((r) => r.json());
const page = list.find((t) => t.type === 'page');
const { WebSocket } = await import('ws');
const ws = new WebSocket(page.webSocketDebuggerUrl, { perMessageDeflate: false, maxPayload: 256 * 1024 * 1024 });
await new Promise((res) => ws.on('open', res));
let id = 0; const pending = new Map();
ws.on('message', (raw) => { const m = JSON.parse(raw.toString()); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const js = async (expr) => (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })).result.result.value;

await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: W, height: 1000, deviceScaleFactor: 1, mobile: MOBILE });
await send('Page.navigate', { url });
await sleep(6000);
await js('document.fonts.ready.then(() => true)');
// scroll through once so lazy content loads, then back to the top
const h0 = await js('Math.ceil(document.documentElement.scrollHeight)');
for (let y = 0; y < h0; y += 800) { await js(`window.scrollTo(0, ${y})`); await sleep(220); }
await js('window.scrollTo(0, 0)');
await sleep(1500);
const h = await js('Math.ceil(document.documentElement.scrollHeight)');
const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width: W, height: h, scale: 1 } });
const file = path.join(OUT, `${prefix}-${W}.png`);
fs.writeFileSync(file, Buffer.from(shot.result.data, 'base64'));
console.log(W + 'x' + h, file);
chrome.kill('SIGKILL');
process.exit(0);
