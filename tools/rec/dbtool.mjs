// DB work under Electron's own node (ELECTRON_RUN_AS_NODE) so the native driver matches.
// usage: dbtool.mjs prep <dataDir> <hub>   |   dbtool.mjs read <dataDir>
import fs from 'node:fs';
import crypto from 'node:crypto';
const Database = (await import('better-sqlite3')).default;
const [cmd, dir, hub] = process.argv.slice(2);
const file = dir + '/smartrescafe.db';
if (cmd === 'prep') {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  for (const ext of ['', '-wal', '-shm']) { try { fs.copyFileSync('/tmp/blocks-data/smartrescafe.db' + ext, file + ext); } catch {} }
  const D = new Database(file);
  const salt = crypto.randomBytes(6).toString('hex');
  const pinHash = 'scrypt$' + salt + '$' + crypto.scryptSync('1234', salt, 32).toString('hex');
  D.prepare('UPDATE users SET pin_hash=? WHERE id IN (1,4)').run(pinHash);
  D.prepare("INSERT INTO settings(key,value) VALUES('branch_hub',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify(hub));
  D.close();
  console.log(JSON.stringify({ ok: true, file }));
} else {
  const D = new Database(file, { readonly: true });
  const row = D.prepare("SELECT o.number,o.waiter_id,o.status,(SELECT COUNT(*) FROM order_items i WHERE i.order_id=o.id) lines FROM orders o ORDER BY o.id DESC LIMIT 1").get();
  const lines = D.prepare('SELECT status, COUNT(*) c FROM order_items WHERE order_id=(SELECT MAX(id) FROM orders) GROUP BY status').all();
  console.log(JSON.stringify({ row, lines }));
  D.close();
}
