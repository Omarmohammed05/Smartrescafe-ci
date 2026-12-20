import io

# ------------------------------------------------------------------ schema
p = 'app/core/schema.sql'
s = open(p, encoding='utf-8').read()
if 'CREATE TABLE IF NOT EXISTS complaints' not in s:
    s = s.rstrip() + """

-- ---- complaints register (home dashboard counter) ------------------------------
CREATE TABLE IF NOT EXISTS complaints (
  id INTEGER PRIMARY KEY, at TEXT NOT NULL, customer_id INTEGER, order_id INTEGER,
  name TEXT, phone TEXT, text TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','closed')),
  resolution TEXT, user_id INTEGER);
CREATE INDEX IF NOT EXISTS complaints_status ON complaints(status, at);
"""
open(p, 'w', encoding='utf-8').write(s)

# ------------------------------------------------------------------ migrations
p = 'app/core/db.js'
s = open(p, encoding='utf-8').read()
old = "  if (!cols('users').includes('role_id')) db.exec('ALTER TABLE users ADD COLUMN role_id INTEGER');"
new = """  if (!cols('users').includes('role_id')) db.exec('ALTER TABLE users ADD COLUMN role_id INTEGER');
  // a line can carry its own discount and a typed price, so the number pad can change either
  if (!cols('order_items').includes('discount')) db.exec('ALTER TABLE order_items ADD COLUMN discount REAL NOT NULL DEFAULT 0');"""
assert old in s
s = s.replace(old, new, 1)
open(p, 'w', encoding='utf-8').write(s)

# ------------------------------------------------------------------ api
p = 'app/server/api.js'
s = open(p, encoding='utf-8').read()

# service charge belongs to a sit-down order only
old = """  const service_total = r2(base * (o.service_rate || 0) / 100);"""
new = """  // service is charged on a sit-down order; takeaway, pickup and delivery pay for their own extras
  const serviceRate = o.type === 'dine_in' ? (o.service_rate || 0) : 0;
  const service_total = r2(base * serviceRate / 100);"""
assert old in s
s = s.replace(old, new, 1)

# a line keeps its own discount
old = """            else db.prepare('UPDATE order_items SET qty=?, line_subtotal=?, line_total=? WHERE id=?')
              .run(qty, r2(row.unit_price * qty), r2(row.unit_price * qty), id);"""
new = """            else {
              const disc = Number(row.discount || 0);
              db.prepare('UPDATE order_items SET qty=?, line_subtotal=?, line_total=? WHERE id=?')
                .run(qty, r2(row.unit_price * qty), r2(Math.max(0, row.unit_price * qty - disc)), id);
            }
          }
          if (b.unit_price != null) {
            const unit = r2(Math.max(0, Number(b.unit_price)));
            const disc = Number(row.discount || 0);
            db.prepare('UPDATE order_items SET unit_price=?, line_subtotal=?, line_total=? WHERE id=?')
              .run(unit, r2(unit * Number(row.qty)), r2(Math.max(0, unit * Number(row.qty) - disc)), id);
          }
          if (b.discount != null) {
            const unit = r2(Number(row.unit_price));
            const disc = r2(Math.max(0, Math.min(Number(b.discount), unit * Number(row.qty))));
            db.prepare('UPDATE order_items SET discount=?, line_total=? WHERE id=?')
              .run(disc, r2(unit * Number(row.qty) - disc), id);"""
assert old in s
s = s.replace(old, new, 1)

# order type can change inside the sale screen
old = """        if (b.customerId !== undefined) db.prepare('UPDATE orders SET customer_id=? WHERE id=?').run(b.customerId || null, orderId);"""
new = """        if (b.type !== undefined) {
          const t = String(b.type);
          if (!['dine_in', 'takeaway', 'delivery', 'pickup'].includes(t)) return json(res, 400, { error: 'نوع الطلب مش معروف' });
          db.prepare('UPDATE orders SET type=? WHERE id=?').run(t, orderId);
          // leaving the hall frees the table, so the floor plan cannot show a ghost
          if (t !== 'dine_in' && o.table_id) {
            db.prepare("UPDATE tables SET status='free', current_order_id=NULL WHERE id=?").run(o.table_id);
            db.prepare('UPDATE orders SET table_id=NULL WHERE id=?').run(orderId);
          }
        }
        if (b.customerId !== undefined) db.prepare('UPDATE orders SET customer_id=? WHERE id=?').run(b.customerId || null, orderId);"""
assert old in s
s = s.replace(old, new, 1)

# ---- dashboard, complaints, expenses: before the customers block
anchor = "      // ---------------------------------------------------------------- customers: detail, moves, delete"
block = r"""      // ---------------------------------------------------------------- home dashboard
      if (p === '/api/dashboard' && req.method === 'GET') {
        const day = nowLocal().slice(0, 10);
        const from = day + ' 00:00:00', to = day + ' 23:59:59';
        const one = (sql, ...a) => db.prepare(sql).get(...a).c || 0;
        const sum = (sql, ...a) => r2(db.prepare(sql).get(...a).s || 0);
        const openShift = db.prepare("SELECT * FROM shifts WHERE status='open' ORDER BY id DESC LIMIT 1").get();
        return json(res, 200, {
          day,
          counts: {
            unpaid: one("SELECT COUNT(*) c FROM orders WHERE status='open'"),
            pending: one("SELECT COUNT(*) c FROM orders WHERE status='held'"),
            deleted: one("SELECT COUNT(*) c FROM orders WHERE status='void' AND created_at BETWEEN ? AND ?", from, to),
            complaints: one("SELECT COUNT(*) c FROM complaints WHERE status='open'"),
            new_customers: one("SELECT COUNT(*) c FROM customers WHERE substr(created_at,1,10)=?", day),
            riders: one(`SELECT COUNT(*) c FROM drivers d WHERE d.active=1 AND NOT EXISTS (
              SELECT 1 FROM orders o WHERE o.driver_id=d.id AND o.status IN ('open','held'))`),
          },
          today: {
            sales: sum("SELECT COALESCE(SUM(total),0) s FROM orders WHERE status='paid' AND closed_at BETWEEN ? AND ?", from, to),
            cash: sum("SELECT COALESCE(SUM(p.amount),0) s FROM payments p WHERE p.method='cash' AND p.created_at BETWEEN ? AND ?", from, to),
            credit: sum("SELECT COALESCE(SUM(p.amount),0) s FROM payments p WHERE p.method='credit' AND p.created_at BETWEEN ? AND ?", from, to),
            credit_settled: sum("SELECT COALESCE(SUM(-m.amount),0) s FROM customer_moves m WHERE m.kind='credit' AND m.amount<0 AND m.at BETWEEN ? AND ?", from, to),
            purchases: sum("SELECT COALESCE(SUM(total),0) s FROM purchases WHERE at BETWEEN ? AND ?", from, to),
            expenses: sum("SELECT COALESCE(SUM(amount),0) s FROM expenses WHERE at BETWEEN ? AND ?", from, to),
            orders: one("SELECT COUNT(*) c FROM orders WHERE status='paid' AND closed_at BETWEEN ? AND ?", from, to),
            shifts_closed: one("SELECT COUNT(*) c FROM shifts WHERE status='closed' AND closed_at BETWEEN ? AND ?", from, to),
            shift_open: openShift ? { id: openShift.id, at: openShift.opened_at, opening_cash: Number(openShift.opening_cash) } : null,
          },
        });
      }
      if (p === '/api/dashboard/list' && req.method === 'GET') {
        const of = url.searchParams.get('of');
        const day = nowLocal().slice(0, 10);
        const from = day + ' 00:00:00', to = day + ' 23:59:59';
        if (of === 'unpaid' || of === 'pending' || of === 'deleted') {
          const status = of === 'unpaid' ? 'open' : of === 'pending' ? 'held' : 'void';
          const rows = db.prepare(`SELECT o.id,o.number,o.type,o.total,o.created_at,o.status,t.name table_name, c.name customer_name
            FROM orders o LEFT JOIN tables t ON t.id=o.table_id LEFT JOIN customers c ON c.id=o.customer_id
            WHERE o.status=? ${of === 'deleted' ? 'AND o.created_at BETWEEN ? AND ?' : ''}
            ORDER BY o.id DESC LIMIT 200`).all(...(of === 'deleted' ? [status, from, to] : [status]));
          return json(res, 200, { of, rows });
        }
        if (of === 'complaints') {
          return json(res, 200, { of, rows: db.prepare('SELECT * FROM complaints ORDER BY id DESC LIMIT 200').all() });
        }
        if (of === 'new_customers') {
          return json(res, 200, { of, rows: db.prepare('SELECT * FROM customers WHERE substr(created_at,1,10)=? ORDER BY id DESC').all(day) });
        }
        if (of === 'riders') {
          return json(res, 200, { of, rows: db.prepare(`SELECT d.*, z.name zone_name FROM drivers d LEFT JOIN zones z ON z.id=d.zone_id
            WHERE d.active=1 AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.driver_id=d.id AND o.status IN ('open','held')) ORDER BY d.name`).all() });
        }
        return json(res, 400, { error: 'قائمة غير معروفة' });
      }

      // ---------------------------------------------------------------- complaints
      if (p === '/api/complaints') {
        if (req.method === 'GET') return json(res, 200, { complaints: db.prepare('SELECT * FROM complaints ORDER BY id DESC LIMIT 200').all() });
        if (req.method === 'POST') {
          const b = await readBody(req);
          if (!b.text) return json(res, 400, { error: 'اكتب الشكوى' });
          const id = db.prepare('INSERT INTO complaints(at,customer_id,order_id,name,phone,text,user_id) VALUES(?,?,?,?,?,?,?)')
            .run(nowLocal(), b.customer_id || null, b.order_id || null, b.name || null, b.phone || null, b.text, user.id).lastInsertRowid;
          audit(db, user.id, 'complaint_create', 'complaint', id, {});
          return json(res, 200, { complaint: db.prepare('SELECT * FROM complaints WHERE id=?').get(id) });
        }
      }
      if ((m = p.match(/^\/api\/complaints\/(\d+)$/))) {
        const id = Number(m[1]);
        if (req.method === 'PATCH') {
          const b = await readBody(req);
          const sets = []; const vals = [];
          for (const f of ['text', 'status', 'resolution', 'name', 'phone']) if (b[f] !== undefined) { sets.push(`${f}=?`); vals.push(b[f]); }
          if (!sets.length) return json(res, 400, { error: 'مفيش حاجة تتعدل' });
          vals.push(id);
          db.prepare(`UPDATE complaints SET ${sets.join(',')} WHERE id=?`).run(...vals);
          return json(res, 200, { complaint: db.prepare('SELECT * FROM complaints WHERE id=?').get(id) });
        }
        if (req.method === 'DELETE') { db.prepare('DELETE FROM complaints WHERE id=?').run(id); return json(res, 200, { ok: true }); }
      }

      // ---------------------------------------------------------------- cash expenses
      if (p === '/api/expenses') {
        if (req.method === 'GET') {
          const day = url.searchParams.get('date') || nowLocal().slice(0, 10);
          const rows = db.prepare('SELECT * FROM expenses WHERE substr(at,1,10)=? ORDER BY id DESC').all(day);
          return json(res, 200, { date: day, expenses: rows, total: r2(rows.reduce((a, x) => a + Number(x.amount), 0)) });
        }
        if (req.method === 'POST') {
          const b = await readBody(req);
          if (!Number(b.amount)) return json(res, 400, { error: 'اكتب المبلغ' });
          const shift = db.prepare("SELECT id FROM shifts WHERE status='open' ORDER BY id DESC LIMIT 1").get();
          const id = db.prepare('INSERT INTO expenses(at,category,amount,note,user_id,shift_id) VALUES(?,?,?,?,?,?)')
            .run(nowLocal(), b.category || 'مصروف', r2(b.amount), b.note || null, user.id, shift ? shift.id : null).lastInsertRowid;
          return json(res, 200, { expense: db.prepare('SELECT * FROM expenses WHERE id=?').get(id) });
        }
      }
      if ((m = p.match(/^\/api\/expenses\/(\d+)$/)) && req.method === 'DELETE') {
        db.prepare('DELETE FROM expenses WHERE id=?').run(Number(m[1]));
        return json(res, 200, { ok: true });
      }

""" + anchor
assert anchor in s
s = s.replace(anchor, block, 1)

# permissions: the dashboard needs nothing new; complaints and expenses ride on existing keys
s = s.replace("""  if (p.startsWith('/api/customers')) return 'customers';""",
"""  if (p.startsWith('/api/customers')) return 'customers';
  if (p.startsWith('/api/dashboard')) return null;
  if (p.startsWith('/api/complaints')) return 'customers';
  if (p.startsWith('/api/expenses')) return write ? 'closing' : null;""", 1)
open(p, 'w', encoding='utf-8').write(s)
print('backend: dashboard, complaints, expenses, order type, line discount')
