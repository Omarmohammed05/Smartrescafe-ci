// The waiting state for online orders uses what the schema already allows ('held') and adds a
// marker on the online row, so no table has to be rebuilt on existing installs.
import fs from 'node:fs';

const dbFile = '/downloads/smartrescafe/app/core/db.js';
let db = fs.readFileSync(dbFile, 'utf8');
const anchor = `  if (!cols('license_state').includes('moved_at')) db.exec('ALTER TABLE license_state ADD COLUMN moved_at TEXT');`;
if (!db.includes(anchor)) throw new Error('migrate anchor not found');
db = db.replace(anchor, anchor + `
  // an online order waits in 'held' with this marker until the restaurant rings the customer
  if (!cols('online_orders').includes('confirm_state')) db.exec('ALTER TABLE online_orders ADD COLUMN confirm_state TEXT');`);
fs.writeFileSync(dbFile, db);

const onlineFile = '/downloads/smartrescafe/app/core/online.js';
let s = fs.readFileSync(onlineFile, 'utf8');

// creation: held + waiting
s = s.replace(`  const heldStatus = opts.hold ? 'confirm' : 'open';`, `  const heldStatus = opts.hold ? 'held' : 'open';`);

s = s.replace(`  db.prepare('INSERT INTO online_orders(order_id,branch_id,client_ref,phone,note,created_at) VALUES(?,?,?,?,?,?)')
    .run(orderId, branch ? branch.id : null, clientRef || null, String(body.phone || '').slice(0, 30) || null, note, now);`,
`  db.prepare('INSERT INTO online_orders(order_id,branch_id,client_ref,phone,note,created_at,confirm_state) VALUES(?,?,?,?,?,?,?)')
    .run(orderId, branch ? branch.id : null, clientRef || null, String(body.phone || '').slice(0, 30) || null, note, now, opts.hold ? 'waiting' : null);`);

// the waiting list reads the marker
s = s.replace(`    FROM orders o JOIN online_orders oo ON oo.order_id=o.id
    WHERE o.status='confirm' ORDER BY o.created_at\`).all();`,
`    FROM orders o JOIN online_orders oo ON oo.order_id=o.id
    WHERE o.status='held' AND oo.confirm_state='waiting' ORDER BY o.created_at\`).all();`);

// deciding reads and updates the marker too
s = s.replace(`  const row = db.prepare(\`SELECT o.*, oo.phone FROM orders o JOIN online_orders oo ON oo.order_id=o.id
    WHERE o.id=? AND o.status='confirm'\`).get(Number(orderId));`,
`  const row = db.prepare(\`SELECT o.*, oo.phone FROM orders o JOIN online_orders oo ON oo.order_id=o.id
    WHERE o.id=? AND o.status='held' AND oo.confirm_state='waiting'\`).get(Number(orderId));`);

s = s.replace(`    db.prepare("UPDATE orders SET status='open' WHERE id=?").run(row.id);`,
`    db.prepare("UPDATE orders SET status='open' WHERE id=?").run(row.id);
    db.prepare("UPDATE online_orders SET confirm_state='confirmed' WHERE order_id=?").run(row.id);`);

s = s.replace(`    db.prepare("UPDATE orders SET status='void', notes=? WHERE id=?").run(\`\${row.notes || ''} — مرفوض: \${reason || 'بدون سبب'}\`.trim(), row.id);`,
`    db.prepare("UPDATE orders SET status='void', notes=? WHERE id=?").run(\`\${row.notes || ''} — مرفوض: \${reason || 'بدون سبب'}\`.trim(), row.id);
    db.prepare("UPDATE online_orders SET confirm_state='rejected' WHERE order_id=?").run(row.id);`);

// the expiry sweep looks at the marker as well
s = s.replace(`  const stale = db.prepare("SELECT id, number FROM orders WHERE status='confirm' AND created_at < ?").all(cutoff);`,
`  const stale = db.prepare(\`SELECT o.id, o.number FROM orders o JOIN online_orders oo ON oo.order_id=o.id
    WHERE o.status='held' AND oo.confirm_state='waiting' AND o.created_at < ?\`).all(cutoff);`);

fs.writeFileSync(onlineFile, s);
console.log('waiting state reworked onto held + marker');
