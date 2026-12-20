// Swap the vendor public key the app trusts, in one command and no other edits.
//
//   node tools/set-vendor-pubkey.mjs path/to/cloudflare-public.pem
//
// The key lives in exactly one place: app/core/vendor-pub.pem, read through one constant in
// app/core/license.js (PUB_PATH). Nothing else in the project embeds it, and the test suite
// checks that, so this is the only file a key rotation touches.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const target = path.join(import.meta.dirname, '..', 'app', 'core', 'vendor-pub.pem');
const from = process.argv[2];
if (!from) { console.error('usage: node tools/set-vendor-pubkey.mjs <public-key.pem>'); process.exit(1); }

const pem = fs.readFileSync(from, 'utf8');
let key;
try { key = crypto.createPublicKey(pem); } catch (e) { console.error('not a public key: ' + e.message); process.exit(1); }
if (key.asymmetricKeyType !== 'ed25519') { console.error('expected an Ed25519 key, got ' + key.asymmetricKeyType); process.exit(1); }

fs.writeFileSync(target, key.export({ type: 'spki', format: 'pem' }));
const raw = key.export({ type: 'spki', format: 'der' }).subarray(-32);
const h = crypto.createHash('sha256').update(raw).digest('hex').toUpperCase();
const name = h.slice(0, 4) + '-' + h.slice(4, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16);
console.log('wrote ' + target);
console.log('key name: ' + name);
console.log('the relay must report the same name from /health; the licence screen shows it too.');
