import fs from 'node:fs';

// ---- 1) the app's side of the keys: it holds the push key, the worker holds the keys
const op = '/downloads/smartrescafe/app/core/online.js';
let o = fs.readFileSync(op, 'utf8');
const anchor = 'function apiState(db) {';
if (!o.includes(anchor)) throw new Error('apiState anchor missing');
const fn = `// ---- developer keys: the shop's screen asks the worker, which holds them
async function devKeys(db) {
  const base = apiBase(db);
  if (!base) return { ok: false, error: 'مفيش عنوان للـAPI', keys: [] };
  try {
    const r = await fetch(base + '/v1/shop/keys?shop_token=' + encodeURIComponent(token(db)), {
      headers: { 'x-push-key': pushKey(db) }, signal: AbortSignal.timeout(8000),
    });
    const out = await r.json();
    if (!r.ok) return { ok: false, error: (out && out.error && out.error.message) || ('HTTP ' + r.status), keys: [] };
    return { ok: true, keys: out.keys || [] };
  } catch (e) {
    return { ok: false, error: e.message, keys: [] };
  }
}
async function devKeyAction(db, action, body) {
  const base = apiBase(db);
  if (!base) return { ok: false, error: 'مفيش عنوان للـAPI' };
  try {
    const out = await postWithKey(base + '/v1/shop/keys' + action, { shop_token: token(db), ...body }, { 'x-push-key': pushKey(db) });
    return { ok: true, ...out };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}
`;
o = o.replace(anchor, fn + anchor);
o = o.replace('  apiBase, drainApi, apiState, waiting, decideApiOrder, expireConfirmations, confirmMinutes, refused,',
              '  apiBase, drainApi, apiState, waiting, decideApiOrder, expireConfirmations, confirmMinutes, refused, devKeys, devKeyAction,');
fs.writeFileSync(op, o);

// ---- 2) the app's routes for the screen
const ap = '/downloads/smartrescafe/app/server/api.js';
let a = fs.readFileSync(ap, 'utf8');
const routeAnchor = `    if (p === '/api/online/refused' && req.method === 'GET') {`;
if (!a.includes(routeAnchor)) throw new Error('refused route missing');
a = a.replace(routeAnchor, `    // ---- developer keys: the screen never sees the push key, the app adds it
    if (p === '/api/developer/keys' && req.method === 'GET') {
      return json(res, 200, await require('../core/online').devKeys(db));
    }
    if (p === '/api/developer/keys' && req.method === 'POST') {
      const b = await readBody(req);
      const r = await require('../core/online').devKeyAction(db, '', { name: b.name, scopes: b.scopes, rate_per_min: b.rate_per_min });
      if (!r.ok) return json(res, 400, { error: r.error });
      audit(db, user.id, 'developer_key_created', 'api_key', r.key ? r.key.key_id : null, { name: b.name });
      return json(res, 201, r);
    }
    if (p === '/api/developer/keys/revoke' && req.method === 'POST') {
      const b = await readBody(req);
      const r = await require('../core/online').devKeyAction(db, '/revoke', { key_id: b.key_id });
      if (!r.ok) return json(res, 400, { error: r.error });
      audit(db, user.id, 'developer_key_revoked', 'api_key', b.key_id, {});
      return json(res, 200, r);
    }
    if (p === '/api/developer/keys/rotate' && req.method === 'POST') {
      const b = await readBody(req);
      const r = await require('../core/online').devKeyAction(db, '/rotate', { key_id: b.key_id });
      if (!r.ok) return json(res, 400, { error: r.error });
      audit(db, user.id, 'developer_key_rotated', 'api_key', b.key_id, {});
      return json(res, 200, r);
    }
    if (p === '/api/developer/address' && req.method === 'POST') {
      const b = await readBody(req);
      setSetting(db, 'api_base', String(b.api_base || '').trim().replace(/\\/+$/, ''));
      audit(db, user.id, 'developer_address', 'setting', null, { api_base: String(b.api_base || '') });
      return json(res, 200, { ok: true, api_base: getSetting(db, 'api_base', '') });
    }
` + routeAnchor);
fs.writeFileSync(ap, a);
console.log('keys: app core + routes added');
