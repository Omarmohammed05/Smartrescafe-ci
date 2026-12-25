#!/bin/bash
# Starts the app on the end-to-end data, refuses one waiting order over HTTP, and screenshots
# the confirmation screen with both a waiting order and a refused one.
set -u
cd /downloads/smartrescafe || exit 1

SRCF_DATA=/tmp/e2e timeout 150 xvfb-run -a --server-args="-screen 0 1600x1100x24" ./node_modules/.bin/electron . --no-sandbox --disable-gpu > /tmp/e2e/app-ref.log 2>&1 &
sleep 18

TOK=$(curl -s -m 5 -X POST http://127.0.0.1:4173/api/login -H 'content-type: application/json' -d '{"userId":1,"pin":"1234"}' | python3 -c "import sys,json;print(json.load(sys.stdin).get('token',''))" 2>/dev/null)
echo "token length: ${#TOK}"

LIST=$(curl -s -m 5 "http://127.0.0.1:4173/api/online/confirmations" -H "x-token: $TOK")
echo "waiting: $(echo "$LIST" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d['count'], [o['number'] for o in d['orders']])" 2>/dev/null)"

ID=$(echo "$LIST" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d['orders'][-1]['id'] if d['orders'] else '')" 2>/dev/null)
if [ -n "$ID" ]; then
  curl -s -m 5 -X POST "http://127.0.0.1:4173/api/online/confirmations/$ID/reject" -H "x-token: $TOK" -H 'content-type: application/json' -d '{"reason":"العميل مش بيرد"}' | head -c 200
  echo
fi

echo "refused list: $(curl -s -m 5 "http://127.0.0.1:4173/api/online/refused" -H "x-token: $TOK" | head -c 200)"

if [ -n "$TOK" ]; then
  timeout 60 xvfb-run -a --server-args="-screen 0 1600x1100x24" ./node_modules/.bin/electron /tmp/eshoot/slices.js "http://127.0.0.1:4173/?t=$TOK#/online-orders" 1440 1000 /downloads/app-confirm-refused.png --no-sandbox --disable-gpu 2>&1 | grep -E "wrote|fatal"
fi
exit 0
