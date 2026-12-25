import fs from 'node:fs';
const p = '/downloads/smartrescafe/app/renderer/js/app.js';
let s = fs.readFileSync(p, 'utf8');

// route
const routeAnchor = `    if (hash.startsWith('#/online-orders')) return await screenOnlineConfirm();`;
if (!s.includes(routeAnchor)) throw new Error('route anchor missing');
s = s.replace(routeAnchor, routeAnchor + `\n    if (hash.startsWith('#/hours')) return await screenHours();`);

// nav
const navAnchor = `    { href: '#/online-orders', icon: ICON.cart, label: 'تأكيد الأونلاين', perm: 'orders' },`;
if (!s.includes(navAnchor)) throw new Error('nav anchor missing');
s = s.replace(navAnchor, navAnchor + `\n    { href: '#/hours', icon: ICON.clock, label: 'مواعيد العمل', perm: 'settings' },`);

// the screen
const anchor = `async function screenOnlineConfirm() {`;
const screen = `// Opening hours: the week, the holidays, and a temporary close. The shop is open in the API,
// the public menu and the till only when this says so.
const HOURS_DAYS = [['sat', 'السبت'], ['sun', 'الأحد'], ['mon', 'الاتنين'], ['tue', 'الثلاثاء'], ['wed', 'الأربعاء'], ['thu', 'الخميس'], ['fri', 'الجمعة']];
async function screenHours() {
  const st = await api('/hours');
  const week = (st.hours && st.hours.week) || {};
  const state = st.open ? '<span class="stat" style="background:#0F5C3A;color:#fff">المحل مفتوح دلوقتي</span>'
    : \`<span class="stat" style="background:#D8232B;color:#fff">المحل مقفول دلوقتي — يفتح \${st.next_open_at ? new Date(st.next_open_at).toLocaleString('ar-EG', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' }) : '—'}</span>\`;

  const dayRow = ([key, label]) => {
    const periods = (week[key] || []).length ? week[key] : [{ from: '', to: '' }];
    return \`<tr data-day="\${key}">
      <td style="font-weight:700;white-space:nowrap">\${label}</td>
      <td>\${periods.map((p, i) => \`<span class="period" style="display:inline-flex;gap:6px;align-items:center;margin:2px 4px">
        <input type="time" data-from="\${key}" data-i="\${i}" value="\${esc(p.from || '')}" style="padding:4px">
        <span>لحد</span>
        <input type="time" data-to="\${key}" data-i="\${i}" value="\${esc(p.to || '')}" style="padding:4px">
        <button class="btn ghost" data-del="\${key}" data-i="\${i}" style="padding:2px 8px">حذف</button>
      </span>\`).join('')}
        <button class="btn ghost" data-add="\${key}" style="padding:2px 8px">+ فترة</button></td>
    </tr>\`;
  };

  const closures = (st.hours && st.hours.closures) || [];
  const html = \`<div class="strip">
      \${state}
      <span class="stat">\${st.configured ? 'المواعيد متظبطة' : 'مفيش مواعيد — المحل بيتعامل كإنه مفتوح دايمًا'}</span>
      <div class="spacer"></div>
      <button class="btn green" data-act="save">حفظ المواعيد</button>
    </div>
    <div class="panel" style="padding:12px 16px">
      <table class="tbl" style="width:100%">
        <thead><tr><th>اليوم</th><th>الفترات</th></tr></thead>
        <tbody>\${HOURS_DAYS.map(dayRow).join('')}</tbody>
      </table>
      <div class="note" style="margin-top:10px">لو اليوم ليه أكتر من فترة، ضيف فترة تانية — مثال: ١٢ لـ٤ و٧ لـ١٢. الفترة اللي تعدّي نص الليل مسموحة (٧ لـ٢).</div>
    </div>
    <div class="panel" style="padding:12px 16px;margin-top:12px">
      <h4 style="margin:0 0 8px">أجازات وإغلاق مؤقت</h4>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:8px">
        <input type="date" id="cl-from" style="padding:5px">
        <span>لحد</span>
        <input type="date" id="cl-to" style="padding:5px">
        <input id="cl-reason" placeholder="السبب (اختياري)" style="padding:5px;min-width:180px">
        <button class="btn ghost" data-act="add-closure">ضيف أجازة</button>
      </div>
      \${closures.length ? closures.map((c, i) => \`<div class="oline" style="display:flex;gap:10px;align-items:center;padding:4px 0">
        <span>\${esc(c.from)} → \${esc(c.to || c.from)}</span><span style="color:#5F7066">\${esc(c.reason || '')}</span>
        <button class="btn ghost" data-del-closure="\${i}" style="padding:2px 8px">حذف</button></div>\`).join('') : '<div class="note">مفيش أجازات مسجلة</div>'}
      <div style="display:flex;gap:8px;align-items:center;margin-top:10px">
        <span>إغلاق مؤقت:</span>
        <select id="temp-min" style="padding:5px">
          <option value="0">مفتوح</option><option value="30">نص ساعة</option><option value="60">ساعة</option>
          <option value="120">ساعتين</option><option value="1440">باقي اليوم</option>
        </select>
        <button class="btn amber" data-act="temp">نفّذ</button>
        \${st.hours && st.hours.closed_until ? \`<span class="stat" style="background:#D8232B;color:#fff">مقفول لحد \${esc(new Date(st.hours.closed_until).toLocaleString('ar-EG', { hour: '2-digit', minute: '2-digit' }))}</span>\` : ''}
      </div>
    </div>\`;
  mountShell(html, '#/hours');

  const collect = () => {
    const weekOut = {};
    document.querySelectorAll('[data-day]').forEach((tr) => {
      const key = tr.dataset.day;
      const periods = [];
      tr.querySelectorAll('[data-from]').forEach((inp) => {
        const i = inp.dataset.i;
        const to = tr.querySelector(\`[data-to="\${key}"][data-i="\${i}"]\`);
        if (inp.value && to && to.value) periods.push({ from: inp.value, to: to.value });
      });
      weekOut[key] = periods;
    });
    return { tz: (st.hours && st.hours.tz) || 'Africa/Cairo', week: weekOut, closures, closed_until: (st.hours && st.hours.closed_until) || null };
  };

  document.querySelector('[data-act="save"]').onclick = async () => {
    try {
      const r = await api('/hours', { method: 'POST', body: collect() });
      toast(r.open ? 'اتحفظ — المحل مفتوح دلوقتي' : 'اتحفظ — المحل مقفول دلوقتي');
      screenHours();
    } catch (e) { toast(e.message, true); }
  };
  document.querySelectorAll('[data-add]').forEach((b) => b.onclick = async () => {
    const payload = collect();
    payload.week[b.dataset.add] = [...(payload.week[b.dataset.add] || []), { from: '12:00', to: '16:00' }];
    await api('/hours', { method: 'POST', body: payload });
    screenHours();
  });
  document.querySelectorAll('[data-del]').forEach((b) => b.onclick = async () => {
    const payload = collect();
    payload.week[b.dataset.del] = (payload.week[b.dataset.del] || []).filter((_, i) => String(i) !== b.dataset.i);
    await api('/hours', { method: 'POST', body: payload });
    screenHours();
  });
  document.querySelector('[data-act="add-closure"]').onclick = async () => {
    const from = document.getElementById('cl-from').value;
    if (!from) return toast('اختار تاريخ البداية', true);
    const payload = collect();
    payload.closures = [...closures, { from, to: document.getElementById('cl-to').value || from, reason: document.getElementById('cl-reason').value }];
    await api('/hours', { method: 'POST', body: payload });
    screenHours();
  };
  document.querySelectorAll('[data-del-closure]').forEach((b) => b.onclick = async () => {
    const payload = collect();
    payload.closures = closures.filter((_, i) => String(i) !== b.dataset.delClosure);
    await api('/hours', { method: 'POST', body: payload });
    screenHours();
  });
  document.querySelector('[data-act="temp"]').onclick = async () => {
    const minutes = Number(document.getElementById('temp-min').value);
    const r = await api('/hours/close', { method: 'POST', body: { minutes } });
    toast(minutes ? 'المحل اتقفل مؤقتًا' : 'المحل رجع مفتوح');
    screenHours();
  };
}

`;
s = s.replace(anchor, screen + anchor);
fs.writeFileSync(p, s);
console.log('hours screen added');
