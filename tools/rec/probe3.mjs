import { Rec, startScreen, stopScreen } from './recorder.mjs';
const routes = ['home','tables','kitchen','menu','purchases','customers','delivery','reservations','reports','audit','license','receipt-designer','devices','staff','orders'];
const { prof } = await startScreen();
const rec = new Rec({ port: 4392, dbFile: '/tmp/probe3.db', profile: prof });
await rec.boot('#/home');
const out = {};
for (const r of routes) {
  await rec.goto('#/' + r, 1300);
  out[r] = await rec.js(`(() => {
    const m = document.querySelector('.main') || document.querySelector('#app main');
    if (!m) return {err:'no main'};
    const els = [...m.querySelectorAll('*')].filter(e => {
      const b = e.getBoundingClientRect();
      if (!(b.width > 4 && b.height > 4)) return false;
      const t = (e.innerText||'').trim();
      return /^(BUTTON|INPUT|SELECT|TEXTAREA)$/.test(e.tagName) || (e.children.length <= 2 && t && t.length < 40 && /card|tile|row|cell|item|pill|tab/i.test(e.className||''));
    });
    return els.slice(0, 60).map(e => (e.tagName.toLowerCase() + '.' + String(e.className||'').split(' ')[0] + '|' + (e.innerText||e.getAttribute('placeholder')||e.type||'').trim().replace(/\\s+/g,' ').slice(0,26)));
  })()`);
}
console.log(JSON.stringify(out, null, 1));
await rec.shutdown(); await stopScreen(); process.exit(0);
