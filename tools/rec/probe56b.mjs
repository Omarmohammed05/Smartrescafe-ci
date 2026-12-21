// Probe: with the seeded demo day already in /tmp/scene56b.db, look at the tables floor and
// the kitchen queue at a few zoom levels and save PNGs so framing can be judged before shooting.
import { Rec, startScreen, stopScreen, sleep, x } from './recorder.mjs';
const { prof } = await startScreen();
const rec = new Rec({ port: 4494, dbFile: '/tmp/scene56b.db', profile: prof });
await rec.boot('#/tables');
const shot = (f) => x(`scrot -o /downloads/${f}`);
await sleep(2000);
console.log('AREAS', await rec.js(`[...document.querySelectorAll('[data-area]')].map(e=>e.dataset.area).join(',')`));
for (const z of ['1', '1.25', '1.45']) {
  await rec.js(`document.body.style.zoom='${z}'; 'ok'`);
  await sleep(900);
  const info = await rec.js(`(() => { const t=[...document.querySelectorAll('.ttile')]; const rows=new Set(t.map(e=>Math.round(e.getBoundingClientRect().top))); return {zoom:'${z}', tiles:t.length, rows:rows.size, bottom:Math.max(...t.map(e=>e.getBoundingClientRect().bottom))|0}; })()`);
  console.log('TABLES', JSON.stringify(info));
  await shot(`probe-tables-z${z}.png`);
}
// the busiest area by tile count
const best = await rec.js(`(() => {
  const tabs=[...document.querySelectorAll('[data-area]')];
  return tabs.map(t=>t.dataset.area).join('|');
})()`);
console.log('TABS', best);
for (const area of best.split('|')) {
  await rec.js(`[...document.querySelectorAll('[data-area]')].find(e=>e.dataset.area===${JSON.stringify(area)}).click(); 'ok'`);
  await sleep(1200);
  const n = await rec.js(`(() => { const t=[...document.querySelectorAll('.ttile')]; const rows=new Set(t.map(e=>Math.round(e.getBoundingClientRect().top))); return {area:${JSON.stringify(area)}, tiles:t.length, rows:rows.size, busy:t.filter(e=>e.className.includes('occupied')).length}; })()`);
  console.log('AREA', JSON.stringify(n));
  await shot(`probe-area-${area}.png`);
}
await rec.goto('#/kitchen', 2200);
for (const z of ['1', '1.22', '1.4']) {
  await rec.js(`document.body.style.zoom='${z}'; 'ok'`);
  await sleep(900);
  const info = await rec.js(`(() => { const c=[...document.querySelectorAll('.kcol')].map(e=>({w:Math.round(e.getBoundingClientRect().width), cards:e.querySelectorAll('.kticket').length, bottom:Math.round(e.getBoundingClientRect().bottom)})); return {zoom:'${z}', cols:c, vh:innerHeight}; })()`);
  console.log('KITCHEN', JSON.stringify(info));
  await shot(`probe-kitchen-z${z}.png`);
}
await rec.shutdown(); await stopScreen(); process.exit(0);
