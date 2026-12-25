import sqlite3, os
dst = '/tmp/e2e/smartrescafe.db'
if os.path.exists(dst):
    os.remove(dst)
c = sqlite3.connect('/tmp/e2e/app.db')
c.execute("VACUUM INTO '%s'" % dst)
c.close()
c = sqlite3.connect(dst)
print('users', list(c.execute('select id,name from users')))
print('api_base', list(c.execute("select value from settings where key='api_base'")))
