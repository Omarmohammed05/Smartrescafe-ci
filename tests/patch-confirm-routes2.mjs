import fs from 'node:fs';
const p = '/downloads/smartrescafe/app/server/api.js';
let s = fs.readFileSync(p, 'utf8');

const oldConfirm = `    if ((m = p.match(/^\\/api\\/online\\/confirmations\\/(\\d+)\\/confirm$/)) && req.method === 'POST') {
      const r = await require('../core/online').decideApiOrder(db, Number(m[1]), true);
      if (!r.ok) return json(res, 409, { error: r.error });
      audit(db, user.id, 'online_confirm', 'order', Number(m[1]), { number: r.number });
      return json(res, 200, r);
    }`;
const newConfirm = `    const confirmMatch = p.match(/^\\/api\\/online\\/confirmations\\/(\\d+)\\/confirm$/);
    if (confirmMatch && req.method === 'POST') {
      const orderId = Number(confirmMatch[1]);
      const r = await require('../core/online').decideApiOrder(db, orderId, true);
      if (!r.ok) return json(res, 409, { error: r.error });
      audit(db, user.id, 'online_confirm', 'order', orderId, { number: r.number });
      return json(res, 200, r);
    }`;

const oldReject = `    if ((m = p.match(/^\\/api\\/online\\/confirmations\\/(\\d+)\\/reject$/)) && req.method === 'POST') {
      const b = await readBody(req);
      const r = await require('../core/online').decideApiOrder(db, Number(m[1]), false, String(b.reason || '').slice(0, 120));
      if (!r.ok) return json(res, 409, { error: r.error });
      audit(db, user.id, 'online_reject', 'order', Number(m[1]), { number: r.number, reason: b.reason || null });
      return json(res, 200, r);
    }`;
const newReject = `    const rejectMatch = p.match(/^\\/api\\/online\\/confirmations\\/(\\d+)\\/reject$/);
    if (rejectMatch && req.method === 'POST') {
      const orderId = Number(rejectMatch[1]);
      const b = await readBody(req);
      const r = await require('../core/online').decideApiOrder(db, orderId, false, String(b.reason || '').slice(0, 120));
      if (!r.ok) return json(res, 409, { error: r.error });
      audit(db, user.id, 'online_reject', 'order', orderId, { number: r.number, reason: b.reason || null });
      return json(res, 200, r);
    }`;

if (!s.includes(oldConfirm)) throw new Error('confirm route not found');
if (!s.includes(oldReject)) throw new Error('reject route not found');
s = s.replace(oldConfirm, newConfirm).replace(oldReject, newReject);
fs.writeFileSync(p, s);
console.log('routes fixed (no shared m)');
