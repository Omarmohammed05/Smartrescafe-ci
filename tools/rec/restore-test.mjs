// Exercise the new restore endpoints against a fresh demo database:
// take a backup, change the live data, check the file, merge it back, then replace.
import path from 'node:path';
import { serve } from './serve.mjs';

const port = 4511;
const dbFile = '/tmp/restore-test.db';
const { token, server, db } = await serve({ port, dbFile });
const api = (p, opt = {}) => fetch(`http://127.0.0.1:${port}${p}?t=${token}`, { headers: { 'content-type': 'application/json' }, ...opt })
  .then(async (r) => ({ status: r.status, body: await r.json() }));

const count = () => ({
  orders: db.prepare('SELECT COUNT(*) c FROM orders').get().c,
  items: db.prepare('SELECT COUNT(*) c FROM items').get().c,
  customers: db.prepare('SELECT COUNT(*) c FROM customers').get().c,
});
console.log('BEFORE', JSON.stringify(count()));

const bk = await api('/api/backup', { method: 'POST', body: '{}' });
console.log('BACKUP', bk.status, JSON.stringify(bk.body).slice(0, 160));
const file = bk.body.backup.file;

// change the live data the way a trading day would
const menu = (await api('/api/menu')).body;
const item = menu.categories.flatMap((c) => c.items)[0];
for (let i = 0; i < 3; i++) {
  const o = await api('/api/orders', { method: 'POST', body: JSON.stringify({ type: 'takeaway', guests: 1 }) });
  await api('/api/orders/' + o.body.order.id + '/items', { method: 'POST', body: JSON.stringify({ itemId: item.id, qty: 1 }) });
}
console.log('AFTER-WRITES', JSON.stringify(count()));

const chk = await api('/api/restore/check', { method: 'POST', body: JSON.stringify({ file }) });
console.log('CHECK', chk.status, JSON.stringify(chk.body).slice(0, 300));

const merge = await api('/api/restore', { method: 'POST', body: JSON.stringify({ file, mode: 'merge' }) });
console.log('MERGE', merge.status, JSON.stringify(merge.body).slice(0, 260));
console.log('AFTER-MERGE', JSON.stringify(count()));

const bad = await api('/api/restore', { method: 'POST', body: JSON.stringify({ file, mode: 'replace', confirm: 'ok' }) });
console.log('REPLACE-BAD-CONFIRM', bad.status, JSON.stringify(bad.body).slice(0, 160));

const rep = await api('/api/restore', { method: 'POST', body: JSON.stringify({ file, mode: 'replace', confirm: 'استبدال' }) });
console.log('REPLACE', rep.status, JSON.stringify(rep.body).slice(0, 260));
console.log('AFTER-REPLACE', JSON.stringify(count()));

const wrong = await api('/api/restore/check', { method: 'POST', body: JSON.stringify({ file: '../package.json' }) });
console.log('BAD-FILE', wrong.status, JSON.stringify(wrong.body).slice(0, 140));
const missing = await api('/api/restore/check', { method: 'POST', body: JSON.stringify({ file: 'nope.db' }) });
console.log('MISSING', missing.status, JSON.stringify(missing.body).slice(0, 140));

server.close();
process.exit(0);
