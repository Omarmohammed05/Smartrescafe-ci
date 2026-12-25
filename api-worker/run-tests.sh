#!/bin/bash
# Local Phase 1 acceptance run: reset counters, start wrangler dev, run the test matrix, stop it.
set -u
cd /downloads/smartrescafe/api-worker || exit 1

# Each run starts from a clean rate counter and nonce store, so the numbers mean the same thing.
npx wrangler d1 execute smartrescafe-menu --local --command 'DELETE FROM api_rate; DELETE FROM api_nonces; DELETE FROM api_requests;' > /dev/null 2>&1

npx wrangler dev --port 8787 --ip 127.0.0.1 > dev.log 2>&1 &
DEV_PID=$!
trap 'kill $DEV_PID 2>/dev/null' EXIT

for i in $(seq 1 45); do
  sleep 2
  code=$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8787/v1/health)
  if [ "$code" = "200" ]; then echo "dev server ready"; break; fi
done

export API_KEY=$(node -e 'console.log(JSON.parse(require("fs").readFileSync("key.json","utf8")).key_id)')
export API_SECRET=$(node -e 'console.log(JSON.parse(require("fs").readFileSync("key.json","utf8")).secret)')
node samples.mjs
node test.mjs
