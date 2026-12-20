p = 'app/core/license.js'
s = open(p, encoding='utf-8').read()

old = """function verifyLicense(text, acceptedCodes) {"""
new = """// One short name for the key the app trusts. The relay prints the same name from its
// signing secret, so a worker deployed with the wrong key is caught on the first check
// instead of every device failing with "bad signature".
function keyFingerprint() {
  const key = publicKey();
  if (!key) return null;
  try {
    const raw = key.export({ type: 'spki', format: 'der' }).subarray(-32); // Ed25519 raw public key
    const h = crypto.createHash('sha256').update(raw).digest('hex').toUpperCase();
    return h.slice(0, 4) + '-' + h.slice(4, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16);
  } catch { return null; }
}

function verifyLicense(text, acceptedCodes) {"""
assert old in s
s = s.replace(old, new, 1)
s = s.replace("module.exports = { parseTs, PRODUCT, deviceCode, deviceCodes, verifyLicense, state, activate, deactivate, canonical, publicKey, fingerprints };",
              "module.exports = { parseTs, PRODUCT, deviceCode, deviceCodes, verifyLicense, state, activate, deactivate, canonical, publicKey, fingerprints, keyFingerprint, PUB_PATH };", 1)
open(p, 'w', encoding='utf-8').write(s)
print('fingerprint added')
