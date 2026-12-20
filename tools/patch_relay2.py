import re

# ---------------------------------------------------------------- worker
p = 'relay/worker.mjs'
s = open(p, encoding='utf-8').read()

old = """function adminOk(req, url, env) {"""
new = """// The name of the key this worker signs with. The app computes the same name from the
// public half it carries, so a deployment with the wrong secret is caught on the first check.
async function keyName(pkcs8B64) {
  const key = await crypto.subtle.importKey('pkcs8', b64ToBytes(pkcs8B64), { name: 'Ed25519' }, true, ['sign']);
  const jwk = await crypto.subtle.exportKey('jwk', key);
  const bin = atob(String(jwk.x).replace(/-/g, '+').replace(/_/g, '/'));
  const raw = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) raw[i] = bin.charCodeAt(i);
  const h = [...new Uint8Array(await crypto.subtle.digest('SHA-256', raw))].map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
  return h.slice(0, 4) + '-' + h.slice(4, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16);
}

function adminOk(req, url, env) {"""
assert old in s
s = s.replace(old, new, 1)

s = s.replace("""    if (p === '/' || p === '/health') return json({ ok: true, product: PRODUCT, service: 'smartrescafe-licence-relay' });""",
"""    if (p === '/' || p === '/health') {
      return json({ ok: true, product: PRODUCT, service: 'smartrescafe-licence-relay', key: await keyName(env.LICENSE_SIGNING_KEY) });
    }""", 1)

s = s.replace("""      const payload = buildPayload(row);
      const sig = await signPayload(payload, env.LICENSE_SIGNING_KEY);
      return json({ status: 'active', licence: JSON.stringify({ ...payload, sig }), expires: payload.expires, lifetime: payload.lifetime });""",
"""      const payload = buildPayload(row);
      const sig = await signPayload(payload, env.LICENSE_SIGNING_KEY);
      return json({ status: 'active', licence: JSON.stringify({ ...payload, sig }), expires: payload.expires,
        lifetime: payload.lifetime, key: await keyName(env.LICENSE_SIGNING_KEY) });""", 1)

old = """      if (p === '/api/admin/revoke' && req.method === 'POST') {"""
new = """      // An offline licence file for one device, signed here. The owner never needs the
      // private key on a laptop, and the file works with the app's normal offline path.
      if (p === '/api/admin/issue' && req.method === 'POST') {
        const b = await readJson(req);
        const c = cleanRequest({ product: PRODUCT, device: b.device });
        if (c.error) return json({ error: c.error }, 400);
        const days = Number(b.days || 365);
        const lifetime = b.lifetime ? 1 : 0;
        const now = new Date();
        const row = {
          device: c.device, shop: String(b.shop || '').slice(0, 120), plan: b.plan || 'pro',
          days, lifetime, expires: lifetime ? null : new Date(now.getTime() + days * 86400e3).toISOString().slice(0, 10),
        };
        const payload = buildPayload(row, now);
        const sig = await signPayload(payload, env.LICENSE_SIGNING_KEY);
        return json({ licence: JSON.stringify({ ...payload, sig }), expires: payload.expires, lifetime: payload.lifetime,
          key: await keyName(env.LICENSE_SIGNING_KEY), filename: 'smartrescafe-' + c.device + '.src' });
      }
      if (p === '/api/admin/revoke' && req.method === 'POST') {"""
assert old in s
s = s.replace(old, new, 1)

# admin page: an issue button per device that saves the .src file
s = s.replace("""async function del(device){ if(!confirm('مسح الجهاز '+device+' من القائمة؟')) return; await api('delete',{device}); load(); }""",
"""async function del(device){ if(!confirm('مسح الجهاز '+device+' من القائمة؟')) return; await api('delete',{device}); load(); }
async function issue(device,lifetime){
  const days=Number(prompt('مدة الترخيص بالأيام','365')||0);
  if(!days && !lifetime) return;
  const d=await api('issue',{device,days:days||365,lifetime,shop:(prompt('اسم المحل (اختياري)','')||'')});
  const blob=new Blob([d.licence],{type:'application/json'});
  const a=document.createElement('a');
  a.href=URL.createObjectURL(blob); a.download=d.filename; a.click();
  el('msg').textContent='ملف الترخيص اتنزل: '+d.filename;
}""", 1)

s = s.replace("""        '<button class="grey" onclick="approve(\\\\''+x.device+'\\\\',true)">مدى الحياة</button> '+""",
"""        '<button class="grey" onclick="approve(\\\\''+x.device+'\\\\',true)">مدى الحياة</button> '+
        '<button class="grey" onclick="issue(\\\\''+x.device+'\\\\',false)">ملف ترخيص</button> '+""", 1)
open(p, 'w', encoding='utf-8').write(s)

# ---------------------------------------------------------------- local harness
p = 'relay/local.mjs'
s = open(p, encoding='utf-8').read()
old = """  function sign(payload) {"""
new = """  function keyName() {
    const raw = crypto.createPublicKey(privateKey).export({ type: 'spki', format: 'der' }).subarray(-32);
    const h = crypto.createHash('sha256').update(raw).digest('hex').toUpperCase();
    return h.slice(0, 4) + '-' + h.slice(4, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16);
  }

  function sign(payload) {"""
assert old in s
s = s.replace(old, new, 1)
s = s.replace("""    if (path === '/health') return { status: 200, body: { ok: true } };""",
"""    if (path === '/health') return { status: 200, body: { ok: true, key: keyName() } };""", 1)
s = s.replace("""      return { status: 200, body: { status: 'active', licence: sign(payload), expires: payload.expires, lifetime: payload.lifetime } };""",
"""      return { status: 200, body: { status: 'active', licence: sign(payload), expires: payload.expires, lifetime: payload.lifetime, key: keyName() } };""", 1)
old = """      if (path === '/api/admin/revoke') {"""
new = """      if (path === '/api/admin/issue') {
        const c = cleanRequest({ product: 'smartrescafe', device: body.device });
        if (c.error) return { status: 400, body: { error: c.error } };
        const days = Number(body.days || 365);
        const lifetime = body.lifetime ? 1 : 0;
        const row = { device: c.device, shop: body.shop || '', plan: body.plan || 'pro', days, lifetime,
          expires: lifetime ? null : new Date(now().getTime() + days * 86400e3).toISOString().slice(0, 10) };
        const payload = buildPayload(row, now());
        return { status: 200, body: { licence: sign(payload), expires: payload.expires, lifetime: payload.lifetime,
          key: keyName(), filename: 'smartrescafe-' + c.device + '.src' } };
      }
      if (path === '/api/admin/revoke') {"""
assert old in s
s = s.replace(old, new, 1)
open(p, 'w', encoding='utf-8').write(s)
print('worker + harness: key name and offline issue')
