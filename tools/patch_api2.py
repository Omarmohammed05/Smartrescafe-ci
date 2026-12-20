import io, sys
p = 'app/server/api.js'
s = open(p, encoding='utf-8').read()

# ---------------- pay: points, credit, earning
old = """        const method = b.method || 'cash';
        const amount = r2(b.amount != null ? b.amount : o.total);
        const tendered = r2(b.tendered != null ? b.tendered : amount);
        const change = r2(Math.max(0, tendered - amount));"""
new = """        const cust = o.customer_id ? db.prepare('SELECT * FROM customers WHERE id=?').get(o.customer_id) : null;
        const beforeRow = db.prepare('SELECT COALESCE(SUM(amount),0) s FROM payments WHERE order_id=?').get(orderId);
        const alreadyPaid = r2(beforeRow.s);
        const pointValue = Number(getSetting(db, 'loyalty_point_value', 0.25));
        // loyalty points spent on this bill become a payment line of their own, so the invoice,
        // the drawer and the customer's balance all agree on what happened.
        const usePoints = Math.max(0, Math.floor(Number(b.points || 0)));
        let pointsValue = 0;
        if (usePoints > 0) {
          if (!cust) return json(res, 400, { error: 'الطلب مش مربوط بعميل' });
          if (usePoints > Number(cust.points)) return json(res, 400, { error: 'نقاط العميل أقل من كده' });
          const due = r2(Number(o.total) - alreadyPaid);
          pointsValue = r2(Math.min(r2(usePoints * pointValue), due));
          if (pointsValue <= 0) return json(res, 400, { error: 'النقاط مش هتغطي أي جزء من الفاتورة' });
          db.prepare('INSERT INTO payments(order_id,method,amount,tendered,change,ref,user_id,created_at) VALUES(?,?,?,?,?,?,?,?)')
            .run(orderId, 'points', pointsValue, pointsValue, 0, usePoints + ' نقطة', user.id, nowLocal());
          db.prepare('UPDATE customers SET points=points-? WHERE id=?').run(usePoints, cust.id);
          db.prepare('INSERT INTO customer_moves(customer_id,kind,amount,order_id,reason,user_id,at) VALUES(?,?,?,?,?,?,?)')
            .run(cust.id, 'points', -usePoints, orderId, 'استخدام نقاط في فاتورة', user.id, nowLocal());
        }
        const method = b.method || 'cash';
        if (method === 'credit' && !cust) return json(res, 400, { error: 'البيع الآجل محتاج عميل' });
        const remaining = r2(Number(o.total) - alreadyPaid - pointsValue);
        const amount = r2(b.amount != null ? b.amount : Math.max(0, remaining));
        const tendered = r2(b.tendered != null ? b.tendered : amount);
        const change = r2(Math.max(0, tendered - amount));"""
assert old in s, 'pay block not found'
s = s.replace(old, new, 1)

old = """        if (done) consumeStock(db, orderId, user.id);"""
new = """        if (done) consumeStock(db, orderId, user.id);
        // a credit sale goes on the customer's account instead of into the drawer
        if (done && method === 'credit' && cust) {
          db.prepare('UPDATE customers SET balance=balance+? WHERE id=?').run(amount, cust.id);
          db.prepare('INSERT INTO customer_moves(customer_id,kind,amount,order_id,reason,user_id,at) VALUES(?,?,?,?,?,?,?)')
            .run(cust.id, 'credit', amount, orderId, 'بيع آجل', user.id, nowLocal());
        }
        // and the bill earns points, so the loyalty balance moves without anyone typing it
        if (done && cust && getSetting(db, 'loyalty_enabled', true)) {
          const per = Number(getSetting(db, 'loyalty_earn_per', 10)) || 10;
          const earned = Math.floor(Number(o.total) / per);
          if (earned > 0) {
            db.prepare('UPDATE customers SET points=points+? WHERE id=?').run(earned, cust.id);
            db.prepare('INSERT INTO customer_moves(customer_id,kind,amount,order_id,reason,user_id,at) VALUES(?,?,?,?,?,?,?)')
              .run(cust.id, 'points', earned, orderId, 'نقاط من فاتورة', user.id, nowLocal());
          }
        }"""
assert old in s, 'consume block not found'
s = s.replace(old, new, 1)

# ---------------- customers: richer list
old = """      if (p === '/api/customers' && req.method === 'GET') {
        return json(res, 200, { customers: db.prepare('SELECT * FROM customers ORDER BY id DESC LIMIT 200').all() });
      }"""
new = """      if (p === '/api/customers' && req.method === 'GET') {
        const q = url.searchParams.get('q');
        const rows = q
          ? db.prepare('SELECT * FROM customers WHERE name LIKE ? OR phone LIKE ? ORDER BY id DESC LIMIT 200').all('%' + q + '%', '%' + q + '%')
          : db.prepare('SELECT * FROM customers ORDER BY id DESC LIMIT 200').all();
        const stat = db.prepare("SELECT COUNT(*) orders, MAX(closed_at) last_visit, COALESCE(SUM(total),0) spent FROM orders WHERE customer_id=? AND status='paid'");
        return json(res, 200, { customers: rows.map((c) => ({ ...c, ...stat.get(c.id) })) });
      }"""
assert old in s, 'customers GET not found'
s = s.replace(old, new, 1)

open(p, 'w', encoding='utf-8').write(s)
print('pay + customers ok')
