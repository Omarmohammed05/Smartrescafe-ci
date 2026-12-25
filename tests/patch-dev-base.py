import io, sys
p = '/downloads/smartrescafe/app/renderer/js/app.js'
s = io.open(p, encoding='utf-8').read()

old = """  const html = `<div class="strip">
      <span class="stat">مفاتيح شغالة <b>${keys.filter((k) => k.status === 'active').length}</b></span>
      <span class="stat">العنوان <bdi dir="ltr" style="font-size:12px">${esc(data.base || 'مش متظبط')}</bdi></span>
      ${data.ok ? '' : `<span class="stat" style="background:#D8232B;color:#fff">${esc(data.error || 'مشكلة')}</span>`}
      <div class="spacer"></div>
      <button class="btn amber" data-act="refresh">تحديث</button>
    </div>"""

new = """  const html = `<div class="strip">
      <span class="stat">مفاتيح شغالة <b>${keys.filter((k) => k.status === 'active').length}</b></span>
      <div class="spacer"></div>
      <button class="btn amber" data-act="refresh">تحديث</button>
    </div>
    <div class="panel" style="padding:10px 16px;margin-bottom:12px">
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
        <b style="white-space:nowrap">عنوان الخدمة</b>
        <input id="dev-base" dir="ltr" value="${esc(data.base || DEFAULT_API_BASE)}" style="padding:6px;flex:1;min-width:260px">
        <button class="btn green" data-act="save-base">حفظ</button>
        <span style="font-size:12px;color:${data.ok ? '#0F5C3A' : '#D8232B'}">${data.ok ? 'متوصل' : esc(data.error || 'مش متوصل')}</span>
      </div>
    </div>"""

assert old in s, 'strip block not found'
s = s.replace(old, new, 1)

old2 = """  document.querySelector('[data-act="refresh"]').onclick = () => screenDeveloper();"""
new2 = """  document.querySelector('[data-act="refresh"]').onclick = () => screenDeveloper();
  document.querySelector('[data-act="save-base"]').onclick = async () => {
    const api_base = document.getElementById('dev-base').value.trim();
    if (!/^https?:\\/\\//.test(api_base)) return toast('العنوان لازم يبدأ بـ https://', true);
    const r = await api('/developer/address', { method: 'POST', body: { api_base } });
    if (r.ok) { toast('العنوان اتظبط'); screenDeveloper(); } else toast(r.error || 'مش عارف أحفظ', true);
  };"""
assert old2 in s, 'refresh handler not found'
s = s.replace(old2, new2, 1)

anchor = """async function screenDeveloper() {"""
assert anchor in s
s = s.replace(anchor, """const DEFAULT_API_BASE = 'https://smartrescafe-api.gym-software.workers.dev';
async function screenDeveloper() {""", 1)

io.open(p, 'w', encoding='utf-8').write(s)
print('patched keys screen')
