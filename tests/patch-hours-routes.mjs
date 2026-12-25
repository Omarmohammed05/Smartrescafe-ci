import fs from 'node:fs';
const p = '/downloads/smartrescafe/app/server/api.js';
let s = fs.readFileSync(p, 'utf8');

const anchor = `    if (p === '/api/online/confirm-settings' && req.method === 'POST') {`;
if (!s.includes(anchor)) throw new Error('anchor not found');

const routes = `    // ---- opening hours: the shop's week, its holidays and a temporary close
    if (p === '/api/hours' && req.method === 'GET') {
      return json(res, 200, require('../core/hours').state(db));
    }
    if (p === '/api/hours' && req.method === 'POST') {
      const b = await readBody(req);
      try {
        const hours = require('../core/hours');
        const cleaned = hours.clean(b);
        hours.setHours(db, cleaned);
        audit(db, user.id, 'hours_saved', 'setting', null, { days: Object.keys(cleaned.week).length });
        require('../core/online').schedulePush(db);
        return json(res, 200, hours.state(db));
      } catch (e) {
        return json(res, 400, { error: e.message });
      }
    }
    if (p === '/api/hours/close' && req.method === 'POST') {
      const b = await readBody(req);
      const minutes = Number(b.minutes);
      if (!Number.isFinite(minutes) || minutes < 0 || minutes > 60 * 24 * 30) return json(res, 400, { error: 'المدة غير مفهومة' });
      const hours = require('../core/hours');
      const current = hours.getHours(db) || { tz: 'Africa/Cairo', week: {}, closures: [] };
      current.closed_until = minutes ? new Date(Date.now() + minutes * 60000).toISOString() : null;
      hours.setHours(db, current);
      audit(db, user.id, 'hours_closed_until', 'setting', null, { minutes });
      require('../core/online').schedulePush(db);
      return json(res, 200, hours.state(db));
    }
` + anchor;

s = s.replace(anchor, routes);
fs.writeFileSync(p, s);
console.log('hours routes added');
