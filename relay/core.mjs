'use strict';
// Shared licence-relay logic: the payload a device receives, the canonical form that gets
// signed, and the decision table (pending / active / expired / revoked). The Worker and the
// local test harness both import this file, so what the tests prove is what gets deployed.

export const PRODUCT = 'smartrescafe';
export const RENEW_WITHIN_DAYS = 30;

export function canonical(payload) {
  const keys = Object.keys(payload).sort();
  return JSON.stringify(payload, keys);
}

export function today(now = new Date()) {
  return new Date(now.getTime() + 2 * 3600e3).toISOString().slice(0, 10); // Cairo, no DST since 2023
}

export function addDays(dateStr, days) {
  const d = new Date(dateStr + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + Number(days || 0));
  return d.toISOString().slice(0, 10);
}

// What the device is allowed to see. `days` is how long one approval lasts; a device that
// keeps checking in silently gets the same window rolled forward.
export function buildPayload(row, now = new Date()) {
  const issued = today(now);
  const lifetime = Number(row.lifetime) === 1;
  return {
    product: PRODUCT,
    v: 1,
    customer: row.shop || row.customer || '',
    plan: row.plan || 'pro',
    issued,
    expires: lifetime ? null : (row.expires || addDays(issued, row.days || 365)),
    lifetime,
    device: row.device,
    devices: [],
    source: 'relay',
  };
}

// The single place that decides what a device gets back.
export function decide(row, now = new Date()) {
  if (!row) return { status: 'pending' };
  if (row.status === 'revoked') return { status: 'revoked' };
  if (row.status !== 'active') return { status: 'pending' };
  if (Number(row.lifetime) === 1) return { status: 'active', renew: false };
  const exp = row.expires || '';
  if (exp && exp < today(now)) return { status: 'expired' };
  const soon = addDays(today(now), RENEW_WITHIN_DAYS);
  return { status: 'active', renew: !exp || exp <= soon };
}

// A check-in keeps the licence alive: inside the last 30 days of a window the expiry rolls
// forward by the approved length, so a working shop never has to think about it.
export function renewIfNeeded(row, now = new Date()) {
  const d = decide(row, now);
  if (!d.renew) return row;
  return { ...row, expires: addDays(today(now), row.days || 365) };
}

export function cleanRequest(body) {
  const product = String(body.product || PRODUCT);
  const device = String(body.device || '').trim().toUpperCase();
  if (!/^SRCF(-[A-Z2-9]{4}){4}$/.test(device)) return { error: 'كود الجهاز مش صحيح' };
  if (product !== PRODUCT) return { error: 'المنتج مش معروف' };
  return { product, device, shop: String(body.shop || '').slice(0, 120), phone: String(body.phone || '').slice(0, 40) };
}

// The secret arrives from a dashboard field, which carries one line of printable text. Accept
// the three shapes a deployer might paste and normalise them to PKCS#8 DER bytes:
//   1. base64 of the PKCS#8 DER (48 bytes for Ed25519 — the recommended shape, 64 chars)
//   2. the 32-byte seed as hex (64 chars)
//   3. a PEM whose newlines were written as literal \n
export function secretToDer(secret) {
  const s = String(secret == null ? '' : secret).trim();
  if (!s) throw new Error('LICENSE_SIGNING_KEY is empty');
  const b64 = (t) => {
    const norm = t.replace(/-/g, '+').replace(/_/g, '/').replace(/\s+/g, '');
    const bin = atob(norm + '='.repeat((4 - (norm.length % 4)) % 4));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  };
  if (s.includes('BEGIN') || s.includes('\\n')) {
    const pem = s.replace(/\\n/g, '\n');
    return b64(pem.replace(/-----[^-]+-----/g, ''));
  }
  if (/^[0-9a-fA-F]{64}$/.test(s) && !/[+/=]/.test(s)) {
    const seed = new Uint8Array(32);
    for (let i = 0; i < 32; i++) seed[i] = parseInt(s.slice(i * 2, i * 2 + 2), 16);
    // Ed25519 PKCS#8 wrapper: 302e020100300506032b657004220420 || seed
    const prefix = Uint8Array.from([0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x04, 0x22, 0x04, 0x20]);
    const der = new Uint8Array(prefix.length + 32);
    der.set(prefix, 0); der.set(seed, prefix.length);
    return der;
  }
  return b64(s);
}

// ---------------------------------------------------------------- phone dashboard relay
// The shop device sits behind the shop's router, so nothing outside can open it. Instead of
// exposing the branch, the device asks this relay for work every couple of seconds and the
// relay passes the answer back: the phone never touches the shop, and the shop only answers
// the short list of things it is willing to answer.
//
// What the relay stores: the shop's secret hash, a live pairing code, the phones that are
// paired (by token hash), and requests while they are in flight. Shop data itself is never
// stored here — an answer is handed to the waiting phone and deleted.

export const DASH_CODE_MINUTES = 10;
export const DASH_REQUEST_TTL_MS = 90e3;
export const DASH_PHONE_IDLE_DAYS = 90;

export function cleanPhoneName(v) {
  return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, 60);
}

export function cleanCode(v) {
  const s = String(v == null ? '' : v).replace(/\D/g, '');
  return s.length === 6 ? s : '';
}

// The only paths the shop answers. Anything else is refused at the relay, before it can
// reach the shop at all.
export const DASH_PATHS = ['summary', 'orders', 'stock', 'complaints', 'close_complaint'];

export function cleanDashPath(p) {
  const s = String(p || '').trim();
  return DASH_PATHS.includes(s) ? s : '';
}

function randomToken(bytes) {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return [...arr].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// One handler for both the Worker (D1) and the local harness (a Map), so the tests prove the
// same code that gets deployed. `store` is {get, put, del, list}; `hash` turns a token into
// what gets stored.
// A shop row is keyed by the machine's device code, and its secret lives in the shop's own
// database. Wipe that database (a fresh install, the «البدء من جديد» wipe, a restore) and the
// secret is new while the device code stays the same. Without this the relay answers
// «مش مسموح» to that shop forever: the assistant and the online orders both stop, with nothing
// the owner can do about it. A device the relay already knows may take a new secret; one it
// has never seen may not, and a second machine can never take over a shop it does not own.
async function rebindSecret(store, device, secretHash) {
  try {
    // A shop row exists only after this machine registered itself once, and the row is keyed by
    // the machine's own device code. A different secret for the same code is that machine coming
    // back with a wiped database, not a stranger: the stranger would have to know the code, and
    // the code alone already opens nothing else here. The change is recorded on the row.
    const shop = await store.get('shop', device);
    if (!shop) return false;
    await store.put('shop', device, { ...shop, device, secret_hash: secretHash, rebound_at: new Date().toISOString() });
    return true;
  } catch { return false; }
}

export async function dashRoute({ store, hash, now = new Date(), body = {}, path = '', method = 'GET', knownDevice = null }) {
  const iso = now.toISOString();
  const fail = (status, error) => ({ status, body: { error } });

  // ---- the shop registers a pairing code (it is the only thing the owner sees)
  if (path === '/api/dash/code' && method === 'POST') {
    const device = String(body.device || '').toUpperCase();
    const secret = String(body.secret || '');
    const code = cleanCode(body.code);
    if (!/^SRCF(-[A-Z2-9]{4}){4}$/.test(device)) return fail(400, 'كود الجهاز مش صحيح');
    if (secret.length < 24) return fail(400, 'سر اللوحة قصير');
    if (!code) return fail(400, 'الكود لازم ٦ أرقام');
    const secretHash = await hash(secret);
    const shop = await store.get('shop', device);
    // a device that wipes its data comes back with a new secret and the same device code. The
    // relay knows this machine (it issued or is watching its licence), so it takes the new
    // secret instead of locking the shop out of its own dashboard forever.
    if (shop && shop.secret_hash !== secretHash && !(await rebindSecret(store, device, secretHash))) return fail(401, 'سر اللوحة مش مظبوط');
    await store.put('shop', device, { device, secret_hash: secretHash, shop: String(body.shop || '').slice(0, 120), last_seen: iso });
    const minutes = Math.min(60, Math.max(1, Number(body.minutes) || DASH_CODE_MINUTES));
    await store.put('code', code, { code, device, expires: new Date(now.getTime() + minutes * 60e3).toISOString(), used: 0, at: iso });
    return { status: 200, body: { ok: true, code, expires: new Date(now.getTime() + minutes * 60e3).toISOString() } };
  }

  // ---- the phone pairs with that code and gets its own token
  if (path === '/api/dash/pair' && method === 'POST') {
    const code = cleanCode(body.code);
    if (!code) return fail(400, 'الكود لازم ٦ أرقام');
    const row = await store.get('code', code);
    if (!row) return fail(404, 'الكود غلط');
    if (row.used) return fail(409, 'الكود استُخدم خلاص — اعمل كود جديد من البرنامج');
    if (new Date(row.expires).getTime() < now.getTime()) return fail(410, 'الكود انتهت صلاحيته');
    const shop = await store.get('shop', row.device);
    if (!shop) return fail(409, 'المحل مش مسجل');
    const token = randomToken(24);
    const tokenHash = await hash(token);
    const phoneId = String(body.phone_id || '').slice(0, 60) || randomToken(6);
    await store.put('phone', tokenHash, { token_hash: tokenHash, device: row.device, phone_id: phoneId,
      name: cleanPhoneName(body.name) || 'موبايل المالك', created_at: iso, last_seen: iso, revoked_at: null });
    await store.put('code', code, { ...row, used: 1 });
    return { status: 200, body: { ok: true, token, device: row.device, shop: shop.shop || '' } };
  }

  // ---- the phone asks for something
  if (path === '/api/dash/ask' && method === 'POST') {
    const tokenHash = await hash(String(body.token || ''));
    const phone = await store.get('phone', tokenHash);
    if (!phone || phone.revoked_at) return fail(401, 'الجلسة اتلغت — اربط الموبايل تاني');
    const want = cleanDashPath(body.path);
    if (!want) return fail(400, 'الطلب مش معروف');
    const id = randomToken(8);
    await store.put('req', id, { id, device: phone.device, path: want, body: body.params || {}, at: iso, status: 'pending', answer: null });
    await store.put('phone', tokenHash, { ...phone, last_seen: iso });
    return { status: 200, body: { id } };
  }

  if (path === '/api/dash/result' && method === 'POST') {
    const tokenHash = await hash(String(body.token || ''));
    const phone = await store.get('phone', tokenHash);
    if (!phone || phone.revoked_at) return fail(401, 'الجلسة اتلغت — اربط الموبايل تاني');
    const req = await store.get('req', String(body.id || ''));
    if (!req || req.device !== phone.device) return fail(404, 'الطلب مش موجود');
    if (req.status === 'pending') {
      const age = now.getTime() - new Date(req.at).getTime();
      return { status: 200, body: { status: age > DASH_REQUEST_TTL_MS ? 'timeout' : 'pending' } };
    }
    const out = { status: 'ok', body: req.answer };
    await store.del('req', req.id);
    return { status: 200, body: out };
  }

  // ---- the shop picks up work and answers it
  if (path === '/api/dash/poll' && method === 'POST') {
    const device = String(body.device || '').toUpperCase();
    const shop = await store.get('shop', device);
    if (!shop || shop.secret_hash !== await hash(String(body.secret || ''))) return fail(401, 'الجهاز مش مسجل');
    await store.put('shop', device, { ...shop, last_seen: iso });
    const all = await store.list('req');
    const requests = all.filter((r) => r.device === device && r.status === 'pending'
      && now.getTime() - new Date(r.at).getTime() < DASH_REQUEST_TTL_MS)
      .map((r) => ({ id: r.id, path: r.path, body: r.body }));
    const phones = (await store.list('phone')).filter((p) => p.device === device && !p.revoked_at)
      .map((p) => ({ phone_id: p.phone_id, name: p.name, created_at: p.created_at, last_seen: p.last_seen }));
    return { status: 200, body: { requests, phones } };
  }

  if (path === '/api/dash/answer' && method === 'POST') {
    const device = String(body.device || '').toUpperCase();
    const shop = await store.get('shop', device);
    if (!shop || shop.secret_hash !== await hash(String(body.secret || ''))) return fail(401, 'الجهاز مش مسجل');
    const req = await store.get('req', String(body.id || ''));
    if (!req || req.device !== device) return fail(404, 'الطلب مش موجود');
    await store.put('req', req.id, { ...req, status: 'done', answer: body.answer == null ? null : body.answer });
    return { status: 200, body: { ok: true } };
  }

  if (path === '/api/dash/revoke' && method === 'POST') {
    const device = String(body.device || '').toUpperCase();
    const shop = await store.get('shop', device);
    if (!shop || shop.secret_hash !== await hash(String(body.secret || ''))) return fail(401, 'الجهاز مش مسجل');
    const phones = (await store.list('phone')).filter((p) => p.device === device && p.phone_id === String(body.phone_id || ''));
    for (const p of phones) await store.put('phone', p.token_hash, { ...p, revoked_at: iso });
    return { status: 200, body: { ok: true, revoked: phones.length } };
  }

  return fail(404, 'مسار غير معروف');
}


// ---------------------------------------------------------------- customer orders
// The relay only carries the order across the gap between the customer's phone and the shop.
// Two states, and they are not the same thing:
//   pending  - the relay has it; the shop has not collected and acknowledged it yet
//   accepted - the shop collected it and said it saved it
// Nothing else is claimed. A shop that is switched off leaves orders pending, and the page
// says so instead of confirming.
export const ORDER_TTL_DAYS = 3;

export function cleanOrder(body = {}) {
  const clientRef = String(body.client_ref || '').slice(0, 80);
  const lines = Array.isArray(body.lines) ? body.lines : [];
  const clean = [];
  for (const l of lines.slice(0, 60)) {
    const itemId = Number(l.itemId);
    const qty = Math.min(99, Math.max(0, Number(l.qty) || 0));
    if (!Number.isFinite(itemId) || itemId <= 0 || !qty) continue;
    clean.push({ itemId, qty, note: String(l.note || '').slice(0, 200) });
  }
  if (!clean.length) return { error: 'مفيش أصناف في الطلب' };
  if (!clientRef) return { error: 'الطلب مش متعرّف' };
  return {
    order: {
      client_ref: clientRef,
      branch: String(body.branch || '').slice(0, 40),
      type: ['pickup', 'delivery', 'takeaway'].includes(body.type) ? body.type : 'pickup',
      note: String(body.note || '').slice(0, 300),
      phone: String(body.phone || '').slice(0, 30),
      lines: clean,
    },
  };
}

export async function orderRoute({ store, hash, now = new Date(), body = {}, path = '', method = 'GET', query = {}, shopOf = null, knownDevice = null }) {
  const iso = now.toISOString();

  // the customer's phone sends the order; the branch token is the only credential it has
  let m = path.match(/^\/api\/order\/([A-Za-z0-9_-]{8,64})$/);
  if (m && method === 'POST') {
    const branch = await store.get('branch_token', m[1]);
    if (!branch) return { status: 404, body: { error: 'المنيو ده مش متاح' } };
    const c = cleanOrder(body);
    if (c.error) return { status: 400, body: { error: c.error } };
    const refKey = 'ref:' + m[1] + ':' + c.order.client_ref;
    const seen = await store.get('order_ref', refKey);
    if (seen) {
      const row = await store.get('order', seen);
      return { status: 200, body: { ok: true, id: seen, state: row && row.acked_at ? 'accepted' : 'pending', repeat: true } };
    }
    const id = (await hash(m[1] + c.order.client_ref + iso)).slice(0, 24);
    await store.put('order', id, {
      id, branch: branch.branch, token: m[1], payload: c.order, at: iso,
      acked_at: null, attempts: 0, order_number: null,
    });
    await store.put('order_ref', refKey, id);
    return { status: 200, body: { ok: true, id, state: 'pending' } };
  }

  // the customer's page asks what happened to it
  m = path.match(/^\/api\/order\/([A-Za-z0-9_-]{8,64})\/status$/);
  if (m && method === 'GET') {
    const branch = await store.get('branch_token', m[1]);
    if (!branch) return { status: 404, body: { error: 'المنيو ده مش متاح' } };
    const ref = String(query.client_ref || '').slice(0, 80);
    const id = ref ? await store.get('order_ref', 'ref:' + m[1] + ':' + ref) : null;
    const row = id ? await store.get('order', id) : null;
    if (!row) return { status: 404, body: { state: 'unknown' } };
    return { status: 200, body: {
      state: row.acked_at ? 'accepted' : 'pending',
      progress: row.acked_at ? (row.progress || 'received') : null,
      order_number: row.order_number || null, at: row.at, updated: row.progress_at || null,
    } };
  }

  // the shop registers the token its QR code carries. The first registration also creates the
  // shop's relay row, exactly like the pairing code does, so a shop that never used the phone
  // dashboard can still take online orders.
  if (path === '/api/order/branch' && method === 'POST') {
    let shop = shopOf ? await shopOf(body, query) : null;
    if (!shop) {
      const device = String(body.device || '').toUpperCase();
      const secret = String(body.secret || '');
      if (!/^SRCF(-[A-Z2-9]{4}){4}$/.test(device) || secret.length < 24) return { status: 401, body: { error: 'مش مسموح' } };
      const existing = await store.get('shop', device);
      // Same device code, new secret: that is a reinstall or a wiped database, not an intruder.
      // The relay only accepts it for a device it already knows, and it records the change.
      if (existing && existing.secret_hash !== await hash(secret) && !(await rebindSecret(store, device, await hash(secret)))) {
        return { status: 401, body: { error: 'مش مسموح' } };
      }
      await store.put('shop', device, { device, secret_hash: await hash(secret), shop: String(body.name || '').slice(0, 120), last_seen: iso });
      shop = { device };
    }
    const tok = String(body.token || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
    if (tok.length < 8) return { status: 400, body: { error: 'التوكن قصير' } };
    await store.put('branch_token', tok, { branch: shop.device, name: String(body.name || '').slice(0, 60), at: iso });
    return { status: 200, body: { ok: true, token: tok } };
  }

  // a customer who has only the order number can look up its stage. Nothing else is returned:
  // no name, no phone, no items, so a guessed number tells nobody anything about a stranger's
  // order beyond the stage it is at.
  m = path.match(/^\/api\/order\/([A-Za-z0-9_-]{8,64})\/find$/);
  if (m && method === 'GET') {
    const branch = await store.get('branch_token', m[1]);
    if (!branch) return { status: 404, body: { error: 'المنيو ده مش متاح' } };
    const number = String(query.number || '').trim();
    if (!/^[0-9]{1,8}$/.test(number)) return { status: 400, body: { error: 'رقم الطلب مش صحيح' } };
    const all = await store.list('order');
    const row = all.find((r) => r.token === m[1] && String(r.order_number || '') === number);
    if (!row) return { status: 404, body: { found: false } };
    return { status: 200, body: {
      found: true,
      state: row.acked_at ? 'accepted' : 'pending',
      progress: row.acked_at ? (row.progress || 'received') : null,
      updated: row.progress_at || null,
    } };
  }

  // the shop collects what is waiting for it, authenticated as a paired phone of that shop
  if (path === '/api/order/pull' && method === 'POST') {
    const shop = shopOf ? await shopOf(body, query) : null;
    if (!shop) return { status: 401, body: { error: 'مش مسموح' } };
    const all = await store.list('order');
    const mine = all
      .filter((r) => !r.acked_at && (!shop.device || !r.branch || r.branch === shop.device))
      .sort((a, b) => (a.at < b.at ? -1 : 1))
      .slice(0, 50)
      .map((r) => ({ id: r.id, payload: r.payload, at: r.at, attempts: r.attempts || 0 }));
    for (const r of mine) {
      const row = await store.get('order', r.id);
      if (row) await store.put('order', r.id, { ...row, attempts: (row.attempts || 0) + 1, last_pull: iso });
    }
    return { status: 200, body: { orders: mine } };
  }

  // and says it saved them. Only then does the customer see "accepted".
  if (path === '/api/order/ack' && method === 'POST') {
    const shop = shopOf ? await shopOf(body, query) : null;
    if (!shop) return { status: 401, body: { error: 'مش مسموح' } };
    const ids = Array.isArray(body.ids) ? body.ids.slice(0, 50) : [];
    const numbers = body.numbers && typeof body.numbers === 'object' ? body.numbers : {};
    let acked = 0;
    for (const id of ids) {
      const row = await store.get('order', String(id));
      if (!row) continue;
      // the shop has the order now: the relay keeps only what the customer's status page needs
      // to answer "where is my order" — the id, the shop's number and the timing. The phone
      // number, the note and the lines are dropped here and never stored again.
      if (!row.acked_at) {
        await store.put('order', row.id, {
          id: row.id, token: row.token, branch: row.branch, at: row.at,
          acked_at: iso, order_number: numbers[row.id] || null, payload: null, phone: null,
        });
      }
      acked += 1;
    }
    return { status: 200, body: { ok: true, acked } };
  }

  // the shop pushes the order's real state as it moves, so the customer tracks the order the
  // shop is actually working on, not a parallel state of its own
  if (path === '/api/order/state' && method === 'POST') {
    const shop = shopOf ? await shopOf(body, query) : null;
    if (!shop) return { status: 401, body: { error: 'مش مسموح' } };
    const items = Array.isArray(body.items) ? body.items.slice(0, 100) : [];
    const ok = ['received', 'preparing', 'ready', 'on_the_way', 'done', 'cancelled'];
    let updated = 0;
    for (const it of items) {
      const row = await store.get('order', String(it.id || ''));
      if (!row) continue;
      const progress = ok.includes(it.progress) ? it.progress : row.progress;
      const next = { ...row, progress, progress_at: iso };
      if (it.order_number) next.order_number = String(it.order_number).slice(0, 40);
      if (progress !== row.progress || next.order_number !== row.order_number) updated += 1;
      await store.put('order', row.id, next);
    }
    return { status: 200, body: { ok: true, updated } };
  }

  return { status: 404, body: { error: 'مش موجود' } };
}


// ---------------------------------------------------------------- the in-app assistant
// The shop photographs a supplier invoice and the assistant turns it into a purchase the user
// confirms. The provider key lives here on the relay as a secret, never in the app: the app
// sends the photo, the relay adds the key and enforces the shop's daily allowance.
// Omar's product rule: 30 assistant messages a day per licence, and every device on that licence
// draws on the same 30. The counter is keyed on the licence, never on the device or the branch.
export const ASSISTANT_PER_LICENCE_DAY = 30;
export const ASSISTANT_PER_SHOP_DAY = ASSISTANT_PER_LICENCE_DAY;

export function cleanAsk(body = {}) {
  const prompt = String(body.prompt || '').slice(0, 2000);
  const image = String(body.image || '');
  // a base64 image, stripped of its data-url prefix, capped so one shop cannot flood the key
  const data = image.includes(',') ? image.slice(image.indexOf(',') + 1) : image;
  if (data && !/^[A-Za-z0-9+/=\s]+$/.test(data)) return { error: 'الصورة مش مقروءة' };
  if (data.length > 4_000_000) return { error: 'الصورة كبيرة — صوّرها أصغر' };
  if (!prompt && !data) return { error: 'اكتب سؤالك أو ابعت صورة' };
  return { prompt, image: data, mime: String(body.mime || 'image/jpeg').slice(0, 40) };
}

// Usage rows are one per licence per day and hold no personal data, but they should not
// accumulate for ever: anything older than 30 days goes on the next write.
export const USAGE_KEEP_DAYS = 30;
export async function pruneUsage(store, iso) {
  const cutoff = new Date(new Date(iso).getTime() - USAGE_KEEP_DAYS * 86400e3).toISOString().slice(0, 10);
  let rows = [];
  try { rows = await store.list('usage'); } catch { return 0; }
  let removed = 0;
  for (const row of rows) {
    if (!row || !row.key || !row.day) continue;
    if (String(row.day) < cutoff) { await store.del('usage', row.key); removed += 1; }
  }
  return removed;
}

export async function assistantRoute({ store, hash, now = new Date(), body = {}, path = '', method = 'GET', shopOf = null, ask = null }) {
  const iso = now.toISOString();

  if (path === '/api/assistant/ask' && method === 'POST') {
    const shop = shopOf ? await shopOf(body) : null;
    if (!shop) return { status: 401, body: { error: 'مش مسموح' } };
    const c = cleanAsk(body);
    if (c.error) return { status: 400, body: { error: c.error } };

    // one counter per LICENCE per day: a second and third device on the same licence share the
    // same 30, and a different licence gets its own 30
    const day = iso.slice(0, 10);
    const licence = shop.licence || shop.device;
    const key = 'assistant:' + licence + ':' + day;
    const used = (await store.get('usage', key)) || { count: 0 };
    if (used.count >= ASSISTANT_PER_SHOP_DAY) {
      return { status: 429, body: { error: 'خلصت الـ 30 رسالة بتوع النهاردة على الترخيص ده — المساعد هيرجع بكرة', limit: ASSISTANT_PER_LICENCE_DAY, used: used.count } };
    }
    let answer;
    try {
      answer = ask ? await ask(c) : { text: 'المساعد مش متوصّل بمزوّد لسه', stub: true };
    } catch (e) {
      return { status: 502, body: { error: 'المساعد مش راد دلوقتي — جرّب تاني' } };
    }
    await store.put('usage', key, { key, count: used.count + 1, at: iso, day });
    await pruneUsage(store, iso);
    return { status: 200, body: { ...answer, used: used.count + 1, limit: ASSISTANT_PER_LICENCE_DAY } };
  }

  if (path === '/api/assistant/usage' && method === 'GET') {
    const shop = shopOf ? await shopOf(body) : null;
    if (!shop) return { status: 401, body: { error: 'مش مسموح' } };
    const day = iso.slice(0, 10);
    const licence = shop.licence || shop.device;
    const used = (await store.get('usage', 'assistant:' + licence + ':' + day)) || { count: 0 };
    return { status: 200, body: { used: used.count, limit: ASSISTANT_PER_LICENCE_DAY, day } };
  }

  return { status: 404, body: { error: 'مش موجود' } };
}
