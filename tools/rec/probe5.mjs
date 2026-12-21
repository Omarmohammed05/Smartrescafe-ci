import { Rec, startScreen, stopScreen, sleep } from './recorder.mjs';
const { prof } = await startScreen();
const rec = new Rec({ port: 4394, dbFile: '/tmp/probe5.db', profile: prof });
await rec.boot('#/menu');
await sleep(800);
const items = await rec.js(`[...document.querySelectorAll('.main *')].filter(e => e.offsetParent && /لاتيه/.test(e.innerText||'') && (e.innerText||'').length < 45).slice(0,3).map(e => e.tagName + '.' + String(e.className).split(' ')[0] + '|' + e.innerText.trim().slice(0,30))`);
console.log('items', JSON.stringify(items));
const xy = await rec.js(`(() => { const e = [...document.querySelectorAll('.main *')].filter(e => e.offsetParent && /لاتيه/.test(e.innerText||'') && (e.innerText||'').length < 45)[0]; if (!e) return null; const r = e.getBoundingClientRect(); return [Math.round(r.left+r.width/2), Math.round(r.top+r.height/2)]; })()`);
if (xy) { await rec.click(xy[0], xy[1]); await sleep(1500); }
const dlg = await rec.js(`(() => {
  const vis = e => e.offsetParent !== null;
  const btn = [...document.querySelectorAll('button')].filter(vis).map(e => (e.innerText||'').trim().replace(/\\s+/g,' ').slice(0,24)).filter(Boolean);
  const inp = [...document.querySelectorAll('input, select, textarea')].filter(vis).map(e => (e.getAttribute('placeholder')||e.name||e.type||'') + ':' + String(e.value||'').slice(0,10));
  const txt = document.body.innerText.replace(/\\s+/g,' ').slice(-600);
  return { btn: btn.slice(0,40), inp: inp.slice(0,20), txt };
})()`);
console.log('MENU DIALOG', JSON.stringify(dlg, null, 1));
await rec.goto('#/tables', 1200);
const d2 = await rec.js(`(() => { const e = [...document.querySelectorAll('button')].filter(e => e.offsetParent && /طلب دليفري/.test(e.innerText))[0]; if (!e) return null; const r = e.getBoundingClientRect(); return [Math.round(r.left+r.width/2), Math.round(r.top+r.height/2)]; })()`);
if (d2) { await rec.click(d2[0], d2[1]); await sleep(1200); }
const dd = await rec.js(`(() => {
  const vis = e => e.offsetParent !== null;
  return {
    btn: [...document.querySelectorAll('button')].filter(vis).map(e => (e.innerText||'').trim().slice(0,20)).filter(Boolean).slice(0,30),
    inp: [...document.querySelectorAll('input, select')].filter(vis).map(e => (e.getAttribute('placeholder')||e.name||e.type||'') + ':' + String(e.value||'').slice(0,8)).slice(0,12),
  };
})()`);
console.log('DELIVERY DIALOG', JSON.stringify(dd, null, 1));
await rec.shutdown(); await stopScreen(); process.exit(0);
