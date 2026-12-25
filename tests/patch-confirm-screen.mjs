// The confirmation screen: online orders wait here until the restaurant rings the customer.
import fs from 'node:fs';

const p = '/downloads/smartrescafe/app/renderer/js/app.js';
let s = fs.readFileSync(p, 'utf8');

// 1) the route
const routeAnchor = `    if (hash.startsWith('#/kitchen')) return await screenKitchen();`;
if (!s.includes(routeAnchor)) throw new Error('route anchor not found');
s = s.replace(routeAnchor, routeAnchor + `\n    if (hash.startsWith('#/online-orders')) return await screenOnlineConfirm();`);

// 2) the screen itself, next to the kitchen screen it feeds
const kitchenAnchor = `async function screenKitchen() {`;
if (!s.includes(kitchenAnchor)) throw new Error('kitchen anchor not found');
const screen = `// Online orders wait here. Nothing is cooked, printed or counted until the restaurant rings
// the customer and presses confirm; a refusal keeps the order on record with its reason.
let confirmTimer = null;
let confirmSeen = new Set();
async function screenOnlineConfirm() {
  if (confirmTimer) { clearInterval(confirmTimer); confirmTimer = null; }
  const data = await api('/online/confirmations');
  const rows = data.orders || [];
  const ids = new Set(rows.map((r) => r.id));
  const fresh = rows.filter((r) => !confirmSeen.has(r.id));
  if (fresh.length && confirmSeen.size) {
    kitchenBeep();
    toast(\`\${fresh.length} طلب أونلاين مستني تأكيد\`);
  }
  confirmSeen = ids;

  const card = (r) => {
    const urgent = r.minutes_left <= 2;
    const items = r.items.map((i) => \`<div class="oline"><span>\${esc(i.name)}</span><span>×\${i.qty}</span><span>\${money(i.unit_price * i.qty)}</span></div>\`).join('');
    return \`<div class="panel" style="margin-bottom:10px;border-inline-start:4px solid \${urgent ? '#D8232B' : '#0F5C3A'}">
      <div class="strip" style="border:none;background:none">
        <span class="stat">طلب <b>#\${esc(r.number)}</b></span>
        <span class="stat" style="\${urgent ? 'background:#D8232B;color:#fff' : ''}">فاضل <b>\${r.minutes_left}</b> دقيقة</span>
        <span class="stat">\${r.type === 'delivery' ? 'توصيل' : 'استلام'}</span>
        <span class="stat">الإجمالي <b>\${money(r.total)}</b></span>
        <div class="spacer"></div>
        <a class="btn green" href="tel:\${esc(r.phone)}" style="text-decoration:none">اتصل بالعميل \${esc(r.phone)}</a>
      </div>
      <div style="padding:10px 14px">
        \${r.notes ? \`<div class="note">\${esc(r.notes)}</div>\` : ''}
        <div class="oitems">\${items}</div>
        <div style="display:flex;gap:8px;margin-top:10px">
          <button class="btn green" data-confirm="\${r.id}">تأكيد الطلب وابعته للمطبخ</button>
          <button class="btn ghost" data-reject="\${r.id}">رفض</button>
        </div>
      </div>
    </div>\`;
  };

  const html = \`<div class="strip">
      <span class="stat">مستني تأكيد <b>\${rows.length}</b></span>
      <span class="stat">المدة المسموحة <b>\${data.minutes}</b> دقيقة</span>
      \${data.api && data.api.last_pull_error ? \`<span class="stat" style="background:#D8232B;color:#fff">آخر سحب فيه مشكلة</span>\` : ''}
      <div class="spacer"></div>
      <button class="btn amber" data-act="refresh">تحديث</button>
    </div>
    \${rows.length ? rows.map(card).join('') : '<div class="panel" style="padding:40px;text-align:center;color:#3A4051">مفيش طلبات أونلاين مستنية تأكيد دلوقتي</div>'}
    <div class="note" style="margin-top:12px">الطلب مبيوصلش المطبخ ولا بيتطبع غير لما تأكده. لو محدش رد على العميل في \${data.minutes} دقيقة، الطلب بيترفض لوحده.</div>\`;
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

`;
s = s.replace(kitchenAnchor, screen + kitchenAnchor);
fs.writeFileSync(p, s);
console.log('confirmation screen added');
