import io
p = '/downloads/smartrescafe/app/server/api.js'
s = io.open(p, encoding='utf-8').read()
for act in ['hours_saved', 'hours_closed_until', 'online_confirm_minutes']:
    old = "audit(db, user.id, '%s'" % act
    new = "audit(db, actorId, '%s'" % act
    assert old in s, act
    s = s.replace(old, new, 1)
io.open(p, 'w', encoding='utf-8').write(s)
print('fixed 3 more')
