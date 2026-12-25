import fs from 'node:fs';

// 1) the app side: a list of the online orders that were refused, and why
const op = '/downloads/smartrescafe/app/core/online.js';
let o = fs.readFileSync(op, 'utf8');
const anchor = 'function apiState(db) {';
if (!o.includes(anchor)) throw new Error('apiState anchor missing');
const fn = `// Online orders that never became a sale: refused by the restaurant, or refused automatically
// because nobody answered the customer in time.
function refused(db, limit = 50) {
  const rows = db.prepare(\`SELECT o.id, o.number, o.total, o.created_at, o.notes, oo.phone, oo.confirm_state
    FROM orders o JOIN online_orders oo ON oo.order_id=o.id
    WHERE o.status='void'
    ORDER BY o.created_at DESC LIMIT ?\`).all(Number(limit) || 50);
  return rows.map((r) => {
    const m = String(r.notes || '').match(/مرفوض:\\s*(.+)$/);
    return {
      id: r.id, number: r.number, phone: r.phone || '', total: r.total, at: r.created_at,
      reason: m ? m[1].trim() : (r.confirm_state === 'rejected' ? 'اترفض' : 'ملغي'),
      auto: /محدش رد/.test(String(r.notes || '')),
    };
  });
}
`;
o = o.replace(anchor, fn + anchor);
o = o.replace('  apiBase, drainApi, apiState, waiting, decideApiOrder, expireConfirmations, confirmMinutes,',
              '  apiBase, drainApi, apiState, waiting, decideApiOrder, expireConfirmations, confirmMinutes, refused,');
fs.writeFileSync(op, o);

// 2) the endpoint
const ap = '/downloads/smartrescafe/app/server/api.js';
let a = fs.readFileSync(ap, 'utf8');
const routeAnchor = `    if (p === '/api/hours' && req.method === 'GET') {`;
if (!a.includes(routeAnchor)) throw new Error('hours route anchor missing');
a = a.replace(routeAnchor, `    if (p === '/api/online/refused' && req.method === 'GET') {
      const online = require('../core/online');
      const rows = online.refused(db, 50);
      return json(res, 200, { orders: rows, count: rows.length });
    }
` + routeAnchor);
fs.writeFileSync(ap, a);

// 3) the screen: a refused list under the waiting ones
const rp = '/downloads/smartrescafe/app/renderer/js/app.js';
let r = fs.readFileSync(rp, 'utf8');
const dataLine = `  const data = await api('/online/confirmations');`;
if (!r.includes(dataLine)) throw new Error('screen data line missing');
r = r.replace(dataLine, dataLine + `
  const refused = await api('/online/refused').catch(() => ({ orders: [] }));`);

const footAnchor = `    <div class="note" style="margin-top:12px">الطلب مبيوصلش المطبخ ولا بيتطبع غير لما تأكده. لو محدش رد على العميل في \${data.minutes} دقيقة، الطلب بيترفض لوحده.</div>\`;`;
if (!r.includes(footAnchor)) throw new Error('screen foot missing');
const refusedBlock = `    <div class="note" style="margin-top:12px">الطلب مبيوصلش المطبخ ولا بيتطبع غير لما تأكده. لو محدش رد على العميل في \${data.minutes} دقيقة، الطلب بيترفض لوحده.</div>
    \${(refused.orders || []).length ? \`<div class="panel" style="margin-top:12px;padding:12px 16px">
      <h4 style="margin:0 0 8px">طلبات أونلاين مرفوضة <span style="color:#5F7066;font-weight:400">(آخر \${refused.orders.length})</span></h4>
      \${refused.orders.map((o) => \`<div class="oline" style="display:grid;grid-template-columns:90px 1fr 150px 120px;gap:8px;padding:5px 0;border-bottom:1px solid #EEF2EF">
        <span style="font-weight:700">#\${esc(o.number)}</span>
        <span>\${esc(o.reason)} \${o.auto ? '<span style="color:#D8232B">(تلقائي)</span>' : ''}</span>
        <span style="color:#5F7066">\${esc(o.phone)}</span>
        <span style="text-align:left;color:#5F7066">\${esc(String(o.at || '').slice(5, 16).replace('T', ' '))}</span>
      </div>\`).join('')}
    </div>\` : ''}\`;`;
r = r.replace(footAnchor, refusedBlock);
fs.writeFileSync(rp, r);
console.log('refused list added (core, route, screen)');
