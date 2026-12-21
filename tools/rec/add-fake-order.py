# Put one extra order (number 0099) into a backup file so a merge has something to insert.
import sqlite3, sys
p = sys.argv[1]
db = sqlite3.connect(p)
row = db.execute('SELECT * FROM orders ORDER BY id LIMIT 1').fetchone()
cols = [d[0] for d in db.execute('SELECT * FROM orders LIMIT 1').description]
if not row:
    print('EMPTY'); sys.exit(1)
vals = []
for c, v in zip(cols, row):
    if c == 'id': vals.append(None)
    elif c == 'number': vals.append('0099')
    elif c == 'created_at': vals.append('2026-12-21 12:00:00')
    else: vals.append(v)
db.execute('INSERT INTO orders(%s) VALUES(%s)' % (','.join(cols), ','.join('?' * len(cols))), vals)
db.commit()
print('orders now', db.execute('SELECT COUNT(*) FROM orders').fetchone()[0])
