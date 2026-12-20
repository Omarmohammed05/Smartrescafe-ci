// Generates the vendor licence key pair for the relay, on the machine that will hold the
// private half. Run it where the secret is going (the deploying agent's side, or a laptop
// that only needs the public half back):
//
//   node relay/gen-key.mjs
//
// It prints two things and nothing else:
//   1. the PUBLIC key in PEM — safe to share, this is what gets baked into the app
//   2. the PRIVATE key as base64 PKCS8 — paste it only into `wrangler secret put LICENSE_SIGNING_KEY`
//
// The private half must never be committed, pasted into chat, or put in a build.
import crypto from 'node:crypto';

const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
const pub = publicKey.export({ type: 'spki', format: 'pem' });
const der = privateKey.export({ type: 'pkcs8', format: 'der' });
const raw = publicKey.export({ type: 'spki', format: 'der' }).subarray(-32);
const h = crypto.createHash('sha256').update(raw).digest('hex').toUpperCase();
const name = h.slice(0, 4) + '-' + h.slice(4, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16);

process.stderr.write('\n=== PUBLIC KEY (safe to share — give this back) ===\n');
process.stderr.write(pub);
process.stderr.write('key name: ' + name + '\n');
process.stderr.write('\n=== PRIVATE KEY (secret — wrangler secret put LICENSE_SIGNING_KEY) ===\n');
process.stdout.write(Buffer.from(der).toString('base64') + '\n');
process.stderr.write('\nPaste the line above as the LICENSE_SIGNING_KEY secret. Do not save it to a file.\n');
