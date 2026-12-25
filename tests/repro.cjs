const crypto = require('crypto');
const fs = require('fs');
const key = JSON.parse(fs.readFileSync('/tmp/e2e/key.json', 'utf8'));
const menu = JSON.parse(fs.readFileSync('/tmp/e2e/menu.json', 'utf8'));
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
(async () => {
  const p = '/v1/orders';
  const text = JSON.stringify({ items: [{ item_id: menu.items[0].id, qty: 2 }], customer: { name: 'منى', phone: '01097860960' }, fulfilment: { type: 'pickup' } });
  const ts = String(Math.floor(Date.now() / 1000));
  const nonce = crypto.randomBytes(12).toString('hex');
  const base = ['POST', p, ts, nonce, sha(text)].join('\n');
  const sig = crypto.createHmac('sha256', key.secret).update(base).digest('hex');
  const r = await fetch('http://127.0.0.1:8787' + p, {
    method: 'POST',
    headers: { 'x-srcf-key': key.key_id, 'x-srcf-timestamp': ts, 'x-srcf-nonce': nonce, 'x-srcf-signature': sig, 'content-type': 'application/json' },
    body: text,
  });
  console.log(r.status, await r.text());
})();
