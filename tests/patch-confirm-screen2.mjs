import fs from 'node:fs';
const p = '/downloads/smartrescafe/app/renderer/js/app.js';
let s = fs.readFileSync(p, 'utf8');

// 1) a sidebar entry, right after the kitchen it feeds
const navAnchor = `    { href: '#/kitchen', icon: ICON.kitchen, label: 'المطبخ', perm: 'kitchen' },`;
if (!s.includes(navAnchor)) throw new Error('nav anchor not found');
s = s.replace(navAnchor, navAnchor + `\n    { href: '#/online-orders', icon: ICON.cart, label: 'تأكيد الأونلاين', perm: 'orders' },`);

// 2) the item rows: a fixed grid so the quantity and the money never run into each other
const oldItems = `    const items = r.items.map((i) => \`<div class="oline"><span>\${esc(i.name)}</span><span>×\${i.qty}</span><span>\${money(i.unit_price * i.qty)}</span></div>\`).join('');`;
const newItems = `    const items = r.items.map((i) => \`<div class="oline" style="display:grid;grid-template-columns:1fr 70px 110px;gap:8px;align-items:center;padding:4px 0;border-bottom:1px solid #EEF2EF">
      <span>\${esc(i.name)}</span>
      <span style="text-align:center;color:#5F7066">الكمية \${i.qty}</span>
      <span style="text-align:left;font-weight:700">\${money(i.unit_price * i.qty)} <span style="font-weight:400;color:#5F7066">ج.م</span></span>
    </div>\`).join('');`;
if (!s.includes(oldItems)) throw new Error('items line not found');
s = s.replace(oldItems, newItems);

// 3) the money total on the card gets its unit too, so it cannot be mistaken for a number alone
s = s.replace(`<span class="stat">الإجمالي <b>\${money(r.total)}</b></span>`,
              `<span class="stat">الإجمالي <b>\${money(r.total)} ج.م</b></span>`);

fs.writeFileSync(p, s);
console.log('nav entry + item rows fixed');
