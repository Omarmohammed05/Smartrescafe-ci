// The demo day, plus the two states the shot list needs that it did not have: a supplier
// invoice left unpaid (block 8) and the open shift with cash counted in the drawer (block 16).
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
const require = createRequire(path.resolve(import.meta.dirname, '..', '..', 'package.json'));
const Database = require('better-sqlite3');

const SRC = '/tmp/day-demo.db';
const DIR = '/tmp/blocks-data';
fs.mkdirSync(DIR, { recursive: true });
fs.rmSync(`${DIR}/smartrescafe.db`, { force: true });
fs.copyFileSync(SRC, `${DIR}/smartrescafe.db`);
// the demo day is still in write-ahead log form when it is built, so carry the log with it
for (const ext of ['-wal', '-shm']) {
  try { fs.copyFileSync(SRC + ext, `${DIR}/smartrescafe.db` + ext); } catch {}
}

const db = new Database(`${DIR}/smartrescafe.db`);
const items = db.prepare('SELECT id, name, unit, cost FROM stock_items ORDER BY id LIMIT 4').all();
if (!items.length) throw new Error('no stock items');
const lines = items.map((it, i) => ({ id: it.id, qty: [12, 8, 20, 6][i] || 5, cost: Number(it.cost) || 40 }));
const total = lines.reduce((a, l) => a + l.qty * l.cost, 0);
const info = db.prepare(`INSERT INTO purchases(supplier_id, at, total, status, notes, user_id, active, invoice_no)
  VALUES(?,?,?,?,?,?,?,?)`).run(1, '2026-12-21 11:20:00', Math.round(total * 100) / 100, 'unpaid', 'فاتورة المورد', 1, 1, 'INV-2291');
for (const l of lines) {
  db.prepare('INSERT INTO purchase_items(purchase_id, stock_item_id, qty, unit_cost) VALUES(?,?,?,?)')
    .run(info.lastInsertRowid, l.id, l.qty, l.cost);
}
const sup = db.prepare('SELECT s.name, SUM(p.total) bal FROM purchases p JOIN suppliers s ON s.id=p.supplier_id WHERE p.status=? GROUP BY s.id').get('unpaid');
const shift = db.prepare("SELECT id, status, opening_cash FROM shifts WHERE status='open'").get();
console.log('purchase', info.lastInsertRowid, 'total', Math.round(total * 100) / 100, 'supplier balance', sup, 'shift', shift);
db.close();
