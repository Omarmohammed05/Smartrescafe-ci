#!/bin/bash
# The routes the screens call, over HTTP this time: address, keys, hours. Then the keys
# screen photographed on a fresh install (default address) and after saving one.
set -u
cd /downloads/smartrescafe || exit 1
pkill -f "electron ." >/dev/null 2>&1; sleep 2

python3 tests/mk-testdb.py >/dev/null 2>&1 || { echo "db copy failed"; exit 1; }
python3 - <<'PY'
import sqlite3
c = sqlite3.connect('/tmp/e2e/smartrescafe.db')
c.execute("DELETE FROM settings WHERE key='api_base'")
c.commit()
print('api_base cleared')
PY

cd api-worker || exit 1
npx wrangler dev --port 8787 --ip 127.0.0.1 > /tmp/e2e/dev-base.log 2>&1 &
DEV_PID=$!
trap 'kill $DEV_PID 2>/dev/null' EXIT
for i in $(seq 1 40); do
  sleep 2
  code=$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8787/v1/health)
  if [ "$code" = "200" ]; then echo "worker ready"; break; fi
done

cd /downloads/smartrescafe || exit 1
SRCF_DATA=/tmp/e2e timeout 200 xvfb-run -a --server-args="-screen 0 1600x1100x24" ./node_modules/.bin/electron . --no-sandbox --disable-gpu > /tmp/e2e/app-base.log 2>&1 &
sleep 20

TOK=$(curl -s -m 5 -X POST http://127.0.0.1:4173/api/login -H 'content-type: application/json' -d '{"userId":1,"pin":"1234"}' | python3 -c "import sys,json;print(json.load(sys.stdin).get('token',''))" 2>/dev/null)
echo "token len ${#TOK}"
echo "keys before:  $(curl -s -m 8 'http://127.0.0.1:4173/api/developer/keys' -H "x-token: $TOK" | head -c 120)"
echo "address POST: $(curl -s -m 8 -X POST 'http://127.0.0.1:4173/api/developer/address' -H "x-token: $TOK" -H 'content-type: application/json' -d '{"api_base":"http://127.0.0.1:8787"}' | head -c 160)"
echo "keys after:   $(curl -s -m 8 'http://127.0.0.1:4173/api/developer/keys' -H "x-token: $TOK" | head -c 200)"
echo "create key:   $(curl -s -m 8 -X POST 'http://127.0.0.1:4173/api/developer/keys' -H "x-token: $TOK" -H 'content-type: application/json' -d '{"name":"موقع المطعم","scopes":["read.menu"],"rate_per_min":30}' | head -c 120)"
echo "hours save:   $(curl -s -m 8 -X POST 'http://127.0.0.1:4173/api/hours' -H "x-token: $TOK" -H 'content-type: application/json' -d '{"week":{"sat":[{"from":"09:00","to":"23:00"}],"sun":[{"from":"09:00","to":"23:00"}],"mon":[{"from":"09:00","to":"23:00"}],"tue":[{"from":"09:00","to":"23:00"}],"wed":[{"from":"09:00","to":"23:00"}],"thu":[{"from":"09:00","to":"23:00"}],"fri":[]},"closures":[]}' | head -c 160)"

if [ -n "$TOK" ]; then
  timeout 90 xvfb-run -a --server-args="-screen 0 1600x1100x24" ./node_modules/.bin/electron /tmp/eshoot/keys.js "http://127.0.0.1:4173/?t=$TOK#/developer" "$TOK" /downloads/app-keys-base.png /downloads/app-keys-saved.png "http://127.0.0.1:8787" --no-sandbox --disable-gpu 2>&1 | grep -E "BEFORE|AFTER|wrote|fatal"
fi
exit 0
