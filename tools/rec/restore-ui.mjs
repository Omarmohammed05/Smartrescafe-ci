// Visual check of the restore panel: settings -> النسخ الاحتياطي -> افحص الملف.
import path from 'node:path';
import { Rec, startScreen, stopScreen, sleep, x } from './recorder.mjs';
import { serve } from './serve.mjs';

const { prof } = await startScreen();
const rec = new Rec({ port: 4512, dbFile: '/tmp/restore-ui.db', profile: prof });
await rec.boot('#/settings');
const base = `http://127.0.0.1:${rec.port}`;
const api = (p, opt = {}) => fetch(base + p + '?t=' + rec.token, { headers: { 'content-type': 'application/json' }, ...opt }).then((r) => r.json());
await api('/api/backup', { method: 'POST', body: '{}' });
await sleep(800);
await rec.goto('#/settings', 1800);
const tab = await rec.rectByText('النسخ الاحتياطي', { tag: 'button' });
console.log('TAB', JSON.stringify(tab));
if (tab) await rec.click(tab.x, tab.y);
await sleep(1800);
x('scrot -o /downloads/restore-ui-1.png');
const chk = await rec.rectByText('افحص الملف', { tag: 'button' });
console.log('CHECKBTN', JSON.stringify(chk));
if (chk) await rec.click(chk.x, chk.y);
await sleep(2200);
x('scrot -o /downloads/restore-ui-2.png');
const rep = await rec.rectByText('استبدال كامل', { tag: 'button' });
console.log('REPLACEBTN', JSON.stringify(rep));
if (rep) await rec.click(rep.x, rep.y);
await sleep(1500);
x('scrot -o /downloads/restore-ui-3.png');
await rec.shutdown(); await stopScreen(); process.exit(0);
