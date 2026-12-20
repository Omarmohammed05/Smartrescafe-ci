import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
const dir = path.dirname(new URL(import.meta.url).pathname);
const privPath = path.join(dir, 'vendor-private.pem');
const pubPath = path.join(dir, '..', 'app', 'core', 'vendor-pub.pem');
if (fs.existsSync(privPath)) {
  console.log('private key already exists:', privPath);
} else {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  fs.writeFileSync(privPath, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
  fs.writeFileSync(pubPath, publicKey.export({ type: 'spki', format: 'pem' }));
  console.log('wrote', privPath, 'and', pubPath);
}
