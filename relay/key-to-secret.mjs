// Turns the vendor private key into the base64 PKCS8 value the Worker expects in the
// LICENSE_SIGNING_KEY secret. It prints the secret, so run it only right before:
//
//   node relay/key-to-secret.mjs | npx wrangler secret put LICENSE_SIGNING_KEY
//
// The key itself never goes in the repository (it is gitignored) and never in a build.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const pemPath = process.argv[2] || path.join(import.meta.dirname, '..', 'vendor', 'vendor-private.pem');
if (!fs.existsSync(pemPath)) {
  console.error('no private key at ' + pemPath);
  process.exit(1);
}
const key = crypto.createPrivateKey(fs.readFileSync(pemPath, 'utf8'));
if (key.asymmetricKeyType !== 'ed25519') {
  console.error('expected an Ed25519 key, got ' + key.asymmetricKeyType);
  process.exit(1);
}
const der = key.export({ type: 'pkcs8', format: 'der' });
process.stdout.write(Buffer.from(der).toString('base64'));
