// Full-window captures of the restore panel: 1920 after a passing check, 1280 (laptop till)
// in the same state, and the refusal for a file that belongs to another shop.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { Rec, startScreen, stopScreen, sleep, x } from './recorder.mjs';
const require = createRequire(path.resolve(import.meta.dirname, '..', '..', 'package.json'));
const Database = require('better-sqlite3');

const { prof } = await startScreen();
const rec = new Rec({ port: 4515, dbFile: '/tmp/restore-shots.db', profile: prof });
await rec.boot('#/settings');
const base = `http://127.0.0.1:${rec.port}`;
const api = (p, opt = {}) => fetch(base + p + '?t=' + rec.token, { headers: { 'content-type': 'application/json' }, ...opt }).then((r) => r.json());
const bk = await api('/api/backup', { method: 'POST', body: '{}' });
const dir = path.resolve(import.meta.dirname, '..', '..', 'data', 'backups');
const other = 'smartrescafe-other-shop-test.db';
fs.copyFileSync(path.join(dir, bk.backup.file), path.join(dir, other));
const d = new Database(path.join(dir, other));
d.prepare("UPDATE settings SET value=? WHERE key='restaurant_name'").run('مطعم تاني');
d.close();

await rec.goto('#/settings', 1800);
const tab = await rec.rectByText('النسخ الاحتياطي', { tag: 'button' });
await rec.click(tab.x, tab.y);
await sleep(1600);
// the good copy is the one the app just made, not the decoy for another shop
await rec.js(`(() => { const s=document.querySelector('#restore-file'); if(!s) return 'no select'; const o=[...s.options].find(o=>!o.value.includes('other-shop')); if(!o) return 'none'; s.value=o.value; s.dispatchEvent(new Event('change')); return o.value; })()`);
await sleep(400);
const chk = await rec.rectByText('افحص الملف', { tag: 'button' });
await rec.click(chk.x, chk.y);
await sleep(2400);
x('scrot -o /downloads/restore-1920.png');

// the same screen at the width a laptop till uses
const wid = x('xdotool search --onlyvisible --name "Smart ResCafe" | head -1').trim();
console.log('WINDOW', wid);
if (wid) {
  x(`xdotool windowsize ${wid} 1280 800`);
  x(`xdotool windowmove ${wid} 0 0`);
  await sleep(1800);
  x('scrot -o -a 0,0,1280,800 /downloads/restore-1280.png');
  x(`xdotool windowsize ${wid} 1920 1080`);
  await sleep(1500);
}

// refusal: pick the copy that belongs to another shop and check it
await rec.js(`(() => { const s=document.querySelector('#restore-file'); if(!s) return 'no select'; const o=[...s.options].find(o=>o.value.includes('other-shop')); if(!o) return 'no option'; s.value=o.value; s.dispatchEvent(new Event('change')); return o.value; })()`);
await sleep(400);
const chk2 = await rec.rectByText('افحص الملف', { tag: 'button' });
await rec.click(chk2.x, chk2.y);
await sleep(2200);
x('scrot -o /downloads/restore-refusal.png');
fs.rmSync(path.join(dir, other), { force: true });
await rec.shutdown(); await stopScreen(); process.exit(0);
