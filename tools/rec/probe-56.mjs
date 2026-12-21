import { Rec, startScreen, stopScreen, sleep } from './recorder.mjs';
const { prof } = await startScreen();
const rec = new Rec({ port: 4490, dbFile: '/tmp/scene56.db', profile: prof });
await rec.boot('#/tables');
await sleep(1500);
console.log('TABLES TEXT:', (await rec.js('document.body.innerText')).replace(/\n+/g,' | ').slice(0,900));
const r = await rec.js(`(() => {
  const els=[...document.querySelectorAll('div,button')].filter(e=>/مشغول|طاولة/.test(e.innerText||'')&&e.offsetParent!==null);
  const el=els.find(e=>(e.className||'').toString().includes('table'))||els[0];
  if(!el) return null; const b=el.getBoundingClientRect(); return {x:Math.round(b.left+b.width/2),y:Math.round(b.top+b.height/2),cls:(el.className||'').toString(),txt:(el.innerText||'').trim().slice(0,60)};
})()`);
console.log('TABLE EL:', JSON.stringify(r));
if (r) { await rec.move(r.x, r.y); await sleep(300); await rec.rightClickText(r.txt.split('\n')[0], {tag:'div'}); await sleep(900);
  console.log('MENU TEXT:', (await rec.js('document.body.innerText')).replace(/\n+/g,' | ').slice(0,700)); }
await rec.key('Escape'); await sleep(400);
await rec.goto('#/kitchen', 2500);
console.log('KITCHEN TEXT:', (await rec.js('document.body.innerText')).replace(/\n+/g,' | ').slice(0,900));
console.log('KITCHEN BUTTONS:', JSON.stringify(await rec.js(`[...document.querySelectorAll('button')].map(b=>b.innerText.trim()).filter(Boolean).slice(0,40)`)));
await rec.shutdown(); await stopScreen(); process.exit(0);
