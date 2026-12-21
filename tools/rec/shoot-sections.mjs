import { spawn } from 'node:child_process';
import fs from 'node:fs';
const [url, prefix] = process.argv.slice(2);
const W = 1440, OUT = '/downloads/smartrescafe/shots';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chrome = spawn('/usr/bin/google-chrome', ['--headless=new','--disable-gpu','--hide-scrollbars','--window-size=' + W + ',1000','--remote-debugging-port=9579','about:blank'], { stdio: 'ignore' });
await sleep(2500);
const list = await fetch('http://127.0.0.1:9579/json').then((r) => r.json());
const page = list.find((t) => t.type === 'page');
const { WebSocket } = await import('ws');
const ws = new WebSocket(page.webSocketDebuggerUrl, { perMessageDeflate: false, maxPayload: 256 * 1024 * 1024 });
await new Promise((r) => ws.on('open', r));
let id = 0; const pend = new Map();
ws.on('message', (raw) => { const m = JSON.parse(raw.toString()); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } });
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const js = async (e) => (await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true })).result.result.value;
await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: W, height: 1000, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url });
await sleep(5000);
await js('document.fonts.ready.then(() => true)');
const spots = [
  ['01-hero', 0], ['02-video', '.panel'], ['03-about', '#about'], ['04-features', '#features'],
  ['05-features2', '#features', 900], ['06-install', '#install'], ['07-download', '#download'],
  ['08-faq', '#faq'], ['09-footer', 'footer', 120],
];
for (const [name, sel, extra = 0] of spots) {
  const y = typeof sel === 'number' ? sel : await js(`(() => { const e = document.querySelector('${sel}'); return e ? Math.round(e.getBoundingClientRect().top + window.scrollY) : 0; })()`);
  await js(`window.scrollTo(0, ${y + extra})`);
  await sleep(700);
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(`${OUT}/${prefix}-${name}.png`, Buffer.from(shot.result.data, 'base64'));
  console.log(name, 'y=' + (y + extra));
}
chrome.kill('SIGKILL');
process.exit(0);
