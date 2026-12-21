// generated from waiter.html
export default `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">
<title>الويتر — Smart ResCafe</title>
<style>
  :root{ --navy:#2B2358; --navy-2:#241E4A; --gold:#C9A227; --gold-2:#E4C04A;
         --ink:#1F2430; --mut:#6B7280; --rule:#D9DCE6; --line:#C9CEDC; --bg:#F4F5F8; --card:#fff; --bad:#B3261E; }
  *{box-sizing:border-box}
  body{margin:0;font-family:"Almarai","Segoe UI",system-ui,sans-serif;background:var(--bg);color:var(--ink);-webkit-tap-highlight-color:transparent}
  header{position:sticky;top:0;z-index:5;background:var(--navy);border-bottom:2px solid var(--gold);padding:12px 16px;display:flex;gap:12px;align-items:center}
  header b{font-size:19px;color:var(--gold-2);letter-spacing:.5px}
  header .who{margin-inline-start:auto;color:#C9CEE6;font-size:14px}
  .wrap{padding:16px;max-width:1100px;margin:0 auto}
  .card{background:var(--card);border:1px solid var(--rule);border-radius:14px;padding:16px;margin-bottom:14px}
  h2{font-size:16px;margin:0 0 12px;color:var(--navy)}
  h2::after{content:"";display:block;width:34px;height:3px;background:var(--gold);border-radius:2px;margin-top:6px}
  input,button{font-family:inherit;font-size:17px}
  input{width:100%;padding:14px;border:1px solid var(--line);border-radius:10px;background:#fff;text-align:center;letter-spacing:3px;color:var(--ink)}
  input:focus{outline:none;border-color:var(--gold);box-shadow:0 0 0 3px rgba(201,162,39,.18)}
  button{border:0;border-radius:10px;padding:14px 18px;background:var(--gold);color:#241E08;font-weight:800}
  button:active{background:var(--gold-2)}
  button.ghost{background:transparent;color:var(--gold-2);border:1px solid rgba(228,192,74,.55);font-weight:700}
  button:disabled{background:#E4E6EE;color:#9AA0B0}
  .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(120px,1fr));gap:10px}
  .tile{background:#fff;border:1px solid var(--rule);border-radius:12px;padding:14px;text-align:center;cursor:pointer}
  .tile b{display:block;font-size:18px;color:var(--navy)}
  .tile span{font-size:13px;color:var(--mut)}
  .tile.occ{border-color:var(--gold);background:#FFFBF0}
  .tile.occ b{color:#8A6D12}
  .cats{display:flex;gap:8px;overflow:auto;padding-bottom:8px;margin-bottom:10px}
  .cats button{white-space:nowrap;background:#fff;color:var(--navy);border:1px solid var(--rule);font-weight:700}
  .cats button.on{background:var(--navy);color:var(--gold-2);border-color:var(--navy)}
  .items{display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:10px}
  .item{background:#fff;border:1px solid var(--rule);border-radius:12px;padding:12px;cursor:pointer}
  .item:active{border-color:var(--gold)}
  .item b{display:block;font-size:15px;margin-bottom:6px;color:var(--navy)}
  .item span{font-size:13px;color:var(--mut)}
  .lines{width:100%;border-collapse:collapse}
  .lines td{padding:10px 6px;border-bottom:1px solid var(--rule);font-size:15px}
  .lines td:last-child{text-align:left;color:var(--mut)}
  .bar{position:sticky;bottom:0;background:var(--navy);border-top:2px solid var(--gold);padding:12px 16px;display:flex;gap:10px;align-items:center}
  .bar .sum{margin-inline-start:auto;font-weight:800;color:var(--gold-2)}
  .note{color:var(--mut);font-size:14px;line-height:1.7}
  .banner{display:none;background:#FFFBF0;color:#8A6D12;border:1px solid var(--gold);border-radius:10px;padding:10px 12px;margin-bottom:12px;font-size:15px;font-weight:700}
  .banner.on{display:block}
  .err{color:var(--bad);font-size:15px;min-height:22px;margin-top:10px}
  .hide{display:none !important}
</style>
</head>
<body>
<header>
  <b>الويتر</b>
  <span class="who" id="who"></span>
  <button class="ghost hide" id="out" style="padding:8px 12px;font-size:14px">خروج</button>
</header>

<div class="wrap">
  <div class="banner" id="banner"></div>

  <section id="s-code" class="card">
    <h2>كود الفرع</h2>
    <p class="note">الكود اللي على شاشة الكاشير، بيتكتب مرة واحدة على التابلت.</p>
    <input id="code" inputmode="numeric" maxlength="6" placeholder="000000">
    <div class="err" id="e-code"></div>
    <p><button id="go-code" style="width:100%">دخول الفرع</button></p>
  </section>

  <section id="s-login" class="card hide">
    <h2>مين اللي بياخد الطلبات؟</h2>
    <div class="grid" id="waiters"></div>
    <div id="pin-box" class="hide" style="margin-top:14px">
      <input id="pin" inputmode="numeric" maxlength="6" placeholder="الرقم السري">
      <div class="err" id="e-login"></div>
      <p><button id="go-login" style="width:100%">دخول</button></p>
    </div>
  </section>

  <section id="s-tables" class="hide">
    <div class="card">
      <h2>الترابيزات</h2>
      <div class="grid" id="tables"></div>
    </div>
  </section>

  <section id="s-order" class="hide">
    <div class="card">
      <h2 id="order-title">الأوردر</h2>
      <table class="lines"><tbody id="lines"></tbody></table>
      <p class="note" id="order-note"></p>
    </div>
    <div class="card">
      <h2>المنيو</h2>
      <div class="cats" id="cats"></div>
      <div class="items" id="items"></div>
    </div>
    <div class="bar">
      <button class="ghost" id="back">الترابيزات</button>
      <span class="sum" id="sum"></span>
      <button id="send">إرسال للمطبخ</button>
    </div>
  </section>
</div>

<script>
const BID = location.pathname.split('/')[2] || '';
const HUB = location.origin;
const $ = (id) => document.getElementById(id);
const enc = new TextEncoder(), dec = new TextDecoder();
let key = null, ws = null, session = '', token = '', waiter = null, order = null, menu = [], cat = null;
let online = false, mainClosed = false, waiters = [];

// ---- crypto, the same envelope the main device uses -------------------------------------
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function seal(obj) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const k = await crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['encrypt']);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, enc.encode(JSON.stringify(obj)));
  return { iv: b64(iv), data: b64(ct.slice(0, ct.byteLength - 16)), tag: b64(ct.slice(ct.byteLength - 16)) };
}
async function unseal(blob) {
  const k = await crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['decrypt']);
  const body = new Uint8Array([...unb64(blob.data), ...unb64(blob.tag)]);
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(blob.iv) }, k, body);
  return JSON.parse(dec.decode(pt));
}
async function unwrapKey(blob, code) {
  const base = await crypto.subtle.importKey('raw', enc.encode(code), 'PBKDF2', false, ['deriveKey']);
  const k = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt: enc.encode('smartrescafe-branch'), iterations: 120000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  const body = new Uint8Array([...unb64(blob.data), ...unb64(blob.tag)]);
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(blob.iv) }, k, body));
}

// ---- the link to the main device --------------------------------------------------------
const waiting = new Map();
function openSocket() {
  ws = new WebSocket(HUB.replace(/^http/, 'ws') + '/b/' + BID + '/ws?role=secondary&session=' + encodeURIComponent(session));
  ws.onmessage = async (ev) => {
    let m; try { m = JSON.parse(ev.data); } catch { return; }
    if (m.t === 'key') { key = await unwrapKey(m.blob, sessionCode); start(); return; }
    if (m.t === 'main-offline') { mainClosed = true; banner('الجهاز الرئيسي مقفول — الطلبات بتتحفظ وهتتبعت لوحدها'); return; }
    if (m.t === 'main-online') { mainClosed = false; banner(''); flushQueue(); return; }
    if (m.t === 'hello') { if (!m.main) banner('الجهاز الرئيسي مقفول — استنى لما يفتح'); return; }
    if (m.t === 'res' && waiting.has(m.id)) {
      const w = waiting.get(m.id); waiting.delete(m.id);
      try { w(await unseal(m.blob)); } catch { w({ status: 0, body: { error: 'الرد مش مقروء' } }); }
    }
  };
  ws.onclose = () => { banner('الاتصال اتقطع — بحاول تاني'); setTimeout(openSocket, 3000); };
}
function call(op) {
  return new Promise((resolve) => {
    if (!ws || ws.readyState !== 1 || mainClosed) return resolve({ status: 0, body: { error: 'الجهاز الرئيسي مقفول' }, offline: true });
    const id = Math.random().toString(16).slice(2);
    const t = setTimeout(() => { waiting.delete(id); resolve({ status: 0, body: { error: 'الجهاز الرئيسي مش راد' }, offline: true }); }, 12000);
    waiting.set(id, (v) => { clearTimeout(t); resolve(v); });
    seal({ method: op.method || 'GET', path: op.path, body: op.body, opId: op.opId, token: op.token || token })
      .then((blob) => ws.send(JSON.stringify({ t: 'req', id, blob })));
  });
}
function banner(text) { const b = $('banner'); b.textContent = text; b.classList.toggle('on', Boolean(text)); }

// ---- orders taken while the link is down go out once -----------------------------------
const QKEY = 'sr_wq_' + BID;
const queue = () => { try { return JSON.parse(localStorage.getItem(QKEY) || '[]'); } catch { return []; } };
const setQueue = (q) => localStorage.setItem(QKEY, JSON.stringify(q));
function hold(op) { const q = queue(); q.push(op); setQueue(q); banner('الجهاز الرئيسي مقفول — الطلب محفوظ وهيتنسخ لوحده'); }
async function flushQueue() {
  const q = queue();
  if (!q.length) return;
  const left = [];
  for (const op of q) {
    const r = await call(op);
    if (r.offline) { left.push(op); continue; }
  }
  setQueue(left);
  banner(left.length ? 'فيه طلبات لسه مستنية الجهاز الرئيسي' : '');
}

// ---- screens ---------------------------------------------------------------------------
async function start() {
  $('s-code').classList.add('hide');
  const r = await call({ path: '/users' });
  waiters = (r.body && r.body.users || []).filter((u) => u.role === 'waiter');
  $('waiters').innerHTML = waiters.map((u) => '<div class="tile" data-id="' + u.id + '"><b>' + u.name + '</b><span>ويتر</span></div>').join('');
  $('waiters').querySelectorAll('.tile').forEach((el) => el.onclick = () => pickWaiter(Number(el.dataset.id)));
  $('s-login').classList.remove('hide');
}
let picked = null;
function pickWaiter(id) { picked = id; $('pin-box').classList.remove('hide'); $('pin').focus(); }

async function login() {
  const pin = $('pin').value.trim();
  if (!pin) return;
  const r = await call({ method: 'POST', path: '/login', body: { userId: picked, pin } });
  if (r.status !== 200) { $('e-login').textContent = (r.body && r.body.error) || 'الدخول مامشيش'; return; }
  token = r.body.token; waiter = r.body.user;
  $('who').textContent = waiter.name;
  $('out').classList.remove('hide');
  $('s-login').classList.add('hide');
  await showTables();
}

async function showTables() {
  $('s-order').classList.add('hide');
  $('s-tables').classList.remove('hide');
  const r = await call({ path: '/tables' });
  const tables = (r.body && (r.body.tables || r.body)) || [];
  $('tables').innerHTML = tables.map((t) => '<div class="tile ' + (t.status === 'occupied' ? 'occ' : '') + '" data-id="' + t.id + '" data-order="' + (t.order ? t.order.id : '') + '"><b>' + t.name + '</b><span>' + (t.status === 'occupied' ? 'مشغولة' : 'فاضية') + '</span></div>').join('');
  $('tables').querySelectorAll('.tile').forEach((el) => el.onclick = () => openOrder(Number(el.dataset.id), Number(el.dataset.order) || null));
}

async function openOrder(tableId, existing) {
  if (existing) {
    const r = await call({ path: '/orders/' + existing });
    order = r.body && r.body.order;
  } else {
    const r = await call({ method: 'POST', path: '/orders', body: { type: 'dine_in', tableId, guests: 2 }, opId: 'o-' + tableId + '-' + Date.now() });
    if (r.offline) { hold({ method: 'POST', path: '/orders', body: { type: 'dine_in', tableId, guests: 2 }, opId: 'o-' + tableId + '-' + Date.now() }); banner('الطلب محفوظ — هيظهر لما الجهاز الرئيسي يفتح'); return; }
    order = r.body && r.body.order;
  }
  if (!order) return;
  $('s-tables').classList.add('hide');
  $('s-order').classList.remove('hide');
  $('order-title').textContent = 'أوردر ' + order.number;
  if (!menu.length) {
    const m = await call({ path: '/menu' });
    menu = (m.body && m.body.categories) || [];
  }
  cat = cat || (menu[0] && menu[0].id);
  drawCats(); drawItems(); drawOrder();
}

function drawCats() {
  $('cats').innerHTML = menu.map((c) => '<button class="' + (c.id === cat ? 'on' : '') + '" data-id="' + c.id + '">' + c.name + '</button>').join('');
  $('cats').querySelectorAll('button').forEach((el) => el.onclick = () => { cat = Number(el.dataset.id); drawCats(); drawItems(); });
}
function drawItems() {
  const c = menu.find((x) => x.id === cat) || { items: [] };
  $('items').innerHTML = (c.items || []).map((i) => '<div class="item" data-id="' + i.id + '"><b>' + i.name + '</b><span>اضغط تضيف</span></div>').join('');
  $('items').querySelectorAll('.item').forEach((el) => el.onclick = () => addItem(Number(el.dataset.id)));
}
async function addItem(itemId) {
  banner('');
  const op = { method: 'POST', path: '/orders/' + order.id + '/items', body: { itemId, qty: 1 }, opId: 'i-' + order.id + '-' + itemId + '-' + Date.now() };
  const r = await call(op);
  if (r.offline) { hold(op); return; }
  if (r.status !== 200) { banner((r.body && r.body.error) || 'الصنف ماضافش'); return; }
  order = r.body.order; drawOrder();
}
function drawOrder() {
  const lines = (order.items || []).filter((l) => l.status !== 'void');
  $('lines').innerHTML = lines.map((l) => '<tr><td>' + l.name + '</td><td>× ' + l.qty + '</td><td>' + (l.status === 'new' ? 'لسه' : 'اتبعت') + '</td></tr>').join('') || '<tr><td class="note">مفيش أصناف لسه</td></tr>';
  $('sum').textContent = 'الإجمالي ' + Number(order.total || 0).toFixed(2);
  $('order-note').textContent = 'تغيير كمية أو إلغاء صنف بيتعمل من الكاشير.';
}

async function send() {
  const op = { method: 'POST', path: '/orders/' + order.id + '/send', body: {}, opId: 's-' + order.id + '-' + Date.now() };
  const r = await call(op);
  if (r.offline) { hold(op); return; }
  if (r.status === 200) {
    banner('الطلب راح المطبخ ✓');
    if (r.body && r.body.order) { order = r.body.order; drawOrder(); }
  }
  else banner((r.body && r.body.error) || 'الإرسال مامشيش');
}

// ---- boot ------------------------------------------------------------------------------
let sessionCode = '';
$('go-code').onclick = async () => {
  const code = $('code').value.trim();
  if (code.length !== 6) { $('e-code').textContent = 'الكود ٦ أرقام'; return; }
  $('go-code').disabled = true;
  const r = await fetch(HUB + '/b/' + BID + '/pair', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code }) }).then((x) => x.json()).catch(() => ({}));
  $('go-code').disabled = false;
  if (!r.session) { $('e-code').textContent = r.error || 'الكود مامشيش'; return; }
  session = r.session; sessionCode = code;
  openSocket();
};
$('go-login').onclick = login;
$('pin').onkeydown = (e) => { if (e.key === 'Enter') login(); };
$('back').onclick = showTables;
$('send').onclick = send;
$('out').onclick = () => { token = ''; waiter = null; order = null; $('who').textContent = ''; $('out').classList.add('hide'); $('s-order').classList.add('hide'); $('s-login').classList.remove('hide'); };
if (!BID) { $('s-code').innerHTML = '<h2>الرابط ناقص</h2><p class="note">افتح الصفحة من الكود اللي على شاشة الكاشير.</p>'; }
</script>
</body>
</html>
`;
