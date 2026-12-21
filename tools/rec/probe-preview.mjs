import { serve } from './serve.mjs';
const s = await serve({ port: 4460, dbFile: '/tmp/preview-fresh.db' });
const base = `http://127.0.0.1:4460`;
const post = (p, body) => fetch(base + p + '?t=' + s.token, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(async r => [r.status, (await r.text()).slice(0, 300)]);
console.log('design', JSON.stringify(await (await fetch(base + '/api/receipt-design?t=' + s.token)).json()).slice(0, 200));
console.log('preview', JSON.stringify(await post('/api/receipt-design/preview', { design: {} })));
s.server.close();
process.exit(0);
