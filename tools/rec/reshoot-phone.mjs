// Re-shoots the four phone/assistant scenes with the frame built before capture starts.
import fs from 'node:fs';
import path from 'node:path';
import { Rec, startScreen, stopScreen, sleep } from './recorder.mjs';

const still = 2000;
const ROOT = path.resolve(import.meta.dirname, '..', '..');
const CLIPS = path.join(ROOT, 'clips');

async function tap(rec, xy, { ms = 600 } = {}) {
  if (!xy) return;
  await rec.move(xy[0], xy[1], { steps: 22, ms });
  await sleep(180);
  await rec.click(xy[0], xy[1]);
}

async function phoneStage(rec, hash, { w = 566, h = 1030, zoom = 1.0 } = {}) {
  const url = `http://127.0.0.1:${rec.port}/?t=${rec.token}${hash}`;
  await rec.js(`(() => {
    document.documentElement.innerHTML = \`<head><meta charset="utf-8"><style>
      html,body{margin:0;height:100%;background:#0B0F14;overflow:hidden}
      .stage{position:fixed;inset:0;display:grid;place-items:center}
      .phone{position:relative;width:${w}px;height:${h}px;border-radius:58px;background:#1b1f27;box-shadow:0 0 0 2px #2b3240 inset,0 40px 80px rgba(0,0,0,.6);padding:14px}
      .screen{width:100%;height:100%;border-radius:46px;overflow:hidden;background:#fff;position:relative}
      iframe{width:100%;height:100%;border:0;display:block}
      .notch{position:absolute;top:22px;left:50%;transform:translateX(-50%);width:120px;height:26px;border-radius:16px;background:#12151b;z-index:3}
    </style></head><body><div class="stage"><div class="phone"><div class="notch"></div><div class="screen"><iframe src="${url}"></iframe></div></div></div></body>\`;
    return true;
  })()`);
  await sleep(3200);
  await rec.js(`(() => {
    const f = document.querySelector('iframe');
    const d = f && f.contentDocument;
    if (!d) return false;
    const st = d.createElement('style');
    st.textContent = '.sidebar,.rail{display:none!important}#app,.shell,.app{display:block!important;width:100%!important;max-width:none!important;min-width:0!important}.main{display:block!important;width:100%!important;max-width:none!important;padding:8px!important;margin:0!important}.topbar{padding:6px 8px!important}html,body{width:100%!important;background:#fff!important}*{max-width:100%!important;box-sizing:border-box}';
    d.head.appendChild(st);
    d.body.style.zoom = '${zoom}';
    return true;
  })()`);
  await sleep(1200);
}

const JOBS = [
  { n: 19, start: '#/home', prep: (rec) => phoneStage(rec, '#/home') },
  { n: 21, start: '#/menu', prep: (rec) => phoneStage(rec, '#/menu') },
  { n: 22, start: '#/kitchen', prep: (rec) => phoneStage(rec, '#/kitchen') },
  { n: 23, start: '#/buy', prep: async (rec) => {
      await rec.js(`document.body.style.zoom = '1.3'`);
      await sleep(900);
      const xy = await rec.js(`(() => { const e = document.getElementById('assist-fab'); if (!e) return null; const r = e.getBoundingClientRect(); return [Math.round(r.left+r.width/2), Math.round(r.top+r.height/2)]; })()`);
      await tap(rec, xy, { ms: 700 });
      await sleep(1800);
    } },
];

const { prof } = await startScreen();
for (const job of JOBS) {
  const file = path.join(CLIPS, `shot-${String(job.n).padStart(2, '0')}.mp4`);
  const rec = new Rec({ port: 4400 + job.n, dbFile: `/tmp/rec-${job.n}.db`, profile: prof });
  try {
    await rec.boot(job.start);
    await job.prep(rec);
    await sleep(800);
    await rec.startCapture(file);
    await sleep(still);
    await rec.move(960, 480, { steps: 24, ms: 900 });
    await sleep(700);
    await rec.move(960, 760, { steps: 18, ms: 700 });
    await sleep(still);
    const info = await rec.stopCapture();
    console.log(`shot-${String(job.n).padStart(2, '0')}.mp4`, info.seconds.toFixed(1) + 's');
  } catch (e) {
    console.log('scene', job.n, 'FAILED:', e.message.slice(0, 200));
  } finally {
    await rec.shutdown();
  }
}
await stopScreen();
process.exit(0);
