import { serve } from './serve.mjs';
const s = await serve({ port: 4462, dbFile: '/tmp/rec-4.db' });
const base = 'http://127.0.0.1:4462', t = s.token;
const pv = await (await fetch(base + '/api/receipt-design/preview?t=' + t, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ design: {} }) })).json();
console.log('preview orderId', pv.orderId, '| html starts:', (pv.html || '').slice(0, 30));
const get = async (p) => { const r = await fetch(base + p); const x = await r.text(); return [r.status, x.slice(0, 90).replace(/\s+/g, ' ')]; };
console.log('no token  ', JSON.stringify(await get('/api/receipt/' + pv.orderId + '.html?width=80')));
console.log('with token', JSON.stringify(await get('/api/receipt/' + pv.orderId + '.html?width=80&t=' + t)));
s.server.close(); process.exit(0);
