#!/bin/bash
# Phase 2 local acceptance run: fresh schema, two seeded shops, wrangler dev, the test matrix.
set -u
cd /downloads/smartrescafe/api-worker || exit 1

npx wrangler d1 execute smartrescafe-menu --local --file schema.sql > /dev/null 2>&1
npx wrangler d1 execute smartrescafe-menu --local --file schema2.sql > /dev/null 2>&1
node seed2.mjs > seed2.sql 2>/dev/null
npx wrangler d1 execute smartrescafe-menu --local --file seed2.sql > /dev/null 2>&1
npx wrangler d1 execute smartrescafe-menu --local --command 'DELETE FROM api_rate; DELETE FROM api_nonces; DELETE FROM api_requests; DELETE FROM api_orders; DELETE FROM api_idempotency; DELETE FROM api_webhook_deliveries;' > /dev/null 2>&1

npx wrangler dev --port 8787 --ip 127.0.0.1 > dev2.log 2>&1 &
DEV_PID=$!
trap 'kill $DEV_PID 2>/dev/null' EXIT

for i in $(seq 1 45); do
  sleep 2
  code=$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8787/v1/health)
  if [ "$code" = "200" ]; then echo "dev server ready"; break; fi
done

node test2.mjs
