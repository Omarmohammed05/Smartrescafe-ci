// Records one or more scenes: node tools/rec/run.mjs 1 2 3
import fs from 'node:fs';
import path from 'node:path';
import { Rec, startScreen, stopScreen, sleep } from './recorder.mjs';
import { SCENES as RAW } from './scenes.mjs';
const SCENES = RAW.filter(Boolean);

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const CLIPS = path.join(ROOT, 'clips');
fs.mkdirSync(CLIPS, { recursive: true });

const args = process.argv.slice(2);
const want = args.length ? args.map(Number) : SCENES.map((s) => s.n);

const { prof } = await startScreen();
for (const n of want) {
  const scene = SCENES.find((s) => s.n === n);
  if (!scene) { console.log('no scene', n); continue; }
  const file = path.join(CLIPS, `shot-${String(n).padStart(2, '0')}.mp4`);
  const dbFile = path.join('/tmp', `rec-${n}.db`);
  const rec = new Rec({ port: 4300 + n, dbFile, profile: prof });
  try {
    await rec.boot(scene.start || '#/home');
    if (scene.prepare) await scene.prepare(rec);
    await sleep(700);
    await rec.startCapture(file);
    await scene.run(rec);
    const info = await rec.stopCapture();
    console.log(`shot-${String(n).padStart(2, '0')}.mp4`, info.seconds.toFixed(1) + 's');
  } catch (e) {
    console.log('scene', n, 'FAILED:', e.message);
    try { await rec.stopCapture(); } catch {}
  } finally {
    await rec.shutdown();
  }
}
await stopScreen();
process.exit(0);
