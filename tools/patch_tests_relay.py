p = 'tests/run.mjs'
s = open(p, encoding='utf-8').read()
anchor = "server.close();\n\n// ------------------------------------------------------------------ summary"
assert anchor in s

block = r"""
// ------------------------------------------------------------------ licence relay (online licensing)
import { startRelay } from '../relay/local.mjs';
import * as relayCore from '../relay/core.mjs';

const { relay: relayBox, server: relayServer } = startRelay({ privateKey: priv, adminToken: 'adm-test' });
await new Promise((r) => relayServer.listen(0, '127.0.0.1', r));
const relayBase = `http://127.0.0.1:${relayServer.address().port}`;
const relayCall = async (path, body, token) => {
  const res = await fetch(relayBase + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json', ...(token ? { 'x-admin-token': token } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
};

// the decision table is the thing both the Worker and the tests run
eq('relay: unknown device is pending', relayCore.decide(null).status, 'pending');
eq('relay: a revoked device stays revoked', relayCore.decide({ status: 'revoked' }).status, 'revoked');
eq('relay: an active row with a future date is active', relayCore.decide({ status: 'active', expires: '2099-01-01', days: 365 }).status, 'active');
eq('relay: an expired date is expired', relayCore.decide({ status: 'active', expires: '2020-01-01', days: 365 }).status, 'expired');
const soon = relayCore.addDays(relayCore.today(), 5);
eq('relay: a licence inside 30 days is renewed on check-in', relayCore.decide({ status: 'active', expires: soon, days: 365 }).renew, true);
eq('relay: a lifetime row never expires', relayCore.buildPayload({ device, lifetime: 1 }).expires, null);
eq('relay: a bad device code is refused', Boolean(relayCore.cleanRequest({ device: 'nope' }).error), true);

// the device flow, over HTTP, exactly as the app will do it
const req1 = await relayCall('/api/licence/request', { product: 'smartrescafe', device, shop: 'كافيه الاختبار' });
eq('relay: a device can ask to be registered', req1.body.status, 'pending');
eq('relay: checking before approval is still pending', (await relayCall('/api/licence/check', { product: 'smartrescafe', device })).body.status, 'pending');
eq('relay: the admin list needs the token', (await relayCall('/api/admin/devices', null, 'wrong')).status, 401);
eq('relay: the admin sees the waiting device', (await relayCall('/api/admin/devices', null, 'adm-test')).body.devices.length, 1);
const appr = await relayCall('/api/admin/approve', { device, days: 365 }, 'adm-test');
eq('relay: approval works', appr.body.ok, true);
const checked = await relayCall('/api/licence/check', { product: 'smartrescafe', device });
eq('relay: an approved device gets a licence', checked.body.status, 'active');
check('relay: the licence is a signed file', typeof checked.body.licence === 'string' && checked.body.licence.includes('sig'), 'no sig');
eq('relay: the signed licence verifies with the app key', license.verifyLicense(checked.body.licence).ok, true);

// the app side: it stores what the relay sent, and says where it came from
setSetting(db, 'license_relay_url', relayBase);
const online = await relay.refresh(db, { force: true, url: relayBase });
eq('relay: the app activates the online licence', online.status, 'active');
const onlineState = license.state(db);
eq('relay: the app is licensed', onlineState.mode, 'licensed');
eq('relay: the app records the relay as the source', onlineState.source, 'relay');
eq('relay: the licence file is cached next to the data', fs.existsSync(path.join(process.cwd(), 'data', 'licence.src')), true);

// a check-in inside the last 30 days rolls the window forward without anyone clicking
const row = relayBox.rows.get('smartrescafe|' + device);
row.expires = relayCore.addDays(relayCore.today(), 3);
const renewed = await relayCall('/api/licence/check', { product: 'smartrescafe', device });
eq('relay: a check-in renews the window', renewed.body.expires > row.expires, true);

// revoking takes an online licence back, and only an online one
await relayCall('/api/admin/revoke', { device }, 'adm-test');
const revoked = await relay.refresh(db, { force: true, url: relayBase });
eq('relay: a revoked device is reported', revoked.status, 'revoked');
eq('relay: a revoked online licence stops being valid', license.state(db).mode !== 'licensed', true);

// an offline relay must never cost a shop its licence
const offline = await relay.check(db, { url: 'http://127.0.0.1:9' });
eq('relay: an unreachable relay is reported, not thrown', offline.status, 'offline');
eq('relay: an unreachable relay leaves the app usable', license.state(db).writeAllowed, true);

// a lifetime approval is what the owner sets per customer, never automatic
await relayCall('/api/admin/approve', { device, lifetime: true, days: 365 }, 'adm-test');
const life = await relayCall('/api/licence/check', { product: 'smartrescafe', device });
eq('relay: lifetime approval returns no expiry', life.body.lifetime, true);
eq('relay: the lifetime licence verifies', license.verifyLicense(life.body.licence).ok, true);

relayServer.close();
setSetting(db, 'license_relay_url', '');
license.deactivate(db);
db.prepare("UPDATE license_state SET trial_started_at=datetime('now'), tamper_flag=0, last_seen_at=datetime('now') WHERE id=1").run();
"""

s = s.replace(anchor, block + "\n" + anchor, 1)
open(p, 'w', encoding='utf-8').write(s)
print('relay tests added')
