#!/bin/bash
# Why is the address POST body empty? Start the app alone and ask it directly.
set -u
cd /downloads/smartrescafe || exit 1
pkill -f "electron ." >/dev/null 2>&1; sleep 2
SRCF_DATA=/tmp/e2e timeout 90 xvfb-run -a --server-args="-screen 0 1600x1100x24" ./node_modules/.bin/electron . --no-sandbox --disable-gpu > /tmp/e2e/app-addr.log 2>&1 &
sleep 18
TOK=$(curl -s -m 5 -X POST http://127.0.0.1:4173/api/login -H 'content-type: application/json' -d '{"userId":1,"pin":"1234"}' | python3 -c "import sys,json;print(json.load(sys.stdin).get('token',''))" 2>/dev/null)
echo "token len ${#TOK}"
echo "--- POST address, full response:"
curl -s -i -m 8 -X POST http://127.0.0.1:4173/api/developer/address -H "x-token: $TOK" -H 'content-type: application/json' -d '{"api_base":"http://127.0.0.1:8787"}' | head -12
echo "--- GET keys right after:"
curl -s -m 8 http://127.0.0.1:4173/api/developer/keys -H "x-token: $TOK" | head -c 200
echo
exit 0
