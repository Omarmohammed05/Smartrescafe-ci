p = 'tests/run.mjs'
s = open(p, encoding='utf-8').read()
anchor = "server.close();\n\n// ------------------------------------------------------------------ summary"
assert anchor in s

block = r"""
// ------------------------------------------------------------------ the single-file Worker
// The dashboard deployment pastes one file with no imports. Prove that exact file runs: it is
// imported here as a module, given a D1 shim over the same schema, and driven through the
// whole device flow.
const bundlePath = path.join(import.meta.dirname, '..', 'relay', 'smartrescafe-licence-worker.js');
check('bundle: the single-file worker exists', fs.existsSync(bundlePath), 'missing relay/smartrescafe-licence-worker.js');
const bundleSrc = fs.readFileSync(bundlePath, 'utf8');
eq('bundle: it carries no imports', /^\s*import\s/m.test(bundleSrc), false);
eq('bundle: it carries the admin page', bundleSrc.includes('تراخيص Smart ResCafe'), true);
const bundleAsModule = path.join(tmp, 'worker-bundle.mjs');
fs.copyFileSync(bundlePath, bundleAsModule);
const workerMod = await import(pathToFileURL(bundleAsModule).href);

const memDb = new (require('better-sqlite3'))(':memory:');
memDb.exec(fs.readFileSync(path.join(import.meta.dirname, '..', 'relay', 'schema.sql'), 'utf8'));
const d1 = {
  prepare(sql) {
    const st = {
      args: [],
      bind(...a) { st.args = a; return st; },
      async first() { return memDb.prepare(sql).get(...st.args) ?? null; },
      async all() { return { results: memDb.prepare(sql).all(...st.args) }; },
      async run() { memDb.prepare(sql).run(...st.args); return { success: true }; },
    };
    return st;
  },
};
const bundleEnv = {
  DB: d1,
  ADMIN_TOKEN: 'bundle-token',
  LICENSE_SIGNING_KEY: testKeys.privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64'),
};
const workerFetch = async (path2, body, token) => {
  const res = await workerMod.default.fetch(new Request('https://relay.test' + path2, {
    method: body ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json', ...(token ? { 'x-admin-token': token } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  }), bundleEnv);
  return { status: res.status, body: await res.json().catch(() => ({})) };
};

const bHealth = await workerFetch('/health');
eq('bundle: health answers', bHealth.status, 200);
eq('bundle: the bundle signs with the key the app trusts', bHealth.body.key, license.keyFingerprint());
eq('bundle: a device registers', (await workerFetch('/api/licence/request', { product: 'smartrescafe', device })).body.status, 'pending');
eq('bundle: the admin list is protected', (await workerFetch('/api/admin/devices', null, 'nope')).status, 401);
eq('bundle: the admin sees it', (await workerFetch('/api/admin/devices', null, 'bundle-token')).body.devices.length, 1);
await workerFetch('/api/admin/approve', { device, days: 90 }, 'bundle-token');
const bCheck = await workerFetch('/api/licence/check', { product: 'smartrescafe', device });
eq('bundle: an approved device gets a licence', bCheck.body.status, 'active');
eq('bundle: the licence verifies', license.verifyLicense(bCheck.body.licence).ok, true);
const bIssue = await workerFetch('/api/admin/issue', { device, days: 30 }, 'bundle-token');
eq('bundle: the admin can issue an offline file', license.verifyLicense(bIssue.body.licence).ok, true);
eq('bundle: the offline file is marked as a file', JSON.parse(bIssue.body.licence).source, 'file');
eq('bundle: revoking works', (await workerFetch('/api/admin/revoke', { device }, 'bundle-token')).body.ok, true);
eq('bundle: a revoked device is refused', (await workerFetch('/api/licence/check', { product: 'smartrescafe', device })).body.status, 'revoked');
eq('bundle: the admin page is served', (await workerFetch('/admin')).status, 200);
"""

s = s.replace(anchor, block, 1)
s = s.replace("import * as relayCore from '../relay/core.mjs';",
              "import * as relayCore from '../relay/core.mjs';\nimport { pathToFileURL } from 'node:url';", 1)
open(p, 'w', encoding='utf-8').write(s)
print('bundle tests added')
