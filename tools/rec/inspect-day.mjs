import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { openDb } = require('../../app/core/db.js');
const db = openDb('/tmp/day-demo.db');
console.log('OPEN ORDERS');
for (const o of db.prepare("SELECT o.id,o.number,o.type,o.status,o.total,o.created_at,t.name tn,t.id tid FROM orders o LEFT JOIN tables t ON t.id=o.table_id WHERE o.status IN ('open','held') ORDER BY o.id").all()) console.log(o.id, o.number, o.type, o.status, o.total, o.created_at, o.tn || '-');
console.log('TABLES');
console.log(db.prepare("SELECT id,name,status,current_order_id FROM tables ORDER BY id").all().map(t=>`${t.id}:${t.name}:${t.status}:${t.current_order_id||'-'}`).join(' | '));
console.log('PAID', db.prepare("SELECT COUNT(*) c FROM orders WHERE status='paid'").get().c);
