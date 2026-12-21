// Prove a locked (expired-trial) till can still restore, and that it really is locked first.
import { createRequire } from 'node:module';
import path from 'node:path';
import { serve } from './serve.mjs';
const require = createRequire(path.resolve(import.meta.dirname, '..', '..', 'package.json'));
const port = 4516;
const { token, server, db } = await serve({ port, dbFile: '/tmp/locked-restore.db' });
const api = (p, opt = {}) => fetch(`http://127.0.0.1:${port}${p}?t=${token}`, { headers: { 'content-type': 'application/json' }, ...opt }).then(async (r) => ({ status: r.status, body: await r.json() }));
const count = () => db.prepare('SELECT COUNT(*) c FROM orders').get().c;

const bk = await api('/api/backup', { method: 'POST', body: '{}' });
console.log('BACKUP', bk.status, bk.body.backup.file, 'orders', count());
const menu = (await api('/api/menu')).body;
const item = menu.categories.flatMap((c) => c.items)[0];
for (let i = 0; i < 3; i++) {
  const o = await api('/api/orders', { method: 'POST', body: JSON.stringify({ type: 'takeaway', guests: 1 }) });
  await api('/api/orders/' + o.body.order.id + '/items', { method: 'POST', body: JSON.stringify({ itemId: item.id, qty: 1 }) });
}
console.log('AFTER-WRITES orders', count());

// lock it the way an expired trial does: the trial started long ago and the signature no longer matches
const past = new Date(Date.now() - 60 * 86400000).toISOString();
db.prepare('UPDATE license_state SET trial_started_at=? WHERE id=1').run(past);
const lic = await api('/api/license');
console.log('LICENSE', lic.body.mode, 'writeAllowed', lic.body.writeAllowed, 'tamper', lic.body.tamper);
const blocked = await api('/api/orders', { method: 'POST', body: JSON.stringify({ type: 'takeaway', guests: 1 }) });
console.log('WRITE-WHILE-LOCKED', blocked.status, JSON.stringify(blocked.body).slice(0, 90));

const chk = await api('/api/restore/check', { method: 'POST', body: JSON.stringify({ file: bk.body.backup.file }) });
console.log('CHECK-WHILE-LOCKED', chk.status, chk.status === 200 ? 'safety ' + chk.body.safety.file : JSON.stringify(chk.body).slice(0, 140));

const merge = await api('/api/restore', { method: 'POST', body: JSON.stringify({ file: bk.body.backup.file, mode: 'merge' }) });
console.log('MERGE-WHILE-LOCKED', merge.status, merge.status === 200 ? `inserted ${merge.body.restored.inserted} skipped ${merge.body.restored.skipped}` : JSON.stringify(merge.body).slice(0, 140), 'orders', count());

const rep = await api('/api/restore', { method: 'POST', body: JSON.stringify({ file: bk.body.backup.file, mode: 'replace', confirm: 'استبدال' }) });
console.log('REPLACE-WHILE-LOCKED', rep.status, rep.status === 200 ? `inserted ${rep.body.restored.inserted}` : JSON.stringify(rep.body).slice(0, 140), 'orders', count());
server.close();
process.exit(0);
