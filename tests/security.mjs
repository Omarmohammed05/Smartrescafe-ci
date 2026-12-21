// The relay's own housekeeping: what it keeps, what it drops, and who gets shut out.
import crypto from 'node:crypto';
import { createRelay } from '../relay/local.mjs';
import { assistantRoute, pruneUsage, USAGE_KEEP_DAYS } from '../relay/core.mjs';

const hash = async (v) => crypto.createHash('sha256').update(String(v)).digest('hex');

export async function securitySuite({ eq, check }) {
  const { privateKey } = crypto.generateKeyPairSync('ed25519');
  const relay = createRelay({ privateKey, adminToken: 'admin-secret' });
  const call = (method, path, body = {}, headers = {}) => relay.handle(method, path, body, headers);
  const DEV = 'SRCF-SECU-2345-6789-2345';

  // ---- a customer order: the relay drops the customer's details once the shop has it
  await call('POST', '/api/dash/code', { device: DEV, secret: 'x'.repeat(32), code: '111111', shop: 'Cafe' });
  const shopCreds = { device: DEV, secret: 'x'.repeat(32) };
  const token = 'branch-token-1';
  await call('POST', '/api/order/branch', { ...shopCreds, token, name: 'الفرع' });
  const sub = await call('POST', `/api/order/${token}`, {
    client_ref: 'ref-1', lines: [{ itemId: 1, qty: 2 }], phone: '01000000000', note: 'من غير سكر', type: 'pickup',
  });
  eq('security: the customer order is accepted', sub.status, 200);
  const pulled = await call('POST', '/api/order/pull', shopCreds);
  eq('security: the shop pulls the order with the phone the customer typed', pulled.body.orders[0].payload.phone, '01000000000');
  const id = pulled.body.orders[0].id;
  const ack = await call('POST', '/api/order/ack', { ...shopCreds, ids: [id], numbers: { [id]: '17' } });
  eq('security: the acknowledgement lands', ack.body.acked, 1);
  const after = await call('GET', `/api/order/${token}/find?number=17`, {});
  eq('security: the customer can still find the order by its number', after.body.found, true);
  eq('security: and it reads as accepted', after.body.state, 'accepted');

  // the row that stays behind holds no customer data
  const kept = (await call('POST', '/api/order/pull', shopCreds)).body.orders;
  eq('security: an accepted order is not pulled again', kept.length, 0);

  // ---- usage counters are pruned after their day
  const store = {
    m: new Map(),
    async get(t, k) { return this.m.get(t + ':' + k) || null; },
    async put(t, k, v) { this.m.set(t + ':' + k, v); },
    async del(t, k) { this.m.delete(t + ':' + k); },
    async list(t) { return [...this.m.entries()].filter(([k]) => k.startsWith(t + ':')).map(([, v]) => v); },
  };
  const oldDay = new Date(Date.now() - (USAGE_KEEP_DAYS + 5) * 86400e3).toISOString().slice(0, 10);
  await store.put('usage', `assistant:lic-old:${oldDay}`, { key: `assistant:lic-old:${oldDay}`, count: 4, day: oldDay });
  const removed = await pruneUsage(store, new Date().toISOString());
  eq('security: a counter older than the keep window is pruned', removed, 1);
  eq('security: and it is gone from the store', (await store.list('usage')).length, 0);
  const today = new Date().toISOString().slice(0, 10);
  await store.put('usage', `assistant:lic-new:${today}`, { key: `assistant:lic-new:${today}`, count: 1, day: today });
  eq('security: today\'s counter survives the prune', await pruneUsage(store, new Date().toISOString()), 0);

  // ---- the admin password: five misses and the caller waits
  const bad = { 'x-admin-token': 'nope', 'x-admin-token-ip': '1.2.3.4' };
  let last;
  for (let i = 0; i < 5; i++) last = await call('GET', '/api/admin/devices', {}, bad);
  eq('security: five wrong passwords are refused', last.status, 401);
  const locked = await call('GET', '/api/admin/devices', {}, bad);
  eq('security: the sixth attempt is locked out', locked.status, 429);
  const rightWhileLocked = await call('GET', '/api/admin/devices', {}, { 'x-admin-token': 'admin-secret', 'x-admin-token-ip': '1.2.3.4' });
  eq('security: even the right password waits out the lock', rightWhileLocked.status, 429);
  const other = await call('GET', '/api/admin/devices', {}, { 'x-admin-token': 'admin-secret', 'x-admin-token-ip': '5.6.7.8' });
  eq('security: another address is not affected', other.status, 200);

  // ---- revoking a licence cuts off the phones paired to it
  const phone = await call('POST', '/api/dash/pair', { code: '111111', phone_id: 'ph-1' });
  eq('security: a phone pairs with the shop code', phone.status, 200);
  const phoneToken = phone.body.token;
  const before = await call('POST', '/api/dash/ask', { token: phoneToken, path: 'summary', params: {} });
  eq('security: the paired phone can ask the shop a question', before.status, 200);
  const rev = await call('POST', '/api/admin/revoke', { device: DEV }, { 'x-admin-token': 'admin-secret' });
  eq('security: revoking the licence also cuts its phones', rev.body.phones_revoked, 1);
  const afterRevoke = await call('POST', '/api/dash/ask', { token: phoneToken, path: 'summary', params: {} });
  eq('security: the phone is refused after the licence is revoked', afterRevoke.status, 401);
}

// The licence is bound to the machine, not to the folder: a copied database must open locked,
// a lifetime licence is bound too, the same machine can reinstall, and a released seat frees up.
export async function bindingSuite({ eq, check }) {
  const crypto2 = await import('node:crypto');
  const { openDb } = await import('../app/core/db.js');
  const { seed } = await import('../app/core/seed.js');
  const license = await import('../app/core/license.js');
  const { createRelay } = await import('../relay/local.mjs');

  const db = openDb(':memory:');
  seed(db);
  const here = license.deviceCode();
  const first = license.state(db);   // the row is created on the first look
  eq('binding: a fresh install knows which machine it is on', db.prepare('SELECT device_code FROM license_state WHERE id=1').get().device_code, here);
  eq('binding: and starts on the trial', first.mode, 'trial');

  // the same database opened on another machine: the stored code belongs to the old one
  db.prepare("UPDATE license_state SET device_code='SRCF-OLDM-2345-6789-2345', license_status='licensed' WHERE id=1").run();
  const moved = license.state(db);
  eq('binding: a database from another machine opens locked', moved.mode, 'moved');
  eq('binding: it cannot write', moved.writeAllowed, false);
  eq('binding: and it says which machine it came from', moved.movedFrom, 'SRCF-OLDM-2345-6789-2345');
  eq('binding: the copy is now stamped with this machine', db.prepare('SELECT device_code FROM license_state WHERE id=1').get().device_code, here);
  check('binding: the message tells the shop what to do', /تفعّلها على الجهاز ده/.test(moved.error || ''), moved.error);

  // a lifetime licence is bound to its machine as well
  const { privateKey, publicKey } = crypto2.generateKeyPairSync('ed25519');
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path2 = await import('node:path');
  const pubPath = path2.join(os.tmpdir(), 'srcf-pub-' + Date.now() + '.pem');
  fs.writeFileSync(pubPath, publicKey.export({ type: 'spki', format: 'pem' }));
  const prevPub = process.env.SRCF_PUBKEY;
  process.env.SRCF_PUBKEY = pubPath;
  const sign = (payload) => {
    const { canonical } = license;
    const sig = crypto2.sign(null, Buffer.from(canonical(payload)), privateKey);
    return JSON.stringify({ ...payload, sig: sig.toString('base64') });
  };
  const base = { product: 'smartrescafe', v: 1, customer: 'كافيه', plan: 'pro', issued: '2026-12-21', expires: null, lifetime: true, source: 'relay' };
  const otherMachine = sign({ ...base, device: 'SRCF-OTHR-2345-6789-2345', devices: [] });
  const v1 = license.verifyLicense(otherMachine);
  eq('binding: a lifetime licence does not run on another machine', v1.ok, false);
  check('binding: and the reason is the device', /جهاز تاني/.test(v1.error || ''), v1.error);
  const mine = sign({ ...base, device: here, devices: [] });
  eq('binding: the same licence on its own machine verifies', license.verifyLicense(mine).ok, true);
  if (prevPub === undefined) delete process.env.SRCF_PUBKEY; else process.env.SRCF_PUBKEY = prevPub;
  fs.rmSync(pubPath, { force: true });

  // reinstalling on the same machine: a fresh database is the trial again, not a lockout
  const fresh = openDb(':memory:');
  seed(fresh);
  eq('binding: a reinstall on the same machine is not locked', license.state(fresh).mode, 'trial');

  // releasing the seat
  const { privateKey: rk } = crypto2.generateKeyPairSync('ed25519');
  const relay = createRelay({ privateKey: rk, adminToken: 'adm' });
  const call = (m, p, b = {}, h = {}) => relay.handle(m, p, b, h);
  const DEV = 'SRCF-SEAT-2345-6789-2345';
  await call('POST', '/api/dash/code', { device: DEV, secret: 's'.repeat(32), code: '222222', shop: 'Cafe' });
  const phone = await call('POST', '/api/dash/pair', { code: '222222', phone_id: 'ph-2' });
  eq('binding: a phone pairs before the move', phone.status, 200);
  const bad = await call('POST', '/api/licence/release', { device: DEV, secret: 'wrong' });
  eq('binding: releasing needs the device to prove itself', bad.status, 401);
  const rel = await call('POST', '/api/licence/release', { device: DEV, secret: 's'.repeat(32) });
  eq('binding: the device releases its seat', rel.body.ok, true);
  eq('binding: and its phone is cut off with it', rel.body.phones_revoked, 1);
}
