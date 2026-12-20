p = 'app/server/api.js'
s = open(p, encoding='utf-8').read()
old = """        const r = db.prepare('SELECT * FROM reservations WHERE id=?').get(id);
        if (!r) return json(res, 404, { error: 'الحجز مش موجود' });
        if (req.method === 'PATCH') {"""
new = """        const r = db.prepare('SELECT * FROM reservations WHERE id=?').get(id);
        if (!r) return json(res, 404, { error: 'الحجز مش موجود' });
        if (req.method === 'GET') return json(res, 200, { reservation: r });
        if (req.method === 'PATCH') {"""
assert old in s
s = s.replace(old, new, 1)
open(p, 'w', encoding='utf-8').write(s)
print('reservation GET ok')
