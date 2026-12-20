// Two real copies of the app, side by side: one is the main device, the other is a second
// device on the same shop network. Everything here runs against live HTTP servers, not
// against the code, so the claims about multi-device are claims about running processes.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const dirA = mkdtempSync(path.join(tmpdir(), 'srcf-a-'));
const dirB = mkdtempSync(path.join(tmpdir(), 'srcf-b-'));
const PORT_A = 4273;
const PORT_B = 4274;

let pass = 0; const failures = [];
function check(name, ok, detail) {
  if (ok) { pass += 1; console.log('  ok  ' + name); } else { failures.push(name + (detail ? ' — ' + detail : '')); console.log('  FAIL ' + name + (detail ? ' — ' + detail : '')); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function startInstance(port, dir) {
  const child = spawn(process.execPath, [path.join(root, 'app', 'server', 'standalone.js')], {
    env: { ...process.env, PORT: String(port), SRCF_DB: path.join(dir, 'db.sqlite'), SRCF_BEACON_PORT: '47888' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', () => {});
  child.stderr.on('data', (d) => process.stderr.write('[instance ' + port + '] ' + d));
  return child;
}

async function waitUp(port) {
  for (let i = 0; i < 60; i += 1) {
    try { const r = await fetch(`http://127.0.0.1:${port}/api/health`); if (r.ok) return true; } catch { /* not yet */ }
    await sleep(150);
  }
  throw new Error('instance on ' + port + ' never came up');
}

const j = async (res) => ({ status: res.status, body: await res.json().catch(() => ({})) });
function call(port, method, p, body, headers = {}) {
  return fetch(`http://127.0.0.1:${port}${p}`, {
    method, headers: { 'content-type': 'application/json', ...headers },
    body: body ? JSON.stringify(body) : undefined,
  }).then(j);
}

// refuse to run against a port that already answers: a stray instance would make the whole
// test lie about which process it is talking to
for (const port of [PORT_A, PORT_B]) {
  const busy = await fetch(`http://127.0.0.1:${port}/api/health`).then(() => true).catch(() => false);
  if (busy) throw new Error(`port ${port} is already in use — stop the other instance first`);
}
const A = startInstance(PORT_A, dirA);
const B = startInstance(PORT_B, dirB);
A.on('exit', (code) => { if (code !== null && code !== 0) console.error('[main device exited with ' + code + ']'); });
try {
  await waitUp(PORT_A); await waitUp(PORT_B);

  // ---- each device signs in for itself
  const loginA = await call(PORT_A, 'POST', '/api/login', { userId: 1, pin: '1234' }, { 'x-device-id': 'device-counter', 'x-device-name': encodeURIComponent('جهاز الكاشير') });
  const loginB = await call(PORT_A, 'POST', '/api/login', { userId: 4, pin: '4444' }, { 'x-device-id': 'device-waiter', 'x-device-name': encodeURIComponent('جهاز الويتر') });
  check('two devices sign in on the same branch', loginA.status === 200 && loginB.status === 200, JSON.stringify([loginA.status, loginA.body, loginB.status, loginB.body]));
  check('each device gets its own session token', loginA.body.token && loginB.body.token && loginA.body.token !== loginB.body.token);
  check('the login answer names the device', loginA.body.device && loginA.body.device.name === 'جهاز الكاشير', JSON.stringify(loginA.body.device));
  const tokA = loginA.body.token; const tokB = loginB.body.token;

  const devs = await call(PORT_A, 'GET', '/api/devices', null, { 'x-token': tokA, 'x-device-id': 'device-counter', 'x-device-name': encodeURIComponent('جهاز الكاشير') });
  check('the registry lists both devices', devs.body.devices.length === 2, JSON.stringify(devs.body.devices.map((d) => d.name)));
  const counter = devs.body.devices.find((d) => d.name === 'جهاز الكاشير');
  const waiterDev = devs.body.devices.find((d) => d.name === 'جهاز الويتر');
  check('each device carries the user signed in on it', counter.user_name === 'عمر' && waiterDev.user_name === 'ويتر ١', JSON.stringify([counter.user_name, waiterDev.user_name]));
  check('the calling device is marked as current', counter.current === true && waiterDev.current === false);
  check('the devices are told apart by fingerprint', counter.fingerprint === 'device-counter' && waiterDev.fingerprint === 'device-waiter');
  check('the branch has one main device and the newcomer is a client', counter.kind === 'main' && waiterDev.kind === 'client', JSON.stringify([counter.kind, waiterDev.kind]));

  // a session that was opened before the device was known gets attached on its next request,
  // which is what an upgraded install does
  const legacyLogin = await call(PORT_A, 'POST', '/api/login', { userId: 2, pin: '2222' });
  await call(PORT_A, 'GET', '/api/boot', null, { 'x-token': legacyLogin.body.token, 'x-device-id': 'device-legacy', 'x-device-name': encodeURIComponent('جهاز قديم') });
  const devs2 = await call(PORT_A, 'GET', '/api/devices', null, { 'x-token': tokA, 'x-device-id': 'device-counter', 'x-device-name': encodeURIComponent('جهاز الكاشير') });
  const legacy = devs2.body.devices.find((d) => d.fingerprint === 'device-legacy');
  check('an old session is attached to the device using it', legacy && legacy.sessions === 1, JSON.stringify(legacy));

  // both devices work at the same time on the same live data
  const orderA = await call(PORT_A, 'POST', '/api/orders', { type: 'takeaway' }, { 'x-token': tokA, 'x-device-id': 'device-counter' });
  const tableB = await call(PORT_A, 'GET', '/api/tables', null, { 'x-token': tokB, 'x-device-id': 'device-waiter' });
  check('both devices read and write the same data at once', orderA.status === 200 && tableB.status === 200);

  // ---- signing one device out leaves the other alone
  const revoke = await call(PORT_A, 'POST', `/api/devices/${waiterDev.id}/revoke`, {}, { 'x-token': tokA, 'x-device-id': 'device-counter' });
  check('revoking a device drops its sessions', revoke.body.revoked === 1, JSON.stringify(revoke.body));
  check('the revoked device is refused', (await call(PORT_A, 'GET', '/api/boot', null, { 'x-token': tokB })).status === 401);
  check('the other device keeps working', (await call(PORT_A, 'GET', '/api/boot', null, { 'x-token': tokA, 'x-device-id': 'device-counter' })).status === 200);

  // ---- the second device finds the main one on the network
  check('a device answers a ping without a login', (await call(PORT_A, 'GET', '/api/ping')).body.app === 'smartrescafe');
  const loginA2 = await call(PORT_A, 'POST', '/api/login', { userId: 1, pin: '1234' }, { 'x-device-id': 'device-counter', 'x-device-name': encodeURIComponent('جهاز الكاشير') });
  let found = [];
  for (let i = 0; i < 24; i += 1) {
    const r = await call(PORT_B, 'GET', '/api/lan/servers', null, { 'x-token': loginA2.body.token, 'x-device-id': 'device-b' });
    found = r.body.servers || [];
    if (found.some((x) => x.port === PORT_A)) break;
    await sleep(500);
  }
  check('the second device discovers the main one on the LAN', found.some((x) => x.port === PORT_A), JSON.stringify(found));
  const discovered = found.find((x) => x.port === PORT_A);
  if (discovered) check('the discovered device comes with a usable address', /^http:\/\/[\d.]+:4273$/.test(discovered.url), discovered.url);

  // ---- the kitchen device: its own role, its own screens, its own limits
  const kitchenLogin = await call(PORT_A, 'POST', '/api/login', { userId: 5, pin: '5555' }, { 'x-device-id': 'device-kitchen', 'x-device-name': encodeURIComponent('جهاز المطبخ') });
  const tokK = kitchenLogin.body.token;
  const kitchenHdr = { 'x-token': tokK, 'x-device-id': 'device-kitchen', 'x-device-name': encodeURIComponent('جهاز المطبخ') };
  const kBoot = await call(PORT_A, 'GET', '/api/boot', null, kitchenHdr);
  check('the kitchen role carries the kitchen, orders and stock screens',
    ['kitchen', 'orders', 'stock'].every((p2) => kBoot.body.perms.includes(p2)) && !kBoot.body.perms.includes('reports'),
    JSON.stringify(kBoot.body.perms));
  check('the kitchen can read its tickets', (await call(PORT_A, 'GET', '/api/kitchen', null, kitchenHdr)).status === 200);
  check('the kitchen can open the inventory', (await call(PORT_A, 'GET', '/api/stock', null, kitchenHdr)).status === 200);
  const kItem = (await call(PORT_A, 'GET', '/api/stock', null, kitchenHdr)).body.stock[0];
  const kMove = await call(PORT_A, 'POST', `/api/stock/${kItem.id}/move`, { qty: -1, reason: 'استهلاك المطبخ' }, kitchenHdr);
  check('the kitchen can knock off inventory', kMove.status === 200, JSON.stringify(kMove.body).slice(0, 120));
  // reading the shop settings is open to any signed-in device (the shell needs the name and
  // the currency); changing them is what the role gates
  check('the kitchen can read the shop settings it needs', (await call(PORT_A, 'GET', '/api/settings', null, kitchenHdr)).status === 200);
  check('the kitchen is refused changing the settings', (await call(PORT_A, 'PATCH', '/api/settings', { tax_rate: 1 }, kitchenHdr)).status === 403);
  check('the kitchen is refused the reports', (await call(PORT_A, 'GET', '/api/reports/summary?from=2020-01-01&to=2030-01-01', null, kitchenHdr)).status === 403);
  check('the kitchen is refused the customer book', (await call(PORT_A, 'GET', '/api/customers', null, kitchenHdr)).status === 403);
  check('the kitchen is refused the menu editor', (await call(PORT_A, 'POST', '/api/items', { name: 'x', price: 1 }, kitchenHdr)).status === 403);
  check('the kitchen is refused the profit screen', (await call(PORT_A, 'GET', '/api/profit?from=2020-01-01&to=2030-01-01', null, kitchenHdr)).status, 403);

  // a ticket goes from the counter to the kitchen and back as a status the counter can see
  const kOrder = await call(PORT_A, 'POST', '/api/orders', { type: 'takeaway' }, { 'x-token': tokA, 'x-device-id': 'device-counter' });
  const kMenu = await call(PORT_A, 'GET', '/api/menu', null, { 'x-token': tokA, 'x-device-id': 'device-counter' });
  await call(PORT_A, 'POST', `/api/orders/${kOrder.body.order.id}/items`, { itemId: kMenu.body.items[0].id, qty: 2 }, { 'x-token': tokA, 'x-device-id': 'device-counter' });
  const sent = await call(PORT_A, 'POST', `/api/orders/${kOrder.body.order.id}/send`, {}, { 'x-token': tokA, 'x-device-id': 'device-counter' });
  check('the counter sends the order to the kitchen', sent.status === 200, JSON.stringify(sent.body).slice(0, 120));
  const kTickets = await call(PORT_A, 'GET', '/api/kitchen', null, kitchenHdr);
  const kTicket = kTickets.body.tickets.find((t) => t.order_id === kOrder.body.order.id);
  check('the ticket arrives on the kitchen device', !!kTicket, JSON.stringify(kTickets.body.tickets.map((t) => t.order_id)));
  await call(PORT_A, 'POST', `/api/kitchen/${kTicket.id}`, { status: 'preparing' }, kitchenHdr);
  const onCounter = await call(PORT_A, 'GET', `/api/orders/${kOrder.body.order.id}`, null, { 'x-token': tokA, 'x-device-id': 'device-counter' });
  const lineOnCounter = onCounter.body.order.items.find((i) => i.id === kTicket.id);
  check('the counter sees the kitchen working on it', lineOnCounter.status === 'preparing', lineOnCounter.status);
  await call(PORT_A, 'POST', `/api/kitchen/${kTicket.id}`, { status: 'ready' }, kitchenHdr);
  const readyOnCounter = await call(PORT_A, 'GET', `/api/orders/${kOrder.body.order.id}`, null, { 'x-token': tokA, 'x-device-id': 'device-counter' });
  check('and sees it ready', readyOnCounter.body.order.items.find((i) => i.id === kTicket.id).status === 'ready');
  check('the kitchen cannot jump to a made-up status', (await call(PORT_A, 'POST', `/api/kitchen/${kTicket.id}`, { status: 'burned' }, kitchenHdr)).status === 400);

  // ---- a client device points at the main one, and says so plainly when it is off
  const loginB2 = await call(PORT_B, 'POST', '/api/login', { userId: 1, pin: '1234' }, { 'x-device-id': 'device-waiter', 'x-device-name': encodeURIComponent('جهاز الويتر') });
  await call(PORT_B, 'PATCH', '/api/settings', { device_role: 'client', main_server_url: `http://127.0.0.1:${PORT_A}` }, { 'x-token': loginB2.body.token, 'x-device-id': 'device-waiter' });
  // the registry row follows the switch, so the two places can never disagree
  const devsAfterClient = await call(PORT_B, 'GET', '/api/devices', null, { 'x-token': loginB2.body.token, 'x-device-id': 'device-waiter', 'x-device-name': encodeURIComponent('جهاز الويتر') });
  const bRow = devsAfterClient.body.devices.find((d) => d.current);
  check('switching to client updates the registry row', bRow && bRow.kind === 'client', JSON.stringify(bRow && bRow.kind));
  const modeUp = await call(PORT_B, 'GET', '/api/device-mode');
  check('a client device sees the main device up', modeUp.body.role === 'client' && modeUp.body.ping && modeUp.body.ping.ok === true, JSON.stringify(modeUp.body.ping));

  A.kill('SIGKILL');
  for (let i = 0; i < 20; i += 1) {
    const alive = await fetch(`http://127.0.0.1:${PORT_A}/api/health`).then(() => true).catch(() => false);
    if (!alive) break;
    await sleep(150);
  }
  const modeDown = await call(PORT_B, 'GET', '/api/device-mode');
  check('with the main device off the client says so', modeDown.body.ping && modeDown.body.ping.ok === false, JSON.stringify(modeDown.body.ping));
  check('the message is a plain one, not a stack trace', /مش|مقفول|بيرد/.test(String(modeDown.body.ping.error)), String(modeDown.body.ping.error));

  // and the second device can take over as the main one instead of being stuck
  await call(PORT_B, 'PATCH', '/api/settings', { device_role: 'main', main_server_url: '' }, { 'x-token': loginB2.body.token, 'x-device-id': 'device-waiter' });
  check('a client can be switched back to main', (await call(PORT_B, 'GET', '/api/device-mode')).body.role === 'main');
  const devsBackMain = await call(PORT_B, 'GET', '/api/devices', null, { 'x-token': loginB2.body.token, 'x-device-id': 'device-waiter', 'x-device-name': encodeURIComponent('جهاز الويتر') });
  const bRow2 = devsBackMain.body.devices.find((d) => d.current);
  check('switching back to main updates the row too', bRow2 && bRow2.kind === 'main', JSON.stringify(bRow2 && bRow2.kind));
} finally {
  B.kill('SIGKILL');
  try { rmSync(dirA, { recursive: true, force: true }); rmSync(dirB, { recursive: true, force: true }); } catch { /* temp files */ }
}

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length) { console.log('FAILURES:'); for (const f of failures) console.log(' - ' + f); process.exit(1); }
