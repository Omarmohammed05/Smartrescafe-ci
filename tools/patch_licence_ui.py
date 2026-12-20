p = 'app/renderer/js/app.js'
s = open(p, encoding='utf-8').read()

# fetch the relay state with the licence state
old = """async function screenLicense() {
  const lic = await api('/license');"""
new = """async function screenLicense() {
  const lic = await api('/license');
  const rel = await api('/license/relay').catch(() => ({ relay: {} }));"""
assert old in s
s = s.replace(old, new, 1)

# a relay panel: where the relay is, whether the device is approved, and a button to ask now
old = """    <div class="panel"><h3>حالة النسخة</h3>"""
new = """    <div class="panel"><h3>الترخيص من السيرفر</h3>
      <div style="padding:12px">
        <div class="form-row"><label>عنوان سيرفر التراخيص</label>
          <input id="relay-url" value="${esc((rel.relay && rel.relay.url) || '')}" placeholder="https://licences.example.workers.dev" style="direction:ltr"></div>
        <div class="kv"><span>حالة الطلب</span><b>${{ never: 'لسه ما سألناش', pending: 'مستني موافقة', active: 'مفعّل من السيرفر', revoked: 'اتلغى', expired: 'خلص', offline: 'السيرفر مش متاح', disabled: 'مقفول', bad_signature: 'رد غير صالح' }[(rel.relay && rel.relay.status) || 'never'] || (rel.relay && rel.relay.status)}</b></div>
        <div class="kv"><span>آخر محاولة</span><b>${esc(((rel.relay && rel.relay.last_check) || '—').slice(0, 16).replace('T', ' '))}</b></div>
        ${(rel.relay && rel.relay.last_error) ? `<div class="note bad" style="margin-top:6px">${esc(rel.relay.last_error)}</div>` : ''}
        <div style="display:flex;gap:6px;margin-top:10px">
          <button class="btn green" id="relay-save">حفظ العنوان</button>
          <button class="btn ghost" id="relay-check">اسأل السيرفر دلوقتي</button>
        </div>
        <div id="relay-msg" style="margin-top:8px"></div>
        <p style="color:#6B7280;font-size:11.5px;margin-top:8px">الجهاز بيسأل السيرفر لوحده كل ٦ ساعات. لو السيرفر مش موجود، البرنامج بيفضل شغال بالترخيص اللي معاه.</p>
      </div>
    </div>
    <div class="panel"><h3>حالة النسخة</h3>"""
assert old in s
s = s.replace(old, new, 1)

# wire the two buttons
old = """  $('#file').onchange = (e) => {"""
new = """  const relayMsg = (html) => { const el2 = $('#relay-msg'); if (el2) el2.innerHTML = html; };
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
  $('#file').onchange = (e) => {"""
assert old in s
s = s.replace(old, new, 1)
open(p, 'w', encoding='utf-8').write(s)
print('licence screen: relay panel added')
