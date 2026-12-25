// Phase 1 acceptance test. Runs against a local `wrangler dev` and prints one line per case.
// Every case is a real HTTP request with a real HMAC signature; nothing is mocked.
import crypto from 'node:crypto';

const BASE = process.env.API_BASE || 'http://127.0.0.1:8787';
const KEY = process.env.API_KEY;
const SECRET = process.env.API_SECRET;

const results = [];
const hex = (b) => Buffer.from(b).toString('hex');
const sha256 = (t) => hex(crypto.createHash('sha256').update(t).digest());

function sign(method, path, body, secret = SECRET, ts = Math.floor(Date.now() / 1000), nonce = crypto.randomBytes(12).toString('hex')) {
  const base = [method, path, String(ts), nonce, sha256(body)].join('\n');
  const sig = crypto.createHmac('sha256', secret).update(base).digest('hex');
  return { 'x-srcf-key': KEY, 'x-srcf-timestamp': String(ts), 'x-srcf-nonce': nonce, 'x-srcf-signature': sig };
}

async function call(name, expectStatus, { method = 'GET', path = '/v1/menu', headers = {}, body = '' } = {}) {
  const res = await fetch(BASE + path, { method, headers, body: body || undefined });
  let parsed = null;
  try { parsed = await res.json(); } catch { parsed = null; }
  const ok = res.status === expectStatus;
  const code = parsed && parsed.error ? parsed.error.code : (parsed && parsed.ok ? 'ok' : '');
  results.push({ name, expect: expectStatus, got: res.status, code, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name.padEnd(44)} expect ${expectStatus} got ${res.status}${code ? ' (' + code + ')' : ''}`);
  return parsed;
}

// 1. health, no credentials at all
await call('health without credentials', 200, { path: '/v1/health' });

// 2. a read with no signature
await call('menu with no credentials', 401);

// 3. a wrong secret
await call('menu signed with a wrong secret', 401, { headers: sign('GET', '/v1/menu', '', 'not-the-secret') });

// 4. the real thing
const menu = await call('menu signed correctly', 200, { headers: sign('GET', '/v1/menu', '') });
if (menu) {
  console.log(`      shop="${menu.shop}" items=${menu.items.length} categories=${menu.categories.length} currency="${menu.currency}" stale=${menu.stale}`);
}

// 5. replay of the same nonce and timestamp
const replayHeaders = sign('GET', '/v1/menu', '');
await call('first use of the nonce', 200, { headers: replayHeaders });
await call('same nonce again (replay)', 401, { headers: replayHeaders });

// 6. a timestamp ten minutes old
const oldTs = Math.floor(Date.now() / 1000) - 600;
await call('timestamp ten minutes old', 401, { headers: sign('GET', '/v1/menu', '', SECRET, oldTs) });

// 7. a signature made for a different path (tampering)
const forOtherPath = sign('GET', '/v1/shop', '');
await call('signature reused on another path', 401, { headers: forOtherPath });

// 8. shop summary and one item
await call('shop summary', 200, { path: '/v1/shop', headers: sign('GET', '/v1/shop', '') });
const firstItem = menu && menu.items && menu.items[0];
if (firstItem) {
  const one = await call(`item ${firstItem.id}`, 200, { path: '/v1/items/' + encodeURIComponent(firstItem.id), headers: sign('GET', '/v1/items/' + encodeURIComponent(firstItem.id), '') });
  if (one) console.log(`      ${one.name} — ${one.price} ${one.currency}`);
}
await call('unknown item', 404, { path: '/v1/items/does-not-exist', headers: sign('GET', '/v1/items/does-not-exist', '') });

// 9. rate limit: the key allows 20 a minute, so the 21st inside this minute is refused
let limited = null;
for (let i = 0; i < 25; i += 1) {
  const res = await fetch(BASE + '/v1/menu', { headers: sign('GET', '/v1/menu', '') });
  if (res.status === 429) { limited = res; break; }
}
const ok429 = !!limited;
results.push({ name: 'rate limit kicks in past the allowance', expect: 429, got: limited ? 429 : 200, code: 'rate_limited', ok: ok429 });
console.log(`${ok429 ? 'PASS' : 'FAIL'}  ${'rate limit kicks in past the allowance'.padEnd(44)} expect 429 got ${limited ? 429 : 200}${limited ? ' (rate_limited, retry-after ' + limited.headers.get('retry-after') + 's)' : ''}`);

const passed = results.filter((r) => r.ok).length;
console.log(`\n${passed}/${results.length} cases passed`);
import fs from 'node:fs';
fs.writeFileSync(new URL('./test-results.json', import.meta.url), JSON.stringify({ at: new Date().toISOString(), base: BASE, results }, null, 2));
