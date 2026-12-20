p = 'tests/run.mjs'
s = open(p, encoding='utf-8').read()
anchor = """relayServer.close();"""
assert anchor in s

block = r"""
// the relay names the key it signs with, so a wrong deployment is caught immediately
eq('relay: the app and the relay agree on the key name', (await relayCall('/health')).body.key, license.keyFingerprint());
const otherKeys = crypto.generateKeyPairSync('ed25519');
const other = startRelay({ privateKey: otherKeys.privateKey, adminToken: 'x' });
await new Promise((r) => other.server.listen(0, '127.0.0.1', r));
const otherBase = `http://127.0.0.1:${other.server.address().port}`;
await fetch(otherBase + '/api/licence/request', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ product: 'smartrescafe', device }) });
await fetch(otherBase + '/api/admin/approve', { method: 'POST', headers: { 'content-type': 'application/json', 'x-admin-token': 'x' }, body: JSON.stringify({ device, days: 365 }) });
license.deactivate(db);
const mismatch = await relay.check(db, { url: otherBase });
eq('relay: a relay signing with another key is refused', mismatch.status, 'key_mismatch');
eq('relay: a mismatched relay never activates the app', license.state(db).mode === 'licensed', false);
other.server.close();

// an offline licence file can be produced from the admin page, so no laptop ever needs the key
const issued = await relayCall('/api/admin/issue', { device, days: 120, shop: 'كافيه الاختبار' }, 'adm-test');
eq('relay: the admin can issue an offline file', Boolean(issued.body.licence), true);
eq('relay: the offline file names the device', JSON.parse(issued.body.licence).device, device);
eq('relay: the offline file verifies with the app key', license.verifyLicense(issued.body.licence).ok, true);
const actOffline = license.activate(db, issued.body.licence);
eq('relay: the offline file activates the app', actOffline.ok, true);
eq('relay: an offline file is recorded as a file licence', license.state(db).source, 'file');
const lifetimeFile = await relayCall('/api/admin/issue', { device, lifetime: true }, 'adm-test');
eq('relay: a lifetime offline file has no expiry', JSON.parse(lifetimeFile.body.licence).expires, null);
license.deactivate(db);

// the vendor public key must live in exactly one file, so rotating it is one command
const keyFiles = [];
for (const dir of ['app', 'relay']) {
  const walk = (d) => {
    for (const e of fs.readdirSync(path.join(import.meta.dirname, '..', d), { withFileTypes: true })) {
      const rel = path.join(d, e.name);
      if (e.isDirectory()) walk(rel);
      else if (/\.(js|mjs|json|pem|html|sql|md)$/.test(e.name) && fs.readFileSync(path.join(import.meta.dirname, '..', rel), 'utf8').includes('BEGIN PUBLIC KEY')) keyFiles.push(rel);
    }
  };
  walk(dir);
}
eq('keys: the vendor public key lives in one file only', keyFiles, ['app/core/vendor-pub.pem']);

relayServer.close();"""

s = s.replace(anchor, block, 1)
open(p, 'w', encoding='utf-8').write(s)
print('relay key + offline-issue tests added')
