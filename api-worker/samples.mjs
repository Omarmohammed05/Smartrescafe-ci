// Captures two real responses for the report: a good one and a refused one.
import crypto from 'node:crypto';
import fs from 'node:fs';

const BASE = process.env.API_BASE || 'http://127.0.0.1:8787';
const KEY = process.env.API_KEY;
const SECRET = process.env.API_SECRET;

const hex = (b) => Buffer.from(b).toString('hex');
const sha256 = (t) => hex(crypto.createHash('sha256').update(t).digest());

function headers(method, path) {
  const ts = String(Math.floor(Date.now() / 1000));
  const nonce = crypto.randomBytes(12).toString('hex');
  const base = [method, path, ts, nonce, sha256('')].join('\n');
  const sig = crypto.createHmac('sha256', SECRET).update(base).digest('hex');
  return { 'x-srcf-key': KEY, 'x-srcf-timestamp': ts, 'x-srcf-nonce': nonce, 'x-srcf-signature': sig };
}

const good = await fetch(BASE + '/v1/menu', { headers: headers('GET', '/v1/menu') });
const goodBody = await good.text();

const bad = await fetch(BASE + '/v1/menu', { headers: { 'x-srcf-key': KEY, 'x-srcf-timestamp': String(Math.floor(Date.now() / 1000)), 'x-srcf-nonce': 'abc123', 'x-srcf-signature': 'deadbeef' } });
const badBody = await bad.text();

fs.writeFileSync(new URL('./sample-good.json', import.meta.url), goodBody);
fs.writeFileSync(new URL('./sample-refused.json', import.meta.url), badBody);
console.log(JSON.stringify({ good: good.status, refused: bad.status, bytes: goodBody.length }));
