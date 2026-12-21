import { spawn } from 'node:child_process';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const server = spawn('python3', ['-m','http.server','4488','--bind','127.0.0.1'], { cwd: 'site-redesign', stdio: 'ignore' });
await sleep(800);
const chrome = spawn('/usr/bin/google-chrome', ['--headless=new','--disable-gpu','--hide-scrollbars','--window-size=1440,1000','--remote-debugging-port=9566','about:blank'], { stdio: 'ignore' });
await sleep(2200);
const list = await fetch('http://127.0.0.1:9566/json').then(r => r.json());
const page = list.find(t => t.type === 'page');
const { WebSocket } = await import('ws');
const ws = new WebSocket(page.webSocketDebuggerUrl, { perMessageDeflate: false });
await new Promise(r => ws.on('open', r));
let id = 0; const pend = new Map();
ws.on('message', raw => { const m = JSON.parse(raw.toString()); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } });
const send = (method, params={}) => new Promise(res => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const js = async e => (await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true })).result.result.value;
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
for (const p of ['e','d']) {
  await send('Page.navigate', { url: `http://127.0.0.1:4488/${p}/index.html` });
  await sleep(1500);
  const out = await js(`(() => {
    const h = document.querySelector('h1').getBoundingClientRect();
    const w = document.querySelector('.wrap').getBoundingClientRect();
    return {page:p='${p}', h1:[Math.round(h.left),Math.round(h.right),Math.round(h.width)], wrap:[Math.round(w.left),Math.round(w.right)], scrollW:document.documentElement.scrollWidth, clientW:document.documentElement.clientWidth, bodyDir:getComputedStyle(document.body).direction};
  })()`);
  console.log(JSON.stringify(out));
}
chrome.kill('SIGKILL'); server.kill('SIGKILL'); process.exit(0);
