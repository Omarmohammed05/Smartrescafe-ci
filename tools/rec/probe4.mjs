import { Rec, startScreen, stopScreen, sleep } from './recorder.mjs';
const { prof } = await startScreen();
const rec = new Rec({ port: 4393, dbFile: '/tmp/probe4.db', profile: prof });
await rec.boot('#/tables');
// open a free table
const tile = await rec.js(`(() => { const els=[...document.querySelectorAll('.main *')].filter(e=>e.offsetParent&&/tile|table|card/i.test(e.className||'')&&/طاولة/.test(e.innerText||'')); const e=els[0]; if(!e) return null; const r=e.getBoundingClientRect(); return [Math.round(r.left+r.width/2),Math.round(r.top+r.height/2),(e.innerText||'').trim().slice(0,30)]; })()`);
console.log('tile', JSON.stringify(tile));
if (tile) { await rec.click(tile[0], tile[1]); await sleep(1800); }
const sig = await rec.js(`(() => {
  const vis = e => e.offsetParent !== null;
  const btn = [...document.querySelectorAll('button')].filter(vis).map(e => (e.innerText||'').trim().replace(/\\s+/g,' ').slice(0,26)).filter(Boolean);
  const tabs = [...document.querySelectorAll('.tab, .tabs *')].filter(vis).map(e => (e.innerText||'').trim().slice(0,20)).filter(Boolean);
  return { hash: location.hash, btn: btn.slice(0,60), tabs: tabs.slice(0,12), text: (document.querySelector('.main')||document.body).innerText.replace(/\\s+/g,' ').slice(0,500) };
})()`);
console.log(JSON.stringify(sig, null, 1));
await rec.shutdown(); await stopScreen(); process.exit(0);
