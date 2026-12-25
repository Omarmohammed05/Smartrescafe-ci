// Key management: the shop creates a partner key, the partner uses it, the shop revokes it.
import crypto from 'node:crypto';
import fs from 'node:fs';

const BASE = process.env.API_BASE || 'http://127.0.0.1:8787';
const keys = JSON.parse(fs.readFileSync(new URL('./key2.json', import.meta.url), 'utf8'));
const PUSH = keys.push_key;
const SHOP = keys.open.shop_token;

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name.padEnd(52)} ${detail}`);
};

const hex = (b) => Buffer.from(b).toString('hex');
const sha256 = (t) => hex(crypto.createHash('sha256').update(t).digest());

function signed(keyId, secret, method, path, body = '') {
  const ts = String(Math.floor(Date.now() / 1000));
  const nonce = crypto.randomBytes(12).toString('hex');
  const base = [method, path, ts, nonce, sha256(body)].join('\n');
  const sig = crypto.createHmac('sha256', secret).update(base).digest('hex');
  return { 'x-srcf-key': keyId, 'x-srcf-timestamp': ts, 'x-srcf-nonce': nonce, 'x-srcf-signature': sig, 'content-type': 'application/json' };
}

async function shop(path, body) {
  const res = await fetch(BASE + path, {
    method: 'POST',
    headers: { 'x-push-key': PUSH, 'content-type': 'application/json' },
    body: JSON.stringify({ shop_token: SHOP, ...body }),
  });
  return { status: res.status, body: await res.json() };
}

async function partner(keyId, secret, path) {
  const res = await fetch(BASE + path, { headers: signed(keyId, secret, 'GET', path) });
  return { status: res.status, body: await res.json() };
}

// 1. the shop creates a key
const created = await shop('/v1/shop/keys', { name: 'موقع المطعم', scopes: ['read.menu', 'write.orders'], rate_per_min: 30 });
check('the shop creates a partner key', created.status === 201, `${created.status}`);
const keyId = created.body.key && created.body.key.key_id;
const secret = created.body.secret;
check('the secret comes back once', typeof secret === 'string' && secret.length === 64, secret ? secret.length + ' chars' : 'none');
check('the key carries the scopes asked for', created.body.key && created.body.key.scopes.length === 2, JSON.stringify(created.body.key && created.body.key.scopes));

// 2. the partner uses it
const read = await partner(keyId, secret, '/v1/menu');
check('the new key reads the menu', read.status === 200, `${read.status}`);

// 3. the shop lists its keys, without secrets
const listRes = await fetch(BASE + '/v1/shop/keys?shop_token=' + SHOP, { headers: { 'x-push-key': PUSH } });
const list = await listRes.json();
const found = (list.keys || []).find((k) => k.key_id === keyId);
check('the list shows the key', !!found, found ? found.name : 'missing');
check('the list carries no secret', !JSON.stringify(list).includes(secret), 'clean');

// 4. revoke, and the partner is out
const revoked = await shop('/v1/shop/keys/revoke', { key_id: keyId });
check('the shop revokes it', revoked.status === 200 && revoked.body.status === 'disabled', `${revoked.status}`);
const after = await partner(keyId, secret, '/v1/menu');
check('a revoked key is refused', after.status === 401 && after.body.error.code === 'invalid_key', `${after.status} ${after.body.error && after.body.error.code}`);

// 5. rotate brings it back with a new secret, and the old one stays dead
const rotated = await shop('/v1/shop/keys/rotate', { key_id: keyId });
check('rotate returns a new secret', rotated.status === 200 && rotated.body.secret && rotated.body.secret !== secret, rotated.status);
const withNew = await partner(keyId, rotated.body.secret, '/v1/menu');
check('the new secret works', withNew.status === 200, `${withNew.status}`);
const withOld = await partner(keyId, secret, '/v1/menu');
check('the old secret is dead', withOld.status === 401, `${withOld.status}`);

// 6. a stranger cannot touch the shop's keys
const stranger = await fetch(BASE + '/v1/shop/keys?shop_token=' + SHOP, { headers: { 'x-push-key': 'not-the-push-key-123' } });
check('a wrong push key cannot list keys', stranger.status === 403, `${stranger.status}`);

const passed = results.filter((r) => r.ok).length;
console.log(`\n${passed}/${results.length} key cases passed`);
fs.writeFileSync(new URL('./test3-results.json', import.meta.url), JSON.stringify({ at: new Date().toISOString(), results }, null, 2));
