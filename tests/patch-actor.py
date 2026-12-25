import io, re
p = '/downloads/smartrescafe/app/server/api.js'
s = io.open(p, encoding='utf-8').read()

anchor = "    // ---- online orders waiting for a phone call before anything is cooked\n"
assert anchor in s, 'anchor missing'

insert = """    // ---- who is calling: the same session the rest of the API uses. These routes sit in front
    // of the main /api block, so they resolve the session themselves instead of leaning on it.
    const actorToken = req.headers['x-token'] || (cookies(req).srcf_session || '');
    const actorSession = actorToken ? db.prepare('SELECT user_id FROM sessions WHERE token=?').get(actorToken) : null;
    const actorId = actorSession ? actorSession.user_id : null;

"""
s = s.replace(anchor, insert + anchor, 1)

start = s.index(insert)
end = s.index("    if (p === '/api/online/refused'", start)
block = s[start:end]
n = block.count('audit(db, user.id,')
block2 = block.replace('audit(db, user.id,', 'audit(db, actorId,')
s = s[:start] + block2 + s[end:]
io.open(p, 'w', encoding='utf-8').write(s)
print('replaced', n, 'audit calls with actorId')
