// Full-page screenshots of the redesign pages at 1440 wide.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const DIR = path.join(ROOT, process.env.SITE_DIR || 'site-redesign');
const OUT = path.join(ROOT, 'shots');
const PORT = 4477;
const W = 1440;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(OUT, { recursive: true });

const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: DIR, stdio: 'ignore' });
await sleep(900);
const chrome = spawn('/usr/bin/google-chrome', [
  '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
  '--force-device-scale-factor=1', `--window-size=${W},1200`,
  '--remote-debugging-port=9555', 'about:blank',
], { stdio: 'ignore' });
await sleep(2500);

const list = await fetch('http://127.0.0.1:9555/json').then((r) => r.json());
const page = list.find((t) => t.type === 'page');
const { WebSocket } = await import('ws');
const ws = new WebSocket(page.webSocketDebuggerUrl, { perMessageDeflate: false, maxPayload: 128 * 1024 * 1024 });
await new Promise((res) => ws.on('open', res));
let id = 0;
const pending = new Map();
ws.on('message', (raw) => {
  const m = JSON.parse(raw.toString());
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
});
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const js = async (expr) => (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })).result.result.value;

await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: W, height: 1000, deviceScaleFactor: 1, mobile: false });

const which = process.argv.slice(2);
for (const name of which.length ? which : ['a', 'b', 'c']) {
  await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/${name}/index.html` });
  await sleep(1400);
  await js('document.fonts.ready.then(() => true)');
  await sleep(600);
  const h = await js('Math.ceil(document.documentElement.scrollHeight)');
  const shot = await send('Page.captureScreenshot', {
    format: 'png', captureBeyondViewport: true,
    clip: { x: 0, y: 0, width: W, height: h, scale: 1 },
  });
  const file = path.join(OUT, `${process.env.SHOT_PREFIX || 'redesign'}-${name}.png`);
  fs.writeFileSync(file, Buffer.from(shot.result.data, 'base64'));
  console.log(name, W + 'x' + h, file);
}

chrome.kill('SIGKILL');
server.kill('SIGKILL');
process.exit(0);
