const Database = (await import('better-sqlite3')).default;
const D = new Database('/tmp/xnet-data/smartrescafe.db', { readonly: true });
const o = D.prepare("SELECT id,number,waiter_id,status,total,(SELECT COUNT(*) FROM order_items i WHERE i.order_id=orders.id) lines FROM orders ORDER BY id DESC LIMIT 1").get();
const lines = D.prepare('SELECT name,qty,status FROM order_items WHERE order_id=? ORDER BY id DESC LIMIT 3').all(o.id);
const t = D.prepare('SELECT id,name,status FROM tables WHERE current_order_id=?').all(o.id);
console.log(JSON.stringify({ o, lines, tables: t }));
