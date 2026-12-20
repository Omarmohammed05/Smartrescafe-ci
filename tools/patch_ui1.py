p = 'app/renderer/js/app.js'
s = open(p, encoding='utf-8').read()

# ------------------------------------------------------------------ 1. generic modal helper
anchor = "function payModal() {"
helper = """function openModal(title, bodyHtml, width = 620) {
  const root = $('#modal-root');
  root.innerHTML = `<div class="overlay"><div class="modal" style="width:${width}px">
    <header><h2>${esc(title)}</h2><button class="x" data-close>×</button></header>
    <div class="body">${bodyHtml}</div></div></div>`;
  root.querySelectorAll('[data-close]').forEach((b) => b.onclick = () => { root.innerHTML = ''; });
  return root;
}

function payModal() {"""
assert anchor in s
s = s.replace(anchor, helper, 1)

# ------------------------------------------------------------------ 2. new screens
anchor2 = "// ------------------------------------------------------------------ soon pages"
screens = r"""// ------------------------------------------------------------------ customers & loyalty
async function screenCustomers() {
  const q = S.custQuery || '';
  const data = await api('/customers' + (q ? '?q=' + encodeURIComponent(q) : ''));
  const html = `<div class="strip">
    <span class="stat">عملاء <b>${data.customers.length}</b></span>
    <div class="spacer"></div>
    <input id="cust-q" placeholder="دور بالاسم أو التليفون" value="${esc(q)}" style="width:230px;padding:6px 8px;border-radius:6px;border:1px solid #D9DCE6">
    <button class="btn lime" data-act="new-customer">${ICON.plus} عميل جديد</button>
  </div>
  <div class="page"><div class="panel"><h3>العملاء والولاء</h3>
    <div class="grid-hd" style="grid-template-columns:1fr 130px 80px 100px 70px 140px 30px"><span>الاسم</span><span>التليفون</span><span>نقاط</span><span>رصيد آجل</span><span>فواتير</span><span>آخر زيارة</span><span></span></div>
    ${data.customers.length ? data.customers.map((c) => `<div class="olist-row" style="grid-template-columns:1fr 130px 80px 100px 70px 140px 30px" data-entity="customer:${c.id}">
      <span style="font-weight:700">${esc(c.name || 'بدون اسم')}</span>
      <span class="num">${esc(c.phone || '—')}</span>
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
      <span class="num">${esc(r.phone || '—')}</span>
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
          <span>${esc(x.phone || '—')}</span></div>`).join('') : '<div class="empty">مفيش درايفرز</div>'}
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
    <div>${data.roles.map((r) => `<div class="panel" style="margin-bottom:12px"><h3>${esc(r.name)} ${r.builtin ? '<span style="font-size:10px;color:#6B7280">أساسي</span>' : ''}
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
      ${users.users.map((u) => `<div class="kv"><span style="font-weight:700">${esc(u.name)}</span>
        <select data-userrole="${u.id}" style="padding:4px;border-radius:5px;border:1px solid #D9DCE6">
          ${data.roles.map((r) => `<option value="${r.id}" ${String(r.id) === String(u.role_id) ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}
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

// ------------------------------------------------------------------ settings + backup
async function screenSettings() {
  const [st, bk] = await Promise.all([api('/settings'), api('/backup')]);
  const f = (k, label, type) => `<div class="form-row"><label>${label}</label><input data-s="${k}" value="${esc(st.settings[k] == null ? '' : st.settings[k])}" ${type === 'number' ? 'inputmode="decimal"' : ''}></div>`;
  const html = `<div class="strip"><span class="stat">إعدادات المحل</span><div class="spacer"></div>
    <button class="btn green" data-act="save">حفظ الإعدادات</button>
    <button class="btn ghost" data-act="backup">${ICON.buy} نسخة احتياطية</button></div>
  <div class="page"><div class="grid2">
    <div class="panel"><h3>البيانات الأساسية</h3><div style="padding:10px">
      ${f('restaurant_name', 'اسم المحل')}${f('restaurant_phone', 'التليفون')}${f('restaurant_address', 'العنوان')}${f('currency', 'العملة')}
      ${f('tax_rate', 'الضريبة %', 'number')}${f('service_rate', 'الخدمة %', 'number')}
    </div></div>
    <div>
      <div class="panel" style="margin-bottom:12px"><h3>الولاء والتوصيل</h3><div style="padding:10px">
        ${f('loyalty_earn_per', 'كل كام جنيه = نقطة', 'number')}${f('loyalty_point_value', 'قيمة النقطة بالجنيه', 'number')}
        ${f('receipt_footer', 'تذييل الفاتورة')}
      </div></div>
      <div class="panel"><h3>النسخ الاحتياطي</h3>
        ${bk.backups.length ? bk.backups.map((b) => `<div class="kv"><span>${esc(b.file)}</span><b>${(b.bytes / 1024).toFixed(0)} ك.ب</b></div>`).join('') : '<div class="empty">مفيش نسخ لسه</div>'}
      </div>
    </div>
  </div></div>`;
  mountShell(html, '#/settings');
  document.querySelector('[data-act="save"]').onclick = async () => {
    const body = {};
    document.querySelectorAll('[data-s]').forEach((i) => { const v = i.value; body[i.dataset.s] = /rate|per|value/.test(i.dataset.s) ? Number(v) : v; });
    await api('/settings', { method: 'PATCH', body });
    await boot();
    toast('الإعدادات اتحفظت');
  };
  document.querySelector('[data-act="backup"]').onclick = async () => {
    const r = await api('/backup', { method: 'POST' });
    toast(`نسخة احتياطية: ${r.backup.file} (${(r.backup.bytes / 1024).toFixed(0)} ك.ب)`);
    screenSettings();
  };
}

// ------------------------------------------------------------------ soon pages"""
assert anchor2 in s
s = s.replace(anchor2, screens, 1)
open(p, 'w', encoding='utf-8').write(s)
print('screens added')
