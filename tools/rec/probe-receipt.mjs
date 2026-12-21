import { serve } from './serve.mjs';
const s = await serve({ port: 4461, dbFile: '/tmp/receipt-fresh.db' });
const base = 'http://127.0.0.1:4461';
const t = s.token;
const get = async (p) => { const r = await fetch(base + p); const txt = await r.text(); return [r.status, txt.slice(0, 120).replace(/\n/g, ' ')]; };
console.log('fresh: no token   ', JSON.stringify(await get('/api/receipt/1.html?width=80')));
console.log('fresh: with token ', JSON.stringify(await get('/api/receipt/1.html?width=80&t=' + t)));
// create a sale so the preview has a real order
const menu = await (await fetch(base + '/api/items?t=' + t)).json();
const item = (menu.items || []).find((i) => i.active !== 0);
const o = await (await fetch(base + '/api/orders?t=' + t, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type: 'takeaway' }) })).json();
await fetch(base + '/api/orders/' + o.order.id + '/items?t=' + t, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ itemId: item.id, qty: 2 }) });
const pay = await (await fetch(base + '/api/orders/' + o.order.id + '/pay?t=' + t, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ method: 'cash', tendered: 500 }) })).json();
console.log('paid order', pay.order ? pay.order.id : JSON.stringify(pay).slice(0, 120));
const pv = await (await fetch(base + '/api/receipt-design/preview?t=' + t, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ design: {} }) })).json();
console.log('preview orderId', pv.orderId);
console.log('sale: no token    ', JSON.stringify(await get('/api/receipt/' + pv.orderId + '.html?width=80')));
console.log('sale: with token  ', JSON.stringify(await get('/api/receipt/' + pv.orderId + '.html?width=80&t=' + t)));
s.server.close(); process.exit(0);
