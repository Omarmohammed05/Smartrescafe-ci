// The «البدء من جديد» wipe: an install that already has data goes back to an empty first run,
// and the licence state (trial clock / activated licence) survives it.
import fs from 'node:fs';
import { spawn } from 'node:child_process';
const PORT = 4321;
const DATA = '/tmp/reset-data';
fs.rmSync(DATA, { recursive: true, force: true }); fs.mkdirSync(DATA, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const server = spawn('/downloads/smartrescafe/dist/linux-unpacked/smartrescafe', ['/downloads/smartrescafe/app/server/standalone.js'], {
  env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', SRCF_EMPTY: '1', SRCF_DB: DATA + '/smartrescafe.db', PORT: String(PORT), SRCF_HOST: '127.0.0.1' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let slog = ''; server.stdout.on('data', (d) => { slog += d; }); server.stderr.on('data', (d) => { slog += d; });
let up = null;
for (let i = 0; i < 60 && !up; i++) { try { up = await fetch(`http://127.0.0.1:${PORT}/api/health`).then((r) => r.json()); } catch { await sleep(500); } }
if (!up) { console.log('SERVER FAILED', slog.slice(-300)); process.exit(1); }
const J = async (path, opts = {}) => {
  const r = await fetch(`http://127.0.0.1:${PORT}/api${path}`, { method: opts.method || 'GET', headers: { 'content-type': 'application/json', ...(opts.token ? { 'x-token': opts.token } : {}) }, body: opts.body ? JSON.stringify(opts.body) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
};
const setup = await J('/setup', { method: 'POST', body: { shopName: 'مطعم النخيل', ownerName: 'أحمد', pin: '4321' } });
const t = setup.body.token;
const cat = await J('/categories', { method: 'POST', token: t, body: { name: 'مشروبات' } });
const item = await J('/items', { method: 'POST', token: t, body: { name: 'شاي', price: 15, categoryId: (cat.body && (cat.body.category || cat.body).id) } });
const staff = await J('/staff', { method: 'POST', token: t, body: { name: 'سارة', role: 'cashier', pin: '9876' } });
const before = { setup: setup.status, cat: cat.status, item: item.status, staff: staff.status };
const licBefore = (await J('/license')).body;

const bad = await J('/reset', { method: 'POST', token: t, body: { confirm: 'لا' } });
const ok = await J('/reset', { method: 'POST', token: t, body: { confirm: 'امسح' } });

const users = await J('/users');
const bootAfter = await J('/boot', { token: t });
const licAfter = (await J('/license')).body;
console.log(JSON.stringify({
  before, wrongWord: { status: bad.status, error: bad.body && bad.body.error },
  reset: { status: ok.status, body: ok.body },
  usersAfter: users.body && users.body.users.length,
  bootAfterStatus: bootAfter.status,
  licenseBefore: { mode: licBefore.mode, device: licBefore.deviceCode, trialStarted: licBefore.trialStartedAt },
  licenseAfter: { mode: licAfter.mode, device: licAfter.deviceCode, trialStarted: licAfter.trialStartedAt },
}, null, 1));
server.kill('SIGKILL');
process.exit(0);
