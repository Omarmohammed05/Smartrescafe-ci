p = 'app/server/api.js'
s = open(p, encoding='utf-8').read()

anchor = "      // ---------------------------------------------------------------- suppliers + purchases"
assert anchor in s, 'anchor missing'

block = r"""      // ---------------------------------------------------------------- customers: detail, moves, delete
      if ((m = p.match(/^\/api\/customers\/(\d+)$/))) {
        const id = Number(m[1]);
        const c = db.prepare('SELECT * FROM customers WHERE id=?').get(id);
        if (!c) return json(res, 404, { error: 'العميل مش موجود' });
        if (req.method === 'GET') {
          return json(res, 200, {
            customer: c,
            orders: db.prepare("SELECT id,number,type,total,closed_at FROM orders WHERE customer_id=? AND status='paid' ORDER BY id DESC LIMIT 50").all(id),
            moves: db.prepare('SELECT * FROM customer_moves WHERE customer_id=? ORDER BY id DESC LIMIT 100').all(id),
          });
        }
        if (req.method === 'DELETE') {
          const used = db.prepare('SELECT COUNT(*) c FROM orders WHERE customer_id=?').get(id).c;
          if (used) return json(res, 400, { error: 'العميل عليه فواتير — مينفعش يتمسح، اقدر تعدله أو تقفله' });
          db.prepare('DELETE FROM customer_moves WHERE customer_id=?').run(id);
          db.prepare('DELETE FROM customers WHERE id=?').run(id);
          audit(db, user.id, 'customer_delete', 'customer', id, {});
          return json(res, 200, { ok: true });
        }
      }
      if ((m = p.match(/^\/api\/customers\/(\d+)\/move$/)) && req.method === 'POST') {
        const id = Number(m[1]);
        const c = db.prepare('SELECT * FROM customers WHERE id=?').get(id);
        if (!c) return json(res, 404, { error: 'العميل مش موجود' });
        const b = await readBody(req);
        const kind = b.kind === 'credit' ? 'credit' : 'points';
        const amount = Number(b.amount || 0);
        if (!amount) return json(res, 400, { error: 'اكتب قيمة' });
        if (kind === 'points') db.prepare('UPDATE customers SET points=points+? WHERE id=?').run(Math.round(amount), id);
        else db.prepare('UPDATE customers SET balance=balance+? WHERE id=?').run(r2(amount), id);
        db.prepare('INSERT INTO customer_moves(customer_id,kind,amount,order_id,reason,user_id,at) VALUES(?,?,?,?,?,?,?)')
          .run(id, kind, amount, null, b.reason || (kind === 'points' ? 'تعديل نقاط يدوي' : 'تسديد رصيد'), user.id, nowLocal());
        audit(db, user.id, 'customer_move', 'customer', id, { kind, amount });
        return json(res, 200, { customer: db.prepare('SELECT * FROM customers WHERE id=?').get(id) });
      }

      // ---------------------------------------------------------------- delivery: zones + drivers
      if (p === '/api/zones') {
        if (req.method === 'GET') return json(res, 200, { zones: db.prepare('SELECT * FROM zones ORDER BY name').all() });
        if (req.method === 'POST') {
          const b = await readBody(req);
          if (!b.name) return json(res, 400, { error: 'اسم المنطقة مطلوب' });
          const id = db.prepare('INSERT INTO zones(name,fee,min_order,minutes,active) VALUES(?,?,?,?,?)')
            .run(b.name, r2(b.fee || 0), r2(b.min_order || 0), Number(b.minutes || 30), b.active === 0 ? 0 : 1).lastInsertRowid;
          return json(res, 200, { zone: db.prepare('SELECT * FROM zones WHERE id=?').get(id) });
        }
      }
      if ((m = p.match(/^\/api\/zones\/(\d+)$/))) {
        const id = Number(m[1]);
        if (req.method === 'PATCH') {
          const b = await readBody(req);
          const sets = []; const vals = [];
          for (const f of ['name', 'fee', 'min_order', 'minutes', 'active']) if (b[f] !== undefined) { sets.push(`${f}=?`); vals.push(b[f]); }
          if (!sets.length) return json(res, 400, { error: 'مفيش حاجة تتعدل' });
          vals.push(id);
          db.prepare(`UPDATE zones SET ${sets.join(',')} WHERE id=?`).run(...vals);
          return json(res, 200, { zone: db.prepare('SELECT * FROM zones WHERE id=?').get(id) });
        }
        if (req.method === 'DELETE') {
          const used = db.prepare('SELECT COUNT(*) c FROM orders WHERE zone_id=?').get(id).c;
          if (used) { db.prepare('UPDATE zones SET active=0 WHERE id=?').run(id); return json(res, 200, { ok: true, archived: true }); }
          db.prepare('DELETE FROM zones WHERE id=?').run(id);
          return json(res, 200, { ok: true });
        }
      }
      if (p === '/api/drivers') {
        if (req.method === 'GET') {
          return json(res, 200, { drivers: db.prepare(`SELECT d.*, z.name zone_name FROM drivers d LEFT JOIN zones z ON z.id=d.zone_id ORDER BY d.name`).all() });
        }
        if (req.method === 'POST') {
          const b = await readBody(req);
          if (!b.name) return json(res, 400, { error: 'اسم الدرايفر مطلوب' });
          const id = db.prepare('INSERT INTO drivers(name,phone,zone_id,active,notes) VALUES(?,?,?,?,?)')
            .run(b.name, b.phone || null, b.zone_id || null, b.active === 0 ? 0 : 1, b.notes || null).lastInsertRowid;
          return json(res, 200, { driver: db.prepare('SELECT * FROM drivers WHERE id=?').get(id) });
        }
      }
      if ((m = p.match(/^\/api\/drivers\/(\d+)$/))) {
        const id = Number(m[1]);
        if (req.method === 'PATCH') {
          const b = await readBody(req);
          const sets = []; const vals = [];
          for (const f of ['name', 'phone', 'zone_id', 'active', 'notes']) if (b[f] !== undefined) { sets.push(`${f}=?`); vals.push(b[f]); }
          if (!sets.length) return json(res, 400, { error: 'مفيش حاجة تتعدل' });
          vals.push(id);
          db.prepare(`UPDATE drivers SET ${sets.join(',')} WHERE id=?`).run(...vals);
          return json(res, 200, { driver: db.prepare('SELECT * FROM drivers WHERE id=?').get(id) });
        }
        if (req.method === 'DELETE') {
          db.prepare('UPDATE drivers SET active=0 WHERE id=?').run(id);
          return json(res, 200, { ok: true, archived: true });
        }
      }
      if (p === '/api/delivery' && req.method === 'GET') {
        // the board: what is out with a driver right now, plus who is free to take it
        const orders = db.prepare(`SELECT o.id,o.number,o.status,o.total,o.delivery_fee,o.delivery_address,o.created_at,
            o.zone_id,o.driver_id, z.name zone_name, d.name driver_name, c.name customer_name, c.phone customer_phone
          FROM orders o LEFT JOIN zones z ON z.id=o.zone_id LEFT JOIN drivers d ON d.id=o.driver_id
          LEFT JOIN customers c ON c.id=o.customer_id
          WHERE o.type='delivery' AND o.status IN ('open','held') ORDER BY o.created_at`).all();
        return json(res, 200, { orders,
          drivers: db.prepare('SELECT * FROM drivers WHERE active=1 ORDER BY name').all(),
          zones: db.prepare('SELECT * FROM zones WHERE active=1 ORDER BY name').all() });
      }

      // ---------------------------------------------------------------- reservations
      if (p === '/api/reservations') {
        if (req.method === 'GET') {
          const day = url.searchParams.get('date') || nowLocal().slice(0, 10);
          const rows = db.prepare(`SELECT r.*, t.name table_name FROM reservations r LEFT JOIN tables t ON t.id=r.table_id
            WHERE substr(r.at,1,10)=? ORDER BY r.at`).all(day);
          return json(res, 200, { date: day, reservations: rows });
        }
        if (req.method === 'POST') {
          const b = await readBody(req);
          if (!b.name) return json(res, 400, { error: 'اسم صاحب الحجز مطلوب' });
          if (!b.at) return json(res, 400, { error: 'ميعاد الحجز مطلوب' });
          const id = db.prepare('INSERT INTO reservations(table_id,customer_id,name,phone,at,party,notes) VALUES(?,?,?,?,?,?,?)')
            .run(b.tableId || null, b.customerId || null, b.name, b.phone || null, b.at, Number(b.party || 2), b.notes || null).lastInsertRowid;
          audit(db, user.id, 'reservation_create', 'reservation', id, { at: b.at });
          return json(res, 200, { reservation: db.prepare('SELECT * FROM reservations WHERE id=?').get(id) });
        }
      }
      if ((m = p.match(/^\/api\/reservations\/(\d+)$/))) {
        const id = Number(m[1]);
        const r = db.prepare('SELECT * FROM reservations WHERE id=?').get(id);
        if (!r) return json(res, 404, { error: 'الحجز مش موجود' });
        if (req.method === 'PATCH') {
          const b = await readBody(req);
          const sets = []; const vals = [];
          for (const f of ['table_id', 'name', 'phone', 'at', 'party', 'notes', 'customer_id']) if (b[f] !== undefined) { sets.push(`${f}=?`); vals.push(b[f]); }
          if (!sets.length) return json(res, 400, { error: 'مفيش حاجة تتعدل' });
          vals.push(id);
          db.prepare(`UPDATE reservations SET ${sets.join(',')} WHERE id=?`).run(...vals);
          return json(res, 200, { reservation: db.prepare('SELECT * FROM reservations WHERE id=?').get(id) });
        }
        if (req.method === 'DELETE') {
          db.prepare('DELETE FROM reservations WHERE id=?').run(id);
          return json(res, 200, { ok: true });
        }
      }
      if ((m = p.match(/^\/api\/reservations\/(\d+)\/status$/)) && req.method === 'POST') {
        const id = Number(m[1]);
        const r = db.prepare('SELECT * FROM reservations WHERE id=?').get(id);
        if (!r) return json(res, 404, { error: 'الحجز مش موجود' });
        const b = await readBody(req);
        const status = b.status;
        if (!['booked', 'seated', 'done', 'cancelled', 'no_show'].includes(status)) return json(res, 400, { error: 'حالة غير معروفة' });
        db.prepare('UPDATE reservations SET status=? WHERE id=?').run(status, id);
        // seating holds the table so the floor plan shows it, and closing the booking frees it again
        if (r.table_id) {
          if (status === 'seated') db.prepare("UPDATE tables SET status='reserved' WHERE id=? AND status='free'").run(r.table_id);
          if (['done', 'cancelled', 'no_show'].includes(status)) db.prepare("UPDATE tables SET status='free' WHERE id=? AND status='reserved'").run(r.table_id);
        }
        audit(db, user.id, 'reservation_status', 'reservation', id, { status });
        return json(res, 200, { reservation: db.prepare('SELECT * FROM reservations WHERE id=?').get(id) });
      }

      // ---------------------------------------------------------------- roles + permissions
      if (p === '/api/roles' && req.method === 'GET') {
        const counts = db.prepare('SELECT role_id, COUNT(*) c FROM users WHERE active=1 AND role_id IS NOT NULL GROUP BY role_id').all();
        return json(res, 200, {
          perms: PERMS,
          roles: db.prepare('SELECT * FROM roles ORDER BY builtin DESC, id').all()
            .map((r) => ({ ...r, perms: JSON.parse(r.perms), users: (counts.find((c) => c.role_id === r.id) || { c: 0 }).c })),
        });
      }
      if (p === '/api/roles' && req.method === 'POST') {
        const b = await readBody(req);
        if (!b.name) return json(res, 400, { error: 'اسم الدور مطلوب' });
        const perms = (b.perms || []).filter((k) => PERMS[k]);
        try {
          const id = db.prepare('INSERT INTO roles(name,perms,builtin) VALUES(?,?,0)').run(b.name, JSON.stringify(perms)).lastInsertRowid;
          audit(db, user.id, 'role_create', 'role', id, { perms });
          return json(res, 200, { role: { id, name: b.name, perms, builtin: 0 } });
        } catch { return json(res, 400, { error: 'فيه دور بالاسم ده' }); }
      }
      if ((m = p.match(/^\/api\/roles\/(\d+)$/))) {
        const id = Number(m[1]);
        const role = db.prepare('SELECT * FROM roles WHERE id=?').get(id);
        if (!role) return json(res, 404, { error: 'الدور مش موجود' });
        if (req.method === 'PATCH') {
          const b = await readBody(req);
          if (b.perms) {
            const perms = b.perms.filter((k) => PERMS[k]);
            db.prepare('UPDATE roles SET perms=? WHERE id=?').run(JSON.stringify(perms), id);
          }
          if (b.name && !role.builtin) db.prepare('UPDATE roles SET name=? WHERE id=?').run(b.name, id);
          audit(db, user.id, 'role_update', 'role', id, { perms: b.perms });
          return json(res, 200, { role: db.prepare('SELECT * FROM roles WHERE id=?').get(id) });
        }
        if (req.method === 'DELETE') {
          if (role.builtin) return json(res, 400, { error: 'الدور الأساسي مينفعش يتمسح' });
          const used = db.prepare('SELECT COUNT(*) c FROM users WHERE role_id=?').get(id).c;
          if (used) return json(res, 400, { error: 'فيه موظفين على الدور ده' });
          db.prepare('DELETE FROM roles WHERE id=?').run(id);
          return json(res, 200, { ok: true });
        }
      }
      if ((m = p.match(/^\/api\/users\/(\d+)$/)) && req.method === 'PATCH') {
        const id = Number(m[1]);
        const b = await readBody(req);
        if (b.role_id !== undefined) db.prepare('UPDATE users SET role_id=? WHERE id=?').run(b.role_id || null, id);
        audit(db, user.id, 'user_role', 'user', id, { role_id: b.role_id });
        return json(res, 200, { ok: true });
      }

      // ---------------------------------------------------------------- backup
      if (p === '/api/backup' && req.method === 'POST') {
        const dir = path.join(opts.dataDir || path.join(process.cwd(), 'data'), 'backups');
        fs.mkdirSync(dir, { recursive: true });
        const name = 'smartrescafe-' + nowLocal().replace(/[: ]/g, '-') + '.db';
        const file = path.join(dir, name);
        try { db.prepare('VACUUM INTO ?').run(file); }
        catch { fs.copyFileSync(db.name, file); }
        const st = fs.statSync(file);
        audit(db, user.id, 'backup', 'db', null, { file: name });
        return json(res, 200, { backup: { file: name, bytes: st.size, at: nowLocal() } });
      }
      if (p === '/api/backup' && req.method === 'GET') {
        const dir = path.join(opts.dataDir || path.join(process.cwd(), 'data'), 'backups');
        const files = fs.existsSync(dir)
          ? fs.readdirSync(dir).filter((f) => f.endsWith('.db')).map((f) => ({ file: f, bytes: fs.statSync(path.join(dir, f)).size }))
            .sort((a, b2) => (a.file < b2.file ? 1 : -1)).slice(0, 20)
          : [];
        return json(res, 200, { backups: files });
      }

"""
s = s.replace(anchor, block + anchor, 1)

# users list: include the role name of a custom role
s = s.replace("return json(res, 200, { users: db.prepare('SELECT id,name,role FROM users WHERE active=1 ORDER BY id').all() });",
"return json(res, 200, { users: db.prepare(`SELECT u.id,u.name,u.role,u.role_id,COALESCE(r.name,u.role) role_name FROM users u LEFT JOIN roles r ON r.id=u.role_id WHERE u.active=1 ORDER BY u.id`).all() });",1)

open(p, 'w', encoding='utf-8').write(s)
print('routes added')
