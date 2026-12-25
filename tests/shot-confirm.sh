#!/bin/bash
# Screenshots the confirmation screen with real waiting orders: worker up, app up, browser shot.
set -u
cd /downloads/smartrescafe || exit 1
mkdir -p /tmp/e2e
rm -rf /tmp/e2e/app.db /tmp/e2e/app.db-wal /tmp/e2e/app.db-shm /tmp/e2e/smartrescafe.db*

xvfb-run -a ./node_modules/.bin/electron tests/api-prep-main.cjs --no-sandbox --disable-gpu > /dev/null 2>&1 || { echo "prep failed"; exit 1; }

cd api-worker || exit 1
npx wrangler d1 execute smartrescafe-menu --local --file schema.sql > /dev/null 2>&1
npx wrangler d1 execute smartrescafe-menu --local --file schema2.sql > /dev/null 2>&1
SHOP_TOKEN=e2e-shop-token KEY_SCOPES='["read.menu","read.orders","write.orders"]' KEY_RATE=500 node seed.mjs > /tmp/e2e/seed.sql 2> /tmp/e2e/key.json || { echo "seed failed"; exit 1; }
node -e '
const fs = require("fs"), crypto = require("crypto");
const menu = fs.readFileSync("/tmp/e2e/menu.json", "utf8");
const hash = crypto.createHash("sha256").update("test-push-key-1234").digest("hex");
const sql = "INSERT OR REPLACE INTO menu_snapshots(token,payload,shop,pushed_at,key_hash) VALUES(\x27e2e-shop-token\x27,\x27" + menu.replace(/\x27/g, "\x27\x27") + "\x27,\x27مطعم التجربة\x27,\x27" + new Date().toISOString() + "\x27,\x27" + hash + "\x27);";
fs.appendFileSync("/tmp/e2e/seed.sql", sql + "\n");
'
npx wrangler d1 execute smartrescafe-menu --local --file /tmp/e2e/seed.sql > /dev/null 2>&1 || { echo "d1 seed failed"; exit 1; }
npx wrangler d1 execute smartrescafe-menu --local --command 'DELETE FROM api_rate; DELETE FROM api_nonces; DELETE FROM api_orders;' > /dev/null 2>&1

npx wrangler dev --port 8787 --ip 127.0.0.1 > /tmp/e2e/dev-shot.log 2>&1 &
DEV_PID=$!
trap 'kill $DEV_PID 2>/dev/null' EXIT

for i in $(seq 1 45); do
  sleep 2
  code=$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8787/v1/health)
  if [ "$code" = "200" ]; then echo "worker ready"; break; fi
done

cd /downloads/smartrescafe || exit 1
xvfb-run -a ./node_modules/.bin/electron tests/leave-waiting-main.cjs --no-sandbox --disable-gpu 2>&1 | grep -vE "bus.cc|Failed|Could not parse|GPU|Fontconfig"

python3 - <<'PY'
import sqlite3, os
p = '/tmp/e2e/smartrescafe.db'
if os.path.exists(p):
    os.remove(p)
c = sqlite3.connect('/tmp/e2e/app.db')
c.execute("VACUUM INTO '/tmp/e2e/smartrescafe.db'")
c.close()
d = sqlite3.connect(p)
print('app db rows: users', d.execute('select count(*) from users').fetchone()[0], 'waiting', d.execute("select count(*) from orders where status='held'").fetchone()[0])
PY

SRCF_DATA=/tmp/e2e timeout 180 xvfb-run -a --server-args="-screen 0 1600x1100x24" ./node_modules/.bin/electron . --no-sandbox --disable-gpu > /tmp/e2e/app-shot.log 2>&1 &
sleep 18

TOK=$(curl -s -X POST http://127.0.0.1:4173/api/login -H 'content-type: application/json' -d '{"userId":1,"pin":"1234"}' | python3 -c "import sys,json;print(json.load(sys.stdin).get('token',''))" 2>/dev/null)
echo "login token length: ${#TOK}"
if [ -n "$TOK" ]; then
  timeout 90 xvfb-run -a --server-args="-screen 0 1600x1100x24" ./node_modules/.bin/electron /tmp/eshoot/slices.js "http://127.0.0.1:4173/?t=$TOK#/online-orders" 1440 900 /downloads/app-confirm-screen.png --no-sandbox --disable-gpu 2>&1 | grep -E "wrote|fatal"
fi
pkill -f "electron \." 2>/dev/null
exit 0
