// Generates one API key for local testing and prints the SQL to insert it.
// The secret is printed on stderr only, and the database only ever gets the encrypted form.
import crypto from 'node:crypto';
import fs from 'node:fs';

const master = fs.readFileSync(new URL('./.dev.vars', import.meta.url), 'utf8')
  .split('\n').find((l) => l.startsWith('API_MASTER=')).split('=')[1].trim();

const keyId = 'sk_live_' + crypto.randomBytes(6).toString('hex');
const secret = crypto.randomBytes(32).toString('base64url');

const iv = crypto.randomBytes(12);
const cipher = crypto.createCipheriv('aes-256-gcm', Buffer.from(master, 'hex'), iv);
const ct = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final(), cipher.getAuthTag()]);
const blob = Buffer.concat([iv, ct]).toString('base64');

const shopToken = process.env.SHOP_TOKEN || 'demo-shop-token';
const name = process.env.KEY_NAME || 'Demo partner';
const scopes = process.env.KEY_SCOPES || '["read.menu"]';
const rate = process.env.KEY_RATE || '20';

console.log(`INSERT OR REPLACE INTO api_keys(key_id,shop_token,name,secret_enc,scopes,rate_per_min,status,created_at)
VALUES('${keyId}','${shopToken}','${name}','${blob}','${scopes}',${rate},'active','${new Date().toISOString()}');`);
console.error(JSON.stringify({ key_id: keyId, secret, shop_token: shopToken }));
