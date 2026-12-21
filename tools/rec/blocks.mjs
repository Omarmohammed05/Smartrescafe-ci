// Records the explainer blocks at 1440x810, full app window, one action each.
// BLOCKS=3,4,5 runs only those; default runs the batch listed in BATCH.
import fs from 'node:fs';
import { Rec, startScreen, stopScreen, sleep, x } from './recorder.mjs';

const OUT = '/downloads/blocks';
fs.mkdirSync(OUT, { recursive: true });

const { prof } = await startScreen();
const rec = new Rec({ port: 4523, dbFile: '/tmp/day-demo.db', profile: prof });
await rec.boot('#/home');
const login = async (id = 1, pin = '1234') => {
  await rec.js(`(async () => { const r = await api('/login', { method: 'POST', body: { userId: ${id}, pin: '${pin}' } }); S.token = r.token; S.user = r.user; sessionStorage.setItem('srcf_token', r.token); await boot(); go('#/home'); })()`);
  await sleep(1800);
};
await login();

// each block: hash, seconds on screen (line length + 2), and the single action
const B = {
  3: { hash: null, secs: 10, action: async () => {
    await rec.js(`sessionStorage.clear(); location.hash=''; location.reload()`);
    await sleep(3000);
    await rec.clickText('كاشيرا', { tag: 'button' }).catch(async () => {
      const r = await rec.js(`(() => { const b=[...document.querySelectorAll('button')].find(e=>e.innerText.includes('كاشيرا')); if(!b) return null; const r=b.getBoundingClientRect(); return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}; })()`);
      if (r) await rec.click(r.x, r.y);
    });
    await sleep(900);
    await rec.type('3333', { delay: 220 });
    await sleep(500);
    await rec.key('Return');
    await sleep(1600);
  } },
  4: { hash: '#/home', secs: 11, action: async () => {
    const r = await rec.js(`(() => { const c=[...document.querySelectorAll('*')].find(e=>/غير مدفوعة/.test(e.innerText||'') && e.children.length<3); const b=c?c.getBoundingClientRect():null; return b?{x:Math.round(b.left),y:Math.round(b.top+b.height/2),w:Math.round(b.width)}:null; })()`);
    if (r) { await rec.move(r.x + r.w, r.y, { steps: 30, ms: 1800 }); await sleep(600); await rec.move(r.x, r.y, { steps: 30, ms: 1800 }); }
    await sleep(3000);
  } },
  5: { hash: '#/license', secs: 10, action: async () => {
    const r = await rec.js(`(() => { const e=[...document.querySelectorAll('*')].find(e=>/كود الجهاز/.test(e.innerText||'') && e.children.length<2); if(!e) return null; const b=e.getBoundingClientRect(); return {x:Math.round(b.left+b.width/2),y:Math.round(b.top+b.height/2)}; })()`);
    if (r) { await rec.move(r.x, r.y + 120, { steps: 24, ms: 1200 }); await rec.move(r.x, r.y, { steps: 24, ms: 1400 }); }
    await sleep(3600);
  } },
  6: { hash: '#/menu', secs: 11, action: async () => {
    await rec.clickText('صنف جديد');
    await sleep(1400);
    await rec.js(`(() => { const i=document.querySelector('.modal input, dialog input, .sheet input'); if(i) i.focus(); return !!i; })()`);
    await rec.type('كابتشينو دوبل', { delay: 70 });
    await sleep(700);
    const save = await rec.js(`(() => { const b=[...document.querySelectorAll('button')].find(e=>/^حفظ|^إضافة$|^أضف/.test(e.innerText.trim())); if(!b) return null; const r=b.getBoundingClientRect(); return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2),t:b.innerText.trim()}; })()`);
    if (save) { await rec.move(save.x, save.y, { steps: 20, ms: 900 }); await sleep(400); await rec.click(save.x, save.y); }
    await sleep(2200);
  } },
  7: { hash: '#/buy', secs: 11, action: async () => {
    const r = await rec.js(`(() => { const row=[...document.querySelectorAll('tbody tr')][0]; if(!row) return null; const b=row.getBoundingClientRect(); return {x:Math.round(b.left+b.width*0.7),y:Math.round(b.top+b.height/2)}; })()`);
    if (r) { await rec.click(r.x, r.y); await sleep(1500); }
    await sleep(3500);
  } },
  9: { hash: '#/tables', secs: 11, action: async () => {
    const r = await rec.js(`(() => { const t=[...document.querySelectorAll('.table-tile,.tile,.table,button')].find(e=>/مشغول|طاولة/.test(e.innerText||'') && e.getBoundingClientRect().width>60); if(!t) return null; const b=t.getBoundingClientRect(); return {x:Math.round(b.left+b.width/2),y:Math.round(b.top+b.height/2)}; })()`);
    if (r) { await rec.move(r.x, r.y, { steps: 20, ms: 1000 }); await sleep(400); x('xdotool click 3'); await sleep(1200); }
    const mi = await rec.js(`(() => { const b=[...document.querySelectorAll('*')].find(e=>e.innerText && e.innerText.trim()==='فتح الطلب' && e.children.length===0); if(!b) return null; const r=b.getBoundingClientRect(); return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}; })()`);
    if (mi) { await rec.move(mi.x, mi.y, { steps: 18, ms: 900 }); await sleep(1200); }
    await sleep(2600);
  } },
  10: { hash: '#/orders', secs: 10, action: async () => {
    const r = await rec.js(`(() => { const b=[...document.querySelectorAll('button')].find(e=>/^فتح|^استكمال/.test(e.innerText.trim())); if(!b) return null; const r=b.getBoundingClientRect(); return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}; })()`);
    if (r) { await rec.move(r.x, r.y, { steps: 20, ms: 900 }); await sleep(400); await rec.click(r.x, r.y); await sleep(2000); }
    await sleep(3000);
  } },
  11: { hash: '#/pos', secs: 12, action: async () => {
    await sleep(1200);
    const s = await rec.js(`(() => { const i=document.querySelector('.pos input, #pos-search, input[type=search], .search input'); if(!i) return null; i.focus(); const r=i.getBoundingClientRect(); return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}; })()`);
    if (s) { await rec.click(s.x, s.y); await rec.type('شاي', { delay: 120 }); await sleep(1000); await rec.key('Return'); await sleep(1200); }
    await rec.key('F4');
    await sleep(2500);
  } },
  12: { hash: '#/kitchen', secs: 11, action: async () => { await sleep(9000); } },
};

const want = (process.env.BLOCKS || '').split(',').filter(Boolean).map(Number);
const list = want.length ? want : [4, 5, 6, 7, 9, 10, 11, 12, 3];
const manifest = [];
for (const n of list) {
  const b = B[n];
  if (!b) { console.log('no block', n); continue; }
  if (b.hash) { await rec.goto(b.hash, 1400); }
  const file = `${OUT}/block-${String(n).padStart(2, '0')}.mp4`;
  await rec.startCapture(file);
  const t0 = Date.now();
  try { await b.action(); } catch (e) { console.log('action error', n, e.message); }
  const left = b.secs * 1000 - (Date.now() - t0);
  if (left > 0) await sleep(left);
  const out = await rec.stopCapture();
  manifest.push({ block: n, file, seconds: Number(out.seconds.toFixed(1)) });
  console.log('REC', n, out.seconds.toFixed(1) + 's', file);
}
fs.writeFileSync(`${OUT}/manifest.json`, JSON.stringify(manifest, null, 2));
await rec.shutdown(); await stopScreen(); process.exit(0);
