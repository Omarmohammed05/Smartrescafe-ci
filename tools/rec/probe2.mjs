import { Rec, startScreen, stopScreen } from './recorder.mjs';
const routes = ['pos','tables','kitchen','menu','purchases','customers','delivery','reservations','reports','audit','staff','devices','license','receipt-designer','orders'];
const { prof } = await startScreen();
const rec = new Rec({ port: 4391, dbFile: '/tmp/probe2.db', profile: prof });
await rec.boot('#/home');
const out = {};
for (const r of routes) {
  await rec.goto('#/' + r, 1200);
  out[r] = await rec.js(`(() => {
    const main = [...document.querySelectorAll('#app > *')].find(e => !e.matches('aside,header,nav'));
    const txt = (main ? main.innerText : '').replace(/\\s+/g,' ').slice(0, 420);
    const kids = main ? [...main.querySelectorAll('*')].slice(0,0) : [];
    const cls = main ? [...new Set([...main.querySelectorAll('*')].map(e => e.className).filter(c => typeof c === 'string' && c))].slice(0, 22) : [];
    return { txt, cls };
  })()`);
}
console.log(JSON.stringify(out, null, 1));
await rec.shutdown(); await stopScreen(); process.exit(0);
