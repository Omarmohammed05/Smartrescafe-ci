import fs from 'node:fs';
const p = '/downloads/smartrescafe/tests/api-confirm-e2e.mjs';
let s = fs.readFileSync(p, 'utf8');

const anchor = `const passed = results.filter((r) => r.ok).length;`;
const httpCases = `// ---- the same thing over HTTP, the way the screen will do it
const port = server.address().port;
const login = await fetch(\`http://127.0.0.1:\${port}/api/login\`, {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ userId: 1, pin: '1234' }),
}).then((r) => r.json());
check('the screen can sign in', !!login.token);

const third = await api('POST', '/v1/orders', { items: [{ item_id: menu.items[4].id, qty: 1 }], customer: { name: 'سلمى', phone: '01055556666' }, client_ref: 'confirm-3' });
await online.drainApi(db);

const list = await fetch(\`http://127.0.0.1:\${port}/api/online/confirmations\`, { headers: { 'x-token': login.token } }).then((r) => r.json());
check('the screen lists the waiting order', list.count === 1 && list.orders[0].phone === '01055556666', \`count \${list.count}\`);
check('the list carries the timeout the shop set', list.minutes === 10, String(list.minutes));

const target = list.orders[0];
const okRes = await fetch(\`http://127.0.0.1:\${port}/api/online/confirmations/\${target.id}/confirm\`, {
  method: 'POST', headers: { 'x-token': login.token, 'content-type': 'application/json' }, body: '{}',
}).then((r) => r.json());
check('confirming over HTTP works', okRes.ok === true, JSON.stringify(okRes));

const afterHttp = await api('GET', '/v1/orders/' + third.body.id);
check('the partner is told over the same path', afterHttp.body.state === 'confirmed', afterHttp.body.state);

const settings = await fetch(\`http://127.0.0.1:\${port}/api/online/confirm-settings\`, {
  method: 'POST', headers: { 'x-token': login.token, 'content-type': 'application/json' }, body: JSON.stringify({ minutes: 7 }),
}).then((r) => r.json());
check('the shop can change the waiting time', settings.minutes === 7, JSON.stringify(settings));

`;
if (!s.includes(anchor)) throw new Error('anchor not found');
s = s.replace(anchor, httpCases + anchor);
fs.writeFileSync(p, s);
console.log('http cases added');
