import { serve } from './serve.mjs';
const s = await serve({ port: 4481, dbFile: '/tmp/probe-items.db' });
const base='http://127.0.0.1:4481', t=s.token;
for (const p of ['/api/items','/api/menu','/api/categories','/api/tables']) {
  const r = await fetch(base+p+'?t='+t);
  const txt = await r.text();
  console.log('==',p, r.status, txt.slice(0,400));
}
s.server.close(); process.exit(0);
