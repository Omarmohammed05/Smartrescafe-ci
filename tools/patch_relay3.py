import io

# ---------------------------------------------------------------- relay client: key check
p = 'app/core/relay.js'
s = open(p, encoding='utf-8').read()
old = """  if (data.status === 'active' && data.licence) {"""
new = """  // the relay names the key it signs with; if that is not the key this build trusts, stop
  // here rather than letting every device fail with a confusing "bad signature"
  const mine = license.keyFingerprint();
  if (data.key && mine && data.key !== mine) {
    setSetting(db, 'license_relay_status', 'key_mismatch');
    setSetting(db, 'license_relay_error', `السيرفر بيوقّع بمفتاح ${data.key} والبرنامج متظبط على ${mine}`);
    return { ok: false, status: 'key_mismatch', error: 'relay key does not match this build' };
  }

  if (data.status === 'active' && data.licence) {"""
assert old in s
s = s.replace(old, new, 1)
open(p, 'w', encoding='utf-8').write(s)

# ---------------------------------------------------------------- api: expose the key name
p = 'app/server/api.js'
s = open(p, encoding='utf-8').read()
old = """      if (p === '/api/license' && req.method === 'GET') {
        return json(res, 200, { ...lic, product: license.PRODUCT, version: VERSION });
      }"""
new = """      if (p === '/api/license' && req.method === 'GET') {
        return json(res, 200, { ...lic, product: license.PRODUCT, version: VERSION, key: license.keyFingerprint() });
      }"""
assert old in s
s = s.replace(old, new, 1)
open(p, 'w', encoding='utf-8').write(s)
print('client + api patched')
