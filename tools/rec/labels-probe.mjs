import { Rec, startScreen, stopScreen, sleep } from './recorder.mjs';
const { prof } = await startScreen();
const rec = new Rec({ port: 4522, dbFile: '/tmp/day-demo.db', profile: prof });
await rec.boot('#/home');
await rec.js(`(async () => { const r = await api('/login', { method: 'POST', body: { userId: 1, pin: '1234' } }); S.token = r.token; S.user = r.user; sessionStorage.setItem('srcf_token', r.token); await boot(); go('#/home'); })()`);
await sleep(1800);
for (const [name, hash] of [['menu','#/menu'],['buy','#/buy'],['tables','#/tables'],['orders','#/orders'],['pos','#/pos'],['kitchen','#/kitchen'],['staff','#/staff'],['reports','#/reports']]) {
  await rec.goto(hash, 1300);
  const out = await rec.js(`JSON.stringify({buttons: [...document.querySelectorAll('button,.btn')].map(b=>b.innerText.trim()).filter(Boolean).slice(0,18), rows: [...document.querySelectorAll('tbody tr')].slice(0,2).map(r=>r.innerText.replace(/\\s+/g,' ').slice(0,80))})`);
  console.log(name, '::', out);
}
await rec.shutdown(); await stopScreen(); process.exit(0);
