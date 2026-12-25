// The HTTP endpoints the confirmation screen talks to.
import fs from 'node:fs';

const p = '/downloads/smartrescafe/app/server/api.js';
let s = fs.readFileSync(p, 'utf8');

const anchor = `    if (p === '/api/online/state' && req.method === 'GET') {
      return json(res, 200, require('../core/online').menuState(db));
    }`;
if (!s.includes(anchor)) throw new Error('anchor not found');

const routes = anchor + `

    // ---- online orders waiting for a phone call before anything is cooked
    if (p === '/api/online/confirmations' && req.method === 'GET') {
      const online = require('../core/online');
      await online.expireConfirmations(db).catch(() => {});
      const rows = online.waiting(db);
      return json(res, 200, {
        orders: rows,
        count: rows.length,
        minutes: online.confirmMinutes(db),
        api: online.apiState(db),
      });
    }
    if ((m = p.match(/^\\/api\\/online\\/confirmations\\/(\\d+)\\/confirm$/)) && req.method === 'POST') {
      const r = await require('../core/online').decideApiOrder(db, Number(m[1]), true);
      if (!r.ok) return json(res, 409, { error: r.error });
      audit(db, user.id, 'online_confirm', 'order', Number(m[1]), { number: r.number });
      return json(res, 200, r);
    }
    if ((m = p.match(/^\\/api\\/online\\/confirmations\\/(\\d+)\\/reject$/)) && req.method === 'POST') {
      const b = await readBody(req);
      const r = await require('../core/online').decideApiOrder(db, Number(m[1]), false, String(b.reason || '').slice(0, 120));
      if (!r.ok) return json(res, 409, { error: r.error });
      audit(db, user.id, 'online_reject', 'order', Number(m[1]), { number: r.number, reason: b.reason || null });
      return json(res, 200, r);
    }
    if (p === '/api/online/confirm-settings' && req.method === 'POST') {
      const b = await readBody(req);
      const minutes = Number(b.minutes);
      if (!Number.isFinite(minutes) || minutes < 1 || minutes > 240) return json(res, 400, { error: 'المدة لازم تكون من دقيقة لـ٢٤٠' });
      setSetting(db, 'online_confirm_minutes', Math.round(minutes));
      audit(db, user.id, 'online_confirm_minutes', 'setting', null, { minutes: Math.round(minutes) });
      return json(res, 200, { ok: true, minutes: Math.round(minutes) });
    }`;

s = s.replace(anchor, routes);
fs.writeFileSync(p, s);
console.log('confirmation routes added');
