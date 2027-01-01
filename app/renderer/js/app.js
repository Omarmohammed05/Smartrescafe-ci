'use strict';

// ------------------------------------------------------------------ api
const S = { token: null, user: null, boot: null, route: '#/tables', order: null, area: null, cat: null, selItem: null };

// Every install names itself once and keeps that name, so the shop can see which device a
// session belongs to and sign one device out without disturbing the others.
function deviceIdentity() {
  let id = localStorage.getItem('srcf_device_id');
  if (!id) { id = 'dev-' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4); localStorage.setItem('srcf_device_id', id); }
  let name = localStorage.getItem('srcf_device_name');
  if (!name) {
    const ua = navigator.userAgent || '';
    const kind = /Mac/i.test(ua) ? 'ماك بوك' : /Windows/i.test(ua) ? 'ويندوز' : /Android/i.test(ua) ? 'أندرويد' : 'جهاز';
    name = kind + ' · ' + id.slice(-4);
    localStorage.setItem('srcf_device_name', name);
  }
  return { id, name };
}
const DEVICE = deviceIdentity();

async function api(path, opts = {}) {
  let res;
  try {
    res = await fetch('/api' + path, {
      method: opts.method || 'GET',
      headers: {
        'content-type': 'application/json',
        'x-device-id': DEVICE.id, 'x-device-name': encodeURIComponent(DEVICE.name),
        ...(S.token ? { 'x-token': S.token } : {}),
      },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
  } catch (e) {
    // a network failure, not an answer from the server: the main device is unreachable
    const err = new Error('الجهاز الرئيسي مش متاح'); err.status = 0; err.network = true; throw err;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(data.error || 'خطأ'); e.status = res.status; e.data = data; throw e; }
  return data;
}

const money = (n) => (Math.round((Number(n) || 0) * 100) / 100).toFixed(2);

// a quantity as it should read: 3 for a counted item, 1.4 كجم for a weighed one
function qtyShow(line) {
  const n = Number(line && line.qty) || 0;
  const txt = Number.isInteger(n) ? String(n) : String(Number(n.toFixed(3)));
  return line && line.weighed ? txt + ' ' + esc(line.unit || 'كجم') : txt;
}
// the stepper's step: whole pieces, or a tenth of a kilo
const stepOf = (line) => (line && line.weighed ? 0.1 : 1);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const el = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
const $ = (sel, root = document) => root.querySelector(sel);

// ------------------------------------------------------------------ context menu
// One menu engine for the whole app: anything carrying data-entity="kind:id" answers a
// right click wherever it appears, on its own screen or inside another one.
let ctxOpen = false;
function ctxMenu(x, y, items) {
  const root = $('#menu-root');
  root.innerHTML = `<div class="ctx" style="left:${x}px;top:${y}px">${items.map((i) =>
    i.sep ? '<div class="sep"></div>'
      : `<button data-i="${i.id}" ${i.disabled ? 'disabled' : ''}>${i.icon || ''}<span>${esc(i.label)}</span>${i.hint ? `<span style="margin-inline-start:auto;font-size:10px;opacity:.7">${esc(i.hint)}</span>` : ''}</button>`).join('')}</div>`;
  const box = root.querySelector('.ctx');
  const rect = box.getBoundingClientRect();
  if (rect.bottom > innerHeight - 8) box.style.top = Math.max(8, y - rect.height) + 'px';
  if (rect.right > innerWidth - 8) box.style.left = Math.max(8, x - rect.width) + 'px';
  ctxOpen = true;
  const close = () => { if (!ctxOpen) return; ctxOpen = false; root.innerHTML = ''; document.removeEventListener('click', close); document.removeEventListener('contextmenu', close); };
  setTimeout(() => { document.addEventListener('click', close); document.addEventListener('contextmenu', close); }, 0);
  box.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-i]');
    if (!b || b.disabled) return;
    const item = items.find((i) => String(i.id) === b.dataset.i);
    close();
    if (item && item.action) item.action();
  });
}

// ------------------------------------------------------------------ form modal
// Phone numbers, tax numbers, barcodes and codes are Latin digits. Inside Arabic text
// a run like "0100 555 7788" is laid out right-to-left at run level and reads as
// "7788 555 0100", so every one of them is isolated and laid out LTR.
const LTR_FIELD = /phone|tel|tax|barcode|code|serial|ref|iban|vat|whats/i;
const LRI = '\u2066';
const PDI = '\u2069';
function num(v) {
  const t = v == null ? '' : String(v);
  return t ? `<span class="ltr">${esc(t)}</span>` : '';
}
function iso(v) {
  const t = v == null ? '' : String(v);
  return t ? LRI + t + PDI : '';
}
// A stored value shown as text in the audit log or the edit history: escape it, then
// isolate every digit run so a phone, a date or an invoice number reads in typed order
// and the Arabic around it stays as it was.
function bidi(v) {
  return Bidi.isolate(esc(String(v == null ? '' : v)));
}

function formModal({ title, fields, values = {}, submitLabel = 'حفظ', onSubmit }) {
  const root = $('#modal-root');
  root.innerHTML = `<div class="overlay"><div class="modal" style="width:520px">
    <header><h2>${esc(title)}</h2><button class="x" data-close>×</button></header>
    <div class="body">
      <div class="fm-grid">${fields.map((f) => {
        const v = values[f.key] == null ? (f.value == null ? '' : f.value) : values[f.key];
        if (f.type === 'select') return `<div class="form-row"><label>${esc(f.label)}</label>
          <select data-f="${f.key}">${f.options.map((o) => `<option value="${esc(o.value)}" ${String(o.value) === String(v) ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</select></div>`;
        if (f.type === 'check') return `<div class="form-row"><label>${esc(f.label)}</label>
          <label style="display:flex;gap:8px;align-items:center;font-weight:700"><input type="checkbox" data-f="${f.key}" ${v ? 'checked' : ''} style="width:auto"> ${esc(f.hint || '')}</label></div>`;
        if (f.type === 'textarea') return `<div class="form-row"><label>${esc(f.label)}</label><textarea rows="3" data-f="${f.key}">${esc(v)}</textarea></div>`;
        if (f.type === 'info') return `<div class="form-row"><label>${esc(f.label)}</label>
          <div data-info="${f.key}" style="font-size:13px;padding:2px 0">${f.value == null ? '' : f.value}</div></div>`;
        if (f.type === 'unit') return `<div class="form-row"><label>${esc(f.label)}</label>
          <input data-f="${f.key}" value="${esc(v)}" list="unit-suggest" placeholder="كجم">
          <datalist id="unit-suggest">${(f.options || []).map((u) => `<option value="${esc(u)}"></option>`).join('')}</datalist></div>`;
        if (f.type === 'photo') return `<div class="form-row"><label>${esc(f.label)}</label>
          <div style="display:flex;gap:8px;align-items:center">
            <img data-preview="${f.key}" src="${esc(v || '')}" style="width:46px;height:46px;object-fit:cover;border-radius:6px;border:1px solid #D9DCE6;${v ? '' : 'display:none'}">
            <input type="file" accept="image/*" data-photo="${f.key}" style="display:none">
            <button type="button" class="btn ghost" data-pickphoto="${f.key}">اختار صورة</button>
            <span style="font-size:11px;color:#6B7280">JPG أو PNG، أقل من ١٫٥ ميجا</span>
          </div></div>`;
        return `<div class="form-row"><label>${esc(f.label)}</label><input data-f="${f.key}" value="${esc(v)}" ${f.type === 'number' ? 'inputmode="decimal"' : ''} ${LTR_FIELD.test(f.key) && f.type !== 'number' ? 'dir="ltr"' : ''}></div>`;
      }).join('')}</div>
      <div id="fm-msg" style="margin-top:8px"></div>
    </div>
    <div class="foot"><button class="btn green" id="fm-save">${esc(submitLabel)}</button><button class="btn ghost" data-close>إلغاء</button></div>
  </div></div>`;
  root.querySelectorAll('[data-close]').forEach((b) => b.onclick = () => { root.innerHTML = ''; });
  const photos = {};
  root.querySelectorAll('[data-pickphoto]').forEach((b) => b.onclick = () => root.querySelector(`[data-photo="${b.dataset.pickphoto}"]`).click());
  root.querySelectorAll('[data-photo]').forEach((inp) => inp.onchange = () => {
    const file = inp.files[0];
    if (!file) return;
    if (file.size > 1.5e6) return alert('الصورة كبيرة — خليها أقل من ١٫٥ ميجا');
    const rd = new FileReader();
    rd.onload = () => {
      photos[inp.dataset.photo] = rd.result;
      const img = root.querySelector(`[data-preview="${inp.dataset.photo}"]`);
      img.src = rd.result; img.style.display = '';
    };
    rd.readAsDataURL(file);
  });
  $('#fm-save').onclick = async () => {
    const out = {};
    root.querySelectorAll('[data-f]').forEach((el2) => {
      const k = el2.dataset.f;
      out[k] = el2.type === 'checkbox' ? (el2.checked ? 1 : 0) : el2.value;
      const f = fields.find((x) => x.key === k);
      if (f && f.type === 'number' && out[k] !== '') out[k] = Number(out[k]);
    });
    try { await onSubmit(out, photos); root.innerHTML = ''; }
    catch (e) { $('#fm-msg').innerHTML = `<div class="note bad">${esc(e.message)}</div>`; }
  };
}

async function pickFrom(title, list, labelOf) {
  return new Promise((resolve) => {
    const root = $('#modal-root');
    root.innerHTML = `<div class="overlay"><div class="modal" style="width:440px">
      <header><h2>${esc(title)}</h2><button class="x" data-close>×</button></header>
      <div class="body" style="padding:8px">${list.map((x) => `<button class="btn ghost" data-pick="${x.id}" style="width:100%;justify-content:flex-start;margin-bottom:5px">${esc(labelOf(x))}</button>`).join('')}</div>
    </div></div>`;
    const close = () => { root.innerHTML = ''; };
    root.querySelector('[data-close]').onclick = () => { close(); resolve(null); };
    root.querySelectorAll('[data-pick]').forEach((b) => b.onclick = () => { const v = list.find((x) => String(x.id) === b.dataset.pick); close(); resolve(v); });
  });
}

// ------------------------------------------------------------------ icons
const ICON = {
  spark: '<svg viewBox="0 0 24 24"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3Z"/><path d="M18.5 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8.8-2.2Z"/></svg>',
  camera: '<svg viewBox="0 0 24 24"><path d="M4 8h3l1.5-2h7L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Z"/><circle cx="12" cy="13" r="3.2"/></svg>',
  tables: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M9 10v10M15 10v10"/></svg>',
  orders: '<svg viewBox="0 0 24 24"><path d="M7 3h10a2 2 0 0 1 2 2v16l-3-2-2 2-2-2-2 2-3-2V5a2 2 0 0 1 2-2Z"/><path d="M9 8h6M9 12h6"/></svg>',
  cashier: '<svg viewBox="0 0 24 24"><rect x="3" y="9" width="18" height="11" rx="2"/><path d="M7 9V6a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v3M8 14h4"/></svg>',
  menu: '<svg viewBox="0 0 24 24"><path d="M5 4h14v16l-3.5-2-3.5 2-3.5-2L5 20V4Z"/><path d="M9 9h6M9 13h4"/></svg>',
  kitchen: '<svg viewBox="0 0 24 24"><path d="M4 18h16M6 18V9a6 6 0 0 1 12 0v9"/><path d="M9 5.5c0-1 1-1 1-2M14 5.5c0-1 1-1 1-2"/></svg>',
  buy: '<svg viewBox="0 0 24 24"><path d="M3 6h18l-2 12H5L3 6Z"/><path d="M8 6a4 4 0 0 1 8 0"/></svg>',
  reports: '<svg viewBox="0 0 24 24"><path d="M4 20V6M4 20h16"/><rect x="7" y="12" width="3" height="6"/><rect x="12" y="8" width="3" height="10"/><rect x="17" y="4" width="3" height="14"/></svg>',
  staff: '<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="3.2"/><path d="M5 20a7 7 0 0 1 14 0"/></svg>',
  settings: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.6V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.6-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.6-1.1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.6V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.6 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.6 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"/></svg>',
  printer: '<svg viewBox="0 0 24 24"><path d="M7 8V3h10v5"/><rect x="4" y="8" width="16" height="8" rx="2"/><path d="M7 16h10v5H7z"/></svg>',
  license: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 10h5M7 14h8"/></svg>',
  lock: '<svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>',
  pay: '<svg viewBox="0 0 24 24"><rect x="2" y="6" width="20" height="12" rx="2"/><path d="M2 10h20"/></svg>',
  send: '<svg viewBox="0 0 24 24"><path d="M4 12l16-8-6 16-2-6-8-2Z"/></svg>',
  back: '<svg viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>',
  cart: '<svg viewBox="0 0 24 24"><circle cx="9" cy="20" r="1.6"/><circle cx="18" cy="20" r="1.6"/><path d="M3 4h2l2.6 11h11L21 7H6"/></svg>',
  clock: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
};
const CUP = '<svg viewBox="0 0 64 64" fill="none"><path d="M14 34h36a2 2 0 0 1 2 2c0 6.6-5.4 12-12 12H24c-6.6 0-12-5.4-12-12a2 2 0 0 1 2-2Z" fill="#fff"/><path d="M10 52h44" stroke="#fff" stroke-width="4" stroke-linecap="round"/><path d="M24 22c0-3 3-3 3-6M33 22c0-3 3-3 3-6M42 22c0-3 3-3 3-6" stroke="#fff" stroke-width="3" stroke-linecap="round"/></svg>';

// ------------------------------------------------------------------ clock
function startClock() {
  const tick = () => {
    const d = new Date();
    const days = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
    const months = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
    const pad = (x) => String(x).padStart(2, '0');
    const c = $('#clock'); const dt = $('#date');
    if (c) c.textContent = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
    if (dt) dt.textContent = `${days[d.getDay()]} ${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}`;
  };
  tick(); setInterval(tick, 1000);
}

// ---- what the shop is told about while it works
// A customer's order lands in the shop's own database through the menu page, so the screen
// only has to say so. Polling is deliberately slow: the counter refreshes its own lists, and
// this must never cost the shop anything it can feel.
let notifySince = 0;
let notifyTimer = null;
function startNotifier() {
  // the shell is rebuilt on every screen change, so the badge is put back if it went with it,
  // and the poller itself starts once
  if (!document.getElementById('notif-badge')) {
    const bar = document.querySelector('.statusbar') || document.querySelector('.topbar') || document.body;
    const bell = document.createElement('span');
    bell.className = 'notif-bell';
    bell.title = 'تنبيهات';
    bell.textContent = '🔔';
    const b = document.createElement('b');
    b.id = 'notif-badge';
    b.hidden = true;
    bell.appendChild(b);
    bar.appendChild(bell);
  }
  const bump = (n) => { const b = document.getElementById('notif-badge'); if (b) { b.textContent = n > 9 ? '9+' : String(n); b.hidden = !n; } };
  const poll = async () => {
    try {
      const r = await api('/notify?since=' + notifySince);
      notifySince = r.latest || notifySince;
      bump(r.unseen || 0);
      for (const n of (r.notifications || []).slice().reverse()) {
        if (n.seen) continue;
        toast(n.title + (n.body ? ' — ' + n.body : ''));
      }
    } catch { /* offline, or not signed in yet: next tick tries again */ }
  };
  poll();
  if (!notifyTimer) notifyTimer = setInterval(poll, 8000);
}

// ------------------------------------------------------------------ login
const ROLE_AR = { owner: 'صاحب المحل', manager: 'مدير', cashier: 'كاشير', waiter: 'ويتر', kitchen: 'مطبخ' };

async function screenLogin() {
  const users = await fetch('/api/users').then((r) => r.json()).catch(() => ({ users: [] }));
  const list = (users.users || []);
  // an empty database has no one to sign in as: the setup screen owns that case
  if (!list.length) return screenSetup();
  let sel = list[0];
  const app = $('#app');
  app.innerHTML = `<div class="login"><div class="card">
    <div class="logo">${CUP}</div>
    <h1>Smart ResCafe</h1>
    <p class="sub">اختار المستخدم واكتب الرقم السري</p>
    <div class="users" id="users">${list.map((u) => `<button class="user-card${u.id === sel.id ? ' sel' : ''}" data-id="${u.id}">
      <div class="av">${esc(u.name.slice(0, 1))}</div><div><b>${esc(u.name)}</b></div><div class="rl">${ROLE_AR[u.role] || u.role}</div></button>`).join('')}</div>
    <div class="pinrow"><input id="pin" type="password" inputmode="numeric" placeholder="••••" autofocus><button class="btn amber" id="go">دخول</button></div>
    <div class="err" id="err"></div>
    <div style="margin-top:14px;text-align:center;color:#9AA0AE;font-size:11px" id="login-foot"></div>
  </div></div>`;
  $('#users', app).addEventListener('click', (e) => {
    const b = e.target.closest('.user-card'); if (!b) return;
    sel = list.find((u) => u.id === Number(b.dataset.id));
    app.querySelectorAll('.user-card').forEach((x) => x.classList.toggle('sel', x === b));
    $('#pin').focus();
  });
  const submit = async () => {
    try {
      const r = await api('/login', { method: 'POST', body: { userId: sel.id, pin: $('#pin').value } });
      S.token = r.token; S.user = r.user;
      sessionStorage.setItem('srcf_token', r.token);
      await boot();
      if (!S.boot.settings.profile_done) return screenProfile(true);
      go('#/home');
    } catch (e) { $('#err').textContent = e.message; }
  };
  $('#go').onclick = submit;
  $('#pin').onkeydown = (e) => { if (e.key === 'Enter') submit(); };
  $('#pin').focus();
  fetch('/api/license').then((r) => r.json()).then((l) => {
    const f = $('#login-foot');
    if (f) f.textContent = `Smart ResCafe ${l.version} · كود الجهاز ${l.deviceCode}`;
  }).catch(() => {});
}

// ------------------------------------------------------------------ first run
// A real install starts with nothing: no shop, no users, no menu. This screen is the only
// way in — the owner names the shop, names himself and picks his PIN, and the app opens on
// his session. Every other user he adds later from الموظفين.
async function screenSetup() {
  const app = $('#app');
  app.innerHTML = `<div class="login"><div class="card" style="width:520px">
    <div class="logo">${CUP}</div>
    <h1>Smart ResCafe</h1>
    <p class="sub">أول تشغيل — بيانات المحل وصاحب المحل</p>
    <div style="text-align:start;display:grid;gap:10px;margin-top:14px">
      <label style="display:block;font-size:12px;color:#3A4051">اسم المطعم أو الكافيه
        <input id="su-shop" class="inp" style="display:block;width:100%;margin-top:5px" placeholder="مثال: مطعم النخيل" autofocus></label>
      <label style="display:block;font-size:12px;color:#3A4051">اسمك
        <input id="su-name" class="inp" style="display:block;width:100%;margin-top:5px" placeholder="اسم صاحب المحل"></label>
      <label style="display:block;font-size:12px;color:#3A4051">الرقم السري بتاعك (٤ أرقام على الأقل)
        <input id="su-pin" class="inp" style="display:block;width:100%;margin-top:5px" type="password" inputmode="numeric" placeholder="••••"></label>
      <label style="display:block;font-size:12px;color:#3A4051">تأكيد الرقم السري
        <input id="su-pin2" class="inp" style="display:block;width:100%;margin-top:5px" type="password" inputmode="numeric" placeholder="••••"></label>
    </div>
    <div class="pinrow" style="margin-top:14px"><input id="su-go" class="btn amber" style="flex:1;justify-content:center;border:0;font-weight:800" value="ابدأ"></div>
    <div class="err" id="su-err"></div>
    <div style="margin-top:12px;text-align:center;color:#9AA0AE;font-size:11px">البرنامج بيبدأ فاضي: مفيش أصناف ولا طاولات ولا موظفين غيرك. تضيف كل حاجة بنفسك.</div>
  </div></div>`;
  const submit = async () => {
    const shopName = ($('#su-shop').value || '').trim();
    const ownerName = ($('#su-name').value || '').trim();
    const pin = ($('#su-pin').value || '').trim();
    const pin2 = ($('#su-pin2').value || '').trim();
    const err = $('#su-err');
    if (!shopName) return (err.textContent = 'اكتب اسم المطعم');
    if (!ownerName) return (err.textContent = 'اكتب اسمك');
    if (!/^[0-9]{4,8}$/.test(pin)) return (err.textContent = 'الرقم السري ٤ أرقام على الأقل');
    if (pin !== pin2) return (err.textContent = 'الرقمين مش زي بعض');
    try {
      const r = await api('/setup', { method: 'POST', body: { shopName, ownerName, pin } });
      S.token = r.token; S.user = r.user;
      sessionStorage.setItem('srcf_token', r.token);
      await boot();
      toast('أهلاً ' + ownerName);
      go('#/home');
    } catch (e) { err.textContent = e.message; }
  };
  $('#su-go').onclick = submit;
  ['su-pin', 'su-pin2'].forEach((id) => { $('#' + id).onkeydown = (e) => { if (e.key === 'Enter') submit(); }; });
  $('#su-shop').onkeydown = (e) => { if (e.key === 'Enter') $('#su-name').focus(); };
  $('#su-name').onkeydown = (e) => { if (e.key === 'Enter') $('#su-pin').focus(); };
}

// ------------------------------------------------------------------ shell
async function boot() {
  S.boot = await api('/boot');
  S.user = S.boot.user;
}

function sidebarItems() {
  const items = [
    { href: '#/home', icon: ICON.reports, label: 'الرئيسية' },
    { href: '#/tables', icon: ICON.tables, label: 'الطاولات', badge: S.boot && S.boot.openOrders, perm: 'tables' },
    { href: '#/orders', icon: ICON.orders, label: 'الطلبات المفتوحة', perm: 'orders' },
    { href: '#/pos', icon: ICON.cashier, label: 'كاشير سريع', perm: 'pos' },
    { href: '#/menu', icon: ICON.menu, label: 'المنيو والأصناف', perm: 'menu' },
    { href: '#/kitchen', icon: ICON.kitchen, label: 'المطبخ', perm: 'kitchen' },
    { href: '#/online-orders', icon: ICON.cart, label: 'تأكيد الأونلاين', perm: 'orders' },
    { href: '#/hours', icon: ICON.clock, label: 'مواعيد العمل', perm: 'settings' },
    { href: '#/developer', icon: ICON.lock, label: 'مفاتيح المطورين', perm: 'settings' },
    { href: '#/buy', icon: ICON.buy, label: 'المخزون والمواد', perm: 'stock' },
    { href: '#/profit', icon: ICON.reports, label: 'الأرباح', perm: 'profit' },
    { href: '#/reports', icon: ICON.reports, label: 'التقارير', perm: 'reports' },
    { href: '#/invoices', icon: ICON.search, label: 'بحث الفواتير', perm: 'reports' },
    { href: '#/purchases', icon: ICON.buy, label: 'المشتريات', perm: 'purchases' },
    { href: '#/customers', icon: ICON.staff, label: 'العملاء والولاء', perm: 'customers' },
    { href: '#/callcenter', icon: ICON.clock, label: 'الكول سنتر', perm: 'customers' },
    { href: '#/reservations', icon: ICON.clock, label: 'الحجوزات', perm: 'reservations' },
    { href: '#/delivery', icon: ICON.cart, label: 'التوصيل', perm: 'delivery' },
    { href: '#/staff', icon: ICON.staff, label: 'الموظفين والورديات', perm: 'staff' },
    { href: '#/roles', icon: ICON.lock, label: 'الصلاحيات', perm: 'staff' },
    { href: '#/audit', icon: ICON.reports, label: 'سجل التعديلات', perm: 'settings' },
    { href: '#/settings', icon: ICON.settings, label: 'الإعدادات', perm: 'settings' },
    { href: '#/printers', icon: ICON.printer, label: 'الطابعات', perm: 'settings' },
    { href: '#/receipt-designer', icon: ICON.reports, label: 'تصميم الفاتورة', perm: 'settings' },
    { href: '#/devices', icon: ICON.staff, label: 'الأجهزة والشبكة', perm: 'settings' },
    { href: '#/license', icon: ICON.license, label: 'الترخيص', perm: 'license' },
  ];
  // the sidebar only offers what the role can actually open; the API refuses the rest anyway
  const perms = (S.boot && S.boot.perms) || [];
  return items.filter((i) => !i.perm || perms.includes(i.perm));
}

function shell(contentHtml, activeHref) {
  const b = S.boot || {};
  const lic = b.license || {};
  // The trial is silent: no banner and no remaining days in the shell. A paid licence
  // shows its validity, and a locked copy says so.
  const licChip = lic.mode === 'licensed'
    ? `<div class="chip"><span class="dot"></span>${lic.lifetime ? 'ترخيص مدى الحياة' : `الترخيص ساري حتى ${esc(lic.expiresAt || '')}`}</div>`
    : lic.mode === 'trial'
      ? ''
      : `<div class="chip warn"><span class="dot"></span>الكتابة مقفولة</div>`;
  return `<div class="shell">
    <div class="topbar">
      <div class="brand"><span class="ic">${CUP}</span>Smart ResCafe</div>
      <div class="tabs">
        <button class="tab ${activeHref === '#/tables' ? 'active' : ''}" data-go="#/tables">الطاولات</button>
        <button class="tab ${activeHref === '#/pos' ? 'active' : ''}" data-go="#/pos">الكاشير</button>
        <button class="tab ${activeHref === '#/orders' ? 'active' : ''}" data-go="#/orders">الطلبات</button>
      </div>
      <div class="spacer"></div>
      ${licChip}
      <div class="chip"><span class="dot"></span>${esc(S.boot.branch ? S.boot.branch.name : 'الفرع الرئيسي')}</div>
      <div class="chip">${esc(S.user ? S.user.name : '')} · ${ROLE_AR[S.user && S.user.role] || ''}</div>
      <button class="btn ghost" data-act="logout" style="padding:5px 10px">خروج</button>
    </div>
    <aside class="sidebar">
      <div class="shop">${S.boot.settings.logo_data ? `<img src="${S.boot.settings.logo_data}" alt="" style="width:36px;height:36px;border-radius:9px;object-fit:cover;display:block;margin-bottom:6px">` : ''}<b>${esc(S.boot.settings.restaurant_name || 'Smart ResCafe')}</b><span class="ltr">${esc(S.boot.settings.restaurant_phone || '')}</span>
        ${(S.boot.branches || []).length > 1 ? `<select class="branch-pick" title="الفرع الحالي">${S.boot.branches.filter((b) => b.active).map((b) => `<option value="${b.id}" ${S.boot.branch && S.boot.branch.id === b.id ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}</select>` : `<span class="branch-name">${esc((S.boot.branch || {}).name || '')}</span>`}
      </div>
      <nav>${sidebarItems().map((i) => `<a href="${i.href}" class="${i.href === activeHref ? 'active' : ''} ${i.soon ? 'locked' : ''}">${i.icon}<span>${i.label}</span>${i.soon ? `<span class="badge">${i.soon}</span>` : ''}</a>`).join('')}</nav>
    </aside>
    <div class="rail">
      <button class="b-blue" data-go="#/tables" title="الطاولات">${ICON.tables}</button>
      <button class="b-blue" data-go="#/pos" title="كاشير سريع">${ICON.cashier}</button>
      <button class="b-pink" data-go="#/orders" title="الطلبات">${ICON.orders}</button>
      <div class="sep"></div>
      <button class="b-gold" data-act="search" title="بحث صنف">${ICON.search}</button>
      <button class="b-gold" data-act="print-test" title="طباعة تجربة">${ICON.printer}</button>
      <div class="sep"></div>
      <button class="b-blue" data-act="logout" title="خروج">${ICON.lock}</button>
    </div>
    <main class="main" id="main">${contentHtml}</main>
    <button class="assist-fab" id="assist-fab" title="المساعد (F9)" aria-label="المساعد">${ICON.spark}</button>
    <div id="assist-root"></div>
    <div class="statusbar">
      <span id="clock" class="clock">--:--:--</span>
      <span class="sep">|</span>
      <span id="date">—</span>
      <span class="sep">|</span>
      <span>${esc(S.user ? S.user.name : '')}</span>
      <span class="sep">|</span>
      <span>${esc(S.boot.branch ? S.boot.branch.name : '')}</span>
      <div class="right">
        <span>F1 طاولات · F2 كاشير · F3 دفع · F4 طباعة</span>
        <span class="sep">|</span>
        <span>Smart ResCafe ${esc(S.boot.version || '')}</span>
      </div>
    </div>
  </div>`;
}

function mountShell(html, active) {
  // The shell belongs to a signed-in session: before boot there is no user, no branch and no
  // licence to draw. Anything that tries to draw a screen early (a shortcut pressed on the
  // login card, a stale hash) lands back on the login card instead of crashing.
  if (!S.boot) { if (S.token) S.token = null; screenLogin(); return; }
  if (S.timer) { clearInterval(S.timer); S.timer = null; }
  $('#app').innerHTML = shell(html, active);
  startClock();
  startNotifier();
  document.querySelectorAll('[data-go]').forEach((b) => b.onclick = () => go(b.dataset.go));
  const af = $('#assist-fab');
  if (af) af.onclick = () => assistToggle();
  renderAssist();
  const lo = document.querySelector('[data-act="logout"]');
  if (lo) lo.onclick = async () => { try { await api('/logout', { method: 'POST' }); } catch {} S.token = null; sessionStorage.removeItem('srcf_token'); screenLogin(); };
}

// ------------------------------------------------------------------ tables
async function screenTables() {
  const data = await api('/tables');
  const area = S.area || (data.areas[0] && data.areas[0].name);
  const list = data.tables.filter((t) => { const a = data.areas.find((x) => x.id === t.area_id); return !a || a.name === area; });
  const html = `
  <div class="strip">
    <span class="stat">فاضي <b>${data.free}</b></span>
    <span class="stat">مشغول <b>${data.busy}</b></span>
    <span class="stat">إجمالي الطاولات <b>${data.tables.length}</b></span>
    <div class="spacer"></div>
    <button class="btn lime" data-act="new-takeaway">طلب تيك أواي</button>
    <button class="btn ghost" data-act="new-delivery">طلب دليفري</button>
    <button class="btn ghost" data-act="new-table">إضافة طاولة</button>
    <button class="btn amber" data-act="refresh">تحديث</button>
  </div>
  <div class="tables-wrap">
    <div class="area-tabs">${data.areas.map((a) => `<button data-area="${esc(a.name)}" data-entity="area:${a.id}" class="${a.name === area ? 'active' : ''}">${esc(a.name)}</button>`).join('')}
      <button data-act="new-area" title="منطقة جديدة" style="font-weight:800">+</button></div>
    <div class="table-grid" id="tgrid">
      ${!data.tables.length ? `<div class="panel" style="grid-column:1/-1;margin:0"><h3>مفيش طاولات لسه</h3><div style="padding:14px">
        <p class="note" style="margin:0 0 10px">ضيف طاولاتك الأول: اسمها وعدد الكراسي، وتقدر تجمّعها في مناطق زي الصالة والتراس.</p>
        <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn lime" data-act="new-table">إضافة طاولة</button>
          <button class="btn ghost" data-act="new-area">إضافة منطقة</button>
          <button class="btn ghost" data-act="new-takeaway">أو ابدأ طلب تيك أواي من غير طاولة</button></div></div></div>` : ''}
      ${list.map((t) => `<div class="ttile ${t.status} ${t.shape}" data-id="${t.id}" data-entity="table:${t.id}">
        <span class="tag">${t.status === 'occupied' ? 'مشغول' : t.status === 'reserved' ? 'محجوز' : t.status === 'cleaning' ? 'تنظيف' : 'فاضي'}</span>
        <div class="nm"><span class="shape"></span>${esc(t.name)}</div>
        <div class="seats">${t.seats} أفراد</div>
        ${t.order ? `<div class="amt">${money(t.order.total)}</div><div class="tm">${esc(t.order.created_at.slice(11, 16))} · #${esc(t.order.number)}</div>` : '<div class="tm">اضغط لفتح طلب</div>'}
      </div>`).join('')}
    </div>
  </div>`;
  mountShell(html, '#/tables');
  document.querySelectorAll('[data-area]').forEach((b) => b.onclick = () => { S.area = b.dataset.area; screenTables(); });
  document.querySelector('[data-act="refresh"]').onclick = () => screenTables();
  document.querySelector('[data-act="new-takeaway"]').onclick = async () => {
    const r = await api('/orders', { method: 'POST', body: { type: 'takeaway' } });
    S.order = r.order; go('#/pos');
  };
  const grid = $('#tgrid');
  grid.addEventListener('click', async (e) => {
    const tile = e.target.closest('.ttile'); if (!tile) return;
    const t = list.find((x) => x.id === Number(tile.dataset.id));
    if (t.order) { S.order = (await api('/orders/' + t.order.id)).order; go('#/pos'); return; }
    const r = await api('/orders', { method: 'POST', body: { tableId: t.id, type: 'dine_in', guests: t.seats } });
    S.order = r.order; go('#/pos');
  });
  document.querySelector('[data-act="new-table"]').onclick = () => editTable(null, data.areas);
  document.querySelector('[data-act="new-area"]').onclick = () => entityEdit('area');
  document.querySelector('[data-act="new-delivery"]').onclick = () => formModal({
    title: 'طلب دليفري',
    fields: [
      { key: 'name', label: 'اسم العميل' },
      { key: 'phone', label: 'التليفون' },
      { key: 'address', label: 'العنوان', type: 'textarea' },
    ],
    submitLabel: 'فتح الطلب',
    onSubmit: async (v) => {
      let customerId = null;
      if (v.phone) {
        const existing = (await api('/customers')).customers.find((c) => c.phone === v.phone);
        const c = existing || (await api('/customers', { method: 'POST', body: v })).customer;
        customerId = c.id;
      }
      const r = await api('/orders', { method: 'POST', body: { type: 'delivery', customerId, deliveryAddress: v.address, guests: 1 } });
      S.order = r.order; S.sel = new Set(); go('#/pos');
    },
  });
}

function tableMenu(t) {
  const busy = !!t.order;
  return [
    { id: 'open', icon: ICON.orders, label: busy ? 'فتح الطلب' : 'فتح طلب جديد', action: async () => {
        if (t.order) S.order = (await api('/orders/' + t.order.id)).order;
        else { const r = await api('/orders', { method: 'POST', body: { tableId: t.id, type: 'dine_in', guests: t.seats } }); S.order = r.order; }
        go('#/pos');
      } },
    { id: 'pay', icon: ICON.pay, label: 'الدفع', disabled: !busy, action: async () => {
        S.order = (await api('/orders/' + t.order.id)).order; go('#/pos'); setTimeout(() => payModal(), 150);
      } },
    { id: 'print', icon: ICON.printer, label: 'طباعة الحساب', disabled: !busy, action: async () => {
        const r = await api('/orders/' + t.order.id + '/print', { method: 'POST' }); toastPrint(r);
      } },
    { sep: true },
    { id: 'move', icon: ICON.orders, label: 'نقل لطاولة تانية', disabled: !busy, action: () => moveOrderTo(t.order.id) },
    { id: 'merge', icon: ICON.orders, label: 'دمج مع طاولة تانية', disabled: !busy, action: () => mergeOrder(t.order.id) },
    { id: 'split', icon: ICON.orders, label: 'تقسيم الفاتورة', disabled: !busy, action: async () => {
        S.order = (await api('/orders/' + t.order.id)).order; S.sel = new Set(); go('#/pos'); toast('اختار الأسطر اللي هتتقسم (كليك مع Ctrl) وبعدين «تقسيم»');
      } },
    { sep: true },
    { id: 'edit', icon: ICON.settings, label: 'تعديل الطاولة', action: () => editTable(t) },
    { id: 'reserve', icon: ICON.clock, label: t.status === 'reserved' ? 'إلغاء الحجز' : 'حجز الطاولة', disabled: busy,
      action: async () => { await api('/tables/' + t.id, { method: 'PATCH', body: { status: t.status === 'reserved' ? 'free' : 'reserved' } }); screenTables(); } },
    { id: 'clean', icon: ICON.settings, label: 'تحديد كتنظيف', disabled: busy,
      action: async () => { await api('/tables/' + t.id, { method: 'PATCH', body: { status: 'cleaning' } }); screenTables(); } },
    { id: 'del', icon: ICON.lock, label: 'حذف الطاولة', disabled: busy, action: async () => {
        if (!confirm('حذف ' + t.name + '؟')) return;
        try { await api('/tables/' + t.id, { method: 'DELETE' }); screenTables(); } catch (e) { toast(e.message, true); }
      } },
    { id: 'void', icon: ICON.lock, label: 'إلغاء الطلب', disabled: !busy, action: async () => {
        if (!confirm('إلغاء الطلب بالكامل؟')) return;
        await api('/orders/' + t.order.id + '/void', { method: 'POST' }); screenTables();
      } },
  ];
}

function itemMenu(item) {
  return [
    { id: 'add', icon: ICON.plus, label: 'إضافة للطلب الحالي', disabled: !S.order, action: async () => {
        const r = await api('/orders/' + S.order.id + '/items', { method: 'POST', body: { itemId: item.id, qty: 1 } });
        S.order = r.order; screenPos();
      } },
    { id: 'recipe', icon: ICON.menu, label: 'الوصفة والتكلفة', action: () => recipeModal(item.id) },
    { id: 'mods', icon: ICON.plus, label: 'الإضافات (جبنة، حار…)', action: () => modifiersModal(item.id, item.name) },
    { id: 'edit', icon: ICON.settings, label: 'تعديل الصنف', action: () => editItem(item) },
    { id: 'price', icon: ICON.settings, label: 'تغيير السعر', action: () => editItem(item, ['price']) },
    { sep: true },
    { id: 'hide', icon: ICON.lock, label: item.active ? 'إخفاء من المنيو' : 'إرجاع للمنيو', action: async () => {
        await api('/items/' + item.id, { method: 'PATCH', body: { active: item.active ? 0 : 1 } });
        toast(item.active ? 'اتخفي من المنيو' : 'رجع للمنيو'); go(location.hash);
      } },
    { id: 'del', icon: ICON.lock, label: 'حذف الصنف', action: async () => {
        if (!confirm('حذف ' + item.name + '؟ لو اتباع قبل كده هيختفي بس.')) return;
        const r = await api('/items/' + item.id, { method: 'DELETE' });
        toast(r.hidden ? 'الصنف اتباع قبل كده، فاتخفي مش اتمسح' : 'اتمسح'); go(location.hash);
      } },
  ];
}

function lineMenu(line) {
  return [
    { id: 'qty', icon: ICON.plus, label: 'تعديل الكمية', action: async () => {
        const v = prompt('الكمية', line.qty); if (v == null) return;
        const r = await api('/order-items/' + line.id, { method: 'PATCH', body: { qty: Number(v) } }); S.order = r.order; screenPos();
      } },
    { id: 'note', icon: ICON.settings, label: 'ملاحظة على الصنف', action: async () => {
        const v = prompt('ملاحظة', line.notes || ''); if (v == null) return;
        const r = await api('/order-items/' + line.id, { method: 'PATCH', body: { notes: v } }); S.order = r.order; screenPos();
      } },
    { id: 'send', icon: ICON.send, label: 'إرسال للمطبخ', action: async () => {
        await api('/order-items/' + line.id + '/send', { method: 'POST' });
        S.order = (await api('/orders/' + line.order_id)).order; screenPos(); toast('اتبعت للمطبخ');
      } },
    { sep: true },
    { id: 'split', icon: ICON.orders, label: 'تقسيم السطر لفاتورة لوحده', action: async () => {
        const r = await api('/orders/' + line.order_id + '/split', { method: 'POST', body: { lineIds: [line.id] } });
        S.order = r.order; screenPos(); toast('اتقسم — فاتورة #' + r.split.number);
      } },
    { id: 'del', icon: ICON.lock, label: 'إلغاء السطر', action: async () => {
        const r = await api('/order-items/' + line.id, { method: 'DELETE' }); S.order = r.order; screenPos();
      } },
  ];
}

function orderMenu(o) {
  return [
    { id: 'open', icon: ICON.orders, label: 'فتح الطلب', action: async () => { S.order = (await api('/orders/' + o.id)).order; go('#/pos'); } },
    { id: 'pay', icon: ICON.pay, label: 'الدفع', action: async () => { S.order = (await api('/orders/' + o.id)).order; go('#/pos'); setTimeout(() => payModal(), 150); } },
    { id: 'print', icon: ICON.printer, label: 'طباعة', action: async () => toastPrint(await api('/orders/' + o.id + '/print', { method: 'POST' })) },
    { sep: true },
    { id: 'move', icon: ICON.orders, label: 'نقل لطاولة', action: () => moveOrderTo(o.id) },
    { id: 'merge', icon: ICON.orders, label: 'دمج في طلب تاني', action: () => mergeOrder(o.id) },
    { id: 'disc', icon: ICON.settings, label: 'خصم', action: () => discountModal(o.id) },
    { id: 'hold', icon: ICON.clock, label: o.status === 'held' ? 'استرجاع الطلب' : 'تعليق الطلب', action: async () => {
        await api('/orders/' + o.id + '/' + (o.status === 'held' ? 'recall' : 'hold'), { method: 'POST' }); go(location.hash);
      } },
    { sep: true },
    { id: 'void', icon: ICON.lock, label: 'إلغاء الطلب', action: async () => {
        if (!confirm('إلغاء الطلب #' + o.number + '؟')) return;
        await api('/orders/' + o.id + '/void', { method: 'POST' }); go(location.hash);
      } },
  ];
}

function printerMenu(p) {
  return [
    { id: 'test', icon: ICON.printer, label: 'طباعة تجربة', action: async () => {
        const r = await fetch('/api/printers/' + p.id + '/test', { method: 'POST', headers: { 'x-token': S.token } }).then((x) => x.json());
        toastPrint(r); go('#/printers');
      } },
    { id: 'default', icon: ICON.settings, label: 'خليها الافتراضية', disabled: !!p.is_default, action: async () => {
        await api('/printers/' + p.id, { method: 'PATCH', body: { is_default: 1 } }); go('#/printers');
      } },
    { id: 'edit', icon: ICON.settings, label: 'تعديل الإعدادات', action: () => editPrinter(p) },
    { id: 'del', icon: ICON.lock, label: 'حذف الطابعة', action: async () => {
        if (!confirm('حذف ' + p.name + '؟')) return;
        await api('/printers/' + p.id, { method: 'DELETE' }); go('#/printers');
      } },
  ];
}

function categoryMenu(c) {
  return [
    { id: 'edit', icon: ICON.settings, label: 'تعديل التصنيف', action: () => editCategory(c) },
    { id: 'add', icon: ICON.plus, label: 'إضافة صنف في التصنيف', action: () => editItem(null, null, c.id) },
    { id: 'del', icon: ICON.lock, label: 'حذف التصنيف', action: async () => {
        if (!confirm('حذف التصنيف ' + c.name + '؟')) return;
        await api('/categories/' + c.id, { method: 'PATCH', body: { active: 0 } }); toast('التصنيف اتخفي'); go(location.hash);
      } },
  ];
}

const ENTITY = {
  ticket: { menu: (t) => [
      { id: 'prep', icon: ICON.kitchen, label: 'بيتجهز', disabled: t.status === 'preparing', action: async () => { await api('/kitchen/' + t.id, { method: 'POST', body: { status: 'preparing' } }); go('#/kitchen'); } },
      { id: 'ready', icon: ICON.kitchen, label: 'جاهز', disabled: t.status === 'ready', action: async () => { await api('/kitchen/' + t.id, { method: 'POST', body: { status: 'ready' } }); go('#/kitchen'); } },
      { id: 'served', icon: ICON.kitchen, label: 'اتقدم', action: async () => { await api('/kitchen/' + t.id, { method: 'POST', body: { status: 'served' } }); go('#/kitchen'); } },
    ], load: async (id) => (await api('/kitchen')).tickets.find((x) => x.id === id) },
  stock: { menu: (x) => [
      { id: 'edit', icon: ICON.settings, label: 'تعديل المادة', action: () => stockModal(x) },
      { id: 'in', icon: ICON.plus, label: 'إضافة كمية (شراء)', action: () => stockMove(x, 1) },
      { id: 'out', icon: ICON.lock, label: 'خصم كمية (تالف)', action: () => stockMove(x, -1) },
    ], load: async (id) => (await api('/stock')).stock.find((x) => x.id === id) },
  table: { menu: (row) => tableMenu(row), load: async (id) => {
      const d = await api('/tables'); const t = d.tables.find((x) => x.id === id); return t; } },
  item: { menu: itemMenu, load: async (id) => dbItem(id) },
  line: { menu: lineMenu, load: async (id) => (S.order ? S.order.items.find((x) => x.id === id) : null) },
  order: { menu: orderMenu, load: async (id) => (await api('/orders/' + id)).order },
  device: { menu: (d) => [
      { id: 'rename', icon: ICON.settings, label: 'تغيير الاسم', action: () => formModal({
          title: 'اسم الجهاز', fields: [{ key: 'name', label: 'الاسم' }], values: { name: d.name },
          onSubmit: async (v) => { await api('/devices/' + d.id, { method: 'PATCH', body: { name: v.name } }); toast('الاسم اتغير'); screenDevices(); } }) },
      { id: 'main', icon: ICON.lock, label: 'خليه الجهاز الرئيسي', disabled: d.kind === 'main', action: async () => {
          await api('/devices/' + d.id, { method: 'PATCH', body: { kind: 'main' } }); toast('بقى الرئيسي'); screenDevices(); } },
      { id: 'revoke', icon: ICON.lock, label: 'خروج الجهاز من الحساب', disabled: d.current, action: async () => {
          await api('/devices/' + d.id + '/revoke', { method: 'POST' }); toast('الجهاز خرج'); screenDevices(); } },
    ], load: async (id) => (await api('/devices')).devices.find((x) => x.id === id) },
  call: { menu: (x) => [
      { id: 'ordered', icon: ICON.orders, label: 'سجّلها كطلب', action: async () => { await api('/calls/' + x.id, { method: 'PATCH', body: { outcome: 'ordered' } }); toast('اتحدثت'); screenCallCentre(x.phone); } },
      { id: 'noanswer', icon: ICON.clock, label: 'مردش', action: async () => { await api('/calls/' + x.id, { method: 'PATCH', body: { outcome: 'no_answer' } }); toast('اتحدثت'); screenCallCentre(x.phone); } },
      { id: 'note', icon: ICON.settings, label: 'إضافة ملاحظة', action: () => formModal({
          title: 'ملاحظة على المكالمة', fields: [{ key: 'notes', label: 'الملاحظة', type: 'textarea' }], values: { notes: x.notes || '' },
          onSubmit: async (v) => { await api('/calls/' + x.id, { method: 'PATCH', body: { notes: v.notes } }); toast('اتحفظت'); screenCallCentre(x.phone); } }) },
      { id: 'open', icon: ICON.cashier, label: 'افتح الطلب', disabled: !x.order_id, action: () => go('#/order/' + x.order_id) },
    ], load: async (id) => (await api('/calls')).calls.find((y) => y.id === id) },
  invoice: { menu: (inv) => [
      { id: 'view', icon: ICON.reports, label: 'عرض الفاتورة', action: () => openInvoice(inv.id) },
      { id: 'pays', icon: ICON.pay, label: 'الدفعات على الفاتورة', action: () => paymentsModal(inv.id) },
      { id: 'print', icon: ICON.printer, label: 'طباعة', action: () => api('/orders/' + inv.id + '/print', { method: 'POST' }).then((r) => toastPrint(r)) },
      { id: 'copy', icon: ICON.orders, label: 'انسخ رقم الفاتورة', action: () => { navigator.clipboard && navigator.clipboard.writeText(String(inv.number || inv.id)); toast('اتنسخ: ' + (inv.number || inv.id)); } },
    ], load: async (id) => (await api('/orders/' + id)).order },
  printer: { menu: printerMenu, load: async (id) => (await api('/printers')).printers.find((x) => x.id === id) },
  category: { menu: categoryMenu, load: async (id) => (await api('/menu')).categories.find((x) => x.id === id) },
  customer: { menu: (c) => [
      { id: 'edit', icon: ICON.staff, label: 'تعديل العميل', action: () => customerForm(c) },
      { id: 'stmt', icon: ICON.reports, label: 'كشف الحساب', action: () => customerStatement(c) },
      { id: 'points', icon: ICON.plus, label: 'تعديل النقاط', action: () => customerMoveForm(c, 'points') },
      { id: 'credit', icon: ICON.pay, label: 'تسديد رصيد', action: () => customerMoveForm(c, 'credit') },
      { sep: true },
      { id: 'del', icon: ICON.lock, label: 'حذف العميل', action: async () => {
          try { await api('/customers/' + c.id, { method: 'DELETE' }); toast('العميل اتمسح'); screenCustomers(); }
          catch (e) { toast(e.message, true); } } },
    ], load: async (id) => (await api('/customers/' + id)).customer },
  reservation: { menu: (r) => [
      { id: 'edit', icon: ICON.settings, label: 'تعديل الحجز', action: () => reservationForm(r, (r.at || '').slice(0, 10), []) },
      { id: 'seat', icon: ICON.tables, label: 'جلوس', disabled: r.status === 'seated', action: () => reservationStatus(r, 'seated') },
      { id: 'done', icon: ICON.orders, label: 'خلص', disabled: r.status === 'done', action: () => reservationStatus(r, 'done') },
      { id: 'cancel', icon: ICON.lock, label: 'إلغاء الحجز', action: () => reservationStatus(r, 'cancelled') },
      { id: 'noshow', icon: ICON.clock, label: 'مجاش', action: () => reservationStatus(r, 'no_show') },
      { sep: true },
      { id: 'del', icon: ICON.lock, label: 'حذف الحجز', action: async () => { await api('/reservations/' + r.id, { method: 'DELETE' }); toast('اتمسح'); screenReservations(); } },
    ], load: async (id) => (await api('/reservations/' + id)).reservation },
  zone: { menu: (z) => [
      { id: 'edit', icon: ICON.settings, label: 'تعديل المنطقة', action: () => zoneForm(z) },
      { id: 'del', icon: ICON.lock, label: 'إيقاف المنطقة', action: async () => { await api('/zones/' + z.id, { method: 'DELETE' }); toast('اتوقفت'); screenDelivery(); } },
    ], load: async (id) => (await api('/zones')).zones.find((x) => x.id === id) },
  driver: { menu: (d) => [
      { id: 'edit', icon: ICON.settings, label: 'تعديل الدرايفر', action: async () => driverForm(d, (await api('/zones')).zones) },
      { id: 'del', icon: ICON.lock, label: 'إيقاف الدرايفر', action: async () => { await api('/drivers/' + d.id, { method: 'DELETE' }); toast('اتوقف'); screenDelivery(); } },
    ], load: async (id) => (await api('/drivers')).drivers.find((x) => x.id === id) },
};
let itemCache = {};
async function dbItem(id) {
  if (itemCache[id]) return itemCache[id];
  const menu = await api('/menu');
  menu.items.forEach((i) => { itemCache[i.id] = i; });
  return itemCache[id];
}


// ------------------------------------------------------------------ full edit layer
// The server owns the list of fields every record has and what deleting it means (erased
// or archived, and why). This layer turns that list into one dialog the whole app shares,
// so every record on every screen can be edited field by field, deleted or archived, and
// every one of those changes is written to the audit log with the old value next to the new.
let ENT_SPECS = null;
async function entitySpecs(refresh) {
  if (!ENT_SPECS || refresh) ENT_SPECS = (await api('/entities')).entities;
  return ENT_SPECS;
}
// a few screens call the same record something else
const KIND_ENTITY = { staff: 'user', stock: 'stock_item', line: 'order_item', ticket: 'order_item', invoice: 'order' };

async function entitySpecOf(kind) {
  const name = KIND_ENTITY[kind] || kind;
  const list = await entitySpecs().catch(() => []);
  return list.find((s) => s.key === name) || null;
}

function fieldToForm(f) {
  if (f.type === 'select') return { key: f.col, label: f.label, type: 'select', options: (f.options || []).map(([value, label]) => ({ value, label })) };
  if (f.type === 'bool') return { key: f.col, label: f.label, type: 'check', hint: 'مفعّل' };
  if (f.type === 'textarea') return { key: f.col, label: f.label, type: 'textarea' };
  if (f.type === 'number') return { key: f.col, label: f.label, type: 'number' };
  if (f.type === 'ref') return { key: f.col, label: f.label, type: 'select',
    options: [{ value: '', label: '— بدون —' }, ...(f.refOptions || []).map((o) => ({ value: o.id, label: o.label }))] };
  if (f.type === 'photo') return { key: f.col, label: f.label, type: 'photo' };
  return { key: f.col, label: f.label };
}

// One dialog for every record: every field the registry lists, saved through the audit-
// writing route, then the screen behind it redrawn so the change shows immediately.
async function entityEdit(kind, id) {
  const name = KIND_ENTITY[kind] || kind;
  const spec = await entitySpecOf(kind);
  if (!spec) return toast('النوع ده مفيش ليه شاشة تعديل', true);
  let row = {};
  let history = [];
  try {
    const r = await api('/entities/' + name + (id ? '/' + id : ''));
    row = r.row || {}; history = r.history || [];
  } catch (e) { return toast(e.message, true); }
  const fields = spec.fields.filter((f) => f.type !== 'perms').map(fieldToForm);
  if (spec.fields.some((f) => f.type === 'perms')) toast('الصلاحيات بتتعدل من شاشة الصلاحيات');
  const values = {};
  for (const f of fields) values[f.key] = row[f.key] == null ? '' : row[f.key];
  const root = $('#modal-root');
  formModal({
    title: (id ? 'تعديل ' : '') + spec.label + (id ? ' #' + id : ''),
    fields, values, submitLabel: 'حفظ التعديل',
    onSubmit: async (v, photos) => {
      const body = { ...v, ...(photos || {}) };
      for (const f of fields) {
        if (f.type === 'number' && body[f.key] === '') body[f.key] = null;
      }
      try {
        const r = await api('/entities/' + name + (id ? '/' + id : ''), { method: (id || !spec.create) ? 'PATCH' : 'POST', body });
        itemCache = {};
        toast('اتحفظ — ' + (r.changed ? r.changed.length + ' حقل اتغير' : 'سجل جديد'));
        if (name === 'settings') await boot();
        go(location.hash || '#/home');
      } catch (e) { toast(e.message, true); throw e; }
    },
  });
  if (id && history.length) {
    const foot = root.querySelector('.modal .foot');
    if (foot) {
      const b = el(`<button class="btn ghost" style="margin-inline-start:auto">سجل التعديلات (${history.length})</button>`);
      b.onclick = () => entityHistory(kind, id);
      foot.insertBefore(b, foot.firstChild);
    }
  }
}

async function entityHistory(kind, id) {
  const name = KIND_ENTITY[kind] || kind;
  const spec = await entitySpecOf(kind);
  let r;
  try { r = await api('/entities/' + name + '/' + id); } catch (e) { return toast(e.message, true); }
  const rows = (r.history || []).map((h) => `<div style="border-bottom:1px solid #EDEFF4;padding:8px 0">
      <div style="display:flex;gap:8px;align-items:baseline"><b style="font-size:12px">${esc(h.action_ar)}</b>
        <span style="color:#6B7280;font-size:11px">${esc(String(h.at).replace('T', ' ').slice(0, 16))} · ${esc(h.user_name)}</span></div>
      ${h.changes && h.changes.length ? `<div style="margin-top:4px;font-size:11.5px;color:#3A4051">${h.changes.map((c) =>
        `<div>${esc(c.label || c.col)}: <span style="color:#B4242B;text-decoration:line-through">${bidi(c.from == null ? '—' : c.from)}</span> ← <span style="color:#2E7D46;font-weight:700">${bidi(c.to == null ? '—' : c.to)}</span></div>`).join('')}</div>` : ''}
    </div>`).join('');
  openModal('سجل تعديلات ' + (spec ? spec.label : name) + ' #' + id,
    `<div class="note">السجل ده بيتكتب لوحده ومحدش يقدر يعدل فيه.</div>
     ${rows || '<div class="empty">مفيش تعديلات مسجلة على السجل ده</div>'}`, 620);
}

async function entityDelete(kind, id) {
  const name = KIND_ENTITY[kind] || kind;
  const spec = await entitySpecOf(kind);
  if (!spec) return toast('النوع ده مفيش ليه شاشة حذف', true);
  if (!spec.deletable) return toast(spec.deleteNote || 'السجل ده مش بيتمسح', true);
  if (!confirm(`${spec.deleteNote ? spec.deleteNote + '\n\n' : ''}تحذف ${spec.label} #${id}؟`)) return;
  try {
    const r = await api('/entities/' + name + '/' + id, { method: 'DELETE' });
    itemCache = {};
    toast(r.deleted ? 'اتمسح — والسجل محفوظ في سجل التعديلات' : (r.reversed ? 'اتعكست واتأرشفت' : (r.voided ? 'اتلغى ومش اتمسح' : 'اتأرشف — مش اتمسح')));
    go(location.hash || '#/home');
  } catch (e) { toast(e.message, true); }
}

// the two entries every record answers to, wherever it appears
async function genericMenuItems(kind, id) {
  const spec = await entitySpecOf(kind).catch(() => null);
  if (!spec) return [];
  const items = [
    { id: 'edit-all', icon: ICON.settings, label: 'تعديل كل الحقول', action: () => entityEdit(kind, id) },
    { id: 'history', icon: ICON.reports, label: 'سجل التعديلات', action: () => entityHistory(kind, id) },
  ];
  if (spec.deletable) items.push({ id: 'del-any', icon: ICON.lock, label: 'حذف / أرشفة', action: () => entityDelete(kind, id) });
  return items;
}

document.addEventListener('contextmenu', async (e) => {
  const host = e.target.closest('[data-entity]');
  if (!host) return;
  const [kind, id] = host.dataset.entity.split(':');
  const spec = ENTITY[kind];
  e.preventDefault();
  let row = null;
  try {
    row = spec ? await spec.load(Number(id))
      : (await api('/entities/' + (KIND_ENTITY[kind] || kind) + '/' + Number(id))).row;
  } catch { row = null; }
  if (!row) return;
  const items = spec ? spec.menu(row) : [];
  const extra = await genericMenuItems(kind, Number(id));
  if (extra.length) items.push({ sep: true }, ...extra);
  if (!items.length) return;
  ctxMenu(e.clientX, e.clientY, items);
});

// ------------------------------------------------------------------ POS
async function screenPos() {
  if (!S.order) {
    mountShell(`<div class="page"><div class="panel"><h3>مفيش طلب مفتوح</h3><div style="padding:20px">
      افتح طلب من الطاولات أو ابدأ طلب تيك أواي.</div></div></div>`, '#/pos');
    return;
  }
  const [menu, orderData, openList] = await Promise.all([api('/menu'), api('/orders/' + S.order.id), api('/orders-list')]);
  const order = orderData.order;
  S.order = order;
  if (!S.sel) S.sel = new Set();
  const cats = menu.categories;
  const cat = S.cat || (cats[0] && cats[0].id);
  const items = (cats.find((c) => c.id === cat) || { items: [] }).items;
  const typeAr = { dine_in: 'صالة', takeaway: 'تيك اواي', delivery: 'دليفري', pickup: 'استلام' };
  const minutesSince = (ts) => {
    const t = Date.parse(String(ts || '').replace(' ', 'T'));
    return Number.isFinite(t) ? Math.max(0, Math.round((Date.now() - t) / 60000)) : 0;
  };
  const html = `
  <div class="strip">
    <span class="stat">${order.table_name ? esc(order.table_name) : order.type === 'takeaway' ? 'تيك أواي' : 'طلب'}</span>
    <span class="stat">فاتورة <b>#${esc(order.number)}</b></span>
    <span class="stat">أصناف <b>${order.items.filter((i) => i.status !== 'void').length}</b></span>
    <div class="spacer"></div>
    ${order.type === 'delivery' ? `<button class="btn ghost" data-act="delivery">${ICON.cart} ${order.zone_name ? esc(order.zone_name) + ' · ' + money(order.delivery_fee) : 'توصيل'}</button>` : ''}
    <button class="btn ghost" data-act="back">${ICON.back} رجوع للطاولات</button>
  </div>
  <div class="typebar">
    ${[['dine_in', 'صالة'], ['takeaway', 'تيك اواي'], ['delivery', 'دليفري']].map(([k, l]) => `<button class="ttab ${order.type === k ? 'active' : ''}" data-type="${k}">${l}</button>`).join('')}
    <span class="tinfo">${order.type === 'dine_in'
    ? (order.table_name ? `طاولة ${esc(order.table_name)} · ${order.guests} أفراد` : 'من غير طاولة')
    : order.type === 'delivery'
      ? `${esc(order.zone_name || 'بدون منطقة')} · توصيل ${money(order.delivery_fee)}${order.driver_name ? ' · ' + esc(order.driver_name) : ''}`
      : 'خدمة الصالة مش بتتحسب على النوع ده'}</span>
    <div class="spacer"></div>
    <span class="tinfo">خدمة ${order.type === 'dine_in' ? order.service_rate + '%' : '0%'} · ضريبة ${order.tax_rate}%</span>
  </div>
  <div class="pos">
    <div class="center">
      <div class="cats">${cats.map((c) => `<button data-cat="${c.id}" class="${c.id === cat ? 'active' : ''}">${esc(c.name)}</button>`).join('')}</div>
      <div class="items" id="items">${items.map((i) => `<button class="item" data-item="${i.id}" data-entity="item:${i.id}">
        ${i.image ? `<span class="thumb" style="background-image:url('${esc(i.image)}')"></span>` : ''}
        <span class="nm">${esc(i.name)}</span><span class="code">${esc(i.barcode || '')}</span><span class="pr">${money(i.price)}${i.weighed ? ' / ' + esc(i.unit || 'كجم') : ''}</span></button>`).join('')}</div>
    </div>
    <div class="ord">
      <div class="grid-hd"><span>كمية</span><span>الصنف</span><span>سعر</span><span>إجمالي</span><span></span></div>
      <div class="rows" id="rows">${order.items.length ? order.items.map((i) => `
        <div class="row ${i.status === 'void' ? 'void' : ''} ${S.sel && S.sel.has(i.id) ? 'sel' : ''}" data-line="${i.id}" data-entity="line:${i.id}">
          <span class="q"><button class="stp" data-step="${i.id}" data-dir="-1">−</button><b data-qty="${i.id}">${qtyShow(i)}</b><button class="stp" data-step="${i.id}" data-dir="1">+</button></span>
          <span><span>${esc(i.name)}</span>${i.modifiers.length ? `<span class="mods">${i.modifiers.map((m) => esc(m.name)).join(' + ')}</span>` : ''}${i.notes ? `<span class="mods">${esc(i.notes)}</span>` : ''}
            <span class="kstat" data-kstat="${i.id}">${KITCHEN_AR[i.status] || ''}</span></span>
          <span>${money(i.unit_price)}</span>
          <span class="t">${money(i.line_total)}</span>
          <span class="x" data-del="${i.id}">×</span>
        </div>`).join('') : '<div class="empty">اختار أصناف من النص</div>'}</div>
    </div>
    <div class="summary">
      <div class="box">
        <div class="line"><span>إجمالي الأصناف</span><b>${money(order.subtotal)}</b></div>
        <div class="line"><span>خدمة ${order.service_rate}%</span><b>${money(order.service_total)}</b></div>
        <div class="line"><span>ضريبة ${order.tax_rate}%</span><b>${money(order.tax_total)}</b></div>
      </div>
      <div class="grand"><span>الإجمالي</span><b>${money(order.total)}</b></div>
      <div class="actions">
        <button class="btn green wide" data-act="pay">${ICON.pay} دفع</button>
        <button class="btn lime" data-act="send">${ICON.send} للمطبخ</button>
        <button class="btn ghost" data-act="print">${ICON.printer} طباعة</button>
        <button class="btn ghost" data-act="split">${ICON.orders} تقسيم</button>
        <button class="btn ghost" data-act="merge">${ICON.orders} دمج</button>
        <button class="btn ghost" data-act="move">${ICON.orders} نقل</button>
        <button class="btn ghost" data-act="discount">${ICON.settings} خصم</button>
        <button class="btn ghost" data-act="hold">${ICON.clock} تعليق</button>
        <button class="btn ghost wide" data-act="receipt">معاينة الفاتورة</button>
      </div>
      <div class="pad-disp" id="pad-disp">0</div>
      <div class="keypad">
        ${[1, 2, 3, 4, 5, 6, 7, 8, 9, 0, '00', '.'].map((k) => `<button data-key="${k}">${k}</button>`).join('')}
        <button data-pad="clear" style="grid-column:span 3;background:#FDE7E8;border-color:#F0B4B8">مسح</button>
      </div>
      <div class="pad-actions">
        <button class="btn ghost" data-apply="qty">كمية</button>
        <button class="btn ghost" data-apply="price">سعر</button>
        <button class="btn ghost" data-apply="disc">خصم</button>
      </div>
    </div>
    <div class="now">
      <div class="now-h">طلبات حالية <b>${openList.orders.length}</b></div>
      <div class="now-list">
        ${openList.orders.length ? openList.orders.map((o) => `<div class="now-row ${o.id === order.id ? 'active' : ''}" data-open="${o.id}">
          <div class="l1"><b>#${esc(o.number)}</b><span class="t">${typeAr[o.type] || o.type}</span></div>
          <div class="l2"><span>${money(o.total)}</span><span class="mins">${minutesSince(o.created_at)} د</span></div>
          <div class="l3">${o.status === 'held' ? 'معلّق' : 'مفتوح'}${o.table_name ? ' · ' + esc(o.table_name) : ''}</div>
        </div>`).join('') : '<div class="empty">مفيش طلبات تانية</div>'}
      </div>
    </div>
  </div>`;
  mountShell(html, '#/pos');
  document.querySelector('[data-act="back"]').onclick = () => go('#/tables');
  const delBtn = document.querySelector('[data-act="delivery"]');
  if (delBtn) delBtn.onclick = async () => {
    const [z, dr] = await Promise.all([api('/zones'), api('/drivers')]);
    formModal({
      title: 'بيانات التوصيل', submitLabel: 'حفظ',
      fields: [
        { key: 'zoneId', label: 'المنطقة', type: 'select', options: [{ value: '', label: 'بدون' }, ...z.zones.filter((x) => x.active).map((x) => ({ value: x.id, label: `${x.name} — ${money(x.fee)}` }))] },
        { key: 'driverId', label: 'الدرايفر', type: 'select', options: [{ value: '', label: 'لسه' }, ...dr.drivers.map((x) => ({ value: x.id, label: x.name }))] },
        { key: 'deliveryAddress', label: 'العنوان' },
      ],
      values: { zoneId: order.zone_id || '', driverId: order.driver_id || '', deliveryAddress: order.delivery_address || '' },
      onSubmit: async (v) => {
        S.order = (await api('/orders/' + order.id, { method: 'PATCH', body: {
          zoneId: v.zoneId ? Number(v.zoneId) : null, driverId: v.driverId ? Number(v.driverId) : null, deliveryAddress: v.deliveryAddress } })).order;
        toast('بيانات التوصيل اتحفظت');
        screenPos();
      },
    });
  };
  document.querySelectorAll('[data-type]').forEach((b) => b.onclick = async () => {
    if (b.dataset.type === order.type) return;
    S.order = (await api('/orders/' + order.id, { method: 'PATCH', body: { type: b.dataset.type } })).order;
    toast('نوع الطلب اتغير لـ ' + typeAr[b.dataset.type]);
    screenPos();
  });
  document.querySelectorAll('[data-open]').forEach((r) => r.onclick = async () => {
    S.order = (await api('/orders/' + r.dataset.open)).order;
    screenPos();
  });

  // the number pad types into a display, then one of three keys applies it to the picked lines
  const padDisp = document.querySelector('#pad-disp');
  let pad = '';
  const drawPad = () => { padDisp.textContent = pad || '0'; };
  document.querySelectorAll('[data-key]').forEach((b) => b.onclick = () => {
    if (pad.length > 9) return;
    pad += b.dataset.key;
    drawPad();
  });
  const padClear = document.querySelector('[data-pad="clear"]');
  if (padClear) padClear.onclick = () => { pad = ''; drawPad(); };
  document.querySelectorAll('[data-apply]').forEach((b) => b.onclick = async () => {
    const kind = b.dataset.apply;
    const value = Number(pad || 0);
    const ids = [...S.sel].filter((id) => order.items.some((i) => i.id === id && i.status !== 'void'));
    if (!ids.length) { toast('اختار سطر الأول', true); return; }
    if (kind !== 'disc' && !(value > 0)) { toast('اكتب رقم', true); return; }
    for (const id of ids) {
      const body = kind === 'qty' ? { qty: value } : kind === 'price' ? { unit_price: value } : { discount: value };
      const r = await api('/order-items/' + id, { method: 'PATCH', body });
      S.order = r.order;
    }
    pad = ''; drawPad();
    toast(kind === 'qty' ? 'الكمية اتظبطت' : kind === 'price' ? 'السعر اتظبط' : 'الخصم اتحط');
    screenPos();
  });

  document.querySelectorAll('[data-cat]').forEach((b) => b.onclick = () => { S.cat = Number(b.dataset.cat); screenPos(); });
  // the kitchen sets a status on another device; the counter shows it without a reload, and
  // only the chips are touched so the number pad and the selection stay where they are
  if (S.posTimer) clearInterval(S.posTimer);
  S.posTimer = setInterval(async () => {
    if (!location.hash.startsWith('#/order/') && !location.hash.startsWith('#/pos')) { clearInterval(S.posTimer); S.posTimer = null; return; }
    if (document.querySelector('.overlay')) return;
    try {
      const fresh = (await api('/orders/' + order.id)).order;
      (fresh.items || []).forEach((it) => {
        const chip = document.querySelector(`[data-kstat="${it.id}"]`);
        if (chip && chip.textContent !== (KITCHEN_AR[it.status] || '')) chip.textContent = KITCHEN_AR[it.status] || '';
      });
    } catch { /* offline: the next action will say so */ }
  }, 4000);
  const addItem = async (itemId, modifiers, note, qty) => {
    const r = await api('/orders/' + order.id + '/items', { method: 'POST', body: { itemId, qty: qty || 1, modifiers, notes: note } });
    S.order = r.order; screenPos();
  };
  // a weighed item is not «one of it»: the till asks for the weight and multiplies it by the price
  const askWeight = (it) => formModal({
    title: it.name + ' — الكمية',
    fields: [{ key: 'qty', label: 'الكمية (' + (it.unit || 'كجم') + ')', type: 'number', value: 1 }],
    values: { qty: 1 },
    submitLabel: 'ضيف',
    onSubmit: async (v) => {
      const q = Number(v.qty);
      if (!(q > 0)) throw new Error('اكتب كمية أكبر من صفر');
      await addItem(it.id, [], '', q);
    },
  });
  $('#items').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-item]'); if (!b) return;
    const it = items.find((x) => x.id === Number(b.dataset.item));
    if (it && it.modifiers && it.modifiers.length) return modifierModal(it, (mods, note) => addItem(it.id, mods, note));
    if (it && it.weighed) return askWeight(it);
    addItem(Number(b.dataset.item), [], '');
  });
  $('#rows').addEventListener('click', async (e) => {
    const d = e.target.closest('[data-del]');
    if (d) { const r = await api('/order-items/' + d.dataset.del, { method: 'DELETE' }); S.order = r.order; screenPos(); return; }
    // the same stepper the waiter has, on the cashier's row: one tap up or down, no selection and
    // no keypad, and the line's money follows through the same PATCH the keypad uses
    const st = e.target.closest('[data-step]');
    if (st) {
      e.stopPropagation();
      const line = (S.order.items || []).find((x) => x.id === Number(st.dataset.step));
      if (!line) return;
      const next = Number((Number(line.qty) + Number(st.dataset.dir) * stepOf(line)).toFixed(3));
      if (next <= 0) { toast('الكمية خلصت — استخدم × للحذف', true); return; }
      const r = await api('/order-items/' + line.id, { method: 'PATCH', body: { qty: next } });
      S.order = r.order; screenPos(); return;
    }
    // and the number itself takes a typed value: tap it, type any number, Enter
    const qb = e.target.closest('[data-qty]');
    if (qb) {
      e.stopPropagation();
      const id = Number(qb.dataset.qty);
      const cur = (S.order.items || []).find((x) => x.id === id);
      const inp = document.createElement('input');
      inp.className = 'qin';
      inp.value = cur ? String(cur.qty) : '';
      qb.replaceWith(inp);
      inp.focus(); inp.select();
      let done = false;
      const commit = async () => {
        if (done) return; done = true;
        const v = Number(inp.value);
        if (!(v > 0) || (cur && v === Number(cur.qty))) { screenPos(); return; }
        const r = await api('/order-items/' + id, { method: 'PATCH', body: { qty: v } });
        S.order = r.order; screenPos();
      };
      inp.onkeydown = (ev) => {
        if (ev.key === 'Enter') { ev.preventDefault(); commit(); }
        if (ev.key === 'Escape') { done = true; screenPos(); }
      };
      inp.onblur = () => commit();
      return;
    }
    const row = e.target.closest('.row'); if (!row) return;
    const id = Number(row.dataset.line);
    if (S.sel.has(id)) S.sel.delete(id); else S.sel.add(id);
    row.classList.toggle('sel', S.sel.has(id));
  });
  document.querySelector('[data-act="pay"]').onclick = () => payModal();
  document.querySelector('[data-act="send"]').onclick = async () => {
    try { const r = await api('/orders/' + order.id + '/send', { method: 'POST' }); S.order = r.order; toastPrint(r.print); screenPos(); }
    catch (e) { toast(e.message, true); }
  };
  document.querySelector('[data-act="print"]').onclick = async () => { const r = await api('/orders/' + order.id + '/print', { method: 'POST' }); toastPrint(r); };
  document.querySelector('[data-act="receipt"]').onclick = () => receiptModal(order.id);
  document.querySelector('[data-act="split"]').onclick = () => splitSelected();
  document.querySelector('[data-act="merge"]').onclick = () => mergeOrder(order.id);
  document.querySelector('[data-act="move"]').onclick = () => moveOrderTo(order.id);
  document.querySelector('[data-act="discount"]').onclick = () => discountModal(order.id);
  document.querySelector('[data-act="hold"]').onclick = async () => {
    await api('/orders/' + order.id + '/hold', { method: 'POST' });
    S.order = null; go('#/tables');
  };
}

function openModal(title, bodyHtml, width = 620) {
  const root = $('#modal-root');
  root.innerHTML = `<div class="overlay"><div class="modal" style="width:${width}px">
    <header><h2>${esc(title)}</h2><button class="x" data-close>×</button></header>
    <div class="body">${bodyHtml}</div></div></div>`;
  root.querySelectorAll('[data-close]').forEach((b) => b.onclick = () => { root.innerHTML = ''; });
  return root;
}

async function payModal() {
  const order = S.order;
  const data = await api('/customers');
  const cust = order.customer_id ? data.customers.find((c) => c.id === order.customer_id) : null;
  const pointValue = Number((S.boot.settings || {}).loyalty_point_value || 0.25);
  const root = $('#modal-root');
  let method = 'cash';
  const maxPoints = cust ? Math.min(Number(cust.points), Math.floor(Number(order.total) / (pointValue || 1))) : 0;
  root.innerHTML = `<div class="overlay"><div class="modal" style="width:560px">
    <header><h2>الدفع — فاتورة #${esc(order.number)}</h2><button class="x" data-close>×</button></header>
    <div class="body">
      <div class="form-row"><label>العميل</label><select id="pay-cust">
        <option value="">بدون عميل</option>
        ${data.customers.map((c) => `<option value="${c.id}" ${order.customer_id === c.id ? 'selected' : ''}>${esc(c.name || 'بدون اسم')} · ${iso(c.phone || '')} · ${c.points} نقطة</option>`).join('')}
      </select></div>
      <div class="grand" style="border-radius:8px;border:2px solid #1F2430"><span>المطلوب</span><b id="due">${money(order.total)}</b></div>
      ${maxPoints > 0 ? `<div class="form-row" style="margin-top:10px"><label>استخدام نقاط (متاح ${maxPoints})</label>
        <input id="pay-points" value="0" inputmode="numeric"></div>` : ''}
      <div style="display:flex;gap:6px;margin:12px 0">
        ${[['cash', 'كاش'], ['card', 'فيزا'], ['wallet', 'محفظة'], ['credit', 'آجل']].map(([k, l]) => `<button class="btn ${k === 'cash' ? 'amber' : 'ghost'}" data-m="${k}" style="flex:1;justify-content:center">${l}</button>`).join('')}
      </div>
      <div class="form-row"><label>المدفوع</label><input id="tendered" value="${money(order.total)}" inputmode="decimal"></div>
      <div class="form-row"><label>الباقي</label><b id="change" style="font-size:20px">0.00</b></div>
      <div style="display:flex;gap:6px;margin-top:8px">
        ${[50, 100, 200, 500].map((v) => `<button class="btn ghost" data-quick="${v}" style="flex:1;justify-content:center">${v}</button>`).join('')}
        <button class="btn ghost" data-quick="exact" style="flex:1;justify-content:center">مظبوط</button>
      </div>
      <div id="pay-msg" style="margin-top:10px"></div>
    </div>
    <div class="foot" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
      <button class="btn green" id="confirm">تأكيد الدفع وطباعة</button>
      <button class="btn ghost" id="confirm-noprint" title="Ctrl+Enter">تأكيد الدفع من غير طباعة</button>
      <button class="btn ghost" data-close>إلغاء</button>
    </div>
  </div></div>`;
  const tendered = $('#tendered');
  const pointsInput = $('#pay-points');
  const dueOf = () => {
    const pts = pointsInput ? Math.max(0, Math.min(maxPoints, Math.floor(Number(pointsInput.value || 0)))) : 0;
    return { pts, due: Math.max(0, Math.round((Number(order.total) - pts * pointValue) * 100) / 100) };
  };
  const upd = () => {
    const { due } = dueOf();
    $('#due').textContent = money(due);
    $('#change').textContent = money(Math.max(0, Number(tendered.value || 0) - due));
  };
  tendered.oninput = upd;
  if (pointsInput) pointsInput.oninput = () => { const { due } = dueOf(); tendered.value = money(due); upd(); };
  upd();
  $('#pay-cust').onchange = async (e) => {
    await api('/orders/' + order.id, { method: 'PATCH', body: { customerId: Number(e.target.value) || null } });
    S.order = (await api('/orders/' + order.id)).order;
    payModal();
  };
  root.querySelectorAll('[data-quick]').forEach((b) => b.onclick = () => {
    tendered.value = b.dataset.quick === 'exact' ? money(dueOf().due) : String(Number(b.dataset.quick));
    upd();
  });
  root.querySelectorAll('[data-m]').forEach((b) => b.onclick = () => {
    method = b.dataset.m;
    root.querySelectorAll('[data-m]').forEach((x) => { x.className = 'btn ghost'; x.style.flex = '1'; x.style.justifyContent = 'center'; });
    b.className = 'btn amber'; b.style.flex = '1'; b.style.justifyContent = 'center';
  });
  root.querySelectorAll('[data-close]').forEach((b) => b.onclick = () => { root.innerHTML = ''; });
  // A sale is the same sale whether or not a receipt comes out: the payment, the stock, the
  // shift and the reports do not change. Only the print job is skipped, so a shop with no
  // printer (or a customer who does not want a slip) can still close the bill cleanly.
  const payNow = async (withPrint) => {
    try {
      const { pts, due } = dueOf();
      const body = { method, tendered: Number(tendered.value || 0), points: pts, print: withPrint };
      if (method === 'credit') { body.tendered = due; }
      const r = await api('/orders/' + order.id + '/pay', { method: 'POST', body });
      root.innerHTML = '';
      S.order = null;
      await boot();
      toastPrint(r.print, `تم الدفع. الباقي ${money(r.change)}`);
      go('#/tables');
    } catch (e) { $('#pay-msg').innerHTML = `<div class="note bad">${esc(e.message)}</div>`; }
  };
  $('#confirm').onclick = () => payNow(true);
  const noPrint = $('#confirm-noprint');
  if (noPrint) noPrint.onclick = () => payNow(false);
  // Enter finishes with a receipt, Ctrl+Enter finishes without one
  root.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    payNow(!e.ctrlKey);
  });
}

function receiptModal(orderId, width = 80) {
  const root = $('#modal-root');
  root.innerHTML = `<div class="overlay"><div class="modal">
    <header><h2>معاينة الفاتورة — ${width} مم</h2><button class="x" data-close>×</button></header>
    <div class="body" style="background:#EDEFF4"><iframe class="receipt-frame" src="/api/receipt/${orderId}.html?width=${width}&t=${S.token}"></iframe></div>
    <div class="foot"><button class="btn ghost" data-close>إغلاق</button></div>
  </div></div>`;
  root.querySelectorAll('[data-close]').forEach((b) => b.onclick = () => { root.innerHTML = ''; });
}

// ------------------------------------------------------------------ orders list
async function screenOrders() {
  const data = await api('/orders-list');
  const html = `<div class="strip"><span class="stat">طلبات مفتوحة <b>${data.orders.length}</b></span><div class="spacer"></div>
    <button class="btn amber" data-act="refresh">تحديث</button></div>
  <div class="page"><div class="panel"><h3>الطلبات المفتوحة</h3>
    <div class="grid-hd olist-hd"><span>فاتورة</span><span>الطاولة</span><span>النوع</span><span>الإجمالي</span><span>الوقت</span></div>
    ${data.orders.length ? data.orders.map((o) => `<div class="olist-row" data-order="${o.id}" data-entity="order:${o.id}">
      <span class="num">#${esc(o.number)}</span><span>${esc(o.table_name || '—')}</span>
      <span>${o.type === 'dine_in' ? 'صالة' : o.type === 'takeaway' ? 'تيك أواي' : o.type === 'delivery' ? 'دليفري' : o.type}</span>
      <span class="t">${money(o.total)}</span><span class="num">${esc((o.created_at || '').slice(11, 16))}</span></div>`).join('') : '<div class="empty">مفيش طلبات مفتوحة</div>'}
  </div></div>`;
  mountShell(html, '#/orders');
  document.querySelector('[data-act="refresh"]').onclick = () => screenOrders();
  document.querySelectorAll('[data-order]').forEach((r) => r.onclick = async () => {
    S.order = (await api('/orders/' + r.dataset.order)).order; go('#/pos');
  });
}

// ------------------------------------------------------------------ menu browse
async function screenMenu() {
  const menu = await api('/menu');
  const html = `<div class="strip"><span class="stat">أصناف <b>${menu.items.length}</b></span><span class="stat">تصنيفات <b>${menu.categories.length}</b></span>
    <div class="spacer"></div>
    <button class="btn lime" data-act="new-item">صنف جديد</button>
    <button class="btn ghost" data-act="new-cat">تصنيف جديد</button>
    <button class="btn ghost" data-act="import">${ICON.buy} استيراد Excel</button>
    <button class="btn ghost" data-act="template">نموذج الملف</button>
    <input type="file" id="imp-file" accept=".xlsx,.csv" class="hidden">
    <span style="font-weight:700;font-size:11.5px">كليك يمين على أي صنف أو تصنيف للتعديل</span></div>
  <div class="page">${!menu.categories.length ? `<div class="panel" style="margin-bottom:12px"><h3>المنيو فاضي</h3><div style="padding:14px">
      <p class="note" style="margin:0 0 10px">ابدأ بتصنيف (مشروبات ساخنة، مشروبات باردة، أكل…) وبعدين ضيف الأصناف بسعرها وتكلفتها. ولو عندك ملف أصناف على Excel ارفعه زي ما هو.</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn lime" data-act="new-cat">تصنيف جديد</button>
        <button class="btn ghost" data-act="import">استيراد من Excel</button>
        <button class="btn ghost" data-act="template">نموذج الملف</button></div></div></div>` : ''}
    <div class="panel"><h3>المنيو</h3>
    ${menu.categories.map((c) => `<div style="padding:8px 10px;border-bottom:1px solid #EDEFF4">
      <div style="display:flex;align-items:center;gap:8px;font-weight:800;margin-bottom:6px" data-entity="category:${c.id}"><span style="width:10px;height:10px;border-radius:3px;background:${c.color || '#888'}"></span>${esc(c.name)}</div>
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:6px">
        ${c.items.map((i) => `<div style="display:flex;justify-content:space-between;align-items:center;border:1px solid #EDEFF4;border-radius:6px;padding:6px 8px" data-entity="item:${i.id}">
          <span style="display:flex;flex-direction:column"><span style="display:flex;align-items:center;gap:6px">${i.image ? `<span style="width:22px;height:22px;border-radius:4px;background-size:cover;background-position:center;background-image:url('${esc(i.image)}')"></span>` : ''}${esc(i.name)}</span>
            <span style="font-size:10px;color:${i.cost ? '#2E9E5B' : '#9AA0AE'}">${i.cost ? 'تكلفة ' + money(i.cost) + ' · ربح ' + money(i.price - i.cost) + ' (' + (i.price ? Math.round((i.price - i.cost) / i.price * 100) : 0) + '%)' : 'مفيش وصفة'}</span></span>
          <b>${money(i.price)}</b></div>`).join('')}
      </div></div>`).join('')}
  </div></div>`;
  mountShell(html, '#/menu');
  document.querySelector('[data-act="new-item"]').onclick = () => editItem(null, null, menu.categories[0] && menu.categories[0].id);
  // importing a shop's own Excel sheet: four columns, code / name / category / price
  const impFile = document.querySelector('#imp-file');
  document.querySelector('[data-act="import"]').onclick = () => impFile.click();
  document.querySelector('[data-act="template"]').onclick = () => window.open('/api/items/template?t=' + encodeURIComponent(S.token), '_blank');
  impFile.onchange = () => {
    const f = impFile.files[0];
    if (!f) return;
    const rd = new FileReader();
    rd.onload = async () => {
      try {
        const r = await api('/items/import', { method: 'POST', body: { dataUrl: rd.result, filename: f.name } });
        toast(`الاستيراد خلص: ${r.created} صنف جديد، ${r.updated} اتحدث، ${r.categories} تصنيف جديد`);
        screenMenu();
      } catch (e) { toast(e.message, true); }
    };
    rd.readAsDataURL(f);
  };
  document.querySelector('[data-act="new-cat"]').onclick = () => editCategory(null);
}

// ------------------------------------------------------------------ printers
async function screenPrinters() {
  const { printers } = await api('/printers');
  const jobs = await api('/print-jobs');
  const html = `<div class="strip"><span class="stat">طابعات <b>${printers.length}</b></span><div class="spacer"></div>
    <span style="font-size:12px;font-weight:700">العربي بيتطبع بوضع الكود بيج أو الصور</span></div>
  <div class="page"><div class="grid2">
    <div class="panel"><h3>الطابعات</h3>
      ${printers.map((p) => `<div style="padding:10px;border-bottom:1px solid #EDEFF4" data-printer="${p.id}" data-entity="printer:${p.id}">
        <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px">
          <b style="font-size:13px">${esc(p.name)}</b>
          <span class="stat" style="background:#EEF1F7;border:1px solid #D6DBE7;border-radius:5px;padding:1px 7px;font-size:11px">${p.kind === 'receipt' ? 'كاشير' : p.kind === 'kitchen' ? 'مطبخ' : 'تقارير'}</span>
          ${p.is_default ? '<span class="stat" style="background:#E8F6EE;border:1px solid #B7E0C7;border-radius:5px;padding:1px 7px;font-size:11px">افتراضية</span>' : ''}
        </div>
        <div class="form-row"><label>الاتصال</label>
          <select data-f="transport">${[['network', 'شبكة (IP)'], ['spooler', 'ويندوز / ماك'], ['file', 'ملف (تجربة)']].map(([v, l]) => `<option value="${v}" ${p.transport === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        <div class="form-row"><label>العنوان</label><input data-f="host" value="${esc(p.host || '')}" placeholder="192.168.1.50"></div>
        <div class="form-row"><label>البورت</label><input data-f="port" value="${p.port}" inputmode="numeric"></div>
        <div class="form-row"><label>عرض الورق</label><select data-f="width_mm">
          <option value="80" ${p.width_mm === 80 ? 'selected' : ''}>80 مم (48 حرف)</option>
          <option value="58" ${p.width_mm === 58 ? 'selected' : ''}>58 مم (32 حرف)</option></select></div>
        <div class="form-row"><label>وضع العربي</label><select data-f="arabic_mode">
          <option value="codepage" ${p.arabic_mode === 'codepage' ? 'selected' : ''}>كود بيج ١٢٥٦ (أسرع)</option>
          <option value="raster" ${p.arabic_mode === 'raster' ? 'selected' : ''}>صور (أي طابعة)</option></select></div>
        <div style="display:flex;gap:6px;margin-top:8px">
          <button class="btn green" data-test="${p.id}">طباعة تجربة</button>
          <button class="btn ghost" data-save="${p.id}">حفظ</button>
        </div>
        <div class="msg" style="margin-top:6px"></div>
      </div>`).join('')}
    </div>
    <div>
      <div class="panel" style="margin-bottom:12px"><h3>آخر أوامر الطباعة</h3>
        ${jobs.jobs.length ? jobs.jobs.slice(0, 12).map((j) => `<div class="kv"><span>#${j.id} ${esc({ receipt: 'فاتورة', kitchen: 'مطبخ', test: 'تجربة', report: 'تقرير' }[j.kind] || j.kind)}</span><span style="color:${j.status === 'printed' ? '#2E9E5B' : j.status === 'failed' ? '#D8232B' : '#6B7280'};font-weight:700">${j.status === 'printed' ? 'تمت' : j.status === 'failed' ? 'فشلت' : 'منتظرة'}</span></div>`).join('') : '<div class="empty">مفيش طباعة لسه</div>'}
      </div>
      <div class="panel"><h3>ملاحظة</h3><div style="padding:10px"><div class="note">
        وضع «كود بيج ١٢٥٦» بيبعت الحروف العربي للطابعة اللي فيها فيرم وير عربي، وهو الأسرع.
        وضع «صور» بيرسم الفاتورة صورة ويبعتها، وبيطلع عربي مظبوط على أي طابعة حرارية حتى اللي مفيهاش عربي، بس أبطأ شوية.
      </div></div></div>
    </div>
  </div></div>`;
  mountShell(html, '#/printers');
  document.querySelectorAll('[data-test]').forEach((b) => b.onclick = async () => {
    const box = b.closest('[data-printer]');
    const msg = box.querySelector('.msg');
    msg.innerHTML = '<span style="color:#6B7280">جاري الإرسال…</span>';
    b.disabled = true;
    const r = await fetch('/api/printers/' + b.dataset.test + '/test', { method: 'POST', headers: { 'x-token': S.token } }).then((x) => x.json());
    b.disabled = false;
    msg.innerHTML = r.ok
      ? `<div class="note">تمت الطباعة على ${esc(r.printer.name)} — ${r.bytes} بايت${r.file ? ` (${esc(r.file.split('/').pop())})` : ''}</div>`
      : `<div class="note bad">فشلت: ${esc(r.error || 'خطأ غير معروف')}</div>`;
  });
  document.querySelectorAll('[data-save]').forEach((b) => b.onclick = async () => {
    const box = b.closest('[data-printer]');
    const body = {};
    box.querySelectorAll('[data-f]').forEach((f) => { body[f.dataset.f] = f.tagName === 'SELECT' && !isNaN(Number(f.value)) ? Number(f.value) : f.value; });
    body.port = Number(body.port);
    await api('/printers/' + b.dataset.save, { method: 'PATCH', body });
    box.querySelector('.msg').innerHTML = '<div class="note">تم الحفظ.</div>';
  });
}

// ------------------------------------------------------------------ license
async function screenLicense() {
  const lic = await api('/license');
  const rel = await api('/license/relay').catch(() => ({ relay: {} }));
  const stateAr = { trial: 'نسخة تجريبية', licensed: 'مرخّص', expired: 'التجربة خلصت', invalid: 'الترخيص مش صالح', moved: 'منسوخة من جهاز تاني', released: 'الترخيص اتنقل' };
  const html = `<div class="strip"><span class="stat">الحالة <b>${stateAr[lic.mode] || lic.mode}</b></span>
    <span class="stat">أيام متبقية <b>${lic.daysLeft == null ? '—' : lic.daysLeft}</b></span><div class="spacer"></div>
    <span style="font-size:12px;font-weight:700">Smart ResCafe ${esc(lic.version)}</span></div>
  <div class="page">
    ${lic.mode === 'moved' ? `<div class="note bad" style="margin-bottom:10px">النسخة دي كانت متسطبة على جهاز تاني (${esc(lic.movedFrom || '')}). الترخيص بتاع الجهاز التاني مش بيمشي هنا، والكتابة مقفولة لحد ما تفعّل الجهاز ده. لو ده نقل حقيقي، اضغط «انقل الترخيص» على الجهاز القديم الأول عشان المقعد يتفضّى.</div>` : ''}
    ${lic.mode === 'released' ? `<div class="note" style="margin-bottom:10px">الترخيص اتفكّ من الجهاز ده واتفضّى المقعد. فعّل الجهاز الجديد بالكود اللي تحت.</div>` : ''}
    <div class="grid2">
    <div class="panel"><h3>تفعيل الترخيص</h3>
      <div style="padding:12px">
        <p style="margin:0 0 6px;font-weight:700;font-size:12px">كود الجهاز</p>
        <div class="device">${esc(lic.deviceCode)}</div>
        <p style="color:#6B7280;font-size:12px;margin:8px 0 14px">ابعت الكود ده للمطوّر وهو يبعتلك ملف الترخيص، وبعدها الصق محتواه هنا أو اختار الملف.</p>
        <textarea id="lic" rows="6" style="width:100%;padding:9px;border:1px solid #D9DCE6;border-radius:6px;font-family:ui-monospace,monospace;direction:ltr;font-size:11px" placeholder='{ "product": "smartrescafe", ... }'></textarea>
        <div style="display:flex;gap:6px;margin-top:8px">
          <button class="btn green" id="activate">تفعيل</button>
          <input type="file" id="file" accept=".src,.lic,.json" class="hidden">
          <button class="btn ghost" onclick="document.getElementById('file').click()">اختار ملف</button>
        </div>
        <div id="lic-msg" style="margin-top:10px"></div>
        ${lic.mode === 'licensed' ? `<div style="margin-top:14px;border-top:1px solid var(--line);padding-top:10px">
          <p style="margin:0 0 6px;font-weight:700;font-size:12px">نقل الترخيص لجهاز تاني</p>
          <p style="color:var(--muted);font-size:12px;margin:0 0 8px">ده بيفكّ الترخيص من الجهاز ده ويفضّي المقعد، والبرنامج هنا يقفل لحد ما تفعّله تاني.</p>
          <button class="btn ghost" id="lic-move">انقل الترخيص</button>
        </div>` : ''}
      </div>
    </div>
    <div class="panel"><h3>الترخيص من السيرفر</h3>
      <div style="padding:12px">
        <div class="form-row"><label>عنوان سيرفر التراخيص</label>
          <input id="relay-url" value="${esc((rel.relay && rel.relay.url) || '')}" placeholder="https://licences.example.workers.dev" style="direction:ltr"></div>
        <div class="kv"><span>حالة الطلب</span><b>${{ never: 'لسه ما سألناش', pending: 'مستني موافقة', active: 'مفعّل من السيرفر', revoked: 'اتلغى', expired: 'خلص', offline: 'السيرفر مش متاح', disabled: 'مقفول', bad_signature: 'رد غير صالح' }[(rel.relay && rel.relay.status) || 'never'] || (rel.relay && rel.relay.status)}</b></div>
        <div class="kv"><span>آخر محاولة</span><b>${esc(((rel.relay && rel.relay.last_check) || '—').slice(0, 16).replace('T', ' '))}</b></div>
        <div class="kv"><span>مفتاح البرنامج</span><b style="font-family:ui-monospace,monospace;direction:ltr">${esc(lic.key || '—')}</b></div>
        ${(rel.relay && rel.relay.last_error) ? `<div class="note bad" style="margin-top:6px">${esc(rel.relay.last_error)}</div>` : ''}
        <div style="display:flex;gap:6px;margin-top:10px">
          <button class="btn green" id="relay-save">حفظ العنوان</button>
          <button class="btn ghost" id="relay-check">اسأل السيرفر دلوقتي</button>
        </div>
        <div id="relay-msg" style="margin-top:8px"></div>
        <p style="color:#6B7280;font-size:11.5px;margin-top:8px">الجهاز بيسأل السيرفر لوحده كل ٦ ساعات. لو السيرفر مش موجود، البرنامج بيفضل شغال بالترخيص اللي معاه.</p>
      </div>
    </div>
    <div class="panel"><h3>حالة النسخة</h3>
      <div class="kv"><span>الحالة</span><b>${stateAr[lic.mode] || lic.mode}</b></div>
      <div class="kv"><span>العميل</span><b>${esc(lic.customer || '—')}</b></div>
      <div class="kv"><span>الخطة</span><b>${esc(lic.plan || '—')}</b></div>
      <div class="kv"><span>ينتهي</span><b>${lic.lifetime ? 'مدى الحياة' : esc(lic.expiresAt || '—')}</b></div>
      <div class="kv"><span>أيام متبقية</span><b>${lic.daysLeft == null ? '—' : lic.daysLeft}</b></div>
      <div class="kv"><span>الكتابة</span><b style="color:${lic.writeAllowed ? '#2E9E5B' : '#D8232B'}">${lic.writeAllowed ? 'مسموحة' : 'مقفولة'}</b></div>
      <div style="padding:10px"><div class="note ${lic.writeAllowed ? '' : 'bad'}">
        ${lic.mode === 'licensed' ? 'الترخيص شغال. البرنامج بيفتح عادي والكتابة مسموحة.' :
          lic.mode === 'trial' ? 'التجربة شغالة. بعد ما تخلص، البرنامج بيفضل يفتح ويطبع التقارير وياخد نسخة احتياطية، بس مش هينفع يبيع.' :
          'الكتابة مقفولة. البيانات موجودة والتقارير والنسخ الاحتياطي شغالين.'}
      </div></div>
    </div>
  </div></div>`;
  mountShell(html, '#/license');
  $('#activate').onclick = async () => {
    try {
      const r = await api('/license/activate', { method: 'POST', body: { text: $('#lic').value } });
      $('#lic-msg').innerHTML = `<div class="note">تم التفعيل. العميل: ${esc(r.license.customer || '—')}</div>`;
      await boot();
      setTimeout(() => screenLicense(), 800);
    } catch (e) { $('#lic-msg').innerHTML = `<div class="note bad">${esc(e.message)}</div>`; }
  };
  const mv = $('#lic-move');
  if (mv) mv.onclick = async () => {
    if (!confirm('هتفكّ الترخيص من الجهاز ده وتقفل الكتابة هنا. متأكد؟')) return;
    mv.disabled = true;
    try {
      await api('/license/release', { method: 'POST' });
      await boot();
      screenLicense();
    } catch (e) { mv.disabled = false; $('#lic-msg').innerHTML = `<div class="note bad">${esc(e.message)}</div>`; }
  };
  const relayMsg = (html) => { const el2 = $('#relay-msg'); if (el2) el2.innerHTML = html; };
  const rs = $('#relay-save');
  if (rs) rs.onclick = async () => {
    try {
      await api('/settings', { method: 'PATCH', body: { license_relay_url: $('#relay-url').value.trim() } });
      await boot();
      relayMsg('<div class="note">العنوان اتحفظ.</div>');
      screenLicense();
    } catch (e) { relayMsg(`<div class="note bad">${esc(e.message)}</div>`); }
  };
  const rc = $('#relay-check');
  if (rc) rc.onclick = async () => {
    rc.disabled = true;
    try {
      const r = await api('/license/relay/check', { method: 'POST' });
      await boot();
      const st = r.result && r.result.status;
      relayMsg(`<div class="note ${st === 'active' ? '' : 'bad'}">${
        st === 'active' ? 'الترخيص اتفعّل من السيرفر.' :
        st === 'pending' ? 'الطلب مستني موافقة صاحب المحل من صفحة الإدارة.' :
        st === 'offline' ? 'السيرفر مش متاح دلوقتي — البرنامج شغال باللي معاه.' :
        st === 'revoked' ? 'الترخيص ده ملغي.' : 'الرد: ' + esc(String(st))}</div>`);
      setTimeout(() => screenLicense(), 900);
    } catch (e) { relayMsg(`<div class="note bad">${esc(e.message)}</div>`); }
    rc.disabled = false;
  };
  $('#file').onchange = (e) => {
    const f = e.target.files[0]; if (!f) return;
    const rd = new FileReader();
    rd.onload = () => { $('#lic').value = rd.result; };
    rd.readAsText(f);
  };
}

// ------------------------------------------------------------------ kitchen
// ------------------------------------------------------------------ kitchen device
// The kitchen screen is a device of its own: new tickets arrive with a sound and a count
// that survives a refresh, and every status it sets is what the counter sees next.
// what the counter sees for each line while the kitchen works on it
const KITCHEN_AR = { sent: 'في المطبخ', preparing: 'بيتجهز', ready: 'جاهز', served: 'اتسلّم' };
const KSTAT = { sent: { label: 'جديد', next: 'preparing', cls: 'k-new' }, preparing: { label: 'بيتجهز', next: 'ready', cls: 'k-prep' }, ready: { label: 'جاهز', next: 'served', cls: 'k-ready' } };

// A short two-tone chime, built in the browser so the app needs no sound file.
let kitchenAudio = null;
function kitchenBeep() {
  try {
    if (!kitchenAudio) kitchenAudio = new (window.AudioContext || window.webkitAudioContext)();
    if (kitchenAudio.state === 'suspended') kitchenAudio.resume();
    const t0 = kitchenAudio.currentTime;
    [880, 1180].forEach((freq, i) => {
      const osc = kitchenAudio.createOscillator();
      const gain = kitchenAudio.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, t0 + i * 0.22);
      gain.gain.exponentialRampToValueAtTime(0.25, t0 + i * 0.22 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + i * 0.22 + 0.2);
      osc.connect(gain).connect(kitchenAudio.destination);
      osc.start(t0 + i * 0.22);
      osc.stop(t0 + i * 0.22 + 0.22);
    });
  } catch { /* a device with sound blocked still gets the banner and the count */ }
}

function kitchenSeenId() { return Number(localStorage.getItem('srcf_kitchen_seen') || 0); }
function kitchenSetSeen(id) { localStorage.setItem('srcf_kitchen_seen', String(id)); }

// Online orders wait here. Nothing is cooked, printed or counted until the restaurant rings
// the customer and presses confirm; a refusal keeps the order on record with its reason.
let confirmTimer = null;
let confirmSeen = new Set();
// Opening hours: the week, the holidays, and a temporary close. The shop is open in the API,
// the public menu and the till only when this says so.
const HOURS_DAYS = [['sat', 'السبت'], ['sun', 'الأحد'], ['mon', 'الاتنين'], ['tue', 'الثلاثاء'], ['wed', 'الأربعاء'], ['thu', 'الخميس'], ['fri', 'الجمعة']];
// Developer keys: the shop gives a partner a key and a secret, and can cut it off at any time.
// The secret is shown once, right after it is made - the worker keeps only an encrypted copy.
const DEFAULT_API_BASE = 'https://smartrescafe-api.gym-software.workers.dev';
async function screenDeveloper() {
  const data = await api('/developer/keys');
  const keys = data.keys || [];
  const secretCard = S.devSecret ? `<div class="panel" style="padding:12px 16px;border:2px solid #0F5C3A;margin-bottom:12px">
    <h4 style="margin:0 0 6px">السر بيظهر مرة واحدة — انسخه دلوقتي</h4>
    <div style="display:flex;gap:8px;align-items:center">
      <code id="dev-secret" style="flex:1;background:#F3F8F4;padding:8px;border-radius:8px;word-break:break-all;direction:ltr;text-align:left">${esc(S.devSecret.secret)}</code>
      <button class="btn green" data-act="copy">نسخ</button>
      <button class="btn ghost" data-act="dismiss">تم</button>
    </div>
    <div class="note" style="margin-top:8px">المفتاح: <bdi dir="ltr">${esc(S.devSecret.key_id)}</bdi> — لو ضاع السر، اعمل تدوير للمفتاح.</div>
  </div>` : '';

  const row = (k) => `<tr>
    <td style="font-weight:700">${esc(k.name)}</td>
    <td><bdi dir="ltr" style="font-family:monospace;font-size:12px">${esc(k.key_id)}</bdi></td>
    <td style="font-size:12px">${(k.scopes || []).map((x) => ({ 'read.menu': 'قراءة المنيو', 'read.orders': 'قراءة الطلبات', 'write.orders': 'إرسال طلبات' }[x] || x)).join(' · ')}</td>
    <td style="text-align:center">${k.rate_per_min}</td>
    <td style="text-align:center">${k.status === 'active' ? '<span style="color:#0F5C3A;font-weight:700">شغال</span>' : '<span style="color:#D8232B">موقوف</span>'}</td>
    <td style="font-size:12px;color:#5F7066">${esc((k.last_used_at || '—').slice(0, 16).replace('T', ' '))}</td>
    <td style="white-space:nowrap">
      ${k.status === 'active' ? `<button class="btn ghost" data-revoke="${esc(k.key_id)}" style="padding:2px 8px">إيقاف</button>` : ''}
      <button class="btn ghost" data-rotate="${esc(k.key_id)}" style="padding:2px 8px">سر جديد</button>
    </td>
  </tr>`;

  const html = `<div class="strip">
      <span class="stat">مفاتيح شغالة <b>${keys.filter((k) => k.status === 'active').length}</b></span>
      <div class="spacer"></div>
      <button class="btn amber" data-act="refresh">تحديث</button>
    </div>
    <div class="panel" style="padding:10px 16px;margin-bottom:12px">
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
        <b style="white-space:nowrap">عنوان الخدمة</b>
        <input id="dev-base" dir="ltr" value="${esc(data.base || DEFAULT_API_BASE)}" style="padding:6px;flex:1;min-width:260px">
        <button class="btn green" data-act="save-base">حفظ</button>
        <span style="font-size:12px;color:${data.ok ? '#0F5C3A' : '#D8232B'}" title="${esc(data.error || '')}">${data.ok ? 'متوصل' : 'مش متوصل'}</span>
      </div>
    </div>
    ${secretCard}
    <div class="panel" style="padding:12px 16px;margin-bottom:12px">
      <h4 style="margin:0 0 8px">مفتاح جديد</h4>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
        <input id="key-name" placeholder="اسم الشريك أو الموقع" style="padding:6px;min-width:220px">
        <label style="display:flex;gap:4px;align-items:center"><input type="checkbox" id="sc-read" checked> قراءة المنيو</label>
        <label style="display:flex;gap:4px;align-items:center"><input type="checkbox" id="sc-orders"> إرسال طلبات</label>
        <label style="display:flex;gap:4px;align-items:center"><input type="checkbox" id="sc-read-orders"> قراءة الطلبات</label>
        <input id="key-rate" type="number" value="60" min="5" max="600" style="padding:6px;width:90px"> <span style="color:#5F7066">طلب/دقيقة</span>
        <button class="btn green" data-act="create">إنشاء مفتاح</button>
      </div>
      <div class="note" style="margin-top:8px">المفتاح ده جزء من الترخيص، مش إضافة مدفوعة. الشريك بيستخدمه من سيرفر موقعه، مش من جوه صفحة الويب.</div>
    </div>
    <div class="panel" style="padding:12px 16px">
      <h4 style="margin:0 0 8px">المفاتيح</h4>
      ${keys.length ? `<table class="tbl" style="width:100%"><thead><tr><th>الاسم</th><th>المفتاح</th><th>الصلاحيات</th><th>الحد</th><th>الحالة</th><th>آخر استخدام</th><th></th></tr></thead><tbody>${keys.map(row).join('')}</tbody></table>`
        : '<div class="note">مفيش مفاتيح لسه. اعمل مفتاح للشريك اللي هيربط موقعه بالنظام.</div>'}
    </div>`;
  mountShell(html, '#/developer');

  document.querySelector('[data-act="refresh"]').onclick = () => screenDeveloper();
  document.querySelector('[data-act="save-base"]').onclick = async () => {
    const api_base = document.getElementById('dev-base').value.trim();
    if (!/^https?:\/\//.test(api_base)) return toast('العنوان لازم يبدأ بـ https://', true);
    const r = await api('/developer/address', { method: 'POST', body: { api_base } });
    if (r.ok) { toast('العنوان اتظبط'); screenDeveloper(); } else toast(r.error || 'مش عارف أحفظ', true);
  };
  const dismiss = document.querySelector('[data-act="dismiss"]');
  if (dismiss) dismiss.onclick = () => { S.devSecret = null; screenDeveloper(); };
  const copy = document.querySelector('[data-act="copy"]');
  if (copy) copy.onclick = async () => {
    try { await navigator.clipboard.writeText(S.devSecret.secret); toast('اتنسخ'); } catch { toast('انسخه بإيدك', true); }
  };
  document.querySelector('[data-act="create"]').onclick = async () => {
    const name = document.getElementById('key-name').value.trim();
    if (!name) return toast('اكتب اسم المفتاح', true);
    const scopes = [];
    if (document.getElementById('sc-read').checked) scopes.push('read.menu');
    if (document.getElementById('sc-orders').checked) scopes.push('write.orders');
    if (document.getElementById('sc-read-orders').checked) scopes.push('read.orders');
    if (!scopes.length) return toast('اختار صلاحية واحدة على الأقل', true);
    try {
      const r = await api('/developer/keys', { method: 'POST', body: { name, scopes, rate_per_min: Number(document.getElementById('key-rate').value) || 60 } });
      S.devSecret = { key_id: r.key.key_id, secret: r.secret };
      toast('اتعمل — انسخ السر دلوقتي');
      screenDeveloper();
    } catch (e) { toast(e.message, true); }
  };
  document.querySelectorAll('[data-revoke]').forEach((b) => b.onclick = async () => {
    if (!confirm('إيقاف المفتاح ده؟ الشريك مش هيعرف يستخدمه بعد كده.')) return;
    await api('/developer/keys/revoke', { method: 'POST', body: { key_id: b.dataset.revoke } }).catch((e) => toast(e.message, true));
    screenDeveloper();
  });
  document.querySelectorAll('[data-rotate]').forEach((b) => b.onclick = async () => {
    try {
      const r = await api('/developer/keys/rotate', { method: 'POST', body: { key_id: b.dataset.rotate } });
      S.devSecret = { key_id: b.dataset.rotate, secret: r.secret };
      toast('سر جديد — انسخه دلوقتي');
      screenDeveloper();
    } catch (e) { toast(e.message, true); }
  });
}

async function screenHours() {
  const st = await api('/hours');
  const week = (st.hours && st.hours.week) || {};
  const state = st.open ? '<span class="stat" style="background:#0F5C3A;color:#fff">المحل مفتوح دلوقتي</span>'
    : `<span class="stat" style="background:#D8232B;color:#fff">المحل مقفول دلوقتي — يفتح ${st.next_open_at ? new Date(st.next_open_at).toLocaleString('ar-EG', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' }) : '—'}</span>`;

  const dayRow = ([key, label]) => {
    const periods = (week[key] || []).length ? week[key] : [{ from: '', to: '' }];
    return `<tr data-day="${key}">
      <td style="font-weight:700;white-space:nowrap">${label}</td>
      <td>${periods.map((p, i) => `<span class="period" style="display:inline-flex;gap:6px;align-items:center;margin:2px 4px">
        <input type="time" data-from="${key}" data-i="${i}" value="${esc(p.from === '24:00' ? '23:59' : (p.from || ''))}" style="padding:4px" lang="ar-EG">
        <span>لحد</span>
        <input type="time" data-to="${key}" data-i="${i}" value="${esc(p.to === '24:00' ? '23:59' : (p.to || ''))}" style="padding:4px" lang="ar-EG">
        <button class="btn ghost" data-del="${key}" data-i="${i}" style="padding:2px 8px">حذف</button>
      </span>`).join('')}
        <button class="btn ghost" data-add="${key}" style="padding:2px 8px">+ فترة</button></td>
    </tr>`;
  };

  const closures = (st.hours && st.hours.closures) || [];
  const html = `<div class="strip">
      ${state}
      <span class="stat">${st.configured ? 'المواعيد متظبطة' : 'مفيش مواعيد — المحل بيتعامل كإنه مفتوح دايمًا'}</span>
      <div class="spacer"></div>
      <button class="btn green" data-act="save">حفظ المواعيد</button>
    </div>
    <div class="panel" style="padding:12px 16px">
      <table class="tbl" style="width:100%">
        <thead><tr><th>اليوم</th><th>الفترات</th></tr></thead>
        <tbody>${HOURS_DAYS.map(dayRow).join('')}</tbody>
      </table>
      <div class="note" style="margin-top:10px">لو اليوم ليه أكتر من فترة، ضيف فترة تانية — مثال: ١٢ لـ٤ و٧ لـ١٢. الفترة اللي تعدّي نص الليل مسموحة (٧ لـ٢).</div>
    </div>
    <div class="panel" style="padding:12px 16px;margin-top:12px">
      <h4 style="margin:0 0 8px">أجازات وإغلاق مؤقت</h4>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:8px">
        <input type="date" id="cl-from" style="padding:5px">
        <span>لحد</span>
        <input type="date" id="cl-to" style="padding:5px">
        <input id="cl-reason" placeholder="السبب (اختياري)" style="padding:5px;min-width:180px">
        <button class="btn ghost" data-act="add-closure">ضيف أجازة</button>
      </div>
      ${closures.length ? closures.map((c, i) => `<div class="oline" style="display:flex;gap:10px;align-items:center;padding:4px 0">
        <span>${esc(c.from)} → ${esc(c.to || c.from)}</span><span style="color:#5F7066">${esc(c.reason || '')}</span>
        <button class="btn ghost" data-del-closure="${i}" style="padding:2px 8px">حذف</button></div>`).join('') : '<div class="note">مفيش أجازات مسجلة</div>'}
      <div style="display:flex;gap:8px;align-items:center;margin-top:10px">
        <span>إغلاق مؤقت:</span>
        <select id="temp-min" style="padding:5px">
          <option value="0">مفتوح</option><option value="30">نص ساعة</option><option value="60">ساعة</option>
          <option value="120">ساعتين</option><option value="1440">باقي اليوم</option>
        </select>
        <button class="btn amber" data-act="temp">نفّذ</button>
        ${st.hours && st.hours.closed_until ? `<span class="stat" style="background:#D8232B;color:#fff">مقفول لحد ${esc(new Date(st.hours.closed_until).toLocaleString('ar-EG', { hour: '2-digit', minute: '2-digit' }))}</span>` : ''}
      </div>
    </div>`;
  mountShell(html, '#/hours');

  const collect = () => {
    const weekOut = {};
    document.querySelectorAll('[data-day]').forEach((tr) => {
      const key = tr.dataset.day;
      const periods = [];
      tr.querySelectorAll('[data-from]').forEach((inp) => {
        const i = inp.dataset.i;
        const to = tr.querySelector(`[data-to="${key}"][data-i="${i}"]`);
        if (inp.value && to && to.value) {
          // 23:59 as the end of a day that starts at midnight means "to the end of the day"
          const from = inp.value;
          const end = (from === '00:00' && to.value === '23:59') ? '24:00' : to.value;
          periods.push({ from, to: end });
        }
      });
      weekOut[key] = periods;
    });
    return { tz: (st.hours && st.hours.tz) || 'Africa/Cairo', week: weekOut, closures, closed_until: (st.hours && st.hours.closed_until) || null };
  };

  document.querySelector('[data-act="save"]').onclick = async () => {
    try {
      const r = await api('/hours', { method: 'POST', body: collect() });
      toast(r.open ? 'اتحفظ — المحل مفتوح دلوقتي' : 'اتحفظ — المحل مقفول دلوقتي');
      screenHours();
    } catch (e) { toast(e.message, true); }
  };
  document.querySelectorAll('[data-add]').forEach((b) => b.onclick = async () => {
    const payload = collect();
    payload.week[b.dataset.add] = [...(payload.week[b.dataset.add] || []), { from: '12:00', to: '16:00' }];
    await api('/hours', { method: 'POST', body: payload });
    screenHours();
  });
  document.querySelectorAll('[data-del]').forEach((b) => b.onclick = async () => {
    const payload = collect();
    payload.week[b.dataset.del] = (payload.week[b.dataset.del] || []).filter((_, i) => String(i) !== b.dataset.i);
    await api('/hours', { method: 'POST', body: payload });
    screenHours();
  });
  document.querySelector('[data-act="add-closure"]').onclick = async () => {
    const from = document.getElementById('cl-from').value;
    if (!from) return toast('اختار تاريخ البداية', true);
    const payload = collect();
    payload.closures = [...closures, { from, to: document.getElementById('cl-to').value || from, reason: document.getElementById('cl-reason').value }];
    await api('/hours', { method: 'POST', body: payload });
    screenHours();
  };
  document.querySelectorAll('[data-del-closure]').forEach((b) => b.onclick = async () => {
    const payload = collect();
    payload.closures = closures.filter((_, i) => String(i) !== b.dataset.delClosure);
    await api('/hours', { method: 'POST', body: payload });
    screenHours();
  });
  document.querySelector('[data-act="temp"]').onclick = async () => {
    const minutes = Number(document.getElementById('temp-min').value);
    const r = await api('/hours/close', { method: 'POST', body: { minutes } });
    toast(minutes ? 'المحل اتقفل مؤقتًا' : 'المحل رجع مفتوح');
    screenHours();
  };
}

async function screenOnlineConfirm() {
  if (confirmTimer) { clearInterval(confirmTimer); confirmTimer = null; }
  const data = await api('/online/confirmations');
  const refused = await api('/online/refused').catch(() => ({ orders: [] }));
  const rows = data.orders || [];
  const ids = new Set(rows.map((r) => r.id));
  const fresh = rows.filter((r) => !confirmSeen.has(r.id));
  if (fresh.length && confirmSeen.size) {
    kitchenBeep();
    toast(`${fresh.length} طلب أونلاين مستني تأكيد`);
  }
  confirmSeen = ids;

  const card = (r) => {
    const urgent = r.minutes_left <= 2;
    const items = r.items.map((i) => `<div class="oline" style="display:grid;grid-template-columns:1fr 70px 110px;gap:8px;align-items:center;padding:4px 0;border-bottom:1px solid #EEF2EF">
      <span>${esc(i.name)}</span>
      <span style="text-align:center;color:#5F7066">الكمية ${i.qty}</span>
      <span style="text-align:left;font-weight:700">${money(i.unit_price * i.qty)} <span style="font-weight:400;color:#5F7066">ج.م</span></span>
    </div>`).join('');
    return `<div class="panel" style="margin-bottom:10px;border-inline-start:4px solid ${urgent ? '#D8232B' : '#0F5C3A'}">
      <div class="strip" style="border:none;background:none">
        <span class="stat">طلب <b>#${esc(r.number)}</b></span>
        <span class="stat" style="${urgent ? 'background:#D8232B;color:#fff' : ''}">فاضل <b>${r.minutes_left}</b> دقيقة</span>
        <span class="stat">${r.type === 'delivery' ? 'توصيل' : 'استلام'}</span>
        <span class="stat">الإجمالي <b>${money(r.total)} ج.م</b></span>
        <div class="spacer"></div>
        <a class="btn green" href="tel:${esc(r.phone)}" style="text-decoration:none">اتصل بالعميل ${esc(r.phone)}</a>
      </div>
      <div style="padding:10px 14px">
        ${r.notes ? `<div class="note">${esc(r.notes)}</div>` : ''}
        <div class="oitems">${items}</div>
        <div style="display:flex;gap:8px;margin-top:10px">
          <button class="btn green" data-confirm="${r.id}">تأكيد الطلب وابعته للمطبخ</button>
          <button class="btn ghost" data-reject="${r.id}">رفض</button>
        </div>
      </div>
    </div>`;
  };

  const html = `<div class="strip">
      <span class="stat">مستني تأكيد <b>${rows.length}</b></span>
      <span class="stat">المدة المسموحة <b>${data.minutes}</b> دقيقة</span>
      ${data.api && data.api.last_pull_error ? `<span class="stat" style="background:#D8232B;color:#fff">آخر سحب فيه مشكلة</span>` : ''}
      <div class="spacer"></div>
      <button class="btn amber" data-act="refresh">تحديث</button>
    </div>
    ${rows.length ? rows.map(card).join('') : '<div class="panel" style="padding:40px;text-align:center;color:#3A4051">مفيش طلبات أونلاين مستنية تأكيد دلوقتي</div>'}
    <div class="note" style="margin-top:12px">الطلب مبيوصلش المطبخ ولا بيتطبع غير لما تأكده. لو محدش رد على العميل في ${data.minutes} دقيقة، الطلب بيترفض لوحده.</div>
    ${(refused.orders || []).length ? `<div class="panel" style="margin-top:12px;padding:12px 16px">
      <h4 style="margin:0 0 8px">طلبات أونلاين مرفوضة <span style="color:#5F7066;font-weight:400">(آخر ${refused.orders.length})</span></h4>
      ${refused.orders.map((o) => `<div class="oline" style="display:grid;grid-template-columns:90px 1fr 150px 120px;gap:8px;padding:5px 0;border-bottom:1px solid #EEF2EF">
        <span style="font-weight:700">#${esc(o.number)}</span>
        <span>${esc(o.reason)} ${o.auto ? '<span style="color:#D8232B">(تلقائي)</span>' : ''}</span>
        <span style="color:#5F7066">${esc(o.phone)}</span>
        <span style="text-align:left;color:#5F7066">${esc(String(o.at || '').slice(5, 16).replace('T', ' '))}</span>
      </div>`).join('')}
    </div>` : ''}`;
  mountShell(html, '#/online-orders');

  document.querySelector('[data-act="refresh"]').onclick = () => screenOnlineConfirm();
  document.querySelectorAll('[data-confirm]').forEach((b) => b.onclick = async () => {
    b.disabled = true;
    try {
      await api('/online/confirmations/' + b.dataset.confirm + '/confirm', { method: 'POST' });
      toast('اتأكد واتبعته للمطبخ');
    } catch (e) { toast(e.message, true); }
    screenOnlineConfirm();
  });
  document.querySelectorAll('[data-reject]').forEach((b) => b.onclick = async () => {
    const reason = prompt('سبب الرفض؟', 'العميل مش بيرد');
    if (reason === null) return;
    try {
      await api('/online/confirmations/' + b.dataset.reject + '/reject', { method: 'POST', body: { reason } });
      toast('اترفض');
    } catch (e) { toast(e.message, true); }
    screenOnlineConfirm();
  });

  confirmTimer = setInterval(() => {
    if (!location.hash.startsWith('#/online-orders')) { clearInterval(confirmTimer); confirmTimer = null; return; }
    screenOnlineConfirm().catch(() => {});
  }, 6000);
}

async function screenKitchen() {
  const { tickets } = await api('/kitchen');
  const seen = kitchenSeenId();
  const fresh = tickets.filter((t) => t.status === 'sent' && t.id > seen);
  const unread = tickets.filter((t) => t.status === 'sent' && t.id > seen).length;
  if (fresh.length) {
    kitchenBeep();
    toast(`${fresh.length} طلب جديد على المطبخ`);
  }
  const cols = ['sent', 'preparing', 'ready'];
  const card = (t) => `<div class="kticket ${KSTAT[t.status].cls}" data-entity="ticket:${t.id}" data-ticket="${t.id}">
    <div class="kh"><b>${esc(t.name)}</b><span class="qty">×${t.qty}</span></div>
    ${t.modifiers.length ? `<div class="kmods">${t.modifiers.map((m) => esc(m.name)).join(' + ')}</div>` : ''}
    ${t.notes ? `<div class="kmods">${esc(t.notes)}</div>` : ''}
    <div class="kf"><span>${t.table_name ? esc(t.table_name) : t.type === 'takeaway' ? 'تيك أواي' : 'دليفري'}</span>
      <span>#${esc(t.number)}</span><span>${esc((t.sent_at || '').slice(11, 16))}</span></div>
    <button class="btn green" data-advance="${t.id}" data-to="${KSTAT[t.status].next}" style="padding:4px 8px;font-size:11px;margin-top:6px">
      ${t.status === 'sent' ? 'ابدأ التجهيز' : t.status === 'preparing' ? 'جاهز' : 'اتسلّم'}</button>
  </div>`;
  const html = `<div class="strip"><span class="stat">جديد <b>${tickets.filter((t) => t.status === 'sent').length}</b></span>
    <span class="stat">بيتجهز <b>${tickets.filter((t) => t.status === 'preparing').length}</b></span>
    <span class="stat">جاهز <b>${tickets.filter((t) => t.status === 'ready').length}</b></span>
    ${unread ? `<span class="stat" style="background:#D8232B;color:#fff">غير مقروء <b>${unread}</b></span>` : ''}
    <div class="spacer"></div>
    ${unread ? '<button class="btn amber" data-act="ack">تم الاطلاع</button>' : ''}
    <button class="btn ghost" data-act="sound">تشغيل الصوت</button>
    <button class="btn amber" data-act="refresh">تحديث</button></div>
  <div class="kitchen">
    ${cols.map((c) => `<div class="kcol"><h4>${KSTAT[c].label} <span>${tickets.filter((t) => t.status === c).length}</span></h4>
      <div class="klist">${tickets.filter((t) => t.status === c).map(card).join('') || '<div class="empty">مفيش</div>'}</div></div>`).join('')}
  </div>`;
  mountShell(html, '#/kitchen');
  document.querySelector('[data-act="refresh"]').onclick = () => screenKitchen();
  const ack = document.querySelector('[data-act="ack"]');
  if (ack) ack.onclick = () => { kitchenSetSeen(Math.max(0, ...tickets.map((t) => t.id))); screenKitchen(); };
  document.querySelector('[data-act="sound"]').onclick = () => { kitchenBeep(); toast('الصوت شغال'); };
  document.querySelectorAll('[data-advance]').forEach((b) => b.onclick = async (e) => {
    e.stopPropagation();
    await api('/kitchen/' + b.dataset.advance, { method: 'POST', body: { status: b.dataset.to } });
    screenKitchen();
  });
  // the kitchen screen keeps itself current; a new ticket chimes without anyone touching it
  if (S.kitchenTimer) clearInterval(S.kitchenTimer);
  S.kitchenTimer = setInterval(async () => {
    if (!location.hash.startsWith('#/kitchen')) { clearInterval(S.kitchenTimer); S.kitchenTimer = null; return; }
    try {
      const next = await api('/kitchen');
      const unseen = next.tickets.filter((t) => t.status === 'sent' && t.id > kitchenSeenId()).length;
      const before = tickets.filter((t) => t.status === 'sent').length;
      if (unseen > 0 && next.tickets.filter((t) => t.status === 'sent').length !== before) screenKitchen();
      else if (next.tickets.map((t) => `${t.id}:${t.status}`).join() !== tickets.map((t) => `${t.id}:${t.status}`).join()) screenKitchen();
    } catch { /* the main device is unreachable; the shell says so on the next action */ }
  }, 4000);
}

// ------------------------------------------------------------------ stock
async function screenStock() {
  const data = await api('/stock');
  const html = `<div class="strip"><span class="stat">مواد <b>${data.stock.length}</b></span>
    <span class="stat">قيمة المخزون <b>${money(data.total_value)}</b></span>
    <span class="stat">قرب يخلص <b>${data.stock.filter((x) => x.low).length}</b></span>
    <div class="spacer"></div><button class="btn lime" data-act="new-stock">مادة جديدة</button>
    <span style="font-size:11.5px;font-weight:700">كليك يمين للتعديل أو حركة مخزون</span></div>
  <div class="page"><div class="panel"><h3>المواد الخام</h3>
    <div class="grid-hd olist-hd" style="grid-template-columns:1fr 100px 100px 110px 120px 90px"><span>المادة</span><span>الكمية</span><span>الوحدة</span><span>سعر الوحدة</span><span>القيمة</span><span>الحد الأدنى</span></div>
    ${data.stock.map((x) => `<div class="olist-row" style="grid-template-columns:1fr 100px 100px 110px 120px 90px" data-entity="stock:${x.id}" data-stock="${x.id}">
      <span style="font-weight:700">${esc(x.name)}${x.low ? ' <span style="color:#D8232B;font-size:10px">قرب يخلص</span>' : ''}</span>
      <span class="num" style="color:${x.low ? '#D8232B' : '#1F2430'};font-weight:700">${x.qty}</span>
      <span>${esc(x.unit)}</span><span class="num">${money(x.cost)}</span><span class="num">${money(x.value)}</span>
      <span class="num">${x.min_qty}</span></div>`).join('')}
  </div></div>`;
  mountShell(html, '#/buy');
  document.querySelector('[data-act="new-stock"]').onclick = () => stockModal(null);
}

function stockModal(x) {
  formModal({
    title: x ? 'تعديل ' + x.name : 'مادة جديدة',
    fields: [
      { key: 'name', label: 'الاسم' },
      { key: 'unit', label: 'الوحدة' },
      { key: 'min_qty', label: 'الحد الأدنى للصنف', type: 'number' },
      ...(x ? [{ key: 'qty', label: 'الكمية', type: 'number' }] : [{ key: 'opening_qty', label: 'الرصيد الافتتاحي', type: 'number' }]),
      { key: 'min_qty', label: 'الحد الأدنى', type: 'number' },
      { key: 'cost', label: 'سعر الوحدة', type: 'number' },
    ],
    values: x || { unit: 'كجم', opening_qty: 0, min_qty: 0, cost: 0 },
    onSubmit: async (v) => {
      if (x) await api('/stock/' + x.id, { method: 'PATCH', body: v });
      else await api('/stock', { method: 'POST', body: v });
      toast('اتحفظ'); screenStock();
    },
  });
}

function stockMove(x, sign) {
  formModal({
    title: (sign > 0 ? 'إضافة كمية — ' : 'خصم كمية — ') + x.name,
    fields: [{ key: 'qty', label: 'الكمية (' + x.unit + ')', type: 'number' }],
    values: { qty: 1 },
    onSubmit: async (v) => {
      await api('/stock/' + x.id + '/move', { method: 'POST', body: { qty: Math.abs(Number(v.qty)) * sign, kind: sign > 0 ? 'purchase' : 'waste' } });
      toast('اتسجلت الحركة'); screenStock();
    },
  });
}

// ------------------------------------------------------------------ recipe
async function recipeModal(itemId) {
  const r = await api('/recipes/' + itemId);
  const root = $('#modal-root');
  let rows = r.lines.map((l) => ({ stock_item_id: l.stock_item_id, qty: l.qty }));
  const stockOptions = () => r.stock_items.map((s) => ({ value: s.id, label: `${s.name} (${s.unit}) — ${money(s.cost)}` }));
  const draw = () => {
    const cost = rows.reduce((a, l) => {
      const s = r.stock_items.find((x) => x.id === Number(l.stock_item_id));
      return a + (s ? Number(l.qty) * Number(s.cost) : 0);
    }, 0);
    const profit = r.item.price - cost;
    root.innerHTML = `<div class="overlay"><div class="modal" style="width:620px">
      <header><h2>وصفة ${esc(r.item.name)}</h2><button class="x" data-close>×</button></header>
      <div class="body">
        <div style="display:flex;gap:10px;margin-bottom:12px">
          <div style="flex:1;background:#F4F5F8;border:1px solid #D9DCE6;border-radius:8px;padding:8px 10px"><div style="font-size:11px;color:#6B7280">سعر البيع</div><b style="font-size:16px">${money(r.item.price)}</b></div>
          <div style="flex:1;background:#F4F5F8;border:1px solid #D9DCE6;border-radius:8px;padding:8px 10px"><div style="font-size:11px;color:#6B7280">التكلفة</div><b style="font-size:16px">${money(cost)}</b></div>
          <div style="flex:1;background:#EAF7EF;border:1px solid #B7E0C7;border-radius:8px;padding:8px 10px"><div style="font-size:11px;color:#2E7D4F">الربح</div><b style="font-size:16px;color:#2E9E5B">${money(profit)}</b></div>
          <div style="flex:1;background:#F4F5F8;border:1px solid #D9DCE6;border-radius:8px;padding:8px 10px"><div style="font-size:11px;color:#6B7280">الهامش</div><b style="font-size:16px">${r.item.price ? Math.round(profit / r.item.price * 1000) / 10 : 0}%</b></div>
        </div>
        <div class="grid-hd" style="grid-template-columns:1fr 120px 110px 34px"><span>المادة</span><span>الكمية</span><span>التكلفة</span><span></span></div>
        <div id="rc-rows">${rows.map((l, idx) => {
          const s = r.stock_items.find((x) => x.id === Number(l.stock_item_id));
          return `<div class="olist-row" style="grid-template-columns:1fr 120px 110px 34px">
            <select data-ri="${idx}" style="padding:5px;border:1px solid #D9DCE6;border-radius:5px">${stockOptions().map((o) => `<option value="${o.value}" ${String(o.value) === String(l.stock_item_id) ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</select>
            <input data-rq="${idx}" value="${l.qty}" style="padding:5px;border:1px solid #D9DCE6;border-radius:5px;text-align:center">
            <span class="num">${s ? money(Number(l.qty) * Number(s.cost)) : '—'}</span>
            <span data-rd="${idx}" style="cursor:pointer;color:#D8232B;font-weight:800;text-align:center">×</span></div>`;
        }).join('') || '<div class="empty">مفيش مواد — ضيف المادة الأول</div>'}</div>
        <div style="display:flex;gap:8px;margin-top:10px">
          <button class="btn ghost" id="rc-add">${ICON.plus} ضيف مادة</button>
          <span style="font-size:11.5px;color:#6B7280;align-self:center">${r.portions_left != null ? 'المخزون يكفي ' + r.portions_left + ' حصة' : ''}</span>
        </div>
      </div>
      <div class="foot"><button class="btn green" id="rc-save">حفظ الوصفة</button><button class="btn ghost" data-close>إلغاء</button></div>
    </div></div>`;
    root.querySelectorAll('[data-close]').forEach((b) => b.onclick = () => { root.innerHTML = ''; });
    root.querySelectorAll('[data-ri]').forEach((el2) => el2.onchange = () => { rows[Number(el2.dataset.ri)].stock_item_id = Number(el2.value); draw(); });
    root.querySelectorAll('[data-rq]').forEach((el2) => el2.onchange = () => { rows[Number(el2.dataset.rq)].qty = Number(el2.value); draw(); });
    root.querySelectorAll('[data-rd]').forEach((el2) => el2.onclick = () => { rows.splice(Number(el2.dataset.rd), 1); draw(); });
    $('#rc-add').onclick = () => { rows.push({ stock_item_id: r.stock_items[0] && r.stock_items[0].id, qty: 1 }); draw(); };
    $('#rc-save').onclick = async () => {
      try {
        await api('/recipes/' + itemId, { method: 'PUT', body: { lines: rows } });
        itemCache = {};
        root.innerHTML = '';
        toast('الوصفة اتحدثت والتكلفة اتحسبت');
        go(location.hash);
      } catch (e) { toast(e.message, true); }
    };
  };
  draw();
}


// ------------------------------------------------------------------ modifiers editor
async function modifiersModal(itemId, itemName) {
  const root = $('#modal-root');
  const draw = async () => {
    const { groups } = await api('/items/' + itemId + '/modifiers');
    root.innerHTML = `<div class="overlay"><div class="modal" style="width:600px">
      <header><h2>إضافات ${esc(itemName)}</h2><button class="x" data-close>×</button></header>
      <div class="body">
        ${groups.map((g) => `<div class="panel" style="margin-bottom:10px" data-entity="modifier_group:${g.id}">
          <h3 style="display:flex;align-items:center;gap:8px">${esc(g.name)}
            <span style="font-weight:600;font-size:11px;color:#6B7280">${g.required ? 'إجباري' : 'اختياري'} · أقصى ${g.max_select}</span>
            <span style="margin-inline-start:auto;display:flex;gap:6px">
              <button class="btn ghost" data-gedit="${g.id}" style="padding:2px 8px;font-size:11px">تعديل</button>
              <button class="btn ghost" data-gdel="${g.id}" style="padding:2px 8px;font-size:11px;color:#D8232B">حذف</button>
            </span></h3>
          ${g.options.map((o) => `<div class="kv" data-entity="modifier:${o.id}"><span>${esc(o.name)}</span>
            <span style="display:flex;gap:8px;align-items:center"><b>${o.price ? '+' + money(o.price) : 'مجاناً'}</b>
              <button class="btn ghost" data-oedit="${o.id}" style="padding:1px 7px;font-size:10.5px">تعديل</button>
              <button class="btn ghost" data-odel="${o.id}" style="padding:1px 7px;font-size:10.5px;color:#D8232B">حذف</button></span></div>`).join('') || '<div class="empty">مفيش اختيارات</div>'}
          <div style="padding:8px"><button class="btn ghost" data-oadd="${g.id}" style="padding:4px 9px;font-size:11.5px">${ICON.plus} اختيار جديد</button></div>
        </div>`).join('') || '<div class="empty">مفيش إضافات للصنف ده</div>'}
        <button class="btn lime" id="g-add" style="width:100%;justify-content:center">${ICON.plus} مجموعة إضافات جديدة</button>
      </div>
      <div class="foot"><button class="btn ghost" data-close>إغلاق</button></div>
    </div></div>`;
    root.querySelectorAll('[data-close]').forEach((b) => b.onclick = () => { root.innerHTML = ''; });
    $('#g-add').onclick = () => formModal({
      title: 'مجموعة إضافات', fields: [{ key: 'name', label: 'اسم المجموعة' }, { key: 'required', label: 'إجباري', type: 'check', hint: 'العميل لازم يختار' }, { key: 'max_select', label: 'أقصى عدد اختيارات', type: 'number' }],
      values: { name: '', required: 0, max_select: 1 },
      onSubmit: async (v) => { await api('/modifier-groups', { method: 'POST', body: { ...v, item_id: itemId } }); itemCache = {}; modifiersModal(itemId, itemName); },
    });
    root.querySelectorAll('[data-gedit]').forEach((b) => b.onclick = () => {
      const g = groups.find((x) => x.id === Number(b.dataset.gedit));
      formModal({ title: 'تعديل ' + g.name, fields: [{ key: 'name', label: 'الاسم' }, { key: 'max_select', label: 'أقصى اختيارات', type: 'number' }], values: g,
        onSubmit: async (v) => { await api('/modifier-groups/' + g.id, { method: 'PATCH', body: v }); modifiersModal(itemId, itemName); } });
    });
    root.querySelectorAll('[data-gdel]').forEach((b) => b.onclick = async () => {
      if (!confirm('حذف المجموعة واختياراتها؟')) return;
      await api('/modifier-groups/' + b.dataset.gdel, { method: 'DELETE' }); itemCache = {}; modifiersModal(itemId, itemName);
    });
    root.querySelectorAll('[data-oadd]').forEach((b) => b.onclick = () => formModal({
      title: 'اختيار جديد', fields: [{ key: 'name', label: 'الاسم' }, { key: 'price', label: 'السعر الإضافي', type: 'number' }], values: { name: '', price: 0 },
      onSubmit: async (v) => { await api('/modifiers', { method: 'POST', body: { ...v, group_id: Number(b.dataset.oadd) } }); itemCache = {}; modifiersModal(itemId, itemName); },
    }));
    root.querySelectorAll('[data-oedit]').forEach((b) => b.onclick = () => {
      const o = groups.flatMap((g) => g.options).find((x) => x.id === Number(b.dataset.oedit));
      formModal({ title: 'تعديل ' + o.name, fields: [{ key: 'name', label: 'الاسم' }, { key: 'price', label: 'السعر', type: 'number' }], values: o,
        onSubmit: async (v) => { await api('/modifiers/' + o.id, { method: 'PATCH', body: v }); modifiersModal(itemId, itemName); } });
    });
    root.querySelectorAll('[data-odel]').forEach((b) => b.onclick = async () => {
      await api('/modifiers/' + b.dataset.odel, { method: 'DELETE' }); itemCache = {}; modifiersModal(itemId, itemName);
    });
  };
  await draw();
}

// ------------------------------------------------------------------ profit
async function screenProfit() {
  const p = await api('/profit?days=30');
  const html = `<div class="strip"><span class="stat">آخر ٣٠ يوم</span>
    <span class="stat">مبيعات <b>${money(p.totals.revenue)}</b></span>
    <span class="stat">تكلفة <b>${money(p.totals.cost)}</b></span>
    <span class="stat" style="background:#EAF7EF">ربح <b style="color:#2E9E5B">${money(p.totals.profit)}</b></span>
    ${p.missing_recipe ? `<span class="stat" style="background:#FFF3D6">${p.missing_recipe} صنف من غير وصفة</span>` : ''}
    <div class="spacer"></div><button class="btn amber" data-act="refresh">تحديث</button></div>
  <div class="page"><div class="panel"><h3>الربح لكل صنف (قبل الخدمة والضريبة)</h3>
    <div class="grid-hd olist-hd" style="grid-template-columns:1fr 80px 110px 110px 120px 90px"><span>الصنف</span><span>اتباع</span><span>مبيعات</span><span>تكلفة</span><span>ربح</span><span>هامش</span></div>
    ${p.items.map((i) => `<div class="olist-row" style="grid-template-columns:1fr 80px 110px 110px 120px 90px" data-entity="item:${i.item_id}">
      <span style="font-weight:700">${esc(i.name)}${i.has_recipe ? '' : ' <span style="color:#B8860B;font-size:10px">من غير وصفة</span>'}</span>
      <span class="num">${i.qty}</span><span class="num">${money(i.revenue)}</span><span class="num">${money(i.cost)}</span>
      <span class="num" style="color:${i.profit >= 0 ? '#2E9E5B' : '#D8232B'};font-weight:800">${money(i.profit)}</span>
      <span class="num">${i.margin}%</span></div>`).join('') || '<div class="empty">مفيش مبيعات مدفوعة في الفترة دي</div>'}
  </div></div>`;
  mountShell(html, '#/profit');
  document.querySelector('[data-act="refresh"]').onclick = () => screenProfit();
}

// ------------------------------------------------------------------ reports
async function screenReports() {
  const range = S.reportRange || 'today';
  const today = new Date();
  const pad = (x) => String(x).padStart(2, '0');
  const day = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
  const from = range === 'today' ? day + ' 00:00:00' : range === '7' ? shiftDays(7) : shiftDays(30);
  const q = `?from=${encodeURIComponent(from)}&to=${encodeURIComponent(day + ' 23:59:59')}`;
  const [sum, items, hours, closings, exp] = await Promise.all([
    api('/reports/summary' + q), api('/reports/items' + q), api('/reports/hours?date=' + day), api('/closings'), api('/expenses?date=' + day),
  ]);
  const maxHour = Math.max(1, ...hours.hours.map((h) => h.total));
  const payAr = { cash: 'كاش', card: 'فيزا', wallet: 'محفظة', credit: 'آجل' };
  const typeAr = { dine_in: 'صالة', takeaway: 'تيك أواي', delivery: 'دليفري', pickup: 'استلام' };
  const html = `<div class="strip">
    <button class="btn ghost" data-range="today" style="${range === 'today' ? 'background:#1F2430;color:#fff' : ''}">اليوم</button>
    <button class="btn ghost" data-range="7" style="${range === '7' ? 'background:#1F2430;color:#fff' : ''}">٧ أيام</button>
    <button class="btn ghost" data-range="30" style="${range === '30' ? 'background:#1F2430;color:#fff' : ''}">٣٠ يوم</button>
    <div class="spacer"></div>
    <button class="btn ghost" data-act="print">${ICON.printer} طباعة التقرير</button>
    <button class="btn green" data-act="close-day">إغلاق اليوم</button>
  </div>
  <div class="page">
    <div class="kpis">
      ${[['المبيعات', money(sum.total), '#1F2430'], ['عدد الفواتير', sum.orders, '#1F2430'], ['متوسط الفاتورة', money(sum.avg_ticket), '#1F2430'],
         ['الخدمة', money(sum.service), '#484283'], ['الضريبة', money(sum.tax), '#484283'], ['الخصم', money(sum.discount), '#D8232B']]
        .map(([l, v, c]) => `<div class="kpi"><span>${l}</span><b style="color:${c}">${v}</b></div>`).join('')}
    </div>
    <div class="grid2" style="margin-top:12px">
      <div class="panel"><h3>المبيعات على مدار اليوم</h3>
        <div class="bars">${hours.hours.map((h) => `<div class="bar"><span class="v">${h.total ? money(h.total) : ''}</span>
          <div class="col"><i style="height:${Math.round(h.total / maxHour * 100)}%"></i></div><span class="h">${h.hour}</span></div>`).join('')}</div>
      </div>
      <div>
        <div class="panel" style="margin-bottom:12px"><h3>حسب طريقة الدفع</h3>
          ${sum.by_method.length ? sum.by_method.map((m) => `<div class="kv"><span>${payAr[m.method] || m.method}</span><b>${money(m.amount)}</b></div>`).join('') : '<div class="empty">مفيش مدفوعات</div>'}
          ${sum.by_method.length ? `<div class="kv" style="background:#F4F5F8"><span><b>الإجمالي</b></span><b>${money(sum.by_method.reduce((a, b) => a + b.amount, 0))}</b></div>` : ''}
        </div>
        <div class="panel"><h3>حسب نوع الطلب</h3>
          ${sum.by_type.length ? sum.by_type.map((t) => `<div class="kv"><span>${typeAr[t.type] || t.type} (${t.orders})</span><b>${money(t.total)}</b></div>`).join('') : '<div class="empty">مفيش طلبات</div>'}
        </div>
      </div>
    </div>
    <div class="panel" style="margin-top:12px"><h3>الأصناف الأكثر بيعاً</h3>
      <div class="grid-hd olist-hd" style="grid-template-columns:1fr 80px 110px 110px 110px"><span>الصنف</span><span>اتباع</span><span>مبيعات</span><span>تكلفة</span><span>ربح</span></div>
      ${items.items.slice(0, 10).map((i) => `<div class="olist-row" style="grid-template-columns:1fr 80px 110px 110px 110px" data-entity="item:${i.item_id}">
        <span style="font-weight:700">${esc(i.name)}</span><span class="num">${i.qty}</span><span class="num">${money(i.revenue)}</span>
        <span class="num">${money(i.cost)}</span><span class="num" style="color:#2E9E5B;font-weight:800">${money(i.profit)}</span></div>`).join('') || '<div class="empty">مفيش مبيعات في الفترة دي</div>'}
    </div>
    <div class="panel" style="margin-top:12px"><h3>مصروفات اليوم
        <span style="margin-inline-start:auto;font-size:11px;color:#6B7280">كليك يمين على أي مصروف = تعديل / حذف</span>
        <button class="btn ghost" data-act="new-expense" style="margin-inline-start:8px;padding:3px 9px;font-size:11px">+ مصروف</button></h3>
      ${exp.expenses.length ? exp.expenses.map((x) => `<div class="kv" data-entity="expense:${x.id}" style="cursor:context-menu">
        <span>${esc((x.at || '').slice(11, 16))} · ${esc(x.category || 'مصروف')}${x.note ? ' — ' + esc(x.note) : ''}${x.active ? '' : ' <span style="color:#B4242B;font-size:10.5px">مؤرشف</span>'}</span>
        <b style="color:#D8232B">${money(x.amount)}</b></div>`).join('') || '<div class="empty">مفيش مصروفات النهاردة</div>' : ''}
      ${exp.expenses.length ? `<div class="kv" style="background:#F4F5F8"><span><b>الإجمالي</b></span><b>${money(exp.expenses.filter((x) => x.active !== 0).reduce((a, b) => a + Number(b.amount), 0))}</b></div>` : ''}
    </div>
    ${closings.closings.length ? `<div class="panel" id="closings-panel" style="margin-top:12px"><h3>آخر الإغلاقات</h3>
      ${closings.closings.slice(0, 4).map((c) => `<div class="kv"><span>${esc((c.at || '').slice(0, 16))} · ${c.kind === 'shift' ? 'وردية' : 'يوم'}</span>
        <span>متوقع <b>${money(c.data ? c.data.expected_cash : 0)}</b> · موجود <b>${money(c.data ? c.data.counted_cash : 0)}</b>
        · <b style="color:${c.data && Math.abs(c.data.difference) > 0.01 ? '#D8232B' : '#2E9E5B'}">${c.data && Math.abs(c.data.difference) > 0.01 ? (c.data.difference < 0 ? `ناقص ${money(Math.abs(c.data.difference))}` : `زيادة ${money(c.data.difference)}`) : 'مظبوط'}</b></span></div>`).join('')}
    </div>` : ''}
  </div>`;
  mountShell(html, '#/reports');
  document.querySelectorAll('[data-range]').forEach((b) => b.onclick = () => { S.reportRange = b.dataset.range; screenReports(); });
  document.querySelector('[data-act="print"]').onclick = async () => {
    const r = await fetch('/api/reports/print', { method: 'POST', headers: { 'content-type': 'application/json', 'x-token': S.token },
      body: JSON.stringify({ from, to: day + ' 23:59:59' }) }).then((x) => x.json());
    toastPrint(r);
  };
  const newExp = document.querySelector('[data-act="new-expense"]');
  if (newExp) newExp.onclick = () => formModal({
    title: 'مصروف نقدي',
    fields: [{ key: 'category', label: 'البند' }, { key: 'amount', label: 'المبلغ', type: 'number' }, { key: 'note', label: 'ملاحظات' }],
    values: { category: 'مصروف', amount: 0 },
    onSubmit: async (v) => { await api('/expenses', { method: 'POST', body: v }); toast('المصروف اتسجل'); screenReports(); },
  });
  document.querySelector('[data-act="close-day"]').onclick = async () => {
    const pv = await api('/closings/preview');
    formModal({
      title: pv.kind === 'shift' ? 'إغلاق الوردية' : 'إغلاق اليوم',
      fields: [
        { key: 'expected', type: 'info', label: 'المتوقع في الدرج',
          value: `<b>${money(pv.expected_cash)}</b> <span style="color:#6B7280">(افتتاحي ${money(pv.opening_cash)} + كاش ${money(pv.cash_sales)})</span>` },
        { key: 'countedCash', label: 'النقدية الموجودة في الدرج', type: 'number' },
        { key: 'diff', type: 'info', label: 'الفرق', value: '<b id="cl-diff" style="color:#6B7280">—</b>' },
      ],
      values: { countedCash: 0 },
      submitLabel: 'إغلاق وحفظ',
      onSubmit: async (v) => {
        const r = await api('/closings', { method: 'POST', body: v });
        const d = r.closing.data;
        const gap = Math.abs(d.difference) > 0.01 ? (d.difference < 0 ? `ناقص ${money(Math.abs(d.difference))}` : `زيادة ${money(d.difference)}`) : 'مظبوط';
        toast(`اتقفل. متوقع ${money(d.expected_cash)} · موجود ${money(d.counted_cash)} · ${gap}`, Math.abs(d.difference) > 0.01);
        await boot();
        await screenReports();
        const panel = document.querySelector('#closings-panel');
        if (panel) { panel.classList.add('flash'); panel.scrollIntoView({ block: 'center' }); }
      },
    });
    const ci = document.querySelector('#modal-root [data-f="countedCash"]');
    const showDiff = () => {
      const d = Math.round((Number(ci.value || 0) - pv.expected_cash) * 100) / 100;
      const el = document.querySelector('#cl-diff');
      if (el) { el.textContent = money(d); el.style.color = Math.abs(d) > 0.01 ? '#D8232B' : '#2E9E5B'; }
    };
    ci.oninput = showDiff; showDiff();
  };
}

function shiftDays(n) {
  const d = new Date(Date.now() - (n - 1) * 86400000);
  const pad = (x) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} 00:00:00`;
}

// ------------------------------------------------------------------ purchases
async function screenPurchases() {
  const [sup, pur, stock] = await Promise.all([api('/suppliers'), api('/purchases'), api('/stock')]);
  let lines = [{ stock_item_id: stock.stock[0] && stock.stock[0].id, qty: 1, unit_cost: stock.stock[0] ? stock.stock[0].cost : 0 }];
  const html = `<div class="strip"><span class="stat">موردين <b>${sup.suppliers.length}</b></span>
    <span class="stat">فواتير شراء <b>${pur.purchases.length}</b></span>
    <div class="spacer"></div><button class="btn lime" data-act="new-supplier">مورد جديد</button></div>
  <div class="page"><div class="grid2">
    <div class="panel"><h3>فاتورة شراء جديدة</h3>
      <div style="padding:10px">
        <div class="form-row"><label>المورد</label><select id="pu-sup">${sup.suppliers.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select></div>
        <div class="form-row"><label>رقم الفاتورة</label><input id="pu-no" placeholder="اختياري"></div>
        <div id="pu-lines" style="margin-top:8px"></div>
        <div style="display:flex;gap:8px;margin-top:8px">
          <button class="btn ghost" id="pu-add">${ICON.plus} ضيف مادة</button>
          <div style="flex:1"></div>
          <b style="align-self:center" id="pu-total">الإجمالي 0.00</b>
          <button class="btn green" id="pu-save">حفظ الفاتورة</button>
        </div>
      </div>
    </div>
    <div class="panel"><h3>آخر فواتير الشراء <span style="margin-inline-start:auto;font-size:11px;color:#6B7280">كليك يمين = تعديل / أرشفة</span></h3>
      ${pur.purchases.length ? pur.purchases.map((x) => `<div class="kv" data-entity="purchase:${x.id}" style="cursor:context-menu"><span>${esc((x.at || '').slice(0, 10))} · ${esc(x.supplier_name || '—')}
        ${x.status === 'reversed' ? '<span style="color:#B4242B;font-size:10.5px">معكوسة</span>' : ''}</span><b>${money(x.total)}</b></div>`).join('') : '<div class="empty">مفيش فواتير</div>'}
      <div style="border-top:1px solid #EDEFF4;margin-top:8px;padding-top:8px">
        <div style="font-weight:800;font-size:12px;margin-bottom:4px">الموردين</div>
        ${sup.suppliers.length ? sup.suppliers.map((x) => `<div class="kv" data-entity="supplier:${x.id}" style="cursor:context-menu"><span>${esc(x.name)}${x.active ? '' : ' <span style="color:#B4242B;font-size:10.5px">مؤرشف</span>'}</span><b class="ltr" style="font-size:11px">${esc(x.phone || '—')}</b></div>`).join('') : '<div class="empty">مفيش موردين</div>'}
      </div>
    </div>
  </div></div>`;
  mountShell(html, '#/purchases');
  const totalOf = () => lines.reduce((a, l) => a + Number(l.qty) * Number(l.unit_cost), 0);
  const drawLines = () => {
    $('#pu-lines').innerHTML = `<div class="grid-hd" style="grid-template-columns:1fr 90px 100px 34px"><span>المادة</span><span>الكمية</span><span>سعر الوحدة</span><span></span></div>
      ${lines.map((l, i) => `<div class="olist-row" style="grid-template-columns:1fr 90px 100px 34px">
        <select data-li="${i}" style="padding:5px;border:1px solid #D9DCE6;border-radius:5px">${stock.stock.map((s) => `<option value="${s.id}" ${String(s.id) === String(l.stock_item_id) ? 'selected' : ''}>${esc(s.name)} (${esc(s.unit)})</option>`).join('')}</select>
        <input data-lq="${i}" value="${l.qty}" style="padding:5px;border:1px solid #D9DCE6;border-radius:5px;text-align:center">
        <input data-lc="${i}" value="${l.unit_cost}" style="padding:5px;border:1px solid #D9DCE6;border-radius:5px;text-align:center">
        <span data-ld="${i}" style="cursor:pointer;color:#D8232B;font-weight:800;text-align:center">×</span></div>`).join('')}`;
    $('#pu-total').textContent = 'الإجمالي ' + money(totalOf());
    document.querySelectorAll('[data-li]').forEach((e2) => e2.onchange = () => { lines[Number(e2.dataset.li)].stock_item_id = Number(e2.value); drawLines(); });
    document.querySelectorAll('[data-lq]').forEach((e2) => e2.onchange = () => { lines[Number(e2.dataset.lq)].qty = Number(e2.value); drawLines(); });
    document.querySelectorAll('[data-lc]').forEach((e2) => e2.onchange = () => { lines[Number(e2.dataset.lc)].unit_cost = Number(e2.value); drawLines(); });
    document.querySelectorAll('[data-ld]').forEach((e2) => e2.onclick = () => { lines.splice(Number(e2.dataset.ld), 1); drawLines(); });
  };
  drawLines();
  $('#pu-add').onclick = () => { lines.push({ stock_item_id: stock.stock[0] && stock.stock[0].id, qty: 1, unit_cost: 0 }); drawLines(); };
  $('#pu-save').onclick = async () => {
    try {
      await api('/purchases', { method: 'POST', body: { supplier_id: Number($('#pu-sup').value), invoice_no: $('#pu-no').value, lines } });
      toast('الفاتورة اتسجلت والمخزون زاد');
      screenPurchases();
    } catch (e) { toast(e.message, true); }
  };
  document.querySelector('[data-act="new-supplier"]').onclick = () => formModal({
    title: 'مورد جديد', fields: [{ key: 'name', label: 'الاسم' }, { key: 'phone', label: 'التليفون' }, { key: 'notes', label: 'ملاحظات' }], values: {},
    onSubmit: async (v) => { await api('/suppliers', { method: 'POST', body: v }); toast('اتضاف'); screenPurchases(); },
  });
}

// ------------------------------------------------------------------ home dashboard
async function screenHome() {
  const d = await api('/dashboard');
  const filter = S.homeFilter || null;
  const list = filter ? await api('/dashboard/list?of=' + filter) : null;
  const c = d.counts, t = d.today;
  const card = (key, label, value, color) => `<button class="dash" data-filter="${key}" style="${filter === key ? 'outline:3px solid #F2C230' : ''}">
    <span>${label}</span><b style="color:${color}">${value}</b></button>`;
  const typeAr = { dine_in: 'صالة', takeaway: 'تيك اواي', delivery: 'دليفري', pickup: 'استلام' };
  const listTitle = { unpaid: 'طلبات غير مدفوعة', pending: 'طلبات معلّقة', deleted: 'طلبات محذوفة النهاردة', complaints: 'شكاوى مفتوحة', new_customers: 'عملاء جدد النهاردة', riders: 'درايفرز متاحين' };
  const rows = () => {
    if (!list) return '';
    if (!list.rows.length) return '<div class="empty">مفيش حاجة في القائمة دي</div>';
    if (filter === 'complaints') return list.rows.map((r) => `<div class="kv" data-entity="complaint:${r.id}"><span><b>${esc(r.name || 'بدون اسم')}</b> · ${esc((r.at || '').slice(0, 16))}<br><span style="color:#6B7280;font-size:11.5px">${esc(r.text)}</span></span>
      <b style="color:${r.status === 'open' ? '#D8232B' : '#2E9E5B'}">${r.status === 'open' ? 'مفتوحة' : 'اتقفلت'}</b></div>`).join('');
    if (filter === 'new_customers') return list.rows.map((r) => `<div class="kv" data-entity="customer:${r.id}"><span><b>${esc(r.name || 'بدون اسم')}</b> · ${num(r.phone || '')}</span><b>${r.points} نقطة</b></div>`).join('');
    if (filter === 'riders') return list.rows.map((r) => `<div class="kv" data-entity="driver:${r.id}"><span><b>${esc(r.name)}</b> · ${num(r.phone || '')}</span><span>${esc(r.zone_name || 'كل المناطق')}</span></div>`).join('');
    return list.rows.map((r) => `<div class="kv" data-entity="order:${r.id}" style="cursor:pointer"><span><b>#${esc(r.number)}</b> · ${esc(r.customer_name || r.table_name || typeAr[r.type] || r.type)}<br>
      <span style="color:#6B7280;font-size:11.5px">${esc((r.created_at || '').slice(0, 16))} · ${esc(typeAr[r.type] || r.type)}</span></span><b>${money(r.total)}</b></div>`).join('');
  };
  const html = `<div class="strip"><span class="stat">النهارده <b>${esc(d.day)}</b></span>
    <span class="stat">فواتير <b>${t.orders}</b></span>
    <div class="spacer"></div>
    <button class="btn ghost" data-act="refresh">${ICON.orders} تحديث</button>
    <button class="btn lime" data-act="new-expense">${ICON.plus} مصروف نقدي</button>
    <button class="btn ghost" data-act="new-complaint">${ICON.plus} شكوى</button>
  </div>
  <div class="page">
    <div class="dash-grid">
      ${card('unpaid', 'غير مدفوعة', c.unpaid, '#1F2430')}
      ${card('pending', 'معلّقة', c.pending, '#484283')}
      ${card('deleted', 'محذوفة', c.deleted, '#D8232B')}
      ${card('complaints', 'شكاوى', c.complaints, '#D8232B')}
      ${card('new_customers', 'عملاء جدد', c.new_customers, '#2E9E5B')}
      ${card('riders', 'درايفرز متاحين', c.riders, '#2E9E5B')}
    </div>
    <div class="grid2" style="margin-top:12px">
      <div class="panel"><h3>حركة النهاردة</h3>
        <div class="kv"><span>مبيعات محصّلة</span><b>${money(t.sales)}</b></div>
        <div class="kv"><span>كاش في الدرج</span><b>${money(t.cash)}</b></div>
        <div class="kv"><span>بيع آجل</span><b style="color:#D8232B">${money(t.credit)}</b></div>
        <div class="kv"><span>تحصيل من الآجل</span><b style="color:#2E9E5B">${money(t.credit_settled)}</b></div>
        <div class="kv"><span>مشتريات</span><b>${money(t.purchases)}</b></div>
        <div class="kv"><span>مصروف نقدي</span><b style="color:#D8232B">${money(t.expenses)}</b></div>
      </div>
      <div class="panel"><h3>الوردية</h3>
        ${t.shift_open
    ? `<div class="kv"><span>وردية مفتوحة من</span><b>${esc((t.shift_open.at || '').slice(11, 16))}</b></div>
             <div class="kv"><span>نقدية افتتاحية</span><b>${money(t.shift_open.opening_cash)}</b></div>`
    : '<div class="kv"><span>الوردية</span><b style="color:#D8232B">مقفولة</b></div>'}
        <div class="kv"><span>ورديات مقفولة النهاردة</span><b>${t.shifts_closed}</b></div>
        <div style="padding:10px;display:flex;gap:6px">
          ${t.shift_open ? '<button class="btn ghost" data-act="close-shift">إغلاق الوردية</button>' : '<button class="btn green" data-act="open-shift">فتح وردية</button>'}
          <button class="btn ghost" data-act="reports">التقارير</button>
        </div>
      </div>
    </div>
    <div class="panel" style="margin-top:12px"><h3>${filter ? esc(listTitle[filter] || '') : 'اختار عدّاد من فوق تشوف قائمته'}</h3>
      ${rows()}
    </div>
  </div>`;
  mountShell(html, '#/home');
  document.querySelector('[data-act="refresh"]').onclick = () => screenHome();
  document.querySelector('[data-act="reports"]').onclick = () => go('#/reports');
  document.querySelectorAll('[data-filter]').forEach((b) => b.onclick = () => {
    S.homeFilter = S.homeFilter === b.dataset.filter ? null : b.dataset.filter;
    screenHome();
  });
  document.querySelectorAll('[data-entity^="order:"]').forEach((r) => r.onclick = async () => {
    S.order = (await api('/orders/' + r.dataset.entity.split(':')[1])).order;
    go('#/pos');
  });
  document.querySelector('[data-act="new-expense"]').onclick = () => formModal({
    title: 'مصروف نقدي',
    fields: [{ key: 'amount', label: 'المبلغ', type: 'number' }, { key: 'category', label: 'النوع' }, { key: 'note', label: 'ملاحظات' }],
    values: { category: 'مصروف' },
    onSubmit: async (v) => { await api('/expenses', { method: 'POST', body: v }); toast('المصروف اتسجل'); screenHome(); },
  });
  document.querySelector('[data-act="new-complaint"]').onclick = () => formModal({
    title: 'شكوى جديدة',
    fields: [{ key: 'name', label: 'اسم العميل' }, { key: 'phone', label: 'التليفون' }, { key: 'text', label: 'الشكوى', type: 'textarea' }],
    values: {},
    onSubmit: async (v) => { await api('/complaints', { method: 'POST', body: v }); toast('الشكوى اتسجلت'); screenHome(); },
  });
  const os = document.querySelector('[data-act="open-shift"]');
  if (os) os.onclick = () => formModal({
    title: 'فتح وردية', fields: [{ key: 'openingCash', label: 'النقدية الافتتاحية', type: 'number' }], values: { openingCash: 0 },
    onSubmit: async (v) => { await api('/shifts/open', { method: 'POST', body: v }); await boot(); toast('الوردية اتفتحت'); screenHome(); },
  });
  const cs = document.querySelector('[data-act="close-shift"]');
  if (cs) cs.onclick = () => go('#/reports');
}

// ------------------------------------------------------------------ customers & loyalty
async function screenCustomers() {
  const q = S.custQuery || '';
  const all = !!S.custAll;
  const data = await api('/customers?all=' + (all ? '1' : '0') + (q ? '&q=' + encodeURIComponent(q) : ''));
  const html = `<div class="strip">
    <span class="stat">عملاء <b>${data.customers.length}</b></span>
    <div class="spacer"></div>
    <input id="cust-q" placeholder="دور بالاسم أو التليفون" value="${esc(q)}" style="width:230px;padding:6px 8px;border-radius:6px;border:1px solid #D9DCE6">
    <button class="btn ${all ? 'green' : 'ghost'}" data-act="show-archived">${all ? 'كل العملاء' : 'المؤرشفين'}</button>
    <button class="btn lime" data-act="new-customer">${ICON.plus} عميل جديد</button>
  </div>
  <div class="page"><div class="panel"><h3>العملاء والولاء</h3>
    <div class="grid-hd" style="grid-template-columns:1fr 130px 80px 100px 70px 140px 30px"><span>الاسم</span><span>التليفون</span><span>نقاط</span><span>رصيد آجل</span><span>فواتير</span><span>آخر زيارة</span><span></span></div>
    ${data.customers.length ? data.customers.map((c) => `<div class="olist-row" style="grid-template-columns:1fr 130px 80px 100px 70px 140px 30px;${c.active ? '' : 'opacity:.6'}" data-entity="customer:${c.id}">
      <span style="font-weight:700">${esc(c.name || 'بدون اسم')}${c.active ? '' : ' <span style="color:#B4242B;font-size:10.5px">مؤرشف</span>'}</span>
      <span class="num ltr">${esc(c.phone || '—')}</span>
      <span class="num" style="color:#484283;font-weight:800">${c.points}</span>
      <span class="num" style="color:${Number(c.balance) > 0 ? '#D8232B' : '#6B7280'};font-weight:700">${money(c.balance)}</span>
      <span class="num">${c.orders || 0}</span>
      <span class="num">${esc((c.last_visit || '').slice(0, 16) || '—')}</span>
      <span></span></div>`).join('') : '<div class="empty">مفيش عملاء لسه</div>'}
  </div></div>`;
  mountShell(html, '#/customers');
  const qi = document.querySelector('#cust-q');
  qi.oninput = () => { S.custQuery = qi.value; clearTimeout(S.custTimer); S.custTimer = setTimeout(() => screenCustomers(), 350); };
  document.querySelector('[data-act="new-customer"]').onclick = () => customerForm(null);
  document.querySelector('[data-act="show-archived"]').onclick = () => { S.custAll = !all; screenCustomers(); };
  document.querySelectorAll('[data-entity^="customer:"]').forEach((r) => r.onclick = async () => {
    const id = Number(r.dataset.entity.split(':')[1]);
    customerForm((await api('/customers/' + id)).customer);
  });
}

function customerForm(c) {
  formModal({
    title: c ? 'تعديل عميل' : 'عميل جديد',
    fields: [{ key: 'name', label: 'الاسم' }, { key: 'phone', label: 'التليفون' },
      { key: 'address', label: 'العنوان' }, { key: 'notes', label: 'ملاحظات' }],
    values: c || {},
    onSubmit: async (v) => {
      if (c) await api('/customers/' + c.id, { method: 'PATCH', body: v });
      else await api('/customers', { method: 'POST', body: v });
      toast(c ? 'العميل اتعدل' : 'العميل اتضاف');
      screenCustomers();
    },
  });
}

async function customerStatement(c) {
  const d = await api('/customers/' + c.id);
  const root = openModal('كشف حساب — ' + (d.customer.name || ''), `
    <div style="display:flex;gap:8px;margin-bottom:10px">
      <div class="kpi" style="flex:1"><span>نقاط</span><b style="color:#484283">${d.customer.points}</b></div>
      <div class="kpi" style="flex:1"><span>رصيد آجل</span><b style="color:${Number(d.customer.balance) > 0 ? '#D8232B' : '#2E9E5B'}">${money(d.customer.balance)}</b></div>
      <div class="kpi" style="flex:1"><span>فواتير</span><b>${d.orders.length}</b></div>
    </div>
    <h3 style="font-size:13px;margin:8px 0">الحركات</h3>
    ${d.moves.length ? d.moves.map((mv) => `<div class="kv"><span>${esc((mv.at || '').slice(0, 16))} · ${esc(mv.reason || '')}</span>
      <b style="color:${mv.amount < 0 ? '#D8232B' : '#2E9E5B'}">${mv.amount > 0 ? '+' : ''}${mv.kind === 'points' ? mv.amount + ' نقطة' : money(mv.amount)}</b></div>`).join('') : '<div class="empty">مفيش حركات</div>'}
    <h3 style="font-size:13px;margin:12px 0 6px">آخر الفواتير</h3>
    ${d.orders.length ? d.orders.map((o) => `<div class="kv"><span>#${esc(o.number)} · ${esc((o.closed_at || '').slice(0, 16))}</span><b>${money(o.total)}</b></div>`).join('') : '<div class="empty">مفيش فواتير</div>'}
  `, 560);
  return root;
}

function customerMoveForm(c, kind) {
  formModal({
    title: (kind === 'points' ? 'تعديل نقاط — ' : 'تسديد رصيد — ') + (c.name || ''),
    fields: [{ key: 'amount', label: kind === 'points' ? 'عدد النقاط (سالب للخصم)' : 'المبلغ (سالب للخصم)', type: 'number' },
      { key: 'reason', label: 'السبب' }],
    values: { amount: 0 },
    onSubmit: async (v) => {
      await api('/customers/' + c.id + '/move', { method: 'POST', body: { kind, amount: Number(v.amount), reason: v.reason } });
      toast('اتسجل');
      screenCustomers();
    },
  });
}

// ------------------------------------------------------------------ reservations
async function screenReservations() {
  const day = S.resDay || new Date().toISOString().slice(0, 10);
  const [data, tdata] = await Promise.all([api('/reservations?date=' + day), api('/tables')]);
  const st = { booked: 'محجوز', seated: 'جالس', done: 'خلص', cancelled: 'ملغي', no_show: 'مجاش' };
  const html = `<div class="strip">
    <span class="stat">حجوزات <b>${data.reservations.length}</b></span>
    <div class="spacer"></div>
    <input type="date" id="res-day" value="${day}" style="padding:6px 8px;border-radius:6px;border:1px solid #D9DCE6">
    <button class="btn lime" data-act="new-res">${ICON.plus} حجز جديد</button>
  </div>
  <div class="page"><div class="panel"><h3>حجوزات ${esc(day)}</h3>
    <div class="grid-hd" style="grid-template-columns:90px 1fr 130px 70px 110px 130px 30px"><span>الميعاد</span><span>الاسم</span><span>التليفون</span><span>أفراد</span><span>الطاولة</span><span>الحالة</span><span></span></div>
    ${data.reservations.length ? data.reservations.map((r) => `<div class="olist-row" style="grid-template-columns:90px 1fr 130px 70px 110px 130px 30px" data-entity="reservation:${r.id}">
      <span class="num">${esc((r.at || '').slice(11, 16))}</span>
      <span style="font-weight:700">${esc(r.name)}${r.notes ? ` <span style="color:#6B7280;font-weight:400;font-size:11px">· ${esc(r.notes)}</span>` : ''}</span>
      <span class="num ltr">${esc(r.phone || '—')}</span>
      <span class="num">${r.party}</span>
      <span>${esc(r.table_name || '—')}</span>
      <span style="font-weight:700;color:${r.status === 'booked' ? '#484283' : r.status === 'seated' ? '#2E9E5B' : '#6B7280'}">${st[r.status] || r.status}</span>
      <span></span></div>`).join('') : '<div class="empty">مفيش حجوزات في اليوم ده</div>'}
  </div></div>`;
  mountShell(html, '#/reservations');
  document.querySelector('#res-day').onchange = (e) => { S.resDay = e.target.value; screenReservations(); };
  document.querySelector('[data-act="new-res"]').onclick = () => reservationForm(null, day, tdata.tables);
  document.querySelectorAll('[data-entity^="reservation:"]').forEach((r) => r.onclick = async () => {
    const id = Number(r.dataset.entity.split(':')[1]);
    reservationForm(data.reservations.find((x) => x.id === id), day, tdata.tables);
  });
}

function reservationForm(r, day, tables) {
  const at = r ? r.at : day + ' 20:00:00';
  formModal({
    title: r ? 'تعديل حجز' : 'حجز جديد',
    fields: [
      { key: 'name', label: 'الاسم' },
      { key: 'phone', label: 'التليفون' },
      { key: 'date', label: 'التاريخ', type: 'text' },
      { key: 'time', label: 'الميعاد (ساعة:دقيقة)', type: 'text' },
      { key: 'party', label: 'عدد الأفراد', type: 'number' },
      { key: 'table_id', label: 'الطاولة', type: 'select', options: [{ value: '', label: 'بدون' }, ...tables.map((t) => ({ value: t.id, label: t.name }))] },
      { key: 'notes', label: 'ملاحظات' },
    ],
    values: r ? { ...r, date: (r.at || '').slice(0, 10), time: (r.at || '').slice(11, 16) } : { party: 2, date: day, time: '20:00', table_id: '' },
    onSubmit: async (v) => {
      const body = { name: v.name, phone: v.phone, party: Number(v.party || 2), tableId: v.table_id ? Number(v.table_id) : null,
        at: `${v.date} ${v.time.length === 5 ? v.time : v.time + ':00'}:00`.replace(':00:00', ':00'), notes: v.notes };
      if (r) await api('/reservations/' + r.id, { method: 'PATCH', body: { ...body, table_id: body.tableId, at: body.at } });
      else await api('/reservations', { method: 'POST', body });
      toast('الحجز اتسجل');
      S.resDay = v.date; screenReservations();
    },
  });
}

async function reservationStatus(r, status) {
  await api('/reservations/' + r.id + '/status', { method: 'POST', body: { status } });
  toast('اتحدث');
  screenReservations();
}

// ------------------------------------------------------------------ delivery: zones, drivers, board
async function screenDelivery() {
  const [d, orders] = await Promise.all([api('/delivery'), api('/orders-list')]);
  const html = `<div class="strip">
    <span class="stat">مناطق <b>${d.zones.length}</b></span>
    <span class="stat">درايفرز <b>${d.drivers.length}</b></span>
    <span class="stat">طلبات دليفري <b>${d.orders.length}</b></span>
    <div class="spacer"></div>
    <button class="btn ghost" data-act="new-zone">${ICON.plus} منطقة</button>
    <button class="btn lime" data-act="new-driver">${ICON.plus} درايفر</button>
  </div>
  <div class="page"><div class="grid2">
    <div class="panel"><h3>طلبات الدليفري الحالية</h3>
      ${d.orders.length ? d.orders.map((o) => `<div class="olist-row" style="grid-template-columns:1fr 120px 100px 130px" data-entity="order:${o.id}">
        <span><b>#${esc(o.number)}</b> · ${esc(o.customer_name || 'بدون اسم')}<br><span style="font-size:11px;color:#6B7280">${esc(o.delivery_address || 'بدون عنوان')}</span></span>
        <span>${esc(o.zone_name || '—')}<br><span style="font-size:11px;color:#6B7280">توصيل ${money(o.delivery_fee)}</span></span>
        <span class="t">${money(o.total)}</span>
        <span><select data-assign="${o.id}" style="padding:4px;border-radius:5px;border:1px solid #D9DCE6">
          <option value="">بدون درايفر</option>
          ${d.drivers.map((x) => `<option value="${x.id}" ${x.id === o.driver_id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}
        </select></span></div>`).join('') : '<div class="empty">مفيش طلبات دليفري مفتوحة</div>'}
    </div>
    <div>
      <div class="panel" style="margin-bottom:12px"><h3>مناطق التوصيل</h3>
        ${d.zones.length ? d.zones.map((z) => `<div class="kv" data-entity="zone:${z.id}"><span style="font-weight:700">${esc(z.name)}</span>
          <span>${money(z.fee)} · أقل طلب ${money(z.min_order)} · ${z.minutes} دقيقة</span></div>`).join('') : '<div class="empty">ضيف منطقة عشان تحسب التوصيل</div>'}
      </div>
      <div class="panel"><h3>الدرايفرز</h3>
        ${d.drivers.length ? d.drivers.map((x) => `<div class="kv" data-entity="driver:${x.id}"><span style="font-weight:700">${esc(x.name)}</span>
          <span class="ltr">${esc(x.phone || '—')}</span></div>`).join('') : '<div class="empty">مفيش درايفرز</div>'}
      </div>
    </div>
  </div></div>`;
  mountShell(html, '#/delivery');
  document.querySelector('[data-act="new-zone"]').onclick = () => zoneForm(null);
  document.querySelector('[data-act="new-driver"]').onclick = () => driverForm(null, d.zones);
  document.querySelectorAll('[data-assign]').forEach((sel) => sel.onchange = async () => {
    await api('/orders/' + sel.dataset.assign, { method: 'PATCH', body: { driverId: Number(sel.value) || null } });
    toast('الدرايفر اتعين');
    screenDelivery();
  });
  document.querySelectorAll('[data-entity^="zone:"]').forEach((r) => r.onclick = () => zoneForm(d.zones.find((z) => z.id === Number(r.dataset.entity.split(':')[1]))));
  document.querySelectorAll('[data-entity^="driver:"]').forEach((r) => r.onclick = () => driverForm(d.drivers.find((x) => x.id === Number(r.dataset.entity.split(':')[1])), d.zones));
}

function zoneForm(z) {
  formModal({
    title: z ? 'تعديل منطقة' : 'منطقة توصيل جديدة',
    fields: [{ key: 'name', label: 'المنطقة' }, { key: 'fee', label: 'سعر التوصيل', type: 'number' },
      { key: 'min_order', label: 'أقل قيمة طلب', type: 'number' }, { key: 'minutes', label: 'الوقت المتوقع (دقيقة)', type: 'number' }],
    values: z || { fee: 15, min_order: 0, minutes: 30 },
    onSubmit: async (v) => {
      if (z) await api('/zones/' + z.id, { method: 'PATCH', body: v });
      else await api('/zones', { method: 'POST', body: v });
      toast('اتحفظ');
      screenDelivery();
    },
  });
}

function driverForm(dr, zones) {
  formModal({
    title: dr ? 'تعديل درايفر' : 'درايفر جديد',
    fields: [{ key: 'name', label: 'الاسم' }, { key: 'phone', label: 'التليفون' },
      { key: 'zone_id', label: 'المنطقة', type: 'select', options: [{ value: '', label: 'كل المناطق' }, ...(zones || []).map((z) => ({ value: z.id, label: z.name }))] },
      { key: 'notes', label: 'ملاحظات' }],
    values: dr || { zone_id: '' },
    onSubmit: async (v) => {
      const body = { ...v, zone_id: v.zone_id ? Number(v.zone_id) : null };
      if (dr) await api('/drivers/' + dr.id, { method: 'PATCH', body });
      else await api('/drivers', { method: 'POST', body });
      toast('اتحفظ');
      screenDelivery();
    },
  });
}

// ------------------------------------------------------------------ roles & permissions
async function screenRoles() {
  const [data, users] = await Promise.all([api('/roles'), api('/users')]);
  const html = `<div class="strip">
    <span class="stat">أدوار <b>${data.roles.length}</b></span>
    <div class="spacer"></div>
    <button class="btn lime" data-act="new-role">${ICON.plus} دور جديد</button>
  </div>
  <div class="page"><div class="grid2">
    <div>${data.roles.map((r) => `<div class="panel" style="margin-bottom:12px" data-entity="role:${r.id}"><h3>${esc(r.name)} ${r.builtin ? '<span style="font-size:10px;color:#6B7280">أساسي</span>' : ''}
        <span style="margin-inline-start:auto;font-size:11px;color:#6B7280">${r.users} موظف</span></h3>
      <div style="padding:10px">
        <div style="display:flex;flex-wrap:wrap;gap:2px">
          ${Object.entries(data.perms).map(([k, l]) => `<label style="display:inline-flex;gap:6px;align-items:center;background:#F4F5F8;border:1px solid #D9DCE6;border-radius:14px;padding:4px 10px;font-size:12px;margin:3px">
            <input type="checkbox" data-perm="${r.id}" value="${k}" ${r.perms.includes(k) ? 'checked' : ''} style="width:auto"> ${esc(l)}</label>`).join('')}
        </div>
        <div style="display:flex;gap:8px;margin-top:10px">
          <button class="btn green" data-saverole="${r.id}">حفظ الصلاحيات</button>
          ${r.builtin ? '' : `<button class="btn ghost" data-delrole="${r.id}">حذف الدور</button>`}
        </div>
      </div></div>`).join('')}</div>
    <div class="panel"><h3>الموظفين والأدوار</h3>
      ${users.users.map((u) => `<div class="kv" data-entity="staff:${u.id}"><span style="font-weight:700">${esc(u.name)}</span>
        <select data-userrole="${u.id}" style="padding:4px;border-radius:5px;border:1px solid #D9DCE6">
          ${data.roles.map((r) => `<option value="${r.id}" ${String(r.id) === String(u.role_id) || (!u.role_id && r.name === u.role) ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}
        </select></div>`).join('')}
    </div>
  </div></div>`;
  mountShell(html, '#/roles');
  document.querySelector('[data-act="new-role"]').onclick = () => formModal({
    title: 'دور جديد', fields: [{ key: 'name', label: 'اسم الدور' }], values: {},
    onSubmit: async (v) => { await api('/roles', { method: 'POST', body: { name: v.name, perms: ['pos'] } }); toast('اتضاف'); screenRoles(); },
  });
  document.querySelectorAll('[data-saverole]').forEach((b) => b.onclick = async () => {
    const id = b.dataset.saverole;
    const perms = [...document.querySelectorAll(`[data-perm="${id}"]`)].filter((c) => c.checked).map((c) => c.value);
    await api('/roles/' + id, { method: 'PATCH', body: { perms } });
    toast('الصلاحيات اتحفظت');
    screenRoles();
  });
  document.querySelectorAll('[data-delrole]').forEach((b) => b.onclick = async () => {
    try { await api('/roles/' + b.dataset.delrole, { method: 'DELETE' }); toast('اتمسح'); screenRoles(); }
    catch (e) { toast(e.message, true); }
  });
  document.querySelectorAll('[data-userrole]').forEach((sel) => sel.onchange = async () => {
    await api('/users/' + sel.dataset.userrole, { method: 'PATCH', body: { role_id: Number(sel.value) } });
    toast('دور الموظف اتغير');
  });
}

// ------------------------------------------------------------------ company profile
function logoPick(onDone) {
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = 'image/*';
  inp.onchange = () => {
    const f = inp.files[0]; if (!f) return;
    const rd = new FileReader();
    rd.onload = () => {
      const img = new Image();
      img.onload = () => {
        // a logo only needs to look right at 64px on a receipt, so keep it small
        // enough that settings and the backup stay light
        const max = 256;
        const sc = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.width * sc));
        c.height = Math.max(1, Math.round(img.height * sc));
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        onDone(c.toDataURL('image/png'));
      };
      img.onerror = () => onDone(rd.result);
      img.src = rd.result;
    };
    rd.readAsDataURL(f);
  };
  inp.click();
}

function logoBox(logo) {
  return logo
    ? `<img src="${logo}" alt="لوجو المحل" style="width:96px;height:96px;object-fit:contain;border:1px solid #D9DCE6;border-radius:12px;background:#fff">`
    : `<div style="width:96px;height:96px;border:1px dashed #C7CBDA;border-radius:12px;display:flex;align-items:center;justify-content:center;background:#F7F8FB">${CUP}</div>`;
}

function profileFields(s) {
  const f = (k, label, type) => `<div class="form-row"><label>${label}</label><input data-s="${k}" value="${esc(s[k] == null ? '' : s[k])}" ${type === 'number' ? 'inputmode="decimal"' : ''} ${LTR_FIELD.test(k) ? 'dir="ltr"' : ''}></div>`;
  return `${f('restaurant_name', 'اسم المحل')}${f('restaurant_phone', 'التليفون')}${f('restaurant_address', 'العنوان')}
    ${f('tax_number', 'الرقم الضريبي (اختياري)')}${f('currency', 'العملة')}${f('receipt_footer', 'تذييل الفاتورة')}`;
}

function readProfileForm() {
  const body = {};
  document.querySelectorAll('[data-s]').forEach((i) => { body[i.dataset.s] = i.value; });
  return body;
}

// First run: the café types its own name, phone, address and logo before it sells anything,
// so receipts, the sidebar and the reports carry the real name from the first invoice.
async function screenProfile(firstRun) {
  const st = await api('/settings');
  const s = st.settings;
  const html = `<div class="strip"><span class="stat">${firstRun ? 'أول تشغيل — بيانات المحل' : 'بيانات المحل'}</span><div class="spacer"></div>
    <button class="btn lime" data-act="save">${firstRun ? 'ابدأ العمل' : 'حفظ'}</button></div>
  <div class="page"><div class="grid2">
    <div class="panel"><h3>البيانات الأساسية</h3><div style="padding:12px">
      ${firstRun ? '<p style="margin:0 0 10px;color:#3A4051;font-size:12.5px">اكتب بيانات المحل مرة واحدة. هتظهر على الفاتورة وفي شريط البرنامج، وتقدر تعدّلها في أي وقت من الإعدادات.</p>' : ''}
      ${profileFields(s)}
    </div></div>
    <div class="panel"><h3>لوجو المحل</h3><div style="padding:12px">
      <div style="display:flex;gap:14px;align-items:center">
        <div id="logo-box">${logoBox(s.logo_data || '')}</div>
        <div>
          <button class="btn ghost" data-act="logo">اختار صورة</button>
          ${s.logo_data ? '<button class="btn ghost" data-act="logo-clear" style="margin-top:6px">شيل اللوجو</button>' : ''}
          <p style="color:#6B7280;font-size:11.5px;margin:8px 0 0">PNG أو JPG. بيتصغّر لوحده ويظهر في أول الفاتورة.</p>
        </div>
      </div>
      <div class="form-row" style="margin-top:14px"><label>يظهر في الفاتورة</label>
        <select data-s2="receipt_show_logo">
          <option value="1" ${s.receipt_show_logo ? 'selected' : ''}>أيوه</option>
          <option value="0" ${s.receipt_show_logo ? '' : 'selected'}>لأ</option>
        </select></div>
      <div class="form-row" style="margin-top:10px"><label>الأسعار على تذكرة المطبخ</label>
        <select data-s2="kitchen_show_prices">
          <option value="1" ${s.kitchen_show_prices ? 'selected' : ''}>تظهر</option>
          <option value="0" ${s.kitchen_show_prices ? '' : 'selected'}>مش بتظهر</option>
        </select></div>
      <p style="color:#6B7280;font-size:11.5px;margin:6px 0 0">تذكرة المطبخ بتطلع بالأصناف والكمية والطاولة والويتر والوقت. لو حابب الأسعار تظهر عليها كمان، اختار «تظهر».</p>
    </div></div>
  </div></div>`;
  mountShell(html, firstRun ? null : '#/settings');
  document.querySelector('[data-act="logo"]').onclick = () => logoPick(async (dataUrl) => {
    await api('/settings', { method: 'PATCH', body: { logo_data: dataUrl } });
    await boot();
    toast('اللوجو اتحفظ');
    screenProfile(firstRun);
  });
  const clr = document.querySelector('[data-act="logo-clear"]');
  if (clr) clr.onclick = async () => {
    await api('/settings', { method: 'PATCH', body: { logo_data: '' } });
    await boot();
    screenProfile(firstRun);
  };
  document.querySelector('[data-act="save"]').onclick = async () => {
    const body = readProfileForm();
    const sel = document.querySelector('[data-s2="receipt_show_logo"]');
    if (sel) body.receipt_show_logo = sel.value === '1';
    const kp = document.querySelector('[data-s2="kitchen_show_prices"]');
    if (kp) body.kitchen_show_prices = kp.value === '1';
    if (!body.restaurant_name || !body.restaurant_name.trim()) return toast('اسم المحل مطلوب', true);
    body.profile_done = true;
    await api('/settings', { method: 'PATCH', body });
    await boot();
    toast(firstRun ? 'المحل اتظبط. يلا نبدأ.' : 'البيانات اتحفظت');
    go('#/home');
  };
}

// The app restarts itself after a restore, so nothing in memory is left holding old rows.
// In the packaged app this is the Electron relaunch; in a browser tab it reloads instead.
function restartApp() {
  // If the shell cannot restart itself, say so on screen instead of leaving him in front of
  // stale data: after a replace the screen still holds the rows it loaded before the restore.
  const tell = () => {
    if (document.getElementById('restart-note')) return;
    const el = document.createElement('div');
    el.id = 'restart-note';
    el.style.cssText = 'position:fixed;inset-inline:0;top:0;z-index:200;background:#D8232B;color:#fff;'
      + 'padding:14px 18px;font-size:14px;font-weight:700;text-align:center;box-shadow:0 6px 20px rgba(0,0,0,.3)';
    el.textContent = 'الاسترجاع تم. اقفل البرنامج وافتحه تاني عشان تشوف البيانات الجديدة — الشاشة اللي قدامك لسه فيها بيانات قديمة.';
    document.body.appendChild(el);
  };
  let asked = false;
  try {
    if (window.srcf && window.srcf.relaunch) { window.srcf.relaunch(); asked = true; }
  } catch { asked = false; }
  if (!asked) { tell(); return; }
  // still running five seconds later means the restart did not happen
  setTimeout(tell, 5000);
}

// ------------------------------------------------------------------ settings + subscription + backup
// the connected-devices row is built but not shown yet: it is not in the build a buyer installs,
// and the film has to match that. Flip to true when it ships.
const BRANCH_DEVICES_ROW = false;

async function screenSettings(tab) {
  tab = tab || 'profile';
  const [st, bk, lic] = await Promise.all([api('/settings'), api('/backup'), api('/license')]);
  const s = st.settings;
  const f = (k, label, type) => `<div class="form-row"><label>${label}</label><input data-s="${k}" value="${esc(s[k] == null ? '' : s[k])}" ${type === 'number' ? 'inputmode="decimal"' : ''} ${LTR_FIELD.test(k) ? 'dir="ltr"' : ''}></div>`;
  const tabs = [['profile', 'بيانات المحل'], ['online', 'الطلب الأونلاين'], ['branch', 'ربط الأجهزة'], ['ai', 'المساعد'], ['dash', 'لوحة المالك'], ['remote', 'الوصول من بره'], ['sub', 'الاشتراك'], ['backup', 'النسخ الاحتياطي']];
  const bar = `<div style="display:flex;gap:6px;margin-bottom:10px">${tabs.map(([k, l]) => `<button class="btn ${k === tab ? 'green' : 'ghost'}" data-tab="${k}">${l}</button>`).join('')}</div>`;
  const stateAr = { trial: 'نسخة تجريبية', licensed: 'مرخّص', expired: 'التجربة خلصت', invalid: 'الترخيص مش صالح', moved: 'منسوخة من جهاز تاني', released: 'الترخيص اتنقل' };
  let body = '';
  if (tab === 'profile') {
    body = `<div class="grid2">
      <div class="panel"><h3>البيانات الأساسية</h3><div style="padding:12px">${profileFields(s)}</div></div>
      <div>
        <div class="panel" style="margin-bottom:12px"><h3>اللوجو</h3><div style="padding:12px">
          <div style="display:flex;gap:14px;align-items:center">
            <div id="logo-box">${logoBox(s.logo_data || '')}</div>
            <div><button class="btn ghost" data-act="logo">تغيير اللوجو</button>
              ${s.logo_data ? '<button class="btn ghost" data-act="logo-clear" style="margin-top:6px">شيل اللوجو</button>' : ''}
              <p style="color:#6B7280;font-size:11.5px;margin:8px 0 0">يظهر في أول الفاتورة وفي شريط البرنامج.</p></div>
          </div></div></div>
        <div class="panel"><h3>الولاء والضريبة</h3><div style="padding:12px">
          ${f('tax_rate', 'الضريبة %', 'number')}${f('service_rate', 'الخدمة %', 'number')}
          ${f('loyalty_earn_per', 'كل كام جنيه = نقطة', 'number')}${f('loyalty_point_value', 'قيمة النقطة بالجنيه', 'number')}
        </div></div>
        <div class="panel" style="margin-top:12px"><h3>تذكرة المطبخ</h3><div style="padding:12px">
          <div class="kv"><span>الأسعار على تذكرة المطبخ<br><span style="color:var(--muted);font-size:12px">التذكرة بتطلع بالأصناف والكمية والطاولة والويتر والوقت</span></span>
            <button class="btn ${s.kitchen_show_prices ? 'green' : 'ghost'}" data-switch="kitchen_show_prices" style="white-space:nowrap">${s.kitchen_show_prices ? 'بتظهر' : 'مش بتظهر'}</button></div>
        </div></div>
        <div class="panel" style="margin-top:12px;border:1px solid #F0B4B8"><h3>البدء من جديد</h3><div style="padding:12px">
          <p class="note bad" style="margin:0 0 8px">بيمسح كل حاجة في البرنامج: الأصناف والطاولات والطلبات والموظفين والورديات والمشتريات، ويرجّعك لشاشة أول تشغيل. البرنامج بياخد نسخة كاملة لوحده قبل المسح، وتلاقيها في تاب «النسخ الاحتياطي» باسم فيه اسم المحل والتاريخ — النسخة دي هي طريق الرجوع الوحيد.</p>
          <p class="note" style="margin:0 0 8px">الترخيص بيفضل زي ما هو: نفس الجهاز ونفس المدة المتبقية. المسح مش بيصفّر التجربة ولا بيلغي ترخيص مدفوع.</p>
          <div class="form-row"><label>اكتب «امسح» للتأكيد</label><input id="reset-word" placeholder="امسح"></div>
          <div style="margin-top:10px"><button class="btn red" data-act="reset-all">امسح كل البيانات وابدأ من جديد</button></div>
        </div></div>
      </div></div>`;
  } else if (tab === 'branch') {
    const br = await api('/branch');
    body = `<div class="grid2">
      <div class="panel"><h3>ربط الأجهزة على الإنترنت</h3><div style="padding:12px">
        <p class="note">الجهاز الرئيسي بيفضل مفتوح وبيمسك قاعدة البيانات، وأي جهاز تاني في الفرع بيسأله من أي مكان عبر خدمة على كلاودفلير. اللي بيتبعت مشفّر بمفتاح الفرع، والخدمة نفسها مش بتقدر تقراه.</p>
        <div class="kv"><span>الحالة</span><b style="color:${br.on ? '#2E9E5B' : '#B4242B'}">${br.on ? 'شغال' : 'مقفول'}</b></div>
        <div class="kv"><span>الدور</span><b>${br.role === 'main' ? 'الجهاز الرئيسي' : 'جهاز فرعي'}</b></div>
        ${BRANCH_DEVICES_ROW ? `<div class="kv"><span>الأجهزة المتصلة دلوقتي</span><b id="branch-devices">…</b></div>` : ''}
        <div class="form-row"><label>عنوان الخدمة</label><input id="branch-hub" dir="ltr" value="${esc(br.hub || 'https://smartrescafe-branch.gym-software.workers.dev')}"></div>
        <div style="display:flex;gap:8px;margin-top:10px">
          <button class="btn green" data-act="branch-on">${br.on ? 'تحديث' : 'تشغيل الربط'}</button>
          ${br.on ? '<button class="btn ghost" data-act="branch-off">إيقاف</button>' : ''}
        </div>
      </div></div>
      <div class="panel"><h3>تابلت الويتر</h3><div style="padding:12px">
        ${br.waiter_url ? `<p class="note">الويتر بيفتح اللينك ده على التابلت مرة واحدة، بيدخل كود الفرع، وبعدها بيختار اسمه ويكتب الرقم السري.</p>
          <div class="form-row"><label>لينك صفحة الويتر</label><input id="waiter-url" dir="ltr" readonly value="${esc(br.waiter_url)}"></div>
          <div style="display:flex;gap:8px;margin-top:8px">
            <button class="btn green" data-act="copy-waiter">انسخ اللينك</button>
            <button class="btn ghost" data-act="branch-code">كود ربط جديد</button>
          </div>
          <div style="text-align:center;margin-top:12px"><img src="/api/branch/qr.svg?v=${Date.now()}" alt="كود QR لصفحة الويتر" style="width:190px;height:190px;background:#fff;border:1px solid var(--line);border-radius:10px;padding:6px"></div>
          ${br.code ? `<div style="text-align:center;margin-top:10px"><div style="font-size:34px;font-weight:800;letter-spacing:8px;direction:ltr">${esc(br.code)}</div><p class="note" style="margin:6px 0 0">الكود صالح ١٠ دقايق ولمرة واحدة بس.</p></div>` : ''}`
          : '<div class="empty">شغّل الربط الأول، وبعدها اللينك والكود هيظهروا هنا.</div>'}
      </div></div></div>`;
  } else if (tab === 'dash') {
    const dp = await api('/dashboard-phone');
    const phones = dp.phones || [];
    body = `<div class="grid2">
      <div class="panel"><h3>لوحة المالك على الموبايل</h3><div style="padding:12px">
        <div class="note">الشاشة دي بتخلي موبايلك يشوف المحل من بره وهو مقفول على السيرفر. البرنامج هو اللي بيسأل السيرفر كل ثانيتين «فيه طلبات؟» ويرد من قاعدة بياناته، فالفرع نفسه مش مفتوح على النت ومفيش مبيعات بتتخزن على السيرفر.</div>
        <div class="kv"><span>حالة اللوحة</span><b style="color:${dp.enabled ? '#2E9E5B' : '#B4242B'}">${dp.enabled ? 'شغالة' : 'مقفولة'}</b></div>
        <div class="kv"><span>سيرفر الترخيص</span><b class="ltr" style="font-size:11px">${esc(dp.relay && dp.relay.url ? dp.relay.url : 'مش متظبط')}</b></div>
        <div class="kv"><span>آخر سؤال للسيرفر</span><b style="font-size:11.5px">${esc(dp.last_poll ? String(dp.last_poll).replace('T', ' ').slice(0, 19) : 'لسه')}</b></div>
        ${dp.last_error ? `<div class="note bad">${esc(dp.last_error)}</div>` : ''}
        <div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn green" data-act="dash-code">${ICON.plus} كود ربط جديد</button>
          ${dp.enabled ? '<button class="btn ghost" data-act="dash-off">إيقاف اللوحة</button>' : ''}
        </div>
      </div></div>
      <div>
        <div class="panel" style="margin-bottom:12px"><h3>كود الربط</h3><div style="padding:12px;text-align:center">
          ${dp.code ? `<div style="font-size:34px;font-weight:800;letter-spacing:8px;direction:ltr;color:#1F2430">${esc(dp.code)}</div>
            <p style="color:#6B7280;font-size:11.5px;margin:6px 0 0">الكود صالح لحد ${esc(String(dp.code_expires).replace('T', ' ').slice(0, 16))} · مرة واحدة بس</p>`
            : '<div class="empty">مفيش كود شغال — اضغط «كود ربط جديد»</div>'}
          ${dp.dashboard_url ? `<p style="margin:12px 0 4px;font-weight:700;font-size:12px">افتح اللينك ده على الموبايل:</p>
            <div class="device" style="font-size:11px">${esc(dp.dashboard_url)}</div>` : ''}
        </div></div>
        <div class="panel"><h3>الموبايلات المربوطة <span style="margin-inline-start:auto;font-size:11px;color:#6B7280">${phones.length}</span></h3>
          <div style="padding:8px">
            ${phones.length ? phones.map((ph) => `<div class="kv"><span>${esc(ph.name || 'موبايل')}<br><span style="color:#6B7280;font-size:11px">آخر ظهور ${esc(String(ph.last_seen || '').replace('T', ' ').slice(0, 16))}</span></span>
              <button class="btn ghost" data-dash-revoke="${esc(ph.phone_id)}" style="padding:3px 9px;font-size:11px;color:#D8232B">فصل</button></div>`).join('') : '<div class="empty">مفيش موبايلات مربوطة</div>'}
          </div></div>
      </div></div>`;
  } else if (tab === 'remote') {
    const rm = await api('/remote');
    const devs = rm.devices || [];
    body = `<div class="grid2">
      <div class="panel"><h3>الوصول من بره (نفق Cloudflare)</h3><div style="padding:12px">
        <div class="note">لما تشغّله، البرنامج بيفتح نفق خارج من الجهاز ده على كلاودفلير وبيديك لينك. الفرع نفسه مش مفتوح على الراوتر ومفيش بيانات بتترفع على أي سيرفر — النفق بيوصّل على نفس البرنامج اللي شغال هنا، واللينك بيتقفل أول ما البرنامج يقفل.</div>
        <div class="kv"><span>حالة النفق</span><b style="color:${rm.running ? '#2E9E5B' : '#B4242B'}">${rm.running ? 'شغال' : 'مقفول'}</b></div>
        <div class="kv"><span>البرنامج</span><b class="ltr" style="font-size:11px">${esc(rm.binary || '')}</b></div>
        ${rm.url ? `<div class="kv"><span>اللينك</span><b class="ltr" style="font-size:11px">${esc(rm.url)}</b></div>` : ''}
        ${rm.error ? `<div class="note bad">${esc(rm.error)}</div>` : ''}
        <div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap">
          ${rm.running ? '<button class="btn red" data-act="tun-stop">اقفل النفق</button>' : '<button class="btn green" data-act="tun-start">شغّل النفق</button>'}
          <button class="btn ghost" data-act="tun-code">كود ربط جديد</button>
        </div>
        ${!rm.running && rm.last_url ? `<p style="color:#6B7280;font-size:11.5px;margin-top:8px">آخر لينك: <span class="ltr">${esc(rm.last_url)}</span> — اللينك بيتغير كل مرة تشغيل.</p>` : ''}
      </div></div>
      <div>
        <div class="panel" style="margin-bottom:12px"><h3>كود ربط الجهاز</h3><div style="padding:12px;text-align:center">
          ${rm.code ? `<div style="font-size:34px;font-weight:800;letter-spacing:8px;direction:ltr;color:#1F2430">${esc(rm.code)}</div>
            <p style="color:#6B7280;font-size:11.5px;margin:6px 0 0">صالح لحد ${esc(String(rm.code_expires).replace('T', ' ').slice(0, 16))} · لجهاز واحد</p>`
            : '<div class="empty">مفيش كود شغال — اضغط «كود ربط جديد»</div>'}
          <p style="color:#6B7280;font-size:11px;margin-top:10px">أول ما تفتح اللينك من أي جهاز، هيسألك الكود ده قبل ما يشوف أي حاجة.</p>
        </div></div>
        <div class="panel"><h3>الأجهزة المصرح لها <span style="margin-inline-start:auto;font-size:11px;color:#6B7280">${devs.filter((d) => d.active).length}</span></h3>
          <div style="padding:8px">
            ${devs.length ? devs.map((d) => `<div class="kv"><span>${esc(d.name || 'جهاز')}${d.active ? '' : ' <span style="color:#B4242B;font-size:10.5px">مقطوع</span>'}
              <br><span style="color:#6B7280;font-size:11px">آخر دخول ${esc(String(d.last_seen || '').slice(0, 16))}</span></span>
              ${d.active ? `<button class="btn ghost" data-remote-revoke="${d.id}" style="padding:3px 9px;font-size:11px;color:#D8232B">اقطع</button>` : ''}</div>`).join('') : '<div class="empty">مفيش أجهزة مربوطة</div>'}
          </div></div>
      </div></div>`;
  } else if (tab === 'sub') {
    body = `<div class="grid2">
      <div class="panel"><h3>الاشتراك</h3><div style="padding:12px">
        <div class="kv"><span>الحالة</span><b>${stateAr[lic.mode] || lic.mode}</b></div>
        <div class="kv"><span>العميل</span><b>${esc(lic.customer || '—')}</b></div>
        <div class="kv"><span>الخطة</span><b>${esc(lic.plan || '—')}</b></div>
        <div class="kv"><span>ينتهي</span><b>${lic.lifetime ? 'مدى الحياة' : esc(lic.expiresAt || '—')}</b></div>
        <div class="kv"><span>أيام متبقية</span><b>${lic.daysLeft == null ? '—' : lic.daysLeft}</b></div>
        <div class="kv"><span>الكتابة</span><b style="color:${lic.writeAllowed ? '#2E9E5B' : '#D8232B'}">${lic.writeAllowed ? 'مسموحة' : 'مقفولة'}</b></div>
        <div class="kv"><span>مفتاح البرنامج</span><b style="font-family:ui-monospace,monospace;direction:ltr">${esc(lic.key || '—')}</b></div>
        <div style="padding:6px 0"><div class="note ${lic.writeAllowed ? '' : 'bad'}">${
          lic.mode === 'licensed' ? 'الاشتراك شغال والبرنامج بيفتح عادي.'
          : 'البرنامج بيفتح والتقارير والنسخ الاحتياطي شغالين، بس البيع مقفول لحد التفعيل.'}</div></div>
        <button class="btn ghost" data-act="lic-screen" style="margin-top:8px">شاشة الترخيص الكاملة</button>
      </div></div>
      <div class="panel"><h3>تفعيل الاشتراك</h3><div style="padding:12px">
        <p style="margin:0 0 6px;font-weight:700;font-size:12px">كود الجهاز</p>
        <div class="device">${esc(lic.deviceCode)}</div>
        <p style="color:#6B7280;font-size:12px;margin:8px 0 10px">ابعت الكود للمطوّر، وبعدها الصق ملف الترخيص هنا.</p>
        <textarea id="lic" rows="5" style="width:100%;padding:9px;border:1px solid #D9DCE6;border-radius:6px;font-family:ui-monospace,monospace;direction:ltr;font-size:11px" placeholder='{ "product": "smartrescafe", ... }'></textarea>
        <div style="display:flex;gap:6px;margin-top:8px"><button class="btn green" data-act="activate">تفعيل</button></div>
        <div id="lic-msg" style="margin-top:8px"></div>
      </div></div></div>`;
  } else if (tab === 'ai') {
    const on = (k) => (s[k] === true || s[k] === 1 || s[k] === '1' || s[k] === 'true');
    let u = { used: null, limit: ASSIST_LIMIT };
    try { u = await api('/assistant/usage'); } catch { u = { used: null, limit: ASSIST_LIMIT, off: true }; }
    const left = u.used == null ? null : Math.max(0, (u.limit || ASSIST_LIMIT) - u.used);
    body = `<div class="grid2">
      <div class="panel"><h3>المساعد الذكي</h3><div style="padding:12px">
        <div class="form-row" style="display:flex;align-items:center;gap:10px">
          <label style="flex:1">المساعد شغال<br><small style="color:var(--muted)">زرار عايم في كل شاشة: سؤال بالكتابة أو صورة فاتورة مورد</small></label>
          <button class="btn ${on('assistant_enabled') ? 'green' : 'ghost'}" data-switch="assistant_enabled">${on('assistant_enabled') ? 'مفتوح' : 'مقفول'}</button>
        </div>
        <div class="kv"><span>استهلاك الترخيص النهاردة</span><b>${u.used == null ? '—' : u.used + ' من ' + (u.limit || ASSIST_LIMIT)}</b></div>
        <div class="kv"><span>فاضل للترخيص النهاردة</span><b>${left == null ? '—' : left + ' سؤال'}</b></div>
        ${u.off ? '<div class="note bad">مش قادر يقرأ العداد — اتأكد إن السيرفر متظبط وإن النت شغال.</div>' : ''}
        <p style="color:var(--muted);font-size:12px;margin-top:10px">الحد ٣٠ رسالة في اليوم لكل ترخيص، وكل الأجهزة على نفس الترخيص بتشترك فيه. المفتاح محفوظ على سيرفر الترخيص بس، مش جوه البرنامج. البرنامج يبعت السؤال والصورة للسيرفر، والسيرفر هو اللي يكلّم جوجل ويعدّ الاستهلاك.</p>
      </div></div>
      <div class="panel"><h3>إيه اللي المساعد بيعمله</h3><div style="padding:12px">
        <div class="kv"><span>صورة فاتورة مورد</span><b>ملخص فاتورة شراء</b></div>
        <div class="kv"><span>قايمة أسعار</span><b>ملخص أصناف</b></div>
        <div class="kv"><span>أي سؤال تاني</span><b>رد نصي</b></div>
        <p style="color:var(--muted);font-size:12px;margin-top:10px">أي حاجة بتتكتب في الداتابيز بتبان الأول في كارت ملخص، ومفيش حاجة بتتحفظ غير لما اللي بيسأل يعتمدها — وبصلاحياته هو، مش بصلاحيات حد تاني.</p>
      </div></div>
    </div>`;
  } else if (tab === 'online') {
    const on = (k) => (s[k] === true || s[k] === 1 || s[k] === '1' || s[k] === 'true');
    const sw = (k, title, note) => `<div class="form-row" style="display:flex;align-items:center;gap:10px">
        <label style="flex:1">${title}<br><small style="color:var(--muted)">${note}</small></label>
        <button class="btn ${on(k) ? 'green' : 'ghost'}" data-switch="${k}">${on(k) ? 'مفتوح' : 'مقفول'}</button>
      </div>`;
    const baseAddr = String(s.online_public_base || 'https://smartrescafe-menu.gym-software.workers.dev').replace(/\/+$/, '');
    const link = s.online_public_link || (baseAddr && s.online_token ? (baseAddr + '/m/' + s.online_token) : (s.online_token ? ('/m/' + s.online_token) : ''));
    body = `<div class="grid2">
      <div class="panel"><h3>مفتاح كل خدمة</h3><div style="padding:12px">
        ${sw('online_ordering', 'الطلب الأونلاين', 'المنيو بكود QR والأوردرات من موبايل العميل')}
        ${sw('remote_access', 'الوصول من برّه', 'فتح البرنامج والمتابعة من خارج شبكة المحل')}
        ${sw('notifications', 'التنبيهات', 'تنبيه داخل البرنامج لما ييجي طلب أونلاين')}
      </div></div>
      <div class="panel"><h3>لينك المنيو</h3><div style="padding:12px">
        <p style="color:var(--muted);font-size:14px">العميل يفتح اللينك ده على موبايله، أو تمسحه من كود QR على الطاولة.</p>
        <div class="form-row"><label>اللينك</label><input id="menu-link" dir="ltr" readonly style="font-size:12px" value="${esc(link || 'لسه ما اتعملش — افتح الطلب الأونلاين الأول')}"></div>
        <div class="form-row"><label>عنوان موقع الطلبات</label><input id="menu-base" dir="ltr" style="font-size:12px" value="${esc(baseAddr || 'https://smartrescafe-menu.gym-software.workers.dev')}"></div>
        <div style="display:flex;gap:8px;margin-top:8px">
          <button class="btn ghost" data-act="save-menu-base">احفظ العنوان وانشر المنيو</button>
        </div>
        <p style="color:var(--muted);font-size:12px;margin-top:6px">ده عنوان موقع الطلبات العام. الافتراضي جاهز وشغال؛ غيّره بس لو عندك عنوان خاص بيك.</p>
        <div style="display:flex;gap:8px;margin-top:8px">
          <button class="btn green" data-act="copy-menu">انسخ اللينك</button>
          <button class="btn ghost" data-act="refresh-menu">اعمل لينك جديد</button>
        </div>
        <div style="text-align:center;margin-top:12px">
          <img id="menu-qr" src="/api/online/qr.svg?scale=6" alt="كود QR للمنيو" style="width:190px;height:190px;background:#fff;border:1px solid var(--line);border-radius:10px;padding:6px">
        </div>
        <div style="display:flex;gap:8px;margin-top:10px;justify-content:center">
          <button class="btn ghost" data-act="print-card">اطبع بطاقة الطاولة</button>
        </div>
        <p style="color:var(--muted);font-size:13px;margin-top:10px">الكود ده بيوصّل العميل للمنيو على طول. اطبعه على بطاقة الطاولة أو على الفاتورة.</p>
        <div id="menu-state" style="margin-top:12px;border-top:1px solid var(--line);padding-top:10px">
          <div class="kv"><span>آخر نشر للمنيو</span><b>…</b></div>
          <div class="kv"><span>آخر استلام للأوردرات</span><b>…</b></div>
          <div class="kv"><span>أوردرات النهاردة</span><b>…</b></div>
        </div>
        <div style="display:flex;gap:8px;margin-top:10px;justify-content:center;flex-wrap:wrap">
          <button class="btn ghost" data-act="online-push">انشر المنيو دلوقتي</button>
          <button class="btn ghost" data-act="online-test">اختبر العنوان</button>
        </div>
      </div></div>
    </div>`;
  } else {
    body = `<div class="panel" style="margin-bottom:14px"><h3>استرجاع نسخة</h3><div style="padding:12px">
        <div style="font-size:12.5px;color:var(--dim);margin-bottom:8px">الاسترجاع بياخد نسخة أمان من البيانات الحالية الأول، وبعدها تختار دمج أو استبدال كامل. الملف بيتفحص قبل أي حاجة: لازم يكون قاعدة بيانات Smart ResCafe وبتاع نفس المحل.</div>
        <div id="restore-box">${bk.backups.length ? `<select id="restore-file" class="inp">${bk.backups.map((b) => `<option value="${esc(b.file)}">${esc(b.file)} · ${(b.bytes / 1024).toFixed(0)} كيلوبايت</option>`).join('')}</select>
          <div style="display:flex;gap:8px;margin-top:10px"><button class="btn ghost" data-act="restore-check">افحص الملف</button></div>
          <div id="restore-info" style="margin-top:10px"></div>` : '<div class="empty">مفيش نسخ تسترجعها</div>'}</div>
      </div></div>
      <div class="grid2">
      <div class="panel"><h3>النسخ الاحتياطي</h3>
        <div style="padding:10px 0;max-height:320px;overflow:auto">${bk.backups.length ? bk.backups.map((b) => `<div class="kv"><span>${esc(b.file)}</span><b>${(b.bytes / 1024).toFixed(0)} كيلوبايت</b></div>`).join('') : '<div class="empty">مفيش نسخ لسه</div>'}</div>
        <div style="padding:10px"><button class="btn green" data-act="backup">${ICON.buy} خد نسخة دلوقتي</button></div>
      </div>
      <div class="panel"><h3>بيانات المحل في النسخة</h3><div style="padding:12px">
        <div class="kv"><span>اسم المحل</span><b>${esc(s.restaurant_name || '—')}</b></div>
        <div class="kv"><span>التليفون</span><b class="ltr">${esc(s.restaurant_phone || '—')}</b></div>
        <div class="kv"><span>العنوان</span><b>${esc(s.restaurant_address || '—')}</b></div>
        <div class="kv"><span>اللوجو</span><b>${s.logo_data ? 'متسجل' : 'مفيش'}</b></div>
        <div class="kv"><span>آخر نسخة</span><b>${bk.backups[0] ? esc(bk.backups[0].file) : '—'}</b></div>
      </div></div></div></div>`;
  }
  const html = `<div class="strip"><span class="stat">إعدادات المحل</span><div class="spacer"></div>
    ${tab === 'profile' ? '<button class="btn lime" data-act="save">حفظ الإعدادات</button>' : ''}
    ${tab === 'backup' ? `<button class="btn ghost" data-act="backup">${ICON.buy} نسخة احتياطية</button>` : ''}</div>
  <div class="page has-fab">${bar}${body}</div>`;
  mountShell(html, '#/settings');
  const branchPick = document.querySelector('.branch-pick');
  if (branchPick) branchPick.onchange = async () => {
    try {
      await api('/branch/switch', { method: 'POST', body: { id: Number(branchPick.value) } });
      S.boot = await api('/boot');
      toast('الفرع: ' + ((S.boot.branch || {}).name || ''));
      go(location.hash || '#/home');
    } catch (e) { toast(e.message, true); }
  };
  document.querySelectorAll('[data-tab]').forEach((b) => b.onclick = () => screenSettings(b.dataset.tab));
  const devEl = BRANCH_DEVICES_ROW ? document.querySelector('#branch-devices') : null;
  if (devEl) {
    api('/branch/health').then((h) => {
      devEl.textContent = h.unreachable ? 'الخدمة مش رادة' : (h.main ? 'الجهاز الرئيسي' : 'مفيش') + (h.secondaries ? ' + ' + h.secondaries + ' جهاز' : '');
    }).catch(() => { devEl.textContent = '—'; });
  }
  const bOn = document.querySelector('[data-act="branch-on"]');
  if (bOn) bOn.onclick = async () => {
    try {
      const hub = (document.querySelector('#branch-hub') || {}).value || '';
      await api('/branch/on', { method: 'POST', body: { hub } });
      toast('الربط اتشغل');
      screenSettings('branch');
    } catch (e) { toast(e.message, true); }
  };
  const bOff = document.querySelector('[data-act="branch-off"]');
  if (bOff) bOff.onclick = async () => {
    try { await api('/branch/off', { method: 'POST' }); toast('الربط اتقفل'); screenSettings('branch'); }
    catch (e) { toast(e.message, true); }
  };
  const bCode = document.querySelector('[data-act="branch-code"]');
  if (bCode) bCode.onclick = async () => {
    try { const r = await api('/branch/code', { method: 'POST' }); toast('الكود: ' + r.code); screenSettings('branch'); }
    catch (e) { toast(e.message, true); }
  };
  const bCopy = document.querySelector('[data-act="copy-waiter"]');
  if (bCopy) bCopy.onclick = async () => {
    const el = document.querySelector('#waiter-url');
    if (!el) return;
    try { await navigator.clipboard.writeText(el.value); toast('اللينك اتنسخ'); } catch { el.select(); document.execCommand('copy'); toast('اللينك اتنسخ'); }
  };
  document.querySelectorAll('[data-switch]').forEach((b) => b.onclick = async () => {
    const k = b.dataset.switch;
    const cur = s[k] === true || s[k] === 1 || s[k] === '1' || s[k] === 'true';
    try {
      await api('/settings', { method: 'PATCH', body: { [k]: !cur } });
      toast(!cur ? 'اتفتح' : 'اتقفل');
      screenSettings(tab);
    } catch (e) { toast(e.message, true); }
  });
  const paintMenuState = async () => {
    const box = document.querySelector('#menu-state');
    if (!box) return;
    try {
      const st = await api('/online/state');
      box.innerHTML = `<div class="kv"><span>العنوان</span><b class="ltr" style="font-size:11px">${esc(st.link || 'لسه ما اتحددش')}</b></div>
        ${st.short_link_stale ? '<div class="note bad" style="margin:6px 0">اللينك القصير القديم بقى على منيو قديم بعد تغيير الكود — اضغط «اعمل لينك جديد» يعمل واحد جديد.</div>' : ''}
        <div class="kv"><span>آخر نشر للمنيو</span><b>${esc(st.last_push || 'لسه')}</b></div>
        ${st.last_push_error ? `<div class="kv"><span style="color:#D8232B">خطأ النشر</span><b style="color:#D8232B;font-size:11px">${esc(st.last_push_error)}</b></div>` : ''}
        <div class="kv"><span>آخر استلام للأوردرات</span><b>${esc(st.last_drain || 'لسه')}</b></div>
        ${st.last_drain_error ? `<div class="kv"><span style="color:#D8232B">خطأ الاستلام</span><b style="color:#D8232B;font-size:11px">${esc(st.last_drain_error)}</b></div>` : ''}
        <div class="kv"><span>أوردرات النهاردة</span><b>${st.orders_today}</b></div>`;
    } catch (e) { box.innerHTML = `<div style="color:#D8232B;font-size:12px">${esc(e.message)}</div>`; }
  };
  if (document.querySelector('#menu-state')) paintMenuState();
  const pushBtn = document.querySelector('[data-act="online-push"]');
  if (pushBtn) pushBtn.onclick = async () => {
    pushBtn.disabled = true;
    try { const r = await api('/online/push', { method: 'POST' }); toast('اتنشر: ' + (r.items || 0) + ' صنف'); }
    catch (e) { toast(e.message, true); }
    pushBtn.disabled = false;
    paintMenuState();
  };
  const testBtn = document.querySelector('[data-act="online-test"]');
  if (testBtn) testBtn.onclick = async () => {
    testBtn.disabled = true;
    try {
      const r = await api('/online/test', { method: 'POST' });
      if (r.ok) toast(`العنوان شغال: ${r.items} صنف${r.stale ? ' — بس المنيو قديم' : ''}`);
      else toast('العنوان مش راد: ' + (r.error || ''), true);
    } catch (e) { toast(e.message, true); }
    testBtn.disabled = false;
    paintMenuState();
  };
  const baseBtn = document.querySelector('[data-act="save-menu-base"]');
  if (baseBtn) baseBtn.onclick = async () => {
    const v = (document.querySelector('#menu-base') || {}).value.trim().replace(/\/+$/, '');
    if (!/^https:\/\//.test(v)) return toast('العنوان لازم يبدأ بـ https://', true);
    baseBtn.disabled = true;
    try {
      await api('/settings', { method: 'PATCH', body: { online_public_base: v } });
      const r = await api('/online/push', { method: 'POST' });
      toast(r.ok ? ('اتنشر: ' + (r.items || 0) + ' صنف') : ('اتحفظ، بس النشر: ' + (r.error || r.skipped || '')), !r.ok);
      screenSettings('online');
    } catch (e) { toast(e.message, true); }
    baseBtn.disabled = false;
  };
  const copyBtn = document.querySelector('[data-act="copy-menu"]');
  if (copyBtn) copyBtn.onclick = async () => {
    try {
      const field = document.querySelector('#menu-link');
      const r = await api('/online/link');
      const url = (field && field.value && field.value.startsWith('http')) ? field.value : r.url;
      if (navigator.clipboard) await navigator.clipboard.writeText(url);
      toast('اتنسخ: ' + url);
    } catch (e) { toast(e.message, true); }
  };
  const printBtn = document.querySelector('[data-act="print-card"]');
  if (printBtn) printBtn.onclick = () => { window.open('/card', '_blank', 'width=520,height=720'); };
  const newBtn = document.querySelector('[data-act="refresh-menu"]');
  if (newBtn) newBtn.onclick = async () => {
    try { const r = await api('/online/link/new', { method: 'POST' }); toast('لينك جديد: ' + r.url); screenSettings('online'); }
    catch (e) { toast(e.message, true); }
  };
  const save = document.querySelector('[data-act="save"]');
  if (save) save.onclick = async () => {
    const b2 = readProfileForm();
    document.querySelectorAll('[data-s]').forEach((i) => { if (/rate|per|value/.test(i.dataset.s)) b2[i.dataset.s] = Number(i.value); });
    await api('/settings', { method: 'PATCH', body: b2 });
    await boot();
    toast('الإعدادات اتحفظت');
  };
  const lg = document.querySelector('[data-act="logo"]');
  if (lg) lg.onclick = () => logoPick(async (dataUrl) => {
    await api('/settings', { method: 'PATCH', body: { logo_data: dataUrl } });
    await boot(); toast('اللوجو اتحفظ'); screenSettings('profile');
  });
  const lc = document.querySelector('[data-act="logo-clear"]');
  if (lc) lc.onclick = async () => {
    await api('/settings', { method: 'PATCH', body: { logo_data: '' } });
    await boot(); screenSettings('profile');
  };
  const bkBtn = document.querySelector('[data-act="backup"]');
  if (bkBtn) bkBtn.onclick = async () => {
    const r = await api('/backup', { method: 'POST' });
    toast(`نسخة احتياطية: ${r.backup.file} (${(r.backup.bytes / 1024).toFixed(0)} كيلوبايت)`);
    screenSettings('backup');
  };
  // ---- restore: check the file, then merge or full replace, with a typed confirmation
  let restoreChecked = null;
  const rc = document.querySelector('[data-act="restore-check"]');
  if (rc) rc.onclick = async () => {
    const file = (document.querySelector('#restore-file') || {}).value;
    const info = document.querySelector('#restore-info');
    info.innerHTML = '<div style="color:var(--dim);font-size:12.5px">بيفحص الملف…</div>';
    try {
      const r = await api('/restore/check', { method: 'POST', body: { file } });
      restoreChecked = r;
      info.innerHTML = `<div class="rform">
        <div class="rrow"><span>المحل في الملف</span><b>${esc(r.backup.shop || '—')}</b></div>
        <div class="rrow"><span>طلبات في الملف</span><b>${r.backup.orders}</b></div>
        <div class="rrow"><span>طلبات عندك دلوقتي</span><b>${r.current.orders}</b></div>
        <div class="rrow"><span>أصناف في الملف</span><b>${r.backup.items}</b></div>
        <div class="rrow"><span>نسخة الأمان</span><b class="ltr">${esc(r.safety.file)}</b></div></div>
        <div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap">
          <button class="btn ghost" data-act="restore-merge">دمج مع البيانات الحالية</button>
          <button class="btn ghost" data-act="restore-replace">استبدال كامل</button>
        </div>
        <div id="restore-confirm" style="margin-top:10px"></div>`;
      const m = document.querySelector('[data-act="restore-merge"]');
      const rp = document.querySelector('[data-act="restore-replace"]');
      if (m) m.onclick = () => runRestore('merge');
      if (rp) rp.onclick = () => {
        document.querySelector('#restore-confirm').innerHTML = `<div style="font-size:12.5px;color:var(--dim);margin-bottom:6px">الاستبدال الكامل بيمسح بيانات المحل الحالية ويحط اللي في الملف. اكتب كلمة «استبدال» للتأكيد.</div>
          <input id="restore-word" class="inp" placeholder="استبدال">
          <div style="margin-top:8px"><button class="btn amber" data-act="restore-do-replace">نفّذ الاستبدال</button></div>`;
        document.querySelector('[data-act="restore-do-replace"]').onclick = () => runRestore('replace', (document.querySelector('#restore-word') || {}).value);
      };
    } catch (e) {
      info.innerHTML = `<div style="color:#D8232B;font-size:12.5px">${esc(e.message)}</div>`;
    }
  };
  const runRestore = async (mode, confirm) => {
    const file = (document.querySelector('#restore-file') || {}).value;
    try {
      const r = await api('/restore', { method: 'POST', body: { file, mode, confirm } });
      toast(mode === 'replace' ? 'تم الاستبدال — البرنامج هيعيد التشغيل' : `تم الدمج: ${r.restored.inserted} سجل جديد، ${r.restored.skipped} موجود بالفعل`);
      setTimeout(() => restartApp(), 900);
    } catch (e) { toast(e.message, true); }
  };
  const tStart = document.querySelector('[data-act="tun-start"]');
  if (tStart) tStart.onclick = async () => {
    try { await api('/remote/start', { method: 'POST' }); toast('النفق بيقوم… اللينك بيظهر خلال ثواني'); screenSettings('remote'); }
    catch (e) { toast(e.message, true); }
  };
  const tStop = document.querySelector('[data-act="tun-stop"]');
  if (tStop) tStop.onclick = async () => { await api('/remote/stop', { method: 'POST' }); toast('النفق اتقفل'); screenSettings('remote'); };
  const tCode = document.querySelector('[data-act="tun-code"]');
  if (tCode) tCode.onclick = async () => { await api('/remote/code', { method: 'POST' }); toast('كود جديد جاهز'); screenSettings('remote'); };
  document.querySelectorAll('[data-remote-revoke]').forEach((b) => b.onclick = async () => {
    if (!confirm('تقطع الجهاز ده؟ مش هيشوف المحل تاني.')) return;
    await api('/remote/revoke', { method: 'POST', body: { id: Number(b.dataset.remoteRevoke) } });
    toast('الجهاز اتقطع'); screenSettings('remote');
  });
  // the link appears a moment after the tunnel starts, so this tab keeps itself current
  if (tab === 'remote') {
    if (S.remoteTimer) clearInterval(S.remoteTimer);
    S.remoteTimer = setInterval(async () => {
      if (!location.hash.startsWith('#/settings')) { clearInterval(S.remoteTimer); S.remoteTimer = null; return; }
      const st = await api('/remote').catch(() => null);
      if (!st) return;
      const shown = !!document.querySelector('[data-act="tun-stop"]');
      if (st.running !== shown) screenSettings('remote');
    }, 4000);
  }
  const dc = document.querySelector('[data-act="dash-code"]');
  if (dc) dc.onclick = async () => {
    try { await api('/dashboard-phone/code', { method: 'POST' }); toast('كود جديد جاهز — ادخله على الموبايل'); screenSettings('dash'); }
    catch (e) { toast(e.message, true); }
  };
  const dOff = document.querySelector('[data-act="dash-off"]');
  if (dOff) dOff.onclick = async () => { await api('/dashboard-phone/off', { method: 'POST' }); toast('اللوحة اتقفلت'); screenSettings('dash'); };
  document.querySelectorAll('[data-dash-revoke]').forEach((b) => b.onclick = async () => {
    if (!confirm('تفصل الموبايل ده؟ مش هيشوف المحل تاني.')) return;
    try { await api('/dashboard-phone/revoke', { method: 'POST', body: { phone_id: b.dataset.dashRevoke } }); toast('الموبايل اتفصل'); screenSettings('dash'); }
    catch (e) { toast(e.message, true); }
  });
  const rst = document.querySelector('[data-act="reset-all"]');
  if (rst) rst.onclick = async () => {
    const word = (document.querySelector('#reset-word') || {}).value || '';
    if (word.trim() !== 'امسح') return toast('اكتب «امسح» الأول', true);
    // the last gate is a dialog inside the app, so the warning and the licence line are in
    // front of him at the moment he presses the button
    const root = $('#modal-root');
    root.innerHTML = `<div class="overlay"><div class="modal" style="width:540px">
      <header><h2>مسح كل البيانات</h2><button class="x" data-close>×</button></header>
      <div class="body">
        <div class="note bad">ده بيمسح الأصناف والطاولات والطلبات والموظفين والورديات والمشتريات، ويرجّع البرنامج لشاشة أول تشغيل. مفيش رجوع بعد كده غير من النسخة اللي هتتحفظ لوحدها.</div>
        <p style="margin:10px 0 0;color:#3A4051;font-size:12.5px">البرنامج هيعمل نسخة كاملة لوحده قبل المسح، وتلاقيها في تاب «النسخ الاحتياطي» باسم فيه اسم المحل والتاريخ.</p>
        <p style="margin:10px 0 0;color:#3A4051;font-size:12.5px">الترخيص بيفضل زي ما هو: نفس الجهاز ونفس المدة المتبقية.</p>
        <p style="margin:10px 0 0;color:#6B7280;font-size:12px">كتبت «امسح» في الخانة. لو متأكد اضغط «امسح نهائي».</p>
      </div>
      <div class="foot"><button class="btn red" id="reset-confirm">امسح نهائي</button><button class="btn ghost" data-close>إلغاء</button></div>
    </div></div>`;
    root.querySelectorAll('[data-close]').forEach((b) => b.onclick = () => { root.innerHTML = ''; });
    $('#reset-confirm').onclick = async () => {
      try {
        const rr = await api('/reset', { method: 'POST', body: { confirm: 'امسح' } });
        S.token = null; sessionStorage.removeItem('srcf_token');
        // the copy is the only way back, so its name and folder stay on the screen until he
        // has read them, instead of a toast that reloads away
        const bk = rr.backup || {};
        root.innerHTML = `<div class="overlay"><div class="modal" style="width:560px">
          <header><h2>اتمسح — والنسخة محفوظة</h2></header>
          <div class="body">
            <p style="margin:0;color:#3A4051;font-size:12.5px">نسخة كاملة من المحل القديم اتحفظت قبل المسح:</p>
            <div class="device" style="margin-top:8px;font-size:11px">${esc(bk.file || '')}</div>
            <p style="margin:8px 0 0;color:#6B7280;font-size:11.5px">تلاقيها في تاب «النسخ الاحتياطي»، وفي المجلد: <span dir="ltr">${esc(bk.dir || '')}</span></p>
            <p style="margin:10px 0 0;color:#3A4051;font-size:12.5px">الترخيص زي ما هو. البرنامج هيفتح على شاشة أول تشغيل.</p>
          </div>
          <div class="foot"><button class="btn green" id="reset-done">تمام</button></div>
        </div></div>`;
        document.getElementById('reset-done').onclick = () => location.reload();
      } catch (e) { toast(e.message, true); }
    };
  };
  const ls = document.querySelector('[data-act="lic-screen"]');
  if (ls) ls.onclick = () => go('#/license');
  const act = document.querySelector('[data-act="activate"]');
  if (act) act.onclick = async () => {
    try {
      const r = await api('/license/activate', { method: 'POST', body: { text: $('#lic').value } });
      $('#lic-msg').innerHTML = `<div class="note">تم التفعيل. العميل: ${esc(r.license.customer || '—')}</div>`;
      await boot();
      setTimeout(() => screenSettings('sub'), 800);
    } catch (e) { $('#lic-msg').innerHTML = `<div class="note bad">${esc(e.message)}</div>`; }
  };
}

// ------------------------------------------------------------------ soon pages
function screenSoon(title, phase, what) {
  mountShell(`<div class="strip"><span class="stat">المرحلة ${phase}</span><div class="spacer"></div></div>
  <div class="page"><div class="panel"><h3>${esc(title)}</h3><div style="padding:16px">
    <div class="note">الشاشة دي في المرحلة ${phase} من الخطة. اللي بيتبني دلوقتي هو الأساس: قاعدة البيانات، الترخيص، الطباعة، وشكل البرنامج.
    <br><br>${esc(what)}</div></div></div></div>`, null);
}


// ------------------------------------------------------------------ editing everything
async function editItem(item, only, presetCategory) {
  const [menu, pr] = await Promise.all([api('/menu'), api('/printers')]);
  const cats = menu.categories;
  const fields = only ? [{ key: 'price', label: 'السعر', type: 'number' }] : [
    { key: 'name', label: 'الاسم' },
    { key: 'name_en', label: 'الاسم بالإنجليزي' },
    { key: 'category_id', label: 'التصنيف', type: 'select', options: cats.map((c) => ({ value: c.id, label: c.name })) },
    { key: 'weighed', label: 'بيع بالوزن', type: 'check', hint: 'السعر للوحدة، والكمية تتحسب بكسر زي ١٫٤' },
    { key: 'price', label: 'سعر البيع (للوحدة)', type: 'number' },
    { key: 'cost', label: 'التكلفة', type: 'number' },
    { key: 'barcode', label: 'الباركود' },
    { key: 'unit', label: 'وحدة القياس', type: 'unit', options: ['كجم', 'جرام', 'لتر', 'مل', 'قطعة', 'حبة'] },
    { key: 'kitchen_printer_id', label: 'طابعة المطبخ', type: 'select', options: [{ value: '', label: '—' }, ...pr.printers.map((x) => ({ value: x.id, label: x.name }))] },
    { key: 'active', label: 'ظاهر في المنيو', type: 'check', hint: 'مفعّل' },
    { key: 'image', label: 'صورة الصنف', type: 'photo' },
  ];
  formModal({
    title: item ? 'تعديل ' + item.name : 'صنف جديد',
    fields,
    values: item || { category_id: presetCategory, unit: 'حبة', active: 1, price: 0, cost: 0 },
    onSubmit: async (v, photos) => {
      if (v.kitchen_printer_id === '') v.kitchen_printer_id = null;
      delete v.image;
      let savedId = item && item.id;
      if (item) await api('/items/' + item.id, { method: 'PATCH', body: v });
      else { const r = await api('/items', { method: 'POST', body: v }); savedId = r.item.id; }
      if (photos.image) await api('/items/' + savedId + '/photo', { method: 'POST', body: { dataUrl: photos.image } });
      itemCache = {};
      toast('اتحفظ');
      go(location.hash);
    },
  });
}

async function editTable(table, areasIn) {
  const areas = areasIn || (await api('/tables')).areas;
  formModal({
    title: table ? 'تعديل ' + table.name : 'طاولة جديدة',
    fields: [
      { key: 'name', label: 'اسم الطاولة' },
      { key: 'area_id', label: 'المنطقة', type: 'select', options: areas.map((a) => ({ value: a.id, label: a.name })) },
      { key: 'seats', label: 'عدد الأفراد', type: 'number' },
      { key: 'shape', label: 'الشكل', type: 'select', options: [{ value: 'square', label: 'مربع' }, { value: 'round', label: 'دائري' }] },
      { key: 'status', label: 'الحالة', type: 'select', options: [{ value: 'free', label: 'فاضي' }, { value: 'reserved', label: 'محجوز' }, { value: 'cleaning', label: 'تنظيف' }] },
    ],
    values: table || { seats: 4, shape: 'square', status: 'free', area_id: areas[0] && areas[0].id },
    onSubmit: async (v) => {
      if (table) await api('/tables/' + table.id, { method: 'PATCH', body: v });
      else await api('/tables', { method: 'POST', body: v });
      toast('اتحفظ'); go('#/tables');
    },
  });
}

async function editCategory(cat) {
  formModal({
    title: cat ? 'تعديل ' + cat.name : 'تصنيف جديد',
    fields: [{ key: 'name', label: 'اسم التصنيف' }, { key: 'color', label: 'اللون (كود)', value: '#3B8FD9' }, { key: 'sort', label: 'الترتيب', type: 'number' }],
    values: cat || { color: '#3B8FD9', sort: 0 },
    onSubmit: async (v) => {
      if (cat) await api('/categories/' + cat.id, { method: 'PATCH', body: v });
      else await api('/categories', { method: 'POST', body: v });
      itemCache = {}; toast('اتحفظ'); go(location.hash);
    },
  });
}

function editPrinter(p) {
  formModal({
    title: 'تعديل ' + p.name,
    fields: [
      { key: 'name', label: 'اسم الطابعة' },
      { key: 'transport', label: 'الاتصال', type: 'select', options: [{ value: 'network', label: 'شبكة (IP)' }, { value: 'spooler', label: 'ويندوز / ماك' }, { value: 'file', label: 'ملف (تجربة)' }] },
      { key: 'host', label: 'العنوان' },
      { key: 'port', label: 'البورت', type: 'number' },
      { key: 'width_mm', label: 'عرض الورق', type: 'select', options: [{ value: 80, label: '80 مم' }, { value: 58, label: '58 مم' }] },
      { key: 'arabic_mode', label: 'وضع العربي', type: 'select', options: [{ value: 'codepage', label: 'كود بيج ١٢٥٦ (أسرع)' }, { value: 'raster', label: 'صور (أي طابعة)' }] },
    ],
    values: p,
    onSubmit: async (v) => { await api('/printers/' + p.id, { method: 'PATCH', body: v }); toast('اتحفظ'); go('#/printers'); },
  });
}

async function moveOrderTo(orderId) {
  const data = await api('/tables');
  const free = data.tables.filter((t) => !t.order);
  if (!free.length) return toast('مفيش طاولة فاضية', true);
  const target = await pickFrom('انقل الطلب لطاولة', free, (t) => `${t.name} · ${t.seats} أفراد`);
  if (!target) return;
  const r = await api('/orders/' + orderId + '/move', { method: 'POST', body: { tableId: target.id } });
  S.order = r.order; toast('اتنقل لـ ' + target.name); go('#/pos');
}

async function mergeOrder(orderId) {
  const data = await api('/orders-list');
  const others = data.orders.filter((o) => o.id !== orderId);
  if (!others.length) return toast('مفيش طلب تاني تدمجه فيه', true);
  const target = await pickFrom('ادمج في', others, (o) => `#${o.number} · ${o.table_name || 'تيك أواي'} · ${money(o.total)}`);
  if (!target) return;
  const r = await api('/orders/' + orderId + '/merge', { method: 'POST', body: { intoOrderId: target.id } });
  S.order = r.order; toast('اتدمج في #' + target.number); go('#/pos');
}

async function splitSelected() {
  if (!S.order) return;
  const ids = [...(S.sel || [])];
  if (!ids.length) return toast('اختار الأسطر الأول (كليك على السطر)', true);
  try {
    const r = await api('/orders/' + S.order.id + '/split', { method: 'POST', body: { lineIds: ids } });
    S.order = r.order; S.sel = new Set();
    toast('اتقسمت — فاتورة #' + r.split.number + ' في ' + money(r.split.total));
    screenPos();
  } catch (e) { toast(e.message, true); }
}

function discountModal(orderId) {
  formModal({
    title: 'خصم على الفاتورة',
    fields: [{ key: 'pct', label: 'نسبة الخصم %', type: 'number' }, { key: 'amount', label: 'أو مبلغ ثابت', type: 'number' }],
    values: { pct: 0, amount: 0 },
    submitLabel: 'تطبيق',
    onSubmit: async (v) => {
      const body = v.pct ? { pct: v.pct } : { amount: v.amount };
      const r = await api('/orders/' + orderId + '/discount', { method: 'POST', body });
      S.order = r.order; toast('اتطبق الخصم'); screenPos();
    },
  });
}

function modifierModal(item, onDone) {
  const groups = item.modifiers || [];
  const root = $('#modal-root');
  root.innerHTML = `<div class="overlay"><div class="modal" style="width:460px">
    <header><h2>${esc(item.name)}</h2><button class="x" data-close>×</button></header>
    <div class="body">
      ${groups.map((g) => `<div style="margin-bottom:12px"><div style="font-weight:800;margin-bottom:6px">${esc(g.name)}${g.required ? ' <span style="color:#D8232B">*</span>' : ''}</div>
        <div style="display:flex;flex-wrap:wrap;gap:6px">${g.options.map((o) => `<label style="display:flex;gap:6px;align-items:center;border:1px solid #D9DCE6;border-radius:6px;padding:6px 9px;font-weight:700">
          <input type="checkbox" value="${o.id}" data-g="${g.id}" style="width:auto"> ${esc(o.name)}${o.price ? ` +${money(o.price)}` : ''}</label>`).join('')}</div></div>`).join('')}
      <div class="form-row"><label>ملاحظة</label><input id="mod-note"></div>
    </div>
    <div class="foot"><button class="btn green" id="mod-add">إضافة للطلب</button><button class="btn ghost" data-close>إلغاء</button></div>
  </div></div>`;
  root.querySelectorAll('[data-close]').forEach((b) => b.onclick = () => { root.innerHTML = ''; });
  $('#mod-add').onclick = () => {
    const chosen = [];
    root.querySelectorAll('input[data-g]:checked').forEach((c) => {
      const g = groups.find((x) => String(x.id) === c.dataset.g);
      const o = g.options.find((x) => String(x.id) === c.value);
      chosen.push({ name: o.name, price: o.price });
    });
    const note = $('#mod-note').value;
    root.innerHTML = '';
    onDone(chosen, note);
  };
}

async function screenStaff() {
  const { staff } = await api('/staff');
  const boot = await api('/boot');
  const roles = { owner: 'صاحب المحل', manager: 'مدير', cashier: 'كاشير', waiter: 'ويتر', kitchen: 'مطبخ' };
  const html = `<div class="strip"><span class="stat">موظفين <b>${staff.length}</b></span>
    <span class="stat">وردية <b>${boot.shift ? 'مفتوحة من ' + esc(boot.shift.opened_at.slice(11, 16)) : 'مقفولة'}</b></span>
    <div class="spacer"></div>
    <button class="btn lime" data-act="new-staff">موظف جديد</button>
    ${boot.shift ? '<button class="btn red" data-act="close-shift">قفل الوردية</button>' : '<button class="btn amber" data-act="open-shift">فتح وردية</button>'}</div>
  <div class="page"><div class="panel" style="margin-bottom:12px"><h3>آخر الورديات <span style="margin-inline-start:auto;font-size:11px;color:#6B7280">كليك يمين = تعديل</span></h3>
    ${(boot.shifts || []).length ? boot.shifts.map((sh) => `<div class="kv" data-entity="shift:${sh.id}" style="cursor:context-menu">
      <span>${esc(String(sh.opened_at).slice(0, 16))} · ${esc(sh.user_name || '')}</span>
      <b style="font-size:11.5px">${sh.status === 'open' ? 'مفتوحة' : 'مقفولة'} · ${money(sh.opening_cash)}</b></div>`).join('') : '<div class="empty">مفيش ورديات مسجلة</div>'}
  </div><div class="panel"><h3>الموظفين</h3>
    <div class="grid-hd olist-hd" style="grid-template-columns:1fr 150px 110px 90px"><span>الاسم</span><span>الدور</span><span>الحالة</span><span></span></div>
    ${staff.map((u) => `<div class="olist-row" style="grid-template-columns:1fr 150px 110px 90px" data-entity="staff:${u.id}" data-staff="${u.id}">
      <span style="font-weight:700">${esc(u.name)}</span><span>${roles[u.role] || u.role}</span>
      <span style="color:${u.active ? '#2E9E5B' : '#D8232B'};font-weight:700">${u.active ? 'شغال' : 'موقوف'}</span>
      <button class="btn ghost" data-edit-staff="${u.id}" style="padding:3px 8px;font-size:11px">تعديل</button></div>`).join('')}
  </div></div>`;
  mountShell(html, '#/staff');
  const openStaff = (u) => formModal({
    title: u ? 'تعديل ' + u.name : 'موظف جديد',
    fields: [
      { key: 'name', label: 'الاسم' },
      { key: 'role', label: 'الدور', type: 'select', options: Object.entries(roles).map(([value, label]) => ({ value, label })) },
      { key: 'pin', label: u ? 'رقم سري جديد (سيبه فاضي لو مش هتغيره)' : 'الرقم السري' },
      { key: 'active', label: 'شغال', type: 'check', hint: 'مفعّل' },
    ],
    values: u || { role: 'cashier', active: 1 },
    onSubmit: async (v) => {
      if (u) await api('/staff/' + u.id, { method: 'PATCH', body: v });
      else await api('/staff', { method: 'POST', body: v });
      toast('اتحفظ'); screenStaff();
    },
  });
  document.querySelector('[data-act="new-staff"]').onclick = () => openStaff(null);
  document.querySelectorAll('[data-edit-staff]').forEach((b) => b.onclick = (e) => {
    e.stopPropagation(); openStaff(staff.find((x) => x.id === Number(b.dataset.editStaff)));
  });
  const openBtn = document.querySelector('[data-act="open-shift"]');
  if (openBtn) openBtn.onclick = () => formModal({
    title: 'فتح وردية', fields: [{ key: 'openingCash', label: 'النقدية الافتتاحية', type: 'number' }], values: { openingCash: 0 },
    onSubmit: async (v) => { await api('/shifts/open', { method: 'POST', body: v }); await boot(); toast('الوردية اتفتحت'); screenStaff(); },
  });
  const closeBtn = document.querySelector('[data-act="close-shift"]');
  if (closeBtn) closeBtn.onclick = () => formModal({
    title: 'قفل الوردية', fields: [{ key: 'closingCash', label: 'النقدية في الدرج', type: 'number' }], values: { closingCash: 0 },
    onSubmit: async (v) => {
      const r = await api('/shifts/close', { method: 'POST', body: v });
      await boot();
      toast(`الوردية اتقفلت. المتوقع ${money(r.expected)}`);
      screenStaff();
    },
  });
}


// ------------------------------------------------------------------ audit log
// Every edit, delete, archive, payment and login the app records, in one read-only screen.
// Nothing here can be changed: the log is append-only in the database itself.
async function screenAudit(params) {
  const q = params || {};
  const qs = new URLSearchParams();
  if (q.entity) qs.set('entity', q.entity);
  if (q.user) qs.set('user', q.user);
  if (q.q) qs.set('q', q.q);
  if (q.from) qs.set('from', q.from);
  if (q.to) qs.set('to', q.to);
  const data = await api('/audit' + (qs.toString() ? '?' + qs.toString() : ''));
  const when = (t) => esc(String(t || '').replace('T', ' ').slice(0, 16));
  const html = `<div class="strip">
    <span class="stat">حركات مسجلة <b>${data.total}</b></span>
    <span class="stat">معروض <b>${data.entries.length}</b></span>
    <div class="spacer"></div>
    <input id="au-q" value="${esc(q.q || '')}" placeholder="دور على اسم أو تغيير" style="padding:6px 10px;border:1px solid #D9DCE6;border-radius:6px;min-width:200px">
    <select id="au-entity" style="padding:6px;border:1px solid #D9DCE6;border-radius:6px">
      <option value="">كل الأنواع</option>
      ${data.entities.map((e) => `<option value="${esc(e.key)}" ${q.entity === e.key ? 'selected' : ''}>${esc(e.label)}</option>`).join('')}
    </select>
    <select id="au-user" style="padding:6px;border:1px solid #D9DCE6;border-radius:6px">
      <option value="">كل المستخدمين</option>
      ${data.users.map((u) => `<option value="${u.id}" ${String(q.user) === String(u.id) ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}
    </select>
    <button class="btn ghost" data-act="apply">تصفية</button>
  </div>
  <div class="page"><div class="panel"><h3>سجل التعديلات والحذف
      <span style="margin-inline-start:auto;font-size:11px;color:#6B7280">مقفول — للقراءة بس</span></h3>
    <div style="padding:10px"><div class="note">${esc(data.note)}</div></div>
    <div class="grid-hd olist-hd" style="grid-template-columns:130px 130px 1fr 150px 90px"><span>الوقت</span><span>مين</span><span>إيه اللي حصل</span><span>على إيه</span><span></span></div>
    ${data.entries.length ? data.entries.map((e) => `<div class="olist-row" style="grid-template-columns:130px 130px 1fr 150px 90px" data-audit="${e.id}">
      <span style="font-size:11.5px;color:#4B5563" class="ltr">${when(e.at)}</span>
      <span style="font-weight:700">${esc(e.user_name)}</span>
      <span>${esc(e.action_ar)}${e.changes.length ? ` <span style="color:#6B7280;font-size:11px">· ${e.changes.length} حقل</span>` : ''}
        ${e.changes.length ? `<div style="font-size:11px;color:#6B7280;margin-top:2px">${e.changes.slice(0, 3).map((c) =>
          `${esc(c.label || c.col)}: ${bidi(c.from == null ? '—' : String(c.from).slice(0, 24))} ← ${bidi(c.to == null ? '—' : String(c.to).slice(0, 24))}`).join(' · ')}${e.changes.length > 3 ? ' …' : ''}</div>` : ''}</span>
      <span style="font-size:11.5px">${esc(e.entity_label || e.entity || '—')}${e.entity_id ? ' #' + esc(e.entity_id) : ''}</span>
      <button class="btn ghost" data-audit-open="${e.id}" style="padding:3px 8px;font-size:11px">التفاصيل</button></div>`).join('') : '<div class="empty">مفيش حركات بالفلتر ده</div>'}
  </div></div>`;
  mountShell(html, '#/audit');
  const apply = () => screenAudit({ entity: $('#au-entity').value, user: $('#au-user').value, q: $('#au-q').value.trim() });
  document.querySelector('[data-act="apply"]').onclick = apply;
  $('#au-q').onkeydown = (e) => { if (e.key === 'Enter') apply(); };
  document.querySelectorAll('[data-audit-open]').forEach((b) => b.onclick = () => {
    const e2 = data.entries.find((x) => String(x.id) === b.dataset.auditOpen);
    if (!e2) return;
    openModal(`${e2.action_ar} — ${e2.entity_label}${e2.entity_id ? ' #' + e2.entity_id : ''}`,
      `<div class="kv"><span>الوقت</span><b class="ltr">${when(e2.at)}</b></div>
       <div class="kv"><span>مين</span><b>${esc(e2.user_name)}</b></div>
       ${e2.note ? `<div class="note" style="margin:6px 0">${esc(e2.note)}</div>` : ''}
       ${e2.changes.length ? e2.changes.map((c) => `<div class="kv"><span>${esc(c.label || c.col)}</span><b><span style="color:#B4242B;text-decoration:line-through">${bidi(c.from == null ? '—' : c.from)}</span> ← <span style="color:#2E7D46">${bidi(c.to == null ? '—' : c.to)}</span></b></div>`).join('') : ''}
       ${(e2.before || []).length ? `<div style="font-weight:800;font-size:12px;margin:10px 0 4px">السجل وقت ${esc(e2.action_ar)}</div>
         ${e2.before.map((b) => `<div class="kv" style="font-size:11.5px"><span>${esc(b.label || b.col)}</span><b>${bidi(b.value == null ? '—' : String(b.value).slice(0, 80))}</b></div>`).join('')}` : ''}
       ${!e2.changes.length && !(e2.before || []).length && e2.details ? `<div class="kv"><span>التفاصيل</span><b style="font-size:11.5px">${esc(typeof e2.details === 'string' ? e2.details : JSON.stringify(e2.details))}</b></div>` : ''}
       <div class="note" style="margin-top:10px">السجل ده مقفول — مفيش تعديل ولا مسح.</div>`, 560);
  });
}

// ------------------------------------------------------------------ toast
// ------------------------------------------------------------------ the assistant
// One floating button on every screen. The shop can type a question or photograph a supplier
// invoice; the photo is re-encoded through a canvas first so nothing but pixels leaves the
// machine. What comes back is a proposal, and nothing is written until the summary is approved.
const ASSIST_LIMIT = 30;

function assistState() {
  if (!S.assist) S.assist = { open: false, busy: false, msgs: [], photo: null, used: null, limit: ASSIST_LIMIT, fetched: false };
  return S.assist;
}

function assistToggle(force) {
  const st = assistState();
  st.open = force === undefined ? !st.open : Boolean(force);
  renderAssist();
  if (st.open && !st.fetched) { st.fetched = true; assistUsage(); }
}

async function assistUsage() {
  const st = assistState();
  try {
    const u = await api('/assistant/usage');
    st.used = u.used; st.limit = u.limit || ASSIST_LIMIT; renderAssist();
  } catch { /* the counter shows the last number it knew */ }
}

// A photo of a supplier invoice is re-encoded: EXIF (where and when it was taken), the camera
// model and any embedded thumbnail are dropped, and a big phone photo is shrunk so it uploads.
function assistStrip(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const max = 1600;
      const scale = Math.min(1, max / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
      c.height = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
      const g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
      g.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve({ dataUrl: c.toDataURL('image/jpeg', 0.85), mime: 'image/jpeg', w: c.width, h: c.height });
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('الصورة مش مقروءة')); };
    img.src = url;
  });
}

function assistPickPhoto() {
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = 'image/*'; inp.setAttribute('capture', 'environment');
  inp.style.display = 'none';
  document.body.appendChild(inp);
  inp.onchange = async () => {
    const file = inp.files && inp.files[0];
    inp.remove();
    if (!file) return;
    try { assistState().photo = await assistStrip(file); renderAssist(); }
    catch (e) { toast(e.message, true); }
  };
  inp.click();
}

function assistLineRows(p) {
  const lines = Array.isArray(p.lines) ? p.lines : [];
  if (!lines.length) return '';
  return `<table class="as-lines"><tr><th>البند</th><th>الكمية</th><th>السعر</th><th>الإجمالي</th></tr>
    ${lines.map((l) => `<tr><td>${esc(l.name || '')}</td><td>${num(l.qty)}${l.unit ? ' ' + esc(l.unit) : ''}</td>
      <td>${money(l.price)}</td><td>${money((Number(l.qty) || 0) * (Number(l.price) || 0))}</td></tr>`).join('')}</table>`;
}

function assistCardHtml(m, i) {
  const p = m.proposal || {};
  if (m.done) {
    return `<div class="as-card done">
      <div class="as-card-h">${p.kind === 'items' ? 'الأصناف اتضافت' : 'فاتورة الشراء اتسجلت'}</div>
      <div class="as-card-body">
        <div class="kv"><span>${p.kind === 'items' ? 'عدد الأصناف' : 'رقم الفاتورة'}</span><b>${p.kind === 'items' ? (m.done.ids || []).length : '#' + m.done.id}</b></div>
        ${p.kind === 'items' ? '' : `<div class="kv"><span>الإجمالي</span><b>${money(m.done.total)} جنيه</b></div>`}
        ${(m.done.new_materials || []).length ? `<div class="kv"><span>مواد جديدة في المخزون</span><b>${esc(m.done.new_materials.join('، '))}</b></div>` : ''}
        <button class="btn ghost" data-as-go="${p.kind === 'items' ? '#/menu' : '#/purchases'}" style="margin-top:8px">افتح ${p.kind === 'items' ? 'المنيو' : 'المشتريات'}</button>
      </div></div>`;
  }
  if (m.cancelled) {
    return `<div class="as-card"><div class="as-card-h muted">اتلغت — مفيش حاجة اتسجلت</div></div>`;
  }
  const kindAr = p.kind === 'items' ? 'ملخص الأصناف' : 'ملخص فاتورة الشراء';
  const lines = Array.isArray(p.lines) ? p.lines : [];
  const total = lines.reduce((s, l) => s + (Number(l.qty) || 0) * (Number(l.price) || 0), 0);
  const canApprove = p.kind === 'items'
    ? ((S.boot && S.boot.perms) || []).includes('menu')
    : ((S.boot && S.boot.perms) || []).includes('purchases');
  return `<div class="as-card">
    <div class="as-card-h">${kindAr}</div>
    <div class="as-card-body">
      ${p.supplier ? `<div class="kv"><span>المورد</span><b>${esc(p.supplier)}</b></div>` : ''}
      ${p.date ? `<div class="kv"><span>التاريخ</span><b>${esc(p.date)}</b></div>` : ''}
      ${assistLineRows(p)}
      ${lines.length ? `<div class="kv total"><span>الإجمالي</span><b>${money(p.total || total)} جنيه</b></div>` : ''}
      <div class="as-note">لسه ما اتسجلش حاجة. راجع الأرقام، ولو تمام اعتمد.</div>
      <div class="as-card-btns">
        ${canApprove
          ? `<button class="btn green" data-as-ok="${i}">اعتمد</button>`
          : `<button class="btn ghost" disabled title="مالكش صلاحية">اعتماد محتاج صلاحية ${p.kind === 'items' ? 'المنيو' : 'المشتريات'}</button>`}
        <button class="btn ghost" data-as-no="${i}">إلغاء</button>
      </div>
    </div></div>`;
}

function assistMsgHtml(m, i) {
  if (m.role === 'user') {
    return `<div class="as-msg me">${m.photo ? `<img class="as-thumb" src="${m.photo}" alt="">` : ''}<div class="as-bubble">${esc(m.text)}</div></div>`;
  }
  if (m.error) return `<div class="as-msg"><div class="as-bubble bad">${esc(m.error)}</div></div>`;
  const p = m.proposal || {};
  if (p.kind === 'answer' || (!p.kind && p.answer)) {
    return `<div class="as-msg"><div class="as-bubble">${esc(p.answer || p.text || '')}</div></div>`;
  }
  return `<div class="as-msg">${assistCardHtml(m, i)}</div>`;
}

function renderAssist() {
  const st = assistState();
  const root = $('#assist-root');
  if (!root) return;
  const fab = $('#assist-fab');
  if (fab) fab.classList.toggle('on', st.open);
  if (!st.open) { root.innerHTML = ''; return; }
  const left = st.used == null ? st.limit : Math.max(0, st.limit - st.used);
  const spent = left === 0 && st.used != null;
  root.innerHTML = `<div class="as-panel">
    <header>
      <span class="as-title">${ICON.spark} المساعد</span>
      <span class="as-quota">${spent ? 'خلصت رسائل النهاردة' : `فاضل ${left} من ${st.limit} النهاردة`}</span>
      <button class="x" id="as-close">×</button>
    </header>
    <div class="as-body" id="as-body">
      ${st.msgs.length ? st.msgs.map(assistMsgHtml).join('')
        : `<div class="as-hint">اسأل عن أي حاجة في المحل، أو صوّر فاتورة مورد وهو يقراها ويحوّلها لمشتريات تشوفها وتوافق عليها الأول.</div>`}
      ${st.busy ? `<div class="as-msg"><div class="as-bubble typing">بيفكر…</div></div>` : ''}
      ${spent ? `<div class="as-msg"><div class="as-bubble bad">خلصت الـ ${st.limit} رسالة بتوع النهاردة على الترخيص ده. المساعد بيرجع بكرة، وكل الأجهزة على نفس الترخيص بتشترك في نفس العدد.</div></div>` : ''}
    </div>
    <div class="as-foot">
      ${st.photo ? `<div class="as-photo"><img src="${st.photo.dataUrl}" alt=""><span>الصورة جاهزة — الموقع والبيانات اتشالت</span><button class="btn ghost" id="as-drop">شيل</button></div>` : ''}
      <div class="as-input">
        <button class="btn ghost" id="as-cam" title="صوّر فاتورة">${ICON.camera}</button>
        <input id="as-text" placeholder="اكتب سؤالك…" ${st.busy ? 'disabled' : ''} autocomplete="off">
        <button class="btn green" id="as-send" ${st.busy || spent ? 'disabled' : ''}>${st.busy ? '…' : 'إرسال'}</button>
      </div>
    </div>
  </div>`;
  $('#as-close').onclick = () => assistToggle(false);
  $('#as-cam').onclick = assistPickPhoto;
  $('#as-send').onclick = assistSend;
  const drop = $('#as-drop'); if (drop) drop.onclick = () => { st.photo = null; renderAssist(); };
  const txt = $('#as-text');
  txt.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); assistSend(); } };
  txt.focus();
  root.querySelectorAll('[data-as-ok]').forEach((b) => b.onclick = () => assistApprove(Number(b.dataset.asOk)));
  root.querySelectorAll('[data-as-no]').forEach((b) => b.onclick = () => {
    st.msgs[Number(b.dataset.asNo)].cancelled = true; renderAssist();
  });
  root.querySelectorAll('[data-as-go]').forEach((b) => b.onclick = () => { assistToggle(false); go(b.dataset.asGo); });
  const body = $('#as-body'); if (body) body.scrollTop = body.scrollHeight;
}

async function assistSend() {
  const st = assistState();
  if (st.busy) return;
  const box = $('#as-text');
  const text = String((box && box.value) || '').trim();
  if (!text && !st.photo) return;
  st.msgs.push({ role: 'user', text: text || 'اقرأ الصورة دي', photo: st.photo ? st.photo.dataUrl : null });
  const photo = st.photo;
  st.photo = null; st.busy = true;
  renderAssist();
  try {
    const out = await api('/assistant/ask', {
      method: 'POST',
      body: { prompt: text, image: photo ? photo.dataUrl : null, mime: photo ? photo.mime : 'image/jpeg' },
    });
    if (out.used != null) st.used = out.used;
    if (out.limit) st.limit = out.limit;
    st.msgs.push({ role: 'bot', proposal: out.proposal || { kind: 'answer', answer: 'مفيش رد' } });
  } catch (e) {
    st.msgs.push({ role: 'bot', error: e.message });
  }
  st.busy = false;
  renderAssist();
}

async function assistApprove(i) {
  const st = assistState();
  const m = st.msgs[i];
  if (!m || m.done || m.busy) return;
  m.busy = true;
  try {
    const out = await api('/assistant/apply', { method: 'POST', body: { proposal: m.proposal } });
    m.done = out;
    toast(m.proposal.kind === 'items' ? 'الأصناف اتضافت' : `اتسجلت فاتورة شراء #${out.id}`);
    if (m.proposal.kind === 'purchase' && S.boot) S.boot.openOrders = S.boot.openOrders;
  } catch (e) {
    m.busy = false;
    toast(e.message, true);
    renderAssist();
    return;
  }
  m.busy = false;
  renderAssist();
}

function toast(msg, bad) {
  // toasts live outside the screen shell and the modal root, so navigating or
  // re-rendering a screen never wipes a confirmation the cashier still needs to read
  const root = document.querySelector('#toast-root') || document.body;
  const t = el(`<div style="position:fixed;bottom:40px;left:50%;transform:translateX(-50%);z-index:90;background:${bad ? '#D8232B' : '#1F2430'};color:#fff;padding:10px 16px;border-radius:8px;font-weight:700;font-size:12.5px;box-shadow:0 10px 30px rgba(0,0,0,.4)">${esc(msg)}</div>`);
  root.appendChild(t);
  setTimeout(() => t.remove(), 4200);
}
function toastPrint(r, prefix) {
  if (!r) return toast(prefix || 'تم');
  if (r.ok) return toast(`${prefix ? prefix + ' — ' : ''}طبعت على ${r.printer.name} (${r.bytes} بايت)`);
  toast(`${prefix ? prefix + ' — ' : ''}الطباعة فشلت: ${r.error}`, true);
}

// ------------------------------------------------------------------ devices & the shop network
// One branch, several devices. Each device signs in for itself, the main device holds the
// data, and the others find it on the shop network without anyone typing an address.
function timeAgo(ts) {
  const t = Date.parse(String(ts || '').replace(' ', 'T'));
  if (!Number.isFinite(t)) return '—';
  const mins = Math.round((Date.now() - t) / 60000);
  if (mins < 1) return 'دلوقتي';
  if (mins < 60) return `من ${mins} دقيقة`;
  const h = Math.round(mins / 60);
  if (h < 24) return `من ${h} ساعة`;
  return `من ${Math.round(h / 24)} يوم`;
}

async function screenDevices() {
  const [data, st] = await Promise.all([api('/devices'), api('/settings')]);
  const s = st.settings;
  // the device row is the shop's view of this copy, and the setting is how the copy is
  // configured; the two are kept in step by the server, and the row wins if they ever differ
  const mine = data.devices.find((d) => d.current);
  const role = (mine && mine.kind) || s.device_role || 'main';
  const mainUrl = s.main_server_url || '';
  const html = `<div class="strip">
    <span class="stat">أجهزة الفرع <b>${data.devices.length}</b></span>
    <span class="stat">الجهاز ده <b>${esc(s.device_name || DEVICE.name)}</b></span>
    <div class="spacer"></div>
    <button class="btn ghost" data-act="refresh">تحديث</button>
  </div>
  <div class="page"><div class="grid2">
    <div class="panel"><h3>الأجهزة المسجلة</h3>
      <div class="grid-hd olist-hd" style="grid-template-columns:1.4fr 90px 1fr 1fr 150px">
        <span>الجهاز</span><span>النوع</span><span>آخر ظهور</span><span>اللي داخل عليه</span><span></span></div>
      ${data.devices.length ? data.devices.map((d) => `<div class="olist-row" data-entity="device:${d.id}"
        style="grid-template-columns:1.4fr 90px 1fr 1fr 150px;${d.current ? 'background:#FFFDF3' : ''}">
        <span><b>${esc(d.name)}</b>${d.current ? ' <span style="color:#B8891B;font-size:11px">(الجهاز ده)</span>' : ''}
          <span style="display:block;color:#6B7280;font-size:11px;direction:ltr;text-align:right">${esc(d.ip || '')}</span></span>
        <span>${d.kind === 'main' ? 'رئيسي' : 'فرعي'}</span>
        <span>${timeAgo(d.last_seen)}</span>
        <span>${d.user_name ? esc(d.user_name) : '<span style="color:#9AA0AE">مش داخل</span>'}${d.sessions ? ` <span style="color:#6B7280;font-size:11px">(${d.sessions})</span>` : ''}</span>
        <span>${d.current ? '' : `<button class="btn ghost" data-revoke="${d.id}" style="padding:3px 8px;font-size:11px">خروج الجهاز</button>`}</span>
      </div>`).join('') : '<div class="empty">مفيش أجهزة مسجلة لسه</div>'}
      <p style="color:#6B7280;font-size:11.5px;padding:0 12px 12px">كليك يمين على أي جهاز: تغيير الاسم، خليه رئيسي، أو خروجه من الحساب.</p>
    </div>
    <div>
      <div class="panel" style="margin-bottom:12px"><h3>جهاز على الشبكة</h3><div style="padding:12px">
        <p style="margin:0 0 8px;color:#3A4051;font-size:12.5px">الأجهزة التانية اللي شغالة على نفس الشبكة بتظهر هنا لوحدها. اضغط «افتح» عشان تشتغل عليها بجهازك.</p>
        ${data.network.length ? data.network.map((n) => `<div class="kv" style="align-items:center">
          <span><b>${esc(n.name)}</b><span style="display:block;color:#6B7280;font-size:11px;direction:ltr;text-align:right">${esc(n.url)}</span></span>
          <span style="display:flex;gap:6px"><button class="btn green" data-open="${esc(n.url)}" style="padding:3px 10px;font-size:11px">افتح</button></span></div>`).join('')
          : '<div class="empty">مفيش أجهزة تانية ظاهرة دلوقتي</div>'}
        ${(data.self && data.self.addresses && data.self.addresses.length) ? `<div class="note" style="margin-top:8px">عنوان الجهاز ده على الشبكة: <b style="direction:ltr;display:inline-block">${esc(data.self.addresses.join(' · '))}</b>${data.self.port ? ':' + data.self.port : ''}</div>` : ''}
        <div style="display:flex;gap:6px;margin-top:10px">
          <input id="dev-url" dir="ltr" placeholder="http://192.168.1.10:4173" value="${esc(mainUrl)}" style="flex:1;padding:6px;border:1px solid #D9DCE6;border-radius:6px">
          <button class="btn ghost" data-act="probe">اختبر</button>
        </div>
        <div id="dev-msg" style="margin-top:8px"></div>
      </div></div>
      <div class="panel"><h3>وضع الجهاز</h3><div style="padding:12px">
        <div class="kv"><span>الوضع الحالي</span><b>${role === 'client' ? 'جهاز فرعي (بيشتغل على جهاز رئيسي)' : 'جهاز رئيسي (البيانات هنا)'}</b></div>
        <div class="kv"><span>الجهاز الرئيسي</span><b style="direction:ltr">${esc(mainUrl || '—')}</b></div>
        <div style="display:flex;gap:6px;margin-top:10px;flex-wrap:wrap">
          <button class="btn green" data-act="be-main">خلي الجهاز ده رئيسي</button>
          <button class="btn ghost" data-act="be-client">خلي الجهاز ده فرعي</button>
        </div>
        <p style="color:#6B7280;font-size:11.5px;margin-top:10px">الجهاز الفرعي بيسأل الرئيسي كل ما يفتح. لو الرئيسي مقفول، البرنامج بيقول كده بوضوح بدل ما يفضل يحاول في السكوت.</p>
      </div></div>
    </div>
  </div></div>`;
  mountShell(html, '#/devices');
  document.querySelector('[data-act="refresh"]').onclick = () => screenDevices();
  document.querySelectorAll('[data-open]').forEach((b) => b.onclick = () => window.open(b.dataset.open, '_blank'));
  document.querySelectorAll('[data-revoke]').forEach((b) => b.onclick = async () => {
    const r = await api('/devices/' + b.dataset.revoke + '/revoke', { method: 'POST' });
    toast(`الجهاز خرج من ${r.revoked} جلسة`);
    screenDevices();
  });
  const msg = (html2) => { const el2 = $('#dev-msg'); if (el2) el2.innerHTML = html2; };
  document.querySelector('[data-act="probe"]').onclick = async () => {
    const url = ($('#dev-url').value || '').trim();
    if (!url) return msg('<div class="note bad">اكتب عنوان الجهاز الرئيسي الأول</div>');
    const r = await api('/lan/probe', { method: 'POST', body: { url } });
    msg(r.result.ok
      ? `<div class="note">لقيناه: ${esc(r.result.name || '')} · ${esc(r.result.device || '')} · نسخة ${esc(r.result.version || '')}</div>`
      : `<div class="note bad">مش قادر أوصل: ${esc(r.result.error || 'الجهاز مش بيرد')}</div>`);
  };
  document.querySelector('[data-act="be-main"]').onclick = async () => {
    await api('/settings', { method: 'PATCH', body: { device_role: 'main', main_server_url: '' } });
    toast('الجهاز ده بقى الرئيسي');
    screenDevices();
  };
  document.querySelector('[data-act="be-client"]').onclick = async () => {
    const url = ($('#dev-url').value || '').trim();
    if (!url) return msg('<div class="note bad">اكتب عنوان الجهاز الرئيسي الأول</div>');
    const r = await api('/lan/probe', { method: 'POST', body: { url } });
    if (!r.result.ok) return msg(`<div class="note bad">مش قادر أوصل للجهاز ده: ${esc(r.result.error || '')}</div>`);
    await api('/settings', { method: 'PATCH', body: { device_role: 'client', main_server_url: url } });
    toast('الجهاز ده بقى فرعي — هيفتح على الجهاز الرئيسي');
    screenDevices();
  };
}

// A client device asks the main one before it does anything. If the main is off, it says so
// in plain words with a retry, instead of showing an empty till.
async function clientGate(url, message) {
  const app = $('#app');
  app.innerHTML = `<div class="login"><div class="card" style="max-width:460px">
    <div class="logo">${CUP}</div>
    <h1>Smart ResCafe</h1>
    <p class="sub">الجهاز ده بيشتغل على الجهاز الرئيسي</p>
    <div class="note bad" id="gate-msg" style="margin:14px 0;text-align:center">${esc(message || 'بندوّر على الجهاز الرئيسي…')}</div>
    <div class="kv" style="justify-content:center;gap:14px"><span>العنوان</span><b style="direction:ltr;overflow-wrap:anywhere;max-width:280px">${esc(url || '—')}</b></div>
    <div style="display:flex;gap:8px;justify-content:center;margin-top:14px">
      <button class="btn amber" id="retry">حاول تاني</button>
      <button class="btn ghost" id="local">اشتغل على الجهاز ده لوحده</button>
    </div>
    <p style="color:#9AA0AE;font-size:11px;margin-top:14px;text-align:center">لو الرئيسي مقفول: افتحه الأول، أو اسأل صاحب المحل يظبط الشبكة.</p>
  </div></div>`;
  const retry = async () => {
    const btn = app.querySelector('#retry');
    if (btn) btn.disabled = true;
    const mode = await fetch('/api/device-mode').then((r) => r.json()).catch(() => null);
    if (mode && mode.ping && mode.ping.ok) {
      const m = app.querySelector('#gate-msg');
      if (m) m.innerHTML = 'لقيناه — بنفتح…';
      setTimeout(() => { location.href = mode.main_url; }, 500);
      return;
    }
    clientGate(url, (mode && mode.ping && mode.ping.error) || 'الجهاز الرئيسي مش بيرد');
  };
  app.querySelector('#retry').onclick = retry;
  app.querySelector('#local').onclick = async () => {
    await fetch('/api/settings', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', 'x-device-id': DEVICE.id, 'x-device-name': encodeURIComponent(DEVICE.name), ...(S.token ? { 'x-token': S.token } : {}) },
      body: JSON.stringify({ device_role: 'main', main_server_url: '' }),
    }).catch(() => {});
    location.reload();
  };
  setTimeout(retry, 1200);
}

// ------------------------------------------------------------------ receipt designer
// The receipt lines are arranged here: drag to reorder, hide what the shop doesn't want,
// align and size each line, and watch an 80mm preview update before saving.
const ALIGN_AR = { start: 'يمين', center: 'وسط', end: 'شمال' };
const SIZE_AR = { s: 'صغير', m: 'عادي', l: 'كبير', xl: 'كبير جداً' };

async function screenReceiptDesigner() {
  const meta = await api('/receipt-design');
  let design = meta.design;
  const labels = meta.labels;
  const html = `<div class="strip">
    <span class="stat">تصميم الفاتورة <b>80 مم</b></span>
    <div class="spacer"></div>
    <button class="btn ghost" data-act="reset">رجوع للافتراضي</button>
    <button class="btn ghost" data-act="real">فاتورة حقيقية</button>
    <button class="btn lime" data-act="save">حفظ التصميم</button>
  </div>
  <div class="page"><div style="display:grid;grid-template-columns:minmax(0,1fr) 460px;gap:12px;align-items:start">
    <div class="panel"><h3>ترتيب السطور</h3>
      <div id="rd-lines" style="padding:8px 0"></div>
      <p style="color:#6B7280;font-size:11.5px;padding:0 12px 12px">اسحب السطر من المقبض على اليمين لترتيبه. العين تخفي السطر من الفاتورة، والأزرار تظبط المحاذاة وحجم الخط.</p>
    </div>
    <div class="panel"><h3>معاينة 80 مم</h3>
      <div id="rd-preview-wrap" style="padding:12px;display:flex;justify-content:center;background:#EEF0F5;overflow:hidden">
        <div id="rd-preview-frame" style="position:relative;width:302px;height:620px">
          <iframe id="rd-preview" style="position:absolute;top:0;right:0;width:576px;height:620px;border:1px solid #D9DCE6;background:#fff;border-radius:6px;transform-origin:top right"></iframe>
        </div>
      </div>
      <p style="color:#6B7280;font-size:11.5px;padding:0 12px 12px">المعاينة بنفس عرض الطابعة (80 مم) وبتملأ الشاشة على قد ما تقدر، فالسطور بتظهر كاملة مهما كان حجم النافذة.</p>
    </div>
  </div></div>`;
  mountShell(html, '#/receipt-designer');

  // The receipt is laid out at the printer's real width (576px for 80mm). The preview
  // scales that whole page to whatever room the panel has, so nothing is ever clipped,
  // and it redraws on resize.
  const fitPreview = () => {
    const f = $('#rd-preview'); const wrap = $('#rd-preview-wrap'); const box = $('#rd-preview-frame');
    if (!f || !wrap || !box) return;
    const room = Math.max(180, wrap.clientWidth - 24);
    let w = 576;
    let h = 620;
    try {
      const doc = f.contentDocument;
      if (doc && doc.documentElement) {
        w = Math.max(576, doc.documentElement.scrollWidth || 576);
        h = Math.max(320, doc.documentElement.scrollHeight || 0);
      }
    } catch { /* the frame is same-origin, so this only fails before it loads */ }
    const s2 = Math.min(1, room / w);
    f.style.width = w + 'px';
    f.style.transform = `scale(${s2})`;
    f.style.height = h + 'px';
    box.style.width = Math.round(w * s2) + 'px';
    box.style.height = Math.round(h * s2) + 'px';
  };
  if (S.rdResize) window.removeEventListener('resize', S.rdResize);
  S.rdResize = fitPreview;
  window.addEventListener('resize', S.rdResize);

  const preview = async () => {
    const r = await api('/receipt-design/preview', { method: 'POST', body: { design } });
    const f = $('#rd-preview');
    if (!f) return;
    f.onload = () => setTimeout(fitPreview, 80);
    f.srcdoc = r.html;
    setTimeout(fitPreview, 400);
  };

  const render = () => {
    const host = $('#rd-lines');
    host.innerHTML = design.lines.map((l, i) => `<div class="kv" draggable="true" data-line="${l.id}" data-idx="${i}"
        style="gap:8px;padding:7px 12px;border-bottom:1px solid #EDEFF4;background:${l.show ? '#fff' : '#F7F8FB'};cursor:grab">
      <span style="color:#9AA0AE;font-weight:800">⋮⋮</span>
      <b style="flex:1;${l.show ? '' : 'opacity:.45'}">${esc(labels.lines[l.id] || l.id)}</b>
      ${l.id === 'meta' ? `<span style="color:#6B7280;font-size:11px">${Object.keys(design.fields).filter((k) => design.fields[k]).length} حقول</span>` : ''}
      <button class="btn ghost" data-align="${l.id}" style="padding:2px 8px;font-size:11px" title="المحاذاة">${ALIGN_AR[l.align] || l.align}</button>
      <select data-size="${l.id}" style="padding:2px 4px;font-size:11px;border:1px solid #D9DCE6;border-radius:5px">
        ${Object.keys(SIZE_AR).map((k) => `<option value="${k}" ${l.size === k ? 'selected' : ''}>${SIZE_AR[k]}</option>`).join('')}
      </select>
      <button class="btn ${l.show ? 'green' : 'ghost'}" data-show="${l.id}" style="padding:2px 8px;font-size:11px">${l.show ? 'ظاهر' : 'مخفي'}</button>
    </div>${l.id === 'meta' ? `<div style="padding:6px 12px 8px;display:flex;flex-wrap:wrap;gap:4px;background:#FAFBFD">
      ${Object.keys(labels.fields).map((k) => `<label style="display:inline-flex;gap:5px;align-items:center;background:#fff;border:1px solid #D9DCE6;border-radius:14px;padding:3px 9px;font-size:11.5px">
        <input type="checkbox" data-field="${k}" ${design.fields[k] ? 'checked' : ''} style="width:auto"> ${esc(labels.fields[k])}</label>`).join('')}
    </div>` : ''}`).join('');
    host.querySelectorAll('[data-show]').forEach((b) => b.onclick = () => {
      const l = design.lines.find((x) => x.id === b.dataset.show); l.show = !l.show; render(); preview();
    });
    host.querySelectorAll('[data-align]').forEach((b) => b.onclick = () => {
      const l = design.lines.find((x) => x.id === b.dataset.align);
      l.align = l.align === 'start' ? 'center' : l.align === 'center' ? 'end' : 'start';
      render(); preview();
    });
    host.querySelectorAll('[data-size]').forEach((sel) => sel.onchange = () => {
      design.lines.find((x) => x.id === sel.dataset.size).size = sel.value; render(); preview();
    });
    host.querySelectorAll('[data-field]').forEach((c) => c.onchange = () => {
      design.fields[c.dataset.field] = c.checked; preview();
    });
    // drag to reorder: the row under the cursor tells us where to drop
    let dragId = null;
    host.querySelectorAll('[data-line]').forEach((row) => {
      row.ondragstart = (e) => { dragId = row.dataset.line; e.dataTransfer.effectAllowed = 'move'; };
      row.ondragover = (e) => { e.preventDefault(); row.style.borderTop = '2px solid #F2C230'; };
      row.ondragleave = () => { row.style.borderTop = ''; };
      row.ondrop = (e) => {
        e.preventDefault(); row.style.borderTop = '';
        if (!dragId || dragId === row.dataset.line) return;
        const from = design.lines.findIndex((x) => x.id === dragId);
        const to = design.lines.findIndex((x) => x.id === row.dataset.line);
        const [moved] = design.lines.splice(from, 1);
        design.lines.splice(to, 0, moved);
        dragId = null;
        render(); preview();
      };
    });
  };

  render();
  await preview();
  document.querySelector('[data-act="save"]').onclick = async () => {
    const r = await api('/receipt-design', { method: 'PUT', body: { design } });
    design = r.design;
    toast('تصميم الفاتورة اتحفظ');
    render();
  };
  document.querySelector('[data-act="reset"]').onclick = () => { design = meta.defaults; render(); preview(); };
  document.querySelector('[data-act="real"]').onclick = async () => {
    const r = await api('/receipt-design/preview', { method: 'POST', body: { design } });
    if (r.orderId) window.open(`/api/receipt/${r.orderId}.html?width=80&t=${encodeURIComponent(S.token || '')}`, '_blank', 'width=460,height=760');
    else toast('مفيش فواتير لسه', true);
  };
}

// ------------------------------------------------------------------ call centre
// Who is on the line: look the number up, see what they ordered before, start the order
// in one click, and keep a log of every call so nothing gets lost between shifts.
const CALL_OUTCOME = { ordered: 'طلب', no_answer: 'مردش', info: 'استفسار', cancelled: 'ألغى', complaint: 'شكوى' };

async function screenCallCentre(phone, found) {
  const [log, customers] = await Promise.all([api('/calls'), api('/customers')]);
  let data = found || null;
  if (!data && phone) data = await api('/callcenter/lookup?phone=' + encodeURIComponent(phone)).catch(() => null);
  const c = data && data.customer;
  const today = new Date().toISOString().slice(0, 10);
  const todayCalls = log.calls.filter((x) => String(x.at || '').startsWith(today));
  const ordersFromCalls = todayCalls.filter((x) => x.outcome === 'ordered').length;
  const html = `<div class="strip">
    <span class="stat">مكالمات النهاردة <b>${todayCalls.length}</b></span>
    <span class="stat">طلبات من المكالمات <b>${ordersFromCalls}</b></span>
    <div class="spacer"></div>
    <button class="btn ghost" data-act="refresh">تحديث</button>
  </div>
  <div class="page"><div class="grid2">
    <div class="panel"><h3>اللي بيتصل</h3><div style="padding:12px">
      <div style="display:flex;gap:8px;align-items:end">
        <div class="form-row" style="margin:0;flex:1"><label>رقم التليفون</label>
          <input id="cc-phone" dir="ltr" value="${esc(phone || '')}" placeholder="0100 000 0000" inputmode="tel"></div>
        <button class="btn lime" data-act="lookup">${ICON.search} دور</button>
      </div>
      ${data && !c ? `<div class="note" style="margin-top:10px">الرقم ده مش مسجل. اعمله عميل جديد الأول.</div>
        <button class="btn ghost" data-act="new-customer" style="margin-top:8px">${ICON.plus} عميل جديد بالرقم ده</button>` : ''}
      ${c ? `<div style="margin-top:12px">
        <div class="kv"><span>الاسم</span><b>${esc(c.name || 'بدون اسم')}</b></div>
        <div class="kv"><span>التليفون</span><b class="ltr">${esc(c.phone || '—')}</b></div>
        <div class="kv"><span>العنوان</span><b>${esc(c.address || '—')}</b></div>
        <div class="kv"><span>النقاط</span><b>${c.points || 0}</b></div>
        <div class="kv"><span>طلبات قبل كده</span><b>${data.stats.orders} · ${money(data.stats.spent)}</b></div>
        <div class="kv"><span>آخر طلب</span><b>${esc((data.stats.last || '—').slice(0, 16))}</b></div>
        <div style="display:flex;gap:6px;margin-top:12px;flex-wrap:wrap">
          <button class="btn green" data-act="order-delivery">${ICON.cart} طلب توصيل</button>
          <button class="btn green" data-act="order-takeaway">${ICON.orders} تيك اواي</button>
          <button class="btn ghost" data-act="call-ordered">تسجيل مكالمة</button>
        </div>
        ${data.orders.length ? `<div style="margin-top:12px"><p style="margin:0 0 4px;font-weight:700;font-size:12px">آخر طلباته</p>
          ${data.orders.map((o) => `<div class="kv"><span>#${esc(o.number || o.id)} · ${esc((o.closed_at || o.created_at || '').slice(0, 16))}</span><b>${money(o.total)}</b></div>`).join('')}</div>` : ''}
        ${data.calls.length ? `<p style="color:#6B7280;font-size:11.5px;margin-top:10px">آخر مكالمة: ${esc((data.calls[0].at || '').slice(0, 16))} · ${CALL_OUTCOME[data.calls[0].outcome] || data.calls[0].outcome}</p>` : ''}
      </div>` : ''}
    </div></div>
    <div class="panel"><h3>سجل المكالمات</h3>
      <div style="padding:8px 0">${log.calls.length ? log.calls.slice(0, 40).map((x) => `<div class="kv" data-entity="call:${x.id}" style="align-items:flex-start">
        <span><b>${esc(x.name || x.phone || '—')}</b> <span class="ltr" style="color:#6B7280;font-size:11px">${esc(x.phone || '')}</span>
          <span style="display:block;color:#6B7280;font-size:11px">${esc((x.at || '').slice(0, 16))}${x.notes ? ' · ' + esc(x.notes) : ''}</span></span>
        <b style="color:${x.outcome === 'ordered' ? '#2E9E5B' : x.outcome === 'complaint' ? '#D8232B' : '#3A4051'}">${CALL_OUTCOME[x.outcome] || x.outcome}</b></div>`).join('') : '<div class="empty">مفيش مكالمات لسه</div>'}</div>
      <div style="padding:10px;border-top:1px solid #EDEFF4">
        <p style="margin:0 0 6px;font-weight:700;font-size:12px">مكالمة على الرقم المكتوب فوق</p>
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          ${Object.entries(CALL_OUTCOME).map(([k, l]) => `<button class="btn ghost" data-log="${k}">${l}</button>`).join('')}
        </div>
      </div>
    </div>
  </div></div>`;
  mountShell(html, '#/callcenter');
  const lookup = () => screenCallCentre($('#cc-phone').value.trim());
  document.querySelector('[data-act="lookup"]').onclick = lookup;
  $('#cc-phone').onkeydown = (e) => { if (e.key === 'Enter') lookup(); };
  document.querySelector('[data-act="refresh"]').onclick = () => screenCallCentre(phone, data);
  const logCall = async (outcome, extra) => {
    await api('/calls', { method: 'POST', body: { phone: ($('#cc-phone').value || '').trim(), customer_id: c ? c.id : null, name: c ? c.name : null, outcome, ...(extra || {}) } });
    toast('المكالمة اتسجلت: ' + (CALL_OUTCOME[outcome] || outcome));
    screenCallCentre(($('#cc-phone').value || '').trim());
  };
  document.querySelectorAll('[data-log]').forEach((b) => b.onclick = () => logCall(b.dataset.log));
  const nc = document.querySelector('[data-act="new-customer"]');
  if (nc) nc.onclick = () => customerForm({ phone: ($('#cc-phone').value || '').trim() });
  const startOrder = async (type) => {
    const r = await api('/orders', { method: 'POST', body: { type, customerId: c.id, deliveryAddress: c.address || null } });
    await api('/calls', { method: 'POST', body: { phone: c.phone, customer_id: c.id, name: c.name, outcome: 'ordered', order_id: r.order.id } });
    S.order = r.order;
    go('#/order/' + r.order.id);
  };
  const od = document.querySelector('[data-act="order-delivery"]');
  if (od) od.onclick = () => startOrder('delivery');
  const ot = document.querySelector('[data-act="order-takeaway"]');
  if (ot) ot.onclick = () => startOrder('takeaway');
  const co = document.querySelector('[data-act="call-ordered"]');
  if (co) co.onclick = () => logCall('ordered');
}

// ------------------------------------------------------------------ invoice search
function openInvoice(id) {
  window.open(`/api/receipt/${id}.html?width=80`, '_blank', 'width=460,height=760');
}

// The payments on a bill are records like any other: a wrong amount or method can be
// corrected, and a payment can be taken off while the shift is still open, which puts the
// bill back to open so the cashier can collect the rest.
async function paymentsModal(orderId) {
  const o = (await api('/orders/' + orderId)).order;
  const methodAr = { cash: 'كاش', card: 'فيزا', wallet: 'محفظة', credit: 'آجل', points: 'نقاط' };
  const pays = o.payments || [];
  const root = openModal('الدفعات — فاتورة #' + (o.number || o.id),
    `${pays.length ? pays.map((x) => `<div class="kv" data-entity="payment:${x.id}">
        <span><b>${esc(methodAr[x.method] || x.method)}</b> · ${money(x.amount)}${x.ref ? ' · ' + esc(x.ref) : ''}
          <span style="color:#6B7280;font-size:11px">${esc(String(x.created_at || '').slice(0, 16))}</span></span>
        <span style="display:flex;gap:6px"><button class="btn ghost" data-pedit="${x.id}" style="padding:2px 8px;font-size:11px">تعديل</button>
          <button class="btn ghost" data-pdel="${x.id}" style="padding:2px 8px;font-size:11px;color:#D8232B">شيل</button></span></div>`).join('')
      : '<div class="empty">مفيش دفعات على الفاتورة دي</div>'}
     <div class="kv" style="background:#F4F5F8"><span><b>المدفوع</b></span><b>${money(o.paid)}</b></div>
     <div class="kv"><span><b>الإجمالي</b></span><b>${money(o.total)}</b></div>
     <div class="note" style="margin-top:8px">شيل الدفعة بيحصل بس والوردية مفتوحة، والفاتورة بترجع مفتوحة لو المدفوع قل عن الإجمالي.</div>`, 620);
  root.querySelectorAll('[data-pedit]').forEach((b) => b.onclick = () => entityEdit('payment', Number(b.dataset.pedit)));
  root.querySelectorAll('[data-pdel]').forEach((b) => b.onclick = () => entityDelete('payment', Number(b.dataset.pdel)));
}

async function screenInvoices(params) {
  const p = params || S.invQuery || {};
  const qs = new URLSearchParams();
  ['q', 'from', 'to', 'type', 'method'].forEach((k) => { if (p[k]) qs.set(k, p[k]); });
  const data = await api('/invoices' + (qs.toString() ? '?' + qs.toString() : ''));
  S.invQuery = p;
  const typeAr = { dine_in: 'صالة', takeaway: 'تيك اواي', delivery: 'دليفري', pickup: 'استلام' };
  const methodAr = { cash: 'كاش', card: 'فيزا', wallet: 'محفظة', credit: 'آجل', points: 'نقاط' };
  const today = new Date().toISOString().slice(0, 10);
  const html = `<div class="strip">
    <span class="stat">فواتير <b>${data.count}</b></span>
    <span class="stat">إجمالي <b>${money(data.total)}</b></span>
    <div class="spacer"></div>
    <button class="btn ghost" data-act="today">النهاردة</button>
    <button class="btn ghost" data-act="clear">مسح الفلتر</button>
  </div>
  <div class="page">
    <div class="panel" style="margin-bottom:12px"><h3>بحث</h3><div style="padding:12px;display:grid;grid-template-columns:1.6fr 1fr 1fr 1fr 1fr auto;gap:8px;align-items:end">
      <div class="form-row" style="margin:0"><label>رقم الفاتورة / العميل / تليفون / صنف</label>
        <input id="inv-q" value="${esc(p.q || '')}" placeholder="مثال: 1042 أو أحمد أو شاي"></div>
      <div class="form-row" style="margin:0"><label>من تاريخ</label><input id="inv-from" type="date" value="${esc(p.from || '')}"></div>
      <div class="form-row" style="margin:0"><label>إلى تاريخ</label><input id="inv-to" type="date" value="${esc(p.to || '')}"></div>
      <div class="form-row" style="margin:0"><label>النوع</label><select id="inv-type">
        <option value="">الكل</option>
        ${Object.entries(typeAr).map(([k, l]) => `<option value="${k}" ${p.type === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <div class="form-row" style="margin:0"><label>الدفع</label><select id="inv-method">
        <option value="">الكل</option>
        ${Object.entries(methodAr).map(([k, l]) => `<option value="${k}" ${p.method === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <button class="btn lime" data-act="search">${ICON.search} بحث</button>
    </div></div>
    <div class="panel"><h3>النتيجة</h3>
      <div class="grid-hd olist-hd" style="grid-template-columns:90px 130px 90px 1fr 100px 110px 90px">
        <span>فاتورة</span><span>التاريخ</span><span>النوع</span><span>العميل</span><span>الدفع</span><span>الإجمالي</span><span>أصناف</span></div>
      ${data.invoices.length ? data.invoices.map((v) => `<div class="olist-row" data-inv="${v.id}" data-entity="invoice:${v.id}"
        style="grid-template-columns:90px 130px 90px 1fr 100px 110px 90px">
        <span class="num">#${esc(v.number || v.id)}</span>
        <span class="num">${esc((v.closed_at || v.created_at || '').slice(0, 16))}</span>
        <span>${typeAr[v.type] || esc(v.type)}</span>
        <span>${esc(v.customer_name || v.table_name || '—')}${v.customer_phone ? ` <span class="ltr" style="color:#6B7280;font-size:11px">${esc(v.customer_phone)}</span>` : ''}</span>
        <span>${esc((v.methods || '').split(',').filter(Boolean).map((m) => methodAr[m] || m).join(' + ') || '—')}</span>
        <span class="t">${money(v.total)}</span>
        <span class="num">${v.lines}</span></div>`).join('')
        : '<div class="empty">مفيش فواتير بالفلتر ده</div>'}
    </div>
    <p style="color:#6B7280;font-size:11.5px;margin-top:8px">كليك يمين على أي فاتورة: عرض، طباعة، نسخ الرقم. أحدث ${data.count} فاتورة بالفلتر الحالي.</p>
  </div>`;
  mountShell(html, '#/invoices');
  const collect = () => ({
    q: ($('#inv-q').value || '').trim(),
    from: $('#inv-from').value, to: $('#inv-to').value,
    type: $('#inv-type').value, method: $('#inv-method').value,
  });
  document.querySelector('[data-act="search"]').onclick = () => screenInvoices(collect());
  $('#inv-q').onkeydown = (e) => { if (e.key === 'Enter') screenInvoices(collect()); };
  document.querySelector('[data-act="today"]').onclick = () => screenInvoices({ from: today, to: today });
  document.querySelector('[data-act="clear"]').onclick = () => screenInvoices({});
  document.querySelectorAll('[data-inv]').forEach((r) => {
    r.onclick = () => openInvoice(r.dataset.inv);
  });
}

// ------------------------------------------------------------------ router
async function go(hash) {
  if (!S.boot && !S.token) return screenLogin();
  S.route = hash;
  // moving to another screen always closes whatever dialog or menu was open
  const mr = $('#modal-root'); if (mr) mr.innerHTML = '';
  const cr = $('#menu-root'); if (cr) cr.innerHTML = '';
  try {
    if (hash.startsWith('#/home')) return await screenHome();
    if (hash.startsWith('#/tables')) return await screenTables();
    if (hash.startsWith('#/orders')) return await screenOrders();
    if (hash.startsWith('#/pos')) return await screenPos();
    { const m = hash.match(/^#\/order\/(\d+)/); if (m) { S.order = (await api('/orders/' + m[1])).order; return await screenPos(); } }
    if (hash.startsWith('#/menu')) return await screenMenu();
    if (hash.startsWith('#/printers')) return await screenPrinters();
    if (hash.startsWith('#/receipt-designer')) return await screenReceiptDesigner();
    if (hash.startsWith('#/devices')) return await screenDevices();
    if (hash.startsWith('#/license')) return await screenLicense();
    if (hash.startsWith('#/kitchen')) return await screenKitchen();
    if (hash.startsWith('#/online-orders')) return await screenOnlineConfirm();
    if (hash.startsWith('#/hours')) return await screenHours();
    if (hash.startsWith('#/developer')) return await screenDeveloper();
    if (hash.startsWith('#/buy')) return await screenStock();
    if (hash.startsWith('#/profit')) return await screenProfit();
    if (hash.startsWith('#/reports')) return await screenReports();
    if (hash.startsWith('#/invoices')) return await screenInvoices();
    if (hash.startsWith('#/purchases')) return await screenPurchases();
    if (hash.startsWith('#/staff')) return await screenStaff();
    if (hash.startsWith('#/customers')) return await screenCustomers();
    if (hash.startsWith('#/callcenter')) return await screenCallCentre();
    if (hash.startsWith('#/reservations')) return await screenReservations();
    if (hash.startsWith('#/delivery')) return await screenDelivery();
    if (hash.startsWith('#/roles')) return await screenRoles();
    if (hash.startsWith('#/audit')) return await screenAudit();
    if (hash.startsWith('#/settings')) return await screenSettings();
    return await screenHome();
  } catch (e) {
    if (e.status === 401) { S.token = null; sessionStorage.removeItem('srcf_token'); return screenLogin(); }
    if (e.status === 403) {
      mountShell(`<div class="page"><div class="panel"><h3>مالكش صلاحية</h3><div style="padding:18px">
        <div class="note bad">${esc(e.message)}</div>
        <p style="margin:12px 0;color:#3A4051">الشاشة دي مش متاحة لدورك. صاحب المحل يفتحهالك من شاشة الصلاحيات.</p>
        <button class="btn green" data-act="home">رجوع للطاولات</button></div></div></div>`, null);
      const back = document.querySelector('[data-act="home"]');
      if (back) back.onclick = () => go('#/tables');
      toast(e.message, true);
      return;
    }
    toast(e.message, true);
  }
}

window.addEventListener('hashchange', () => go(location.hash || '#/home'));
window.addEventListener('keydown', (e) => {
  // the shortcuts belong to the signed-in screens; on the login card they do nothing
  if (!S.boot) return;
  if (e.key === 'F1') { e.preventDefault(); go('#/home'); }
  if (e.key === 'F2') { e.preventDefault(); go('#/pos'); }
  if (e.key === 'F3' && S.order) { e.preventDefault(); payModal(); }
  if (e.key === 'F4' && S.order) { e.preventDefault(); api('/orders/' + S.order.id + '/print', { method: 'POST' }).then(toastPrint); }
  if (e.key === 'F9') { e.preventDefault(); assistToggle(); }
  if (e.key === 'Escape' && S.assist && S.assist.open) assistToggle(false);
});

(async function init() {
  // a device set to work off the main one checks it before showing anything else
  const mode = await fetch('/api/device-mode').then((r) => r.json()).catch(() => null);
  if (mode && mode.role === 'client' && mode.main_url) {
    return clientGate(mode.main_url, mode.ping && mode.ping.ok ? 'بنفتح على الجهاز الرئيسي…' : (mode.ping && mode.ping.error));
  }
  // nothing in the database yet: this install has never been set up
  const people = await fetch('/api/users').then((r) => r.json()).catch(() => null);
  if (people && Array.isArray(people.users) && people.users.length === 0) return screenSetup();
  const urlToken = new URLSearchParams(location.search).get('t');
  if (urlToken) { S.token = urlToken; sessionStorage.setItem('srcf_token', urlToken); }
  else S.token = sessionStorage.getItem('srcf_token');
  if (S.token) {
    try {
      await boot();
      if (!S.boot.settings.profile_done) return screenProfile(true);
      return go(location.hash || '#/home');
    } catch { S.token = null; sessionStorage.removeItem('srcf_token'); }
  }
  screenLogin();
})();
