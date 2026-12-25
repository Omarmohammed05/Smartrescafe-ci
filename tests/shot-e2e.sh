#!/bin/bash
# Opens the app on the end-to-end data and screenshots the orders screen.
set -u
cd /downloads/smartrescafe || exit 1

python3 - <<'PY'
import sqlite3, os
p = '/tmp/e2e/smartrescafe.db'
if os.path.exists(p):
    os.remove(p)
c = sqlite3.connect('/tmp/e2e/app.db')
c.execute("VACUUM INTO '/tmp/e2e/smartrescafe.db'")
c.close()
d = sqlite3.connect(p)
print('users:', d.execute('select count(*) from users').fetchone()[0], 'orders:', d.execute('select count(*) from orders').fetchone()[0])
PY

SRCF_DATA=/tmp/e2e timeout 150 xvfb-run -a --server-args="-screen 0 1600x1100x24" ./node_modules/.bin/electron . --no-sandbox --disable-gpu > /tmp/e2e/app5.log 2>&1 &
sleep 15

TOK=$(curl -s -X POST http://127.0.0.1:4173/api/login -H 'content-type: application/json' -d '{"userId":1,"pin":"1234"}' | python3 -c "import sys,json;print(json.load(sys.stdin).get('token',''))")
echo "token len ${#TOK}"
echo "$TOK" > /tmp/e2e/tok
if [ -n "$TOK" ]; then
  timeout 100 xvfb-run -a --server-args="-screen 0 1600x1100x24" ./node_modules/.bin/electron /tmp/eshoot/slices.js "http://127.0.0.1:4173/?t=$TOK#/orders" 1440 900 /downloads/app-orders-e2e.png --no-sandbox --disable-gpu 2>&1 | grep -E "wrote|fatal"
fi
pkill -f "electron ." 2>/dev/null
exit 0
