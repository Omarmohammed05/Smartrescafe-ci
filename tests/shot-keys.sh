#!/bin/bash
# Keys screen: worker up, app up, one key created through the app's own endpoint, then a shot.
set -u
cd /downloads/smartrescafe || exit 1
pkill -f electron >/dev/null 2>&1; sleep 3

cd api-worker || exit 1
npx wrangler dev --port 8787 --ip 127.0.0.1 > /tmp/e2e/dev-keys.log 2>&1 &
DEV_PID=$!
trap 'kill $DEV_PID 2>/dev/null' EXIT
for i in $(seq 1 45); do
  sleep 2
  code=$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8787/v1/health)
  if [ "$code" = "200" ]; then echo "worker ready"; break; fi
done

cd /downloads/smartrescafe || exit 1
SRCF_DATA=/tmp/e2e timeout 150 xvfb-run -a --server-args="-screen 0 1600x1100x24" ./node_modules/.bin/electron . --no-sandbox --disable-gpu > /tmp/e2e/app-keys.log 2>&1 &
sleep 18

TOK=$(curl -s -m 5 -X POST http://127.0.0.1:4173/api/login -H 'content-type: application/json' -d '{"userId":1,"pin":"1234"}' | python3 -c "import sys,json;print(json.load(sys.stdin).get('token',''))" 2>/dev/null)
echo "token length: ${#TOK}"

echo "list before: $(curl -s -m 8 "http://127.0.0.1:4173/api/developer/keys" -H "x-token: $TOK" | head -c 160)"
echo "create: $(curl -s -m 8 -X POST "http://127.0.0.1:4173/api/developer/keys" -H "x-token: $TOK" -H 'content-type: application/json' -d '{"name":"موقع المطعم","scopes":["read.menu","write.orders"],"rate_per_min":30}' | head -c 200)"
echo "list after: $(curl -s -m 8 "http://127.0.0.1:4173/api/developer/keys" -H "x-token: $TOK" | head -c 260)"

if [ -n "$TOK" ]; then
  timeout 60 xvfb-run -a --server-args="-screen 0 1600x1100x24" ./node_modules/.bin/electron /tmp/eshoot/slices.js "http://127.0.0.1:4173/?t=$TOK#/developer" 1440 900 /downloads/app-keys-screen.png --no-sandbox --disable-gpu 2>&1 | grep -E "wrote|fatal"
fi
exit 0
