p = 'app/renderer/js/app.js'
s = open(p, encoding='utf-8').read()

# ---------------------------------------------------------------- sidebar
old = """    { href: '#/staff', icon: ICON.staff, label: 'الموظفين والورديات' },
    { href: '#/printers', icon: ICON.printer, label: 'الطابعات' },
    { href: '#/license', icon: ICON.license, label: 'الترخيص' },"""
new = """    { href: '#/customers', icon: ICON.staff, label: 'العملاء والولاء' },
    { href: '#/reservations', icon: ICON.clock, label: 'الحجوزات' },
    { href: '#/delivery', icon: ICON.cart, label: 'التوصيل' },
    { href: '#/staff', icon: ICON.staff, label: 'الموظفين والورديات' },
    { href: '#/roles', icon: ICON.lock, label: 'الصلاحيات' },
    { href: '#/settings', icon: ICON.settings, label: 'الإعدادات' },
    { href: '#/printers', icon: ICON.printer, label: 'الطابعات' },
    { href: '#/license', icon: ICON.license, label: 'الترخيص' },"""
assert old in s
s = s.replace(old, new, 1)

# ---------------------------------------------------------------- router
old = """    if (hash.startsWith('#/staff')) return screenStaff();"""
new = """    if (hash.startsWith('#/staff')) return screenStaff();
    if (hash.startsWith('#/customers')) return await screenCustomers();
    if (hash.startsWith('#/reservations')) return await screenReservations();
    if (hash.startsWith('#/delivery')) return await screenDelivery();
    if (hash.startsWith('#/roles')) return await screenRoles();
    if (hash.startsWith('#/settings')) return await screenSettings();"""
assert old in s
s = s.replace(old, new, 1)

# ---------------------------------------------------------------- entity menus
old = """  category: { menu: categoryMenu, load: async (id) => (await api('/menu')).categories.find((x) => x.id === id) },
};"""
new = """  category: { menu: categoryMenu, load: async (id) => (await api('/menu')).categories.find((x) => x.id === id) },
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
};"""
assert old in s
s = s.replace(old, new, 1)

# ---------------------------------------------------------------- pay modal with customer, points, credit
start = s.index('function payModal() {')
end = s.index('function receiptModal(', start)
pay = r"""async function payModal() {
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
        ${data.customers.map((c) => `<option value="${c.id}" ${order.customer_id === c.id ? 'selected' : ''}>${esc(c.name || 'بدون اسم')} · ${esc(c.phone || '')} · ${c.points} نقطة</option>`).join('')}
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
    <div class="foot"><button class="btn green" id="confirm">تأكيد الدفع وطباعة</button><button class="btn ghost" data-close>إلغاء</button></div>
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
  $('#confirm').onclick = async () => {
    try {
      const { pts, due } = dueOf();
      const body = { method, tendered: Number(tendered.value || 0), points: pts };
      if (method === 'credit') { body.tendered = due; }
      const r = await api('/orders/' + order.id + '/pay', { method: 'POST', body });
      root.innerHTML = '';
      S.order = null;
      await boot();
      toastPrint(r.print, `تم الدفع. الباقي ${money(r.change)}`);
      go('#/tables');
    } catch (e) { $('#pay-msg').innerHTML = `<div class="note bad">${esc(e.message)}</div>`; }
  };
}

"""
s = s[:start] + pay + s[end:]

# ---------------------------------------------------------------- POS delivery strip button
old = """    <div class="spacer"></div>
    <button class="btn ghost" data-act="back">${ICON.back} رجوع للطاولات</button>"""
new = """    <div class="spacer"></div>
    ${order.type === 'delivery' ? `<button class="btn ghost" data-act="delivery">${ICON.cart} ${order.zone_name ? esc(order.zone_name) + ' · ' + money(order.delivery_fee) : 'توصيل'}</button>` : ''}
    <button class="btn ghost" data-act="back">${ICON.back} رجوع للطاولات</button>"""
assert old in s
s = s.replace(old, new, 1)

old = """  document.querySelector('[data-act="back"]').onclick = () => go('#/tables');"""
new = """  document.querySelector('[data-act="back"]').onclick = () => go('#/tables');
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
  };"""
assert old in s
s = s.replace(old, new, 1)

open(p, 'w', encoding='utf-8').write(s)
print('ui wiring ok')
