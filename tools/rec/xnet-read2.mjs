const Database = (await import('better-sqlite3')).default;
const D = new Database('/tmp/xnet-data/smartrescafe.db', { readonly: true });
const item = D.prepare("SELECT id,name,price FROM items WHERE name LIKE '%كابتشينو دوبل%'").get();
const line = D.prepare('SELECT item_id,name,qty,unit_price,line_total FROM order_items WHERE order_id=22').all();
const o = D.prepare('SELECT subtotal,service_total,tax_total,total FROM orders WHERE id=22').get();
console.log(JSON.stringify({ item, line, o }));
