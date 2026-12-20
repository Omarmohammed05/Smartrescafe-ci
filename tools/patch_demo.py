p = 'tools/demo-data.mjs'
s = open(p, encoding='utf-8').read()
old = """  const shiftId = db.prepare("INSERT INTO shifts(branch_id,user_id,opened_at,opening_cash,status) VALUES(1,?,?,500,'open')").run(user, at(180)).lastInsertRowid;"""
new = """  // ---- phase 1 demo: customers with points and credit, delivery zones and drivers, bookings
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
  const sub = db.prepare('SELECT COALESCE(SUM(line_total),0) s FROM order_items WHERE order_id=?').get(delOrder).s;
  const svc = Math.round(sub * 0.12 * 100) / 100, tax = Math.round((sub + svc) * 0.14 * 100) / 100;
  db.prepare('UPDATE orders SET subtotal=?, service_total=?, tax_total=?, total=? WHERE id=?')
    .run(sub, svc, tax, Math.round((sub + svc + tax + 20) * 100) / 100, delOrder);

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

  const shiftId = db.prepare("INSERT INTO shifts(branch_id,user_id,opened_at,opening_cash,status) VALUES(1,?,?,500,'open')").run(user, at(180)).lastInsertRowid;"""
assert old in s
s = s.replace(old, new, 1)
open(p, 'w', encoding='utf-8').write(s)
print('demo data extended')
