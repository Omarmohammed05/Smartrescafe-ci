import { Rec, startScreen, stopScreen, sleep } from './recorder.mjs';
const { prof } = await startScreen();
const rec = new Rec({ port: 4396, dbFile: '/tmp/rec-4.db', profile: prof });
await rec.boot('#/receipt-designer');
await sleep(1200);
await rec.js(`document.querySelector('[data-act="real"]').click()`);
await sleep(3000);
console.log('app page text:', JSON.stringify((await rec.js('document.body.innerText')).replace(/\s+/g,' ').slice(0,160)));
const list = await fetch(`http://127.0.0.1:${rec.port + 5000}/json`).then(r => r.json());
console.log('targets', list.map(t => t.type + ':' + t.url.slice(0, 60)).join(' | '));
const pop = list.find(t => t.type === 'page' && /api\/receipt/.test(t.url));
console.log('popup url', pop ? pop.url.replace(/t=[^&]+/, 't=<token>') : 'none');
if (pop) {
  const { WebSocket } = await import('ws');
  const ws = new WebSocket(pop.webSocketDebuggerUrl, { perMessageDeflate: false });
  await new Promise(r => ws.on('open', r));
  const out = await new Promise((res) => { ws.on('message', (raw) => { const m = JSON.parse(raw.toString()); if (m.id === 1) res(m.result.result.value); }); ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: 'document.body.innerText.slice(0,140)', returnByValue: true } })); });
  console.log('popup text:', JSON.stringify(out));
}
await rec.shutdown(); await stopScreen(); process.exit(0);
