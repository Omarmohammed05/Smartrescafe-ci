import fs from 'node:fs';
const p = '/downloads/smartrescafe/api-worker/worker.mjs';
let s = fs.readFileSync(p, 'utf8');

// encrypt, the other half of decryptSecret
const anchor = 'async function snapshot(env, shopToken) {';
if (!s.includes(anchor)) throw new Error('snapshot anchor missing');
const enc = `async function encryptSecret(env, secret) {
  const masterHex = String(env.API_MASTER || '');
  if (masterHex.length !== 64) throw new Error('API_MASTER missing');
  const master = Uint8Array.from(masterHex.match(/../g).map((h) => parseInt(h, 16)));
  const key = await crypto.subtle.importKey('raw', master, { name: 'AES-GCM' }, false, ['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(secret));
  const out = new Uint8Array(iv.length + data.byteLength);
  out.set(iv, 0);
  out.set(new Uint8Array(data), iv.length);
  return btoa(String.fromCharCode(...out));
}

`;
s = s.replace(anchor, enc + anchor);

// key management for the shop's own screen
const routeAnchor = `      return err(404, 'not_found', 'No such endpoint');
    }

    // ---- the partner's side`;
if (!s.includes(routeAnchor)) throw new Error('shop route end missing');
const keys = `
      if (action === 'keys' && request.method === 'GET') {
        const rows = await env.DB.prepare('SELECT key_id,name,scopes,rate_per_min,status,created_at,last_used_at FROM api_keys WHERE shop_token=? ORDER BY created_at DESC')
          .bind(shop.shopToken).all();
        return json({ keys: (rows.results || []).map((k) => ({ ...k, scopes: JSON.parse(k.scopes || '[]') })) });
      }

      if (action === 'keys' && request.method === 'POST') {
        const body = shop.body;
        const name = String(body.name || '').trim().slice(0, 60);
        if (!name) return err(422, 'name_required', 'A key needs a name');
        const allowed = ['read.menu', 'read.orders', 'write.orders'];
        const scopes = (Array.isArray(body.scopes) ? body.scopes : ['read.menu']).filter((x) => allowed.includes(x));
        if (!scopes.length) return err(422, 'scopes_required', 'Pick at least one scope');
        const rate = Math.min(600, Math.max(5, Number(body.rate_per_min) || 60));
        const keyId = 'sk_live_' + hex(crypto.getRandomValues(new Uint8Array(6)));
        const secret = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('');
        await env.DB.prepare('INSERT INTO api_keys(key_id,shop_token,name,secret_enc,scopes,rate_per_min,status,created_at) VALUES(?,?,?,?,?,?,?,?)')
          .bind(keyId, shop.shopToken, name, await encryptSecret(env, secret), JSON.stringify(scopes), rate, 'active', new Date().toISOString()).run();
        // the secret leaves this response once and is never readable again
        return json({ key: { key_id: keyId, name, scopes, rate_per_min: rate, status: 'active' }, secret }, 201);
      }

      if (action === 'keys/revoke' && request.method === 'POST') {
        const keyId = String(shop.body.key_id || '');
        const row = await env.DB.prepare('SELECT * FROM api_keys WHERE key_id=? AND shop_token=?').bind(keyId, shop.shopToken).first();
        if (!row) return err(404, 'key_not_found', 'No such key for this shop');
        await env.DB.prepare("UPDATE api_keys SET status='disabled' WHERE key_id=?").bind(keyId).run();
        return json({ ok: true, key_id: keyId, status: 'disabled' });
      }

      if (action === 'keys/rotate' && request.method === 'POST') {
        const keyId = String(shop.body.key_id || '');
        const row = await env.DB.prepare('SELECT * FROM api_keys WHERE key_id=? AND shop_token=?').bind(keyId, shop.shopToken).first();
        if (!row) return err(404, 'key_not_found', 'No such key for this shop');
        const secret = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('');
        await env.DB.prepare("UPDATE api_keys SET secret_enc=?, status='active' WHERE key_id=?")
          .bind(await encryptSecret(env, secret), keyId).run();
        return json({ ok: true, key_id: keyId, secret });
      }
` + routeAnchor;
s = s.replace(routeAnchor, keys);
fs.writeFileSync(p, s);
console.log('key management endpoints added');
