import fs from 'node:fs';
const p = '/downloads/smartrescafe/app/core/online.js';
let s = fs.readFileSync(p, 'utf8');
const bad = `  const row = db.prepare(\`SELECT o.*, oo.phone FROM orders o JOIN online_orders oo ON oo.order_id=o.id
    WHERE o.id=? AND o.status='held' AND oo.confirm_state='waiting'\`).get(Number(orderId));`;
const good = `  const row = db.prepare(\`SELECT o.*, oo.phone, oo.client_ref FROM orders o JOIN online_orders oo ON oo.order_id=o.id
    WHERE o.id=? AND o.status='held' AND oo.confirm_state='waiting'\`).get(Number(orderId));`;
if (!s.includes(bad)) throw new Error('decision select not found');
s = s.replace(bad, good);
fs.writeFileSync(p, s);
console.log('client_ref carried into the decision');
