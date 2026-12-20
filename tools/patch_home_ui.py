p = 'app/renderer/js/app.js'
s = open(p, encoding='utf-8').read()

# ---------------------------------------------------------------- home dashboard
anchor = "// ------------------------------------------------------------------ customers & loyalty"
home = r"""// ------------------------------------------------------------------ home dashboard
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
    if (filter === 'new_customers') return list.rows.map((r) => `<div class="kv" data-entity="customer:${r.id}"><span><b>${esc(r.name || 'بدون اسم')}</b> · ${esc(r.phone || '')}</span><b>${r.points} نقطة</b></div>`).join('');
    if (filter === 'riders') return list.rows.map((r) => `<div class="kv" data-entity="driver:${r.id}"><span><b>${esc(r.name)}</b> · ${esc(r.phone || '')}</span><span>${esc(r.zone_name || 'كل المناطق')}</span></div>`).join('');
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

// ------------------------------------------------------------------ customers & loyalty"""
assert anchor in s
s = s.replace(anchor, home, 1)

# ---------------------------------------------------------------- nav + router
s = s.replace("""    { href: '#/tables', icon: ICON.tables, label: 'الطاولات', badge: S.boot && S.boot.openOrders, perm: 'tables' },""",
"""    { href: '#/home', icon: ICON.reports, label: 'الرئيسية' },
    { href: '#/tables', icon: ICON.tables, label: 'الطاولات', badge: S.boot && S.boot.openOrders, perm: 'tables' },""", 1)
s = s.replace("""    if (hash.startsWith('#/tables')) return await screenTables();""",
"""    if (hash.startsWith('#/home')) return await screenHome();
    if (hash.startsWith('#/tables')) return await screenTables();""", 1)
s = s.replace("""    return await screenTables();
  } catch (e) {""", """    return await screenHome();
  } catch (e) {""", 1)
s = s.replace("""  if (e.key === 'F1') { e.preventDefault(); go('#/tables'); }""",
"""  if (e.key === 'F1') { e.preventDefault(); go('#/home'); }""", 1)
open(p, 'w', encoding='utf-8').write(s)
print('home dashboard wired')
