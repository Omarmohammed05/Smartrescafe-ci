'use strict';
// 1.4 kg, not 1.4: a weighed line prints its unit beside the number, and a counted line stays a
// plain whole number so the ticket does not fill up with «حبة»
function qtyText(qty, unit, weighed) {
  const n = Number(qty);
  const num = Number.isFinite(n) ? String(Number(n.toFixed(3))) : String(qty);
  return weighed ? num + ' ' + (unit || 'كجم') : num;
}

const { getSetting } = require('./db');
const designCore = require('./receipt-design');

function money(n) {
  const v = Math.round((Number(n) || 0) * 100) / 100;
  return v.toFixed(2);
}

const TYPE_AR = { dine_in: 'صالة', takeaway: 'تيك أواي', delivery: 'دليفري', pickup: 'استلام' };
const PAY_AR = { cash: 'كاش', card: 'فيزا', wallet: 'محفظة', credit: 'آجل', points: 'نقاط' };

function buildReceiptModel(db, orderId, opts = {}) {
  // a kitchen ticket carries no money unless the shop asks for it: prices on the line and the
  // total belong on the customer's receipt, not on the paper the cook reads
  const kitchen = (opts.kind || 'receipt') === 'kitchen';
  const showMoney = !kitchen || Boolean(getSetting(db, 'kitchen_show_prices', false));
  const order = db.prepare('SELECT * FROM orders WHERE id=?').get(orderId);
  if (!order) throw new Error('الطلب مش موجود');
  const items = db.prepare(`SELECT oi.*, COALESCE(i.unit,'حبة') unit, COALESCE(i.weighed,0) weighed
    FROM order_items oi LEFT JOIN items i ON i.id=oi.item_id
    WHERE oi.order_id=? AND oi.status<>'void' ORDER BY oi.id`).all(orderId);
  const payments = db.prepare('SELECT * FROM payments WHERE order_id=? ORDER BY id').all(orderId);
  const table = order.table_id ? db.prepare('SELECT name FROM tables WHERE id=?').get(order.table_id) : null;
  const cashier = order.cashier_id ? db.prepare('SELECT name FROM users WHERE id=?').get(order.cashier_id) : null;
  const waiter = order.waiter_id ? db.prepare('SELECT name FROM users WHERE id=?').get(order.waiter_id) : null;
  const driver = order.driver_id ? db.prepare('SELECT name,phone FROM drivers WHERE id=?').get(order.driver_id) : null;

  const totals = [];
  if (showMoney) totals.push({ label: 'إجمالي الأصناف', value: money(order.subtotal) });
  if (showMoney) if (order.discount) totals.push({ label: 'الخصم', value: '-' + money(order.discount) });
  if (showMoney) if (order.service_total) totals.push({ label: `خدمة ${order.service_rate}%`, value: money(order.service_total) });
  if (showMoney) if (order.tax_total) totals.push({ label: `ضريبة ${order.tax_rate}%`, value: money(order.tax_total) });
  if (showMoney) if (order.delivery_fee) totals.push({ label: 'توصيل', value: money(order.delivery_fee) });
  if (showMoney) totals.push({ label: 'الإجمالي', value: money(order.total), bold: true, big: true });
  if (showMoney) for (const p of payments) totals.push({ label: PAY_AR[p.method] || p.method, value: money(p.amount) });
  if (showMoney && order.change_due) totals.push({ label: 'الباقي', value: money(order.change_due) });

  return {
    kind: opts.kind || 'receipt',
    noMoney: !showMoney,
    shop: {
      name: getSetting(db, 'restaurant_name', 'Smart ResCafe'),
      address: getSetting(db, 'restaurant_address', ''),
      phone: getSetting(db, 'restaurant_phone', ''),
      taxNumber: getSetting(db, 'receipt_show_tax_number', false) ? getSetting(db, 'tax_number', '') : '',
      footer: getSetting(db, 'receipt_footer', ''),
      showLogo: getSetting(db, 'receipt_show_logo', true),
      logo: getSetting(db, 'logo_data', ''),
    },
    meta: [
      { key: 'number', label: 'فاتورة', value: '#' + (order.number || order.id) },
      { key: 'date', label: 'التاريخ', value: (order.closed_at || order.created_at || '').replace('T', ' ').slice(0, 16) },
      { key: 'type', label: 'النوع', value: TYPE_AR[order.type] || order.type },
      ...(table && getSetting(db, 'receipt_show_table', true) ? [{ key: 'table', label: 'الطاولة', value: table.name }] : []),
      ...(order.guests > 1 && showMoney ? [{ key: 'guests', label: 'أفراد', value: String(order.guests) }] : []),
      ...(waiter ? [{ key: 'waiter', label: 'ويتر', value: waiter.name }] : []),
      ...(driver && getSetting(db, 'receipt_show_driver', true) ? [{ key: 'driver', label: 'درايفر', value: driver.name + (driver.phone ? ' · ' + driver.phone : '') }] : []),
      ...(order.delivery_address ? [{ key: 'address', label: 'العنوان', value: order.delivery_address }] : []),
      ...(cashier && showMoney && getSetting(db, 'receipt_show_cashier', true) ? [{ key: 'cashier', label: 'كاشير', value: cashier.name }] : []),
    ],
    items: items.map((it) => ({
      qty: qtyText(it.qty, it.unit, it.weighed), name: it.name,
      modifiers: it.modifiers ? JSON.parse(it.modifiers) : [],
      unit: showMoney ? money(it.unit_price) : '', total: showMoney ? money(it.line_total) : '', notes: it.notes || '',
    })),
    totals,
    currency: getSetting(db, 'currency', 'ج.م'),
    uuid: order.uuid || '',
  };
}

function padLine(right, left, width) {
  const a = String(right), b = String(left);
  const gap = Math.max(1, width - a.length - b.length);
  return a + ' '.repeat(gap) + b;
}

function centerLine(text, width) {
  const t = String(text);
  if (t.length >= width) return t;
  return ' '.repeat(Math.floor((width - t.length) / 2)) + t;
}

function toText(model, width = 48, design) {
  const d = designCore.normalize(design || model.design);
  const shown = (id) => designCore.lineOf(d, id).show;
  const L = [];
  const rule = () => L.push('-'.repeat(width));
  for (const line of d.lines) {
    if (!line.show) continue;
    if (line.id === 'logo') continue;
    if (line.id === 'shop_name' && model.shop.name) L.push(line.align === 'center' ? centerLine(model.shop.name, width) : model.shop.name);
    if (line.id === 'address' && model.shop.address) L.push(line.align === 'center' ? centerLine(model.shop.address, width) : model.shop.address);
    if (line.id === 'phone' && model.shop.phone) L.push(line.align === 'center' ? centerLine(model.shop.phone, width) : model.shop.phone);
    if (line.id === 'tax' && model.shop.taxNumber) L.push(line.align === 'center' ? centerLine('س.ت ' + model.shop.taxNumber, width) : 'س.ت ' + model.shop.taxNumber);
    if (line.id === 'meta') {
      rule();
      for (const m of model.meta) if (d.fields[m.key] !== false) L.push(padLine(m.label, m.value, width));
      rule();
    }
    if (line.id === 'items') {
      for (const it of model.items) {
        L.push(padLine(`${it.qty} x ${it.name}`, it.total, width));
        for (const mod of it.modifiers) L.push('  + ' + (mod.name || mod));
        if (it.notes) L.push('  * ' + it.notes);
      }
      rule();
    }
    if (line.id === 'totals') {
      for (const t of model.totals) L.push(padLine(t.label, t.value, width));
      rule();
    }
    if (line.id === 'footer' && model.shop.footer && !model.noMoney) L.push(line.align === 'center' ? centerLine(model.shop.footer, width) : model.shop.footer);
    if (line.id === 'uuid' && model.uuid) L.push('ETA: ' + model.uuid);
  }
  return L;
}

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

// Each line of the receipt is its own block, so the design can reorder, hide, align and
// resize any of them without touching the printer pipeline underneath.
function receiptBody(model, d, st, parts) {
  const out = [];
  for (const line of d.lines) {
    if (!line.show) continue;
    const build = parts[line.id];
    if (!build) continue;
    const html = build(line, st);
    if (html) out.push(html);
  }
  return out.join('\n');
}

function toHtml(model, opts = {}) {
  const widthMm = opts.widthMm || 80;
  const px = widthMm === 58 ? 384 : 576;
  const rows = model.items.map((it) => `
    <div class="ln">
      <span class="q">${esc(it.qty)}</span>
      <span class="n">${esc(it.name)}${it.modifiers.length ? `<i>${it.modifiers.map((m) => esc(m.name || m)).join(' + ')}</i>` : ''}${it.notes ? `<u>${esc(it.notes)}</u>` : ''}</span>
      ${model.noMoney ? '' : `<span class="p">${esc(it.unit)}</span><span class="t">${esc(it.total)}</span>`}
    </div>`).join('');
  // Any Latin digit run (a phone, a tax number, a date) gets its own LTR box: inside the
  // RTL receipt a plain "0100 555 7788" would print as "7788 555 0100".
  const num = (v) => {
    const t = String(v == null ? '' : v);
    if (!/\d/.test(t)) return esc(t);
    // an invoice number like #0006 is one run: keeping the hash outside the LTR box
    // would push it to the wrong side of the digits inside Arabic text
    if (/^#[0-9]+$/.test(t)) return `<span class="num">${esc(t)}</span>`;
    return esc(t).replace(/([+\d][\d\s()\/+:.-]*\d)/g, (m) => `<span class="num">${m}</span>`);
  };
  const d = designCore.normalize(opts.design || model.design);
  const SZ = { s: widthMm === 58 ? 11 : 13, m: widthMm === 58 ? 13 : 15, l: widthMm === 58 ? 19 : 23, xl: widthMm === 58 ? 24 : 30 };
  const st = (l) => `text-align:${l.align};font-size:${SZ[l.size] || SZ.m}px`;
  const meta = model.meta.filter((m) => d.fields[m.key] !== false)
    .map((m) => `<div class="meta"><b>${esc(m.label)}</b>${num(m.value)}</div>`).join('');
  const totals = model.totals.map((t) => `<div class="tot${t.bold ? ' b' : ''}${t.big ? ' big' : ''}"><b>${esc(t.label)}</b><span>${esc(t.value)}</span></div>`).join('');
  return `<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8">
<style>
  html,body{margin:0;padding:0;background:#fff;color:#000;}
  body{width:${px}px;box-sizing:border-box;font-family:"Cairo","Noto Sans Arabic",sans-serif;font-size:${widthMm === 58 ? 15 : 19}px;line-height:1.35;padding:8px 10px 18px;}
  .logo{width:64px;height:64px;margin:0 auto 4px;border-radius:14px;background:#4B2142;display:flex;align-items:center;justify-content:center;}
  .logo svg{width:44px;height:44px}
  h1{font-size:${widthMm === 58 ? 22 : 28}px;margin:2px 0;text-align:center;font-weight:800;letter-spacing:-.3px}
  .sub{text-align:center;font-size:${widthMm === 58 ? 12 : 14}px;margin:0}
  hr{border:0;border-top:1px dashed #000;margin:6px 0}
  .meta{display:flex;justify-content:space-between;font-size:${widthMm === 58 ? 12 : 14}px;margin:1px 0}
  .num{direction:ltr;unicode-bidi:isolate}
  .hd{display:flex;gap:4px;font-size:${widthMm === 58 ? 11 : 13}px;font-weight:700;border-bottom:1px solid #000;padding-bottom:2px;margin-bottom:2px}
  .ln{display:flex;gap:4px;align-items:baseline;font-size:${widthMm === 58 ? 12 : 15}px;margin:2px 0}
  .q{width:40px;font-weight:700;flex:0 0 40px}
  .hd .q{font-size:${widthMm === 58 ? 10 : 11}px}
  .n{flex:1;display:flex;flex-direction:column}
  .n i{font-style:normal;font-size:.8em}
  .n u{text-decoration:none;font-size:.8em}
  .p{width:52px;text-align:left}
  .t{width:58px;text-align:left;font-weight:700}
  .tot{display:flex;justify-content:space-between;font-size:${widthMm === 58 ? 13 : 16}px;margin:2px 0}
  .tot.big{font-size:${widthMm === 58 ? 20 : 26}px;font-weight:800;border-top:2px solid #000;border-bottom:2px solid #000;padding:4px 0;margin:4px 0}
  .foot{text-align:center;font-size:${widthMm === 58 ? 12 : 14}px;margin-top:8px}
  .uuid{text-align:center;font-size:10px;direction:ltr;letter-spacing:.4px}
</style></head><body>
  ${receiptBody(model, d, st, {
    logo: (l) => (model.shop.showLogo
      ? (model.shop.logo
        ? `<div class="logo" style="background:none;${st(l)}"><img src="${model.shop.logo}" alt="" style="width:64px;height:64px;object-fit:contain"></div>`
        : `<div class="logo" style="${st(l)}"><svg viewBox="0 0 64 64" fill="none"><path d="M14 34h36a2 2 0 0 1 2 2c0 6.6-5.4 12-12 12H24c-6.6 0-12-5.4-12-12a2 2 0 0 1 2-2Z" fill="#fff"/><path d="M10 52h44" stroke="#fff" stroke-width="4" stroke-linecap="round"/><path d="M24 22c0-3 3-3 3-6M33 22c0-3 3-3 3-6M42 22c0-3 3-3 3-6" stroke="#fff" stroke-width="3" stroke-linecap="round"/></svg></div>`)
      : ''),
    shop_name: (l) => (model.shop.name ? `<h1 style="${st(l)}">${esc(model.shop.name)}</h1>` : ''),
    address: (l) => (model.shop.address ? `<p class="sub" style="${st(l)}">${esc(model.shop.address)}</p>` : ''),
    phone: (l) => (model.shop.phone ? `<p class="sub" style="${st(l)}">${num(model.shop.phone)}</p>` : ''),
    tax: (l) => (model.shop.taxNumber ? `<p class="sub" style="${st(l)}">س.ت ${num(model.shop.taxNumber)}</p>` : ''),
    meta: (l) => (meta ? `<hr><div style="${st(l)}">${meta}</div><hr>` : ''),
    items: (l) => `<div style="${st(l)}">
      <div class="hd"><span class="q">كمية</span><span class="n">الصنف</span>${model.noMoney ? '' : '<span class="p">السعر</span><span class="t">الإجمالي</span>'}</div>
      ${rows}<hr></div>`,
    totals: (l) => (model.noMoney ? '' : `<div style="${st(l)}">${totals}<hr></div>`),
    footer: (l) => (model.shop.footer && !model.noMoney ? `<div class="foot" style="${st(l)}">${esc(model.shop.footer)}</div>` : ''),
    uuid: (l) => (model.uuid ? `<div class="uuid">${esc(model.uuid)}</div>` : ''),
  })}
</body></html>`;
}

module.exports = { buildReceiptModel, toText, toHtml, money, TYPE_AR, PAY_AR, padLine };
