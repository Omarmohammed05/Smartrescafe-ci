import fs from 'node:fs';
const p = '/downloads/smartrescafe/app/renderer/js/app.js';
let s = fs.readFileSync(p, 'utf8');

// route + nav
const routeAnchor = `    if (hash.startsWith('#/hours')) return await screenHours();`;
if (!s.includes(routeAnchor)) throw new Error('route anchor missing');
s = s.replace(routeAnchor, routeAnchor + `\n    if (hash.startsWith('#/developer')) return await screenDeveloper();`);

const navAnchor = `    { href: '#/hours', icon: ICON.clock, label: 'مواعيد العمل', perm: 'settings' },`;
if (!s.includes(navAnchor)) throw new Error('nav anchor missing');
s = s.replace(navAnchor, navAnchor + `\n    { href: '#/developer', icon: ICON.lock, label: 'مفاتيح المطورين', perm: 'settings' },`);

// the screen
const anchor = `async function screenHours() {`;
const screen = `// Developer keys: the shop gives a partner a key and a secret, and can cut it off at any time.
// The secret is shown once, right after it is made - the worker keeps only an encrypted copy.
async function screenDeveloper() {
  const data = await api('/developer/keys');
  const keys = data.keys || [];
  const secretCard = S.devSecret ? \`<div class="panel" style="padding:12px 16px;border:2px solid #0F5C3A;margin-bottom:12px">
    <h4 style="margin:0 0 6px">السر بيظهر مرة واحدة — انسخه دلوقتي</h4>
    <div style="display:flex;gap:8px;align-items:center">
      <code id="dev-secret" style="flex:1;background:#F3F8F4;padding:8px;border-radius:8px;word-break:break-all;direction:ltr;text-align:left">\${esc(S.devSecret.secret)}</code>
      <button class="btn green" data-act="copy">نسخ</button>
      <button class="btn ghost" data-act="dismiss">تم</button>
    </div>
    <div class="note" style="margin-top:8px">المفتاح: <bdi dir="ltr">\${esc(S.devSecret.key_id)}</bdi> — لو ضاع السر، اعمل تدوير للمفتاح.</div>
  </div>\` : '';

  const row = (k) => \`<tr>
    <td style="font-weight:700">\${esc(k.name)}</td>
    <td><bdi dir="ltr" style="font-family:monospace;font-size:12px">\${esc(k.key_id)}</bdi></td>
    <td style="font-size:12px">\${(k.scopes || []).map((x) => ({ 'read.menu': 'قراءة المنيو', 'read.orders': 'قراءة الطلبات', 'write.orders': 'إرسال طلبات' }[x] || x)).join(' · ')}</td>
    <td style="text-align:center">\${k.rate_per_min}</td>
    <td style="text-align:center">\${k.status === 'active' ? '<span style="color:#0F5C3A;font-weight:700">شغال</span>' : '<span style="color:#D8232B">موقوف</span>'}</td>
    <td style="font-size:12px;color:#5F7066">\${esc((k.last_used_at || '—').slice(0, 16).replace('T', ' '))}</td>
    <td style="white-space:nowrap">
      \${k.status === 'active' ? \`<button class="btn ghost" data-revoke="\${esc(k.key_id)}" style="padding:2px 8px">إيقاف</button>\` : ''}
      <button class="btn ghost" data-rotate="\${esc(k.key_id)}" style="padding:2px 8px">سر جديد</button>
    </td>
  </tr>\`;

  const html = \`<div class="strip">
      <span class="stat">مفاتيح شغالة <b>\${keys.filter((k) => k.status === 'active').length}</b></span>
      <span class="stat">العنوان <bdi dir="ltr" style="font-size:12px">\${esc(data.base || 'مش متظبط')}</bdi></span>
      \${data.ok ? '' : \`<span class="stat" style="background:#D8232B;color:#fff">\${esc(data.error || 'مشكلة')}</span>\`}
      <div class="spacer"></div>
      <button class="btn amber" data-act="refresh">تحديث</button>
    </div>
    \${secretCard}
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
      \${keys.length ? \`<table class="tbl" style="width:100%"><thead><tr><th>الاسم</th><th>المفتاح</th><th>الصلاحيات</th><th>الحد</th><th>الحالة</th><th>آخر استخدام</th><th></th></tr></thead><tbody>\${keys.map(row).join('')}</tbody></table>\`
        : '<div class="note">مفيش مفاتيح لسه. اعمل مفتاح للشريك اللي هيربط موقعه بالنظام.</div>'}
    </div>\`;
  mountShell(html, '#/developer');

  document.querySelector('[data-act="refresh"]').onclick = () => screenDeveloper();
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

`;
s = s.replace(anchor, screen + anchor);
fs.writeFileSync(p, s);
console.log('developer keys screen added');
