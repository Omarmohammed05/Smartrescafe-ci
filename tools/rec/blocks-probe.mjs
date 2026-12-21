// Visit every screen the shot list needs, at the film's size, and photograph it so the state
// can be checked before anything is recorded.
import fs from 'node:fs';
import { Rec, startScreen, stopScreen, sleep } from './recorder.mjs';
const { prof } = await startScreen();
const rec = new Rec({ port: 4521, dbFile: '/tmp/day-demo.db', profile: prof });
await rec.boot('#/home');
await rec.js(`(async () => { const r = await api('/login', { method: 'POST', body: { userId: 1, pin: '1234' } }); S.token = r.token; S.user = r.user; sessionStorage.setItem('srcf_token', r.token); await boot(); go('#/home'); })()`);
await sleep(2000);
const screens = [['home','#/home'],['menu','#/menu'],['buy','#/buy'],['tables','#/tables'],['orders','#/orders'],['pos','#/pos'],['kitchen','#/kitchen'],['purchases','#/purchases'],['customers','#/customers'],['staff','#/staff'],['delivery','#/delivery'],['reservations','#/reservations'],['reports','#/reports'],['audit','#/audit'],['devices','#/devices'],['designer','#/receipt-designer'],['license','#/license'],['settings','#/settings']];
fs.mkdirSync('/downloads/probe', { recursive: true });
for (const [name, hash] of screens) {
  await rec.goto(hash, 1400);
  const shot = await rec.send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(`/downloads/probe/${name}.png`, Buffer.from(shot.result.data, 'base64'));
  const txt = (await rec.js('document.body.innerText')).replace(/\s+/g, ' ').slice(0, 150);
  console.log(name, '::', txt);
}
await rec.shutdown(); await stopScreen(); process.exit(0);
