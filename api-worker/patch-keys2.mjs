import fs from 'node:fs';
const p = '/downloads/smartrescafe/api-worker/worker.mjs';
let s = fs.readFileSync(p, 'utf8');
const old = `  const body = await request.clone().json().catch(() => ({}));
  const shopToken = String(body.shop_token || '').slice(0, 60);`;
const neu = `  const body = await request.clone().json().catch(() => ({}));
  // a GET has no body, so the shop's token may also arrive in the query string
  const shopToken = String(body.shop_token || new URL(request.url).searchParams.get('shop_token') || '').slice(0, 60);`;
if (!s.includes(old)) throw new Error('shopAuth body line missing');
s = s.replace(old, neu);
fs.writeFileSync(p, s);
console.log('shopAuth accepts the token in the query too');
