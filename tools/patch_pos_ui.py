p = 'app/renderer/js/app.js'
s = open(p, encoding='utf-8').read()

# ---------------------------------------------------------------- post-login landing
s = s.replace("      await boot(); go('#/tables');", "      await boot(); go('#/home');", 1)

# ---------------------------------------------------------------- POS: type tabs, pad, current orders
old = """  const [menu, orderData] = await Promise.all([api('/menu'), api('/orders/' + S.order.id)]);"""
new = """  const [menu, orderData, openList] = await Promise.all([api('/menu'), api('/orders/' + S.order.id), api('/orders-list')]);"""
assert old in s
s = s.replace(old, new, 1)

old = """  const html = `
  <div class="strip">"""
new = """  const typeAr = { dine_in: 'صالة', takeaway: 'تيك اواي', delivery: 'دليفري', pickup: 'استلام' };
  const minutesSince = (ts) => {
    const t = Date.parse(String(ts || '').replace(' ', 'T'));
    return Number.isFinite(t) ? Math.max(0, Math.round((Date.now() - t) / 60000)) : 0;
  };
  const html = `
  <div class="strip">"""
assert old in s
s = s.replace(old, new, 1)

# the type bar sits between the strip and the sale, and it changes the header fields
old = """  <div class="pos">
    <div class="center">"""
new = """  <div class="typebar">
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
    <div class="center">"""
assert old in s
s = s.replace(old, new, 1)

# the number pad gets a display and three keys that act on the selected line
old = """      <div class="keypad">
        ${[1, 2, 3, 4, 5, 6, 7, 8, 9, 0, '00', '.'].map((k) => `<button data-key="${k}">${k}</button>`).join('')}
      </div>"""
new = """      <div class="pad-disp" id="pad-disp">0</div>
      <div class="keypad">
        ${[1, 2, 3, 4, 5, 6, 7, 8, 9, 0, '00', '.'].map((k) => `<button data-key="${k}">${k}</button>`).join('')}
        <button data-pad="clear" style="grid-column:span 3;background:#FDE7E8;border-color:#F0B4B8">مسح</button>
      </div>
      <div class="pad-actions">
        <button class="btn ghost" data-apply="qty">كمية</button>
        <button class="btn ghost" data-apply="price">سعر</button>
        <button class="btn ghost" data-apply="disc">خصم</button>
      </div>"""
assert old in s
s = s.replace(old, new, 1)

# a live list of the other open orders beside the sale
old = """    </div>
  </div>`;
  mountShell(html, '#/pos');"""
new = """    </div>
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
  mountShell(html, '#/pos');"""
assert old in s
s = s.replace(old, new, 1)

# ---------------------------------------------------------------- POS handlers
old = """  document.querySelectorAll('[data-cat]').forEach((b) => b.onclick = () => { S.cat = Number(b.dataset.cat); screenPos(); });"""
new = """  document.querySelectorAll('[data-type]').forEach((b) => b.onclick = async () => {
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

  document.querySelectorAll('[data-cat]').forEach((b) => b.onclick = () => { S.cat = Number(b.dataset.cat); screenPos(); });"""
assert old in s
s = s.replace(old, new, 1)
open(p, 'w', encoding='utf-8').write(s)
print('pos: type tabs, pad, current orders')
