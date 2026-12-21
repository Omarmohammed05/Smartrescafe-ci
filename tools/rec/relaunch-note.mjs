// What the till shows when the shell cannot restart itself: merge a copy, then a line telling
// him to close and reopen the program. Runs in Chrome, which has no srcf bridge, so this is
// exactly the no-restart path.
import path from 'node:path';
import { createRequire } from 'node:module';
import { Rec, startScreen, stopScreen, sleep, x } from './recorder.mjs';
const { prof } = await startScreen();
const rec = new Rec({ port: 4517, dbFile: '/tmp/relaunch-note.db', profile: prof });
await rec.boot('#/settings');
const base = `http://127.0.0.1:${rec.port}`;
const api = (p, opt = {}) => fetch(base + p + '?t=' + rec.token, { headers: { 'content-type': 'application/json' }, ...opt }).then((r) => r.json());
const bk = await api('/api/backup', { method: 'POST', body: '{}' });
await rec.goto('#/settings', 1800);
const tab = await rec.rectByText('النسخ الاحتياطي', { tag: 'button' });
await rec.click(tab.x, tab.y); await sleep(1600);
console.log('BRIDGE', await rec.js('typeof (window.srcf && window.srcf.relaunch)'));
await rec.js(`(() => { const s=document.querySelector('#restore-file'); if(!s) return 'no select'; const o=[...s.options].find(o=>o.value.includes(${JSON.stringify(bk.backup.file)})); s.value=o.value; s.dispatchEvent(new Event('change')); return o.value; })()`);
await sleep(400);
const chk = await rec.rectByText('افحص الملف', { tag: 'button' });
await rec.click(chk.x, chk.y); await sleep(2400);
const m = await rec.rectByText('دمج مع البيانات الحالية', { tag: 'button' });
await rec.click(m.x, m.y); await sleep(2600);
console.log('NOTE', await rec.js(`(() => { const n=document.getElementById('restart-note'); return n ? n.textContent : 'none'; })()`));
x('scrot -o /downloads/restore-norestart.png');
await rec.shutdown(); await stopScreen(); process.exit(0);
