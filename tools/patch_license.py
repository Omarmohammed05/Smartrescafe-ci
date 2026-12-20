p = 'app/server/api.js'
s = open(p, encoding='utf-8').read()

# licence activation must sit behind the login and the licence permission; reading the
# state stays public because the login screen shows whether the copy is locked.
old = """      if (p === '/api/license/activate' && req.method === 'POST') {
        const { text } = await readBody(req);
        const r = license.activate(db, text);
        if (!r.ok) return json(res, 400, { error: r.error });
        audit(db, null, 'license_activated', 'license', 1, { customer: r.payload.customer });
        return json(res, 200, { ok: true, license: license.state(db) });
      }

"""
assert old in s
s = s.replace(old, '', 1)

old = """      if (p === '/api/logout' && req.method === 'POST') {"""
new = """      if (p === '/api/license/activate' && req.method === 'POST') {
        const { text } = await readBody(req);
        const r = license.activate(db, text);
        if (!r.ok) return json(res, 400, { error: r.error });
        audit(db, user.id, 'license_activated', 'license', 1, { customer: r.payload.customer });
        return json(res, 200, { ok: true, license: license.state(db) });
      }

      if (p === '/api/logout' && req.method === 'POST') {"""
assert old in s
s = s.replace(old, new, 1)
open(p, 'w', encoding='utf-8').write(s)
print('licence activation gated')
