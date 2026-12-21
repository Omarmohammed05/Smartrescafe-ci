// Scene 25: the live site, ~15s. Hero first, then a smooth scroll to the download card and a
// long hold with the pointer over the Windows row and then the macOS rows.
import path from 'node:path';
import { Rec, startScreen, stopScreen, sleep } from './recorder.mjs';
const ROOT = path.resolve(import.meta.dirname, '..', '..');
const { prof } = await startScreen();
const rec = new Rec({ port: 4426, dbFile: '/tmp/rec-25b.db', profile: prof });
await rec.boot('#/home');
await rec.send('Network.enable');
await rec.send('Network.clearBrowserCache');
await rec.js(`location.href = 'https://smartrescafe.pages.dev/?v=' + Date.now()`);
await sleep(7000);
await rec.js(`document.fonts.ready.then(() => true)`);
await sleep(1200);
await rec.js(`window.scrollTo(0,0); 'ok'`);
await sleep(600);
const geo = await rec.js(`(() => {
  const d = document.querySelector('#download');
  const rows = [...document.querySelectorAll('#download .dlrow')].map(e => { const b = e.getBoundingClientRect(); return {t: Math.round(b.top + scrollY), h: Math.round(b.height), label: (e.innerText || '').trim().replace(/\\n/g, ' / ').slice(0, 60)}; });
  const b = d.getBoundingClientRect();
  return { top: Math.round(b.top + scrollY), height: Math.round(b.height), vh: innerHeight, rows };
})()`);
console.log('GEO', JSON.stringify(geo));

await rec.startCapture(path.join(ROOT, 'clips', 'shot-25c.mp4'));
await sleep(900);
await rec.move(1240, 520, { steps: 18, ms: 800 });
await sleep(1100);
await rec.move(900, 660, { steps: 14, ms: 700 });
await sleep(900);
// smooth scroll so the download card sits just under the header
await rec.js(`(() => { const y = document.querySelector('#download').getBoundingClientRect().top + scrollY - 70; window.scrollTo({ top: y, behavior: 'smooth' }); return Math.round(y); })()`);
await sleep(1000);
const after = await rec.js(`(() => { const r=[...document.querySelectorAll('#download .dlrow')].map(e=>{const b=e.getBoundingClientRect();return {y:Math.round(b.top+b.height/2), x:Math.round(b.left+b.width/2), label:(e.innerText||'').trim().split(String.fromCharCode(10))[0]};}); return r; })()`);
console.log('ROWS-IN-VIEW', JSON.stringify(after));
const win = after[0];
const macArm = after[1];
if (win) { await rec.move(win.x - 240, win.y + 150, { steps: 14, ms: 700 }); await sleep(400); await rec.move(win.x, win.y, { steps: 16, ms: 800 }); }
await sleep(2600);
if (macArm) { await rec.move(macArm.x, macArm.y, { steps: 12, ms: 700 }); }
await sleep(1400);
if (macArm) { await rec.move(macArm.x + 40, macArm.y + 66, { steps: 8, ms: 400 }); }
await sleep(1000);
const info = await rec.stopCapture();
console.log('shot-25b.mp4', info.seconds.toFixed(1) + 's');
await rec.shutdown(); await stopScreen(); process.exit(0);
