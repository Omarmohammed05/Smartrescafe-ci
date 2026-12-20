import path from 'node:path';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { openDb } = require('../app/core/db.js');
const { seed } = require('../app/core/seed.js');

export function demoData(dbFile) {
  const db = openDb(dbFile);
  seed(db);
  const has = db.prepare('SELECT COUNT(*) c FROM orders').get().c;
  if (has) return { db, openOrder: db.prepare("SELECT id FROM orders WHERE status='open' ORDER BY id LIMIT 1").get().id };

  const now = new Date();
  const at = (minAgo) => {
    const d = new Date(now.getTime() - minAgo * 60000);
    const p = (x) => String(x).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  };
  const tax = 14, svc = 12;
  const item = (name) => db.prepare('SELECT * FROM items WHERE name=?').get(name);
  const user = db.prepare("SELECT id FROM users WHERE role='cashier'").get().id;
  const waiter = db.prepare("SELECT id FROM users WHERE role='waiter'").get().id;

  function makeOrder({ tableId = null, type = 'dine_in', guests = 2, lines, paid = false, number, customerId = null }) {
    const id = db.prepare(`INSERT INTO orders(number,branch_id,type,table_id,waiter_id,cashier_id,guests,service_rate,tax_rate,status,created_at,customer_id)
      VALUES(?,1,?,?,?,?,?,?,?,'open',?,?)`).run(number, type, tableId, waiter, user, guests, svc, tax, at(lines.age), customerId).lastInsertRowid;
    let sub = 0;
    for (const [nm, qty, mods] of lines.items) {
      const it = item(nm);
      const modPrice = (mods || []).reduce((s, m) => s + m.price, 0);
      const unit = it.price + modPrice;
      const line = unit * qty;
      sub += line;
      db.prepare(`INSERT INTO order_items(order_id,item_id,name,qty,unit_price,modifiers,line_subtotal,line_total,status,created_at)
        VALUES(?,?,?,?,?,?,?,?,?,?)`).run(id, it.id, it.name, qty, unit, mods ? JSON.stringify(mods) : null, line, line, lines.sent ? 'sent' : 'new', at(lines.age));
    }
    const s = Math.round(sub * svc) / 100, t = Math.round((sub + s) * tax) / 100;
    const total = Math.round((sub + s + t) * 100) / 100;
    db.prepare('UPDATE orders SET subtotal=?, service_total=?, tax_total=?, total=? WHERE id=?')
      .run(Math.round(sub * 100) / 100, s, t, total, id);
    if (tableId) db.prepare("UPDATE tables SET status='occupied', current_order_id=? WHERE id=?").run(id, tableId);
    if (paid) {
      db.prepare('INSERT INTO payments(order_id,method,amount,tendered,change,user_id,created_at) VALUES(?,?,?,?,?,?,?)')
        .run(id, 'cash', total, total, 0, user, at(lines.age));
      db.prepare("UPDATE orders SET status='paid', paid=?, closed_at=? WHERE id=?").run(total, at(lines.age), id);
      if (tableId) db.prepare("UPDATE tables SET status='free', current_order_id=NULL WHERE id=?").run(tableId);
    }
    return id;
  }

  const t = db.prepare('SELECT id FROM tables ORDER BY id').all();
  // ---- phase 1 demo: customers with points and credit, delivery zones and drivers, bookings
  const custs = [
    ['أحمد سمير', '01001112223', 'شارع ٩ المعادي', 48, 0],
    ['منى عبد الله', '01223334445', 'زهراء المعادي', 132, 85],
    ['كريم فؤاد', '01555667788', 'المعادي الجديدة', 12, 0],
  ];
  const custIds = custs.map(([name, phone, address, points, balance]) => db.prepare(
    'INSERT INTO customers(name,phone,address,points,balance) VALUES(?,?,?,?,?)').run(name, phone, address, points, balance).lastInsertRowid);
  db.prepare('INSERT INTO customer_moves(customer_id,kind,amount,reason,at) VALUES(?,?,?,?,?)')
    .run(custIds[0], 'points', 48, 'نقاط من فواتير', at(600));
  db.prepare('INSERT INTO customer_moves(customer_id,kind,amount,reason,at) VALUES(?,?,?,?,?)')
    .run(custIds[1], 'credit', 85, 'بيع آجل', at(300));

  const openOrder = makeOrder({
    tableId: t[1].id, guests: 4, number: '0001', lines: {
      age: 34, sent: true, items: [['شاورما فراخ', 2, [{ name: 'جبنة زيادة', price: 10 }]], ['بيبسي', 2, null], ['شاي', 1, null], ['أم علي', 1, null]],
    },
  });
  makeOrder({ tableId: t[3].id, guests: 2, number: '0002', lines: { age: 18, sent: true, items: [['قهوة تركي', 2, null], ['تشيز كيك', 1, null]] } });
  makeOrder({ tableId: t[6].id, guests: 3, number: '0003', lines: { age: 7, sent: false, items: [['بيتزا مارجريتا', 1, null], ['عصير مانجو', 3, null]] } });
  makeOrder({ type: 'takeaway', guests: 1, number: '0004', lines: { age: 4, sent: true, items: [['برجر لحم', 2, null], ['بيبسي', 2, null]] } });
  makeOrder({ tableId: t[2].id, guests: 2, number: '0005', paid: true, customerId: custIds[0], lines: { age: 95, sent: true, items: [['كفتة مشوية', 1, null], ['طاجن بطاطس باللحمة', 1, null], ['مياه معدنية', 2, null]] } });
  makeOrder({ tableId: t[4].id, guests: 2, number: '0006', paid: true, customerId: custIds[1], lines: { age: 140, sent: true, items: [['فراخ مشوية (نص)', 1, null], ['شاي باللبن', 2, null]] } });

  // item photos: flat placeholder art shipped with the demo so the photo path is visible
  const photoMap = { 'لاتيه': 'coffee.png', 'شاي': 'tea.png', 'بيتزا مارجريتا': 'pizza.png', 'شاورما فراخ': 'burger.png' };
  const imgDir = path.join(process.cwd(), 'data', 'images');
  fs.mkdirSync(imgDir, { recursive: true });
  for (const [name, file] of Object.entries(photoMap)) {
    const src = path.join(process.cwd(), 'assets', 'photos', file);
    if (!fs.existsSync(src)) continue;
    fs.copyFileSync(src, path.join(imgDir, 'item-' + file));
    db.prepare('UPDATE items SET image=? WHERE name=?').run('/api/images/item-' + file, name);
  }

  const zoneA = db.prepare('INSERT INTO zones(name,fee,min_order,minutes) VALUES(?,?,?,?)').run('المعادي', 20, 50, 35).lastInsertRowid;
  const zoneB = db.prepare('INSERT INTO zones(name,fee,min_order,minutes) VALUES(?,?,?,?)').run('دار السلام', 30, 80, 45).lastInsertRowid;
  db.prepare('INSERT INTO zones(name,fee,min_order,minutes) VALUES(?,?,?,?)').run('وسط البلد', 45, 120, 60);
  const drv1 = db.prepare('INSERT INTO drivers(name,phone,zone_id) VALUES(?,?,?)').run('محمود سيد', '01000000001', zoneA).lastInsertRowid;
  db.prepare('INSERT INTO drivers(name,phone,zone_id) VALUES(?,?,?)').run('حسن علي', '01000000002', zoneB);

  // a delivery order already out with a driver, so the board is not empty
  const delOrder = db.prepare(`INSERT INTO orders(number,branch_id,type,table_id,cashier_id,shift_id,customer_id,guests,service_rate,tax_rate,delivery_address,created_at,zone_id,driver_id,delivery_fee,notes)
    VALUES('0007',1,'delivery',NULL,?,?,?,1,12,14,'شارع ٩ المعادي — عمارة ٤',?,?,?,20,'من غير بصل')`)
    .run(user, 1, custIds[0], at(12), zoneA, drv1).lastInsertRowid;
  for (const [name, qty] of [['شاورما فراخ', 2], ['بيبسي', 2], ['بطاطس', 1]]) {
    const it = db.prepare('SELECT id,price,kitchen_printer_id FROM items WHERE name=?').get(name);
    if (!it) continue;
    db.prepare(`INSERT INTO order_items(order_id,item_id,name,qty,unit_price,line_subtotal,line_total,status,printer_id,created_at,sent_at)
      VALUES(?,?,?,?,?,?,?,'sent',?,?,?)`).run(delOrder, it.id, name, qty, it.price, it.price * qty, it.price * qty, it.kitchen_printer_id, at(12), at(11));
  }
  const dsub = db.prepare('SELECT COALESCE(SUM(line_total),0) s FROM order_items WHERE order_id=?').get(delOrder).s;
  const dsvc = Math.round(dsub * 0.12 * 100) / 100, dtax = Math.round((dsub + dsvc) * 0.14 * 100) / 100;
  db.prepare('UPDATE orders SET subtotal=?, service_total=?, tax_total=?, total=? WHERE id=?')
    .run(dsub, dsvc, dtax, Math.round((dsub + dsvc + dtax + 20) * 100) / 100, delOrder);

  // today's bookings, so the reservations screen has a day in it
  const day = at(0).slice(0, 10);
  const bk = [
    ['سارة إبراهيم', '01112223344', '20:00', 4, t[5].id, 'booked', 'طاولة جنب الشباك'],
    ['محمد الشريف', '01099887766', '21:30', 2, t[8].id, 'booked', ''],
    ['هالة كامل', '01233445566', '19:00', 6, t[10].id, 'seated', 'عيد ميلاد'],
    ['ياسر منصور', '01555667799', '22:00', 3, null, 'booked', 'ممكن يتأخر'],
  ];
  for (const [name, phone, time, party, tableId, status, notes] of bk) {
    db.prepare('INSERT INTO reservations(table_id,name,phone,at,party,status,notes) VALUES(?,?,?,?,?,?,?)')
      .run(tableId, name, phone, day + ' ' + time + ':00', party, status, notes || null);
  }
  if (bk[2][4]) db.prepare("UPDATE tables SET status='reserved' WHERE id=?").run(bk[2][4]);

  const shiftId = db.prepare("INSERT INTO shifts(branch_id,user_id,opened_at,opening_cash,status) VALUES(1,?,?,500,'open')").run(user, at(180)).lastInsertRowid;
  db.prepare('UPDATE orders SET shift_id=? WHERE created_at >= ?').run(shiftId, at(180));
  return { db, openOrder };
}

if (process.argv[1] && process.argv[1].endsWith('demo-data.mjs')) {
  const dbFile = process.argv[2] || path.join(process.cwd(), 'data', 'smartrescafe.db');
  const r = demoData(dbFile);
  const db = r.db || r;
  console.log('orders', db.prepare('select count(*) c from orders').get().c, 'open', db.prepare("select count(*) c from orders where status='open'").get().c);
}
