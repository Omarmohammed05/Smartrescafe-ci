#!/bin/bash
# A fresh install: nothing saved yet, so the keys screen offers the deployed address.
set -u
cd /downloads/smartrescafe || exit 1
pkill -f "electron ." >/dev/null 2>&1; sleep 2
python3 tests/mk-testdb.py >/dev/null 2>&1 || exit 1
python3 - <<'PY'
import sqlite3
c = sqlite3.connect('/tmp/e2e/smartrescafe.db')
c.execute("DELETE FROM settings WHERE key='api_base'")
c.execute("DELETE FROM api_keys") if False else None
c.commit()
print('fresh: no api_base')
PY
SRCF_DATA=/tmp/e2e timeout 120 xvfb-run -a --server-args="-screen 0 1600x1100x24" ./node_modules/.bin/electron . --no-sandbox --disable-gpu > /tmp/e2e/app-fresh.log 2>&1 &
sleep 18
TOK=$(curl -s -m 5 -X POST http://127.0.0.1:4173/api/login -H 'content-type: application/json' -d '{"userId":1,"pin":"1234"}' | python3 -c "import sys,json;print(json.load(sys.stdin).get('token',''))" 2>/dev/null)
echo "token len ${#TOK}"
if [ -n "$TOK" ]; then
  timeout 60 xvfb-run -a --server-args="-screen 0 1600x1100x24" ./node_modules/.bin/electron /tmp/eshoot/slices.js "http://127.0.0.1:4173/?t=$TOK#/developer" 1440 700 /downloads/app-keys-fresh.png --no-sandbox --disable-gpu 2>&1 | grep -E "wrote|fatal"
fi
exit 0
