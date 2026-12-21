// Exercises the running system, not just the code: the HTTP API is started for real and
// every case goes through it the way the app does.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { openDb, getSetting } = require('../app/core/db.js');
const { seed } = require('../app/core/seed.js');
const license = require('../app/core/license.js');
const { createServer } = require('../app/server/api.js');
const receipt = require('../app/core/receipt.js');
const { EscPos, encodeCp1256 } = require('../app/core/print/escpos.js');
const { pngToRaster } = require('../app/core/print/png-raster.js');
const { buildRasterBytes, buildCodepageBytes } = require('../app/core/print/service.js');
const { PNG } = require('pngjs');
import { fullEditSuite } from './full-edit.mjs';

let pass = 0, fail = 0; const failures = [];
// every case is also counted under the area its name starts with, so the report can say what
// was covered where instead of one number for the whole app
const AREA_AR = {
  seed: 'قاعدة البيانات والبيانات الأولية', licence: 'الترخيص', relay: 'سيرفر الترخيص',
  api: 'الـ API والصلاحيات', order: 'الطلبات والكاشير', pay: 'الدفع', shift: 'الورديات',
  print: 'الطباعة', escpos: 'ESC/POS', receipt: 'الفاتورة', designer: 'مصمم الفاتورة',
  kitchen: 'المطبخ', stock: 'المخزون', recipe: 'الوصفات والتكلفة', report: 'التقارير',
  import: 'استيراد Excel', devices: 'الأجهزة والشبكة', lan: 'الشبكة المحلية',
  edit: 'التعديل الكامل', audit: 'سجل التعديلات', bidi: 'ترتيب الأرقام في العربي',
  dash: 'لوحة المالك', tunnel: 'الوصول من بره', schema: 'مطابقة الحقول للجداول',
  screen: 'شاشات التعديل', delete: 'الحذف والأرشفة', backup: 'النسخ الاحتياطي',
  customer: 'العملاء', delivery: 'التوصيل', reservation: 'الحجوزات', role: 'الصلاحيات',
  items: 'الأصناف', close: 'الإقفال', call: 'الكول سنتر', complaint: 'الشكاوى',
};
const areas = new Map();
function areaOf(name) {
  const first = String(name).split(':')[0].trim().split(/[ .]/)[0];
  return AREA_AR[first] ? first : (String(name).split(/[: ]/)[0] || 'other');
}
function check(name, cond, detail) {
  const a = areaOf(name);
  const rec = areas.get(a) || { pass: 0, fail: 0 };
  if (cond) { pass++; rec.pass++; areas.set(a, rec); return; }
  fail++; rec.fail++; areas.set(a, rec);
  failures.push(`${name}${detail ? ' — ' + detail : ''}`);
}
function eq(name, got, want) { check(name, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`); }
function near(name, got, want, tol = 0.011) { check(name, Math.abs(got - want) <= tol, `got ${got} want ${want}`); }

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'srcf-test-'));
const dbFile = path.join(tmp, 'test.db');
const db = openDb(dbFile);
seed(db);

// ------------------------------------------------------------------ 1. seed
eq('seed: 36 menu items', db.prepare('SELECT COUNT(*) c FROM items').get().c, 36);
eq('seed: 13 tables', db.prepare('SELECT COUNT(*) c FROM tables').get().c, 13);
eq('seed: 5 users', db.prepare('SELECT COUNT(*) c FROM users').get().c, 5);
eq('seed: restaurant name', getSetting(db, 'restaurant_name'), 'Smart ResCafe');
eq('seed: tax 14%', getSetting(db, 'tax_rate'), 14);
eq('seed: service 12%', getSetting(db, 'service_rate'), 12);
eq('seed: three printers', db.prepare('SELECT COUNT(*) c FROM printers').get().c, 3);

// ------------------------------------------------------------------ 2. licensing
const device = license.deviceCode();
check('device code format', /^SRCF(-[A-Z2-9]{4}){4}$/.test(device), device);
// The licensing tests carry their own throwaway key pair. The vendor private key is
// deliberately not in the repo, so the suite must run without it anywhere.
const testKeys = crypto.generateKeyPairSync('ed25519');
const testPubPath = path.join(tmp, 'test-vendor-pub.pem');
fs.writeFileSync(testPubPath, testKeys.publicKey.export({ type: 'spki', format: 'pem' }));
process.env.SRCF_PUBKEY = testPubPath;
const priv = testKeys.privateKey;
const vendorPub = fs.readFileSync(path.join(import.meta.dirname, '..', 'app', 'core', 'vendor-pub.pem'), 'utf8');
check('licence: the test key is not the vendor key',
  testKeys.publicKey.export({ type: 'spki', format: 'pem' }).replace(/\s/g, '') !== vendorPub.replace(/\s/g, ''), 'keys match');
function issue(payload) {
  const base = { product: 'smartrescafe', v: 1, customer: 'كافيه الاختبار', plan: 'pro', issued: '2026-12-01', expires: '2027-12-01', lifetime: false, device, devices: [], ...payload };
  const canonical = license.canonical(base);
  return JSON.stringify({ ...base, sig: crypto.sign(null, Buffer.from(canonical), priv).toString('base64') });
}
const good = issue({});
eq('licence: valid file verifies', license.verifyLicense(good).ok, true);
eq('licence: lifetime verifies', license.verifyLicense(issue({ lifetime: true, expires: null })).ok, true);
eq('licence: other device rejected', license.verifyLicense(issue({ device: 'SRCF-AAAA-BBBB-CCCC-DDDD' })).ok, false);
eq('licence: expired rejected', license.verifyLicense(issue({ expires: '2020-01-01' })).ok, false);
const tampered = JSON.parse(good); tampered.customer = 'اسم تاني';
eq('licence: edited payload rejected', license.verifyLicense(JSON.stringify(tampered)).ok, false);
eq('licence: not our product rejected', license.verifyLicense(JSON.stringify({ product: 'swiftpos', sig: 'x' })).ok, false);
eq('licence: garbage rejected', license.verifyLicense('not json').ok, false);
eq('licence: state starts as trial', license.state(db).mode, 'trial');
eq('licence: trial allows writing', license.state(db).writeAllowed, true);
const act = license.activate(db, good);
eq('licence: activation ok', act.ok, true);
eq('licence: state licensed', license.state(db).mode, 'licensed');
eq('licence: customer recorded', license.state(db).customer, 'كافيه الاختبار');
license.deactivate(db);
eq('licence: back to trial after deactivate', license.state(db).mode, 'trial');

// trial expiry + clock rollback
db.prepare("UPDATE license_state SET trial_started_at=datetime('now','-9 days') WHERE id=1").run();
require('../app/core/db.js').setSetting(db, 'trial_sig', crypto.createHash('sha256').update(`${device}|${db.prepare('SELECT trial_started_at FROM license_state WHERE id=1').get().trial_started_at}`).digest('hex'));
eq('licence: 9-day-old trial is expired', license.state(db).mode, 'expired');
eq('licence: expired trial locks writing', license.state(db).writeAllowed, false);
db.prepare("UPDATE license_state SET trial_started_at=datetime('now'), tamper_flag=0 WHERE id=1").run();
db.prepare("DELETE FROM settings WHERE key='trial_sig'").run();
license.state(db);
db.prepare("UPDATE license_state SET last_seen_at=datetime('now','+3 hours') WHERE id=1").run();
eq('licence: clock rollback flags tampering', license.state(db).tamper, true);
db.prepare("UPDATE license_state SET last_seen_at=datetime('now') WHERE id=1").run();
db.prepare("UPDATE license_state SET tamper_flag=0 WHERE id=1").run();
license.state(db);

// ------------------------------------------------------------------ 3. printing units
const enc = encodeCp1256('شاي 15');
eq('escpos: arabic encoded to cp1256', enc.toString('hex'), 'd4c7ed203135');
const p = new EscPos({ widthMm: 80 });
p.init().codePageSelect(22).align('center').bold(1).line('Smart ResCafe').cut();
const bytes = p.bytes();
eq('escpos: init command', bytes.slice(0, 2).toString('hex'), '1b40');
check('escpos: code page 1256 selected', bytes.includes(Buffer.from([0x1b, 0x74, 22])), 'missing ESC t 22');
check('escpos: cut at end', bytes.slice(-4).toString('hex').startsWith('1d56'), bytes.slice(-4).toString('hex'));
eq('escpos: 80mm = 48 chars', new EscPos({ widthMm: 80 }).charsPerLine, 48);
eq('escpos: 58mm = 32 chars', new EscPos({ widthMm: 58 }).charsPerLine, 32);

// raster path: a 96x24 image with a black block becomes cleared bits + GS v 0 header
const png = new PNG({ width: 96, height: 24 });
png.data.fill(255);
for (let y = 0; y < 24; y++) for (let x = 0; x < 32; x++) {
  const i = (y * 96 + x) * 4; png.data[i] = 0; png.data[i + 1] = 0; png.data[i + 2] = 0;
}
const pngBuf = PNG.sync.write(png);
const raster = pngToRaster(pngBuf);
eq('raster: width', raster.width, 96);
eq('raster: bytes per row', raster.bytesPerRow, 12);
check('raster: black block cleared bit', (raster.bits[0] & 0x80) === 0, 'first bit ' + raster.bits[0]);
check('raster: white area kept', (raster.bits[11] & 0x01) === 0x01, 'last bit of row ' + raster.bits[11]);
const ras = await buildRasterBytes({ shop: { name: 'x' }, meta: [], items: [], totals: [], currency: 'ج.م' }, { width_mm: 80 }, async () => pngBuf);
eq('raster: GS v 0 header', ras.slice(2, 6).toString('hex'), '1d763000');
eq('raster: height in header', ras.readUInt16LE(8), 24);

// ------------------------------------------------------------------ 4. HTTP end to end
const server = createServer({ db, outDir: path.join(tmp, 'prints') });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
async function call(method, p2, body, token) {
  const res = await fetch(base + p2, {
    method, headers: { 'content-type': 'application/json', ...(token ? { 'x-token': token } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

eq('api: health', (await call('GET', '/api/health')).status, 200);
const usersPub = (await call('GET', '/api/users')).body.users[0];
eq('api: users listed without hashes', Object.keys(usersPub).filter((k) => /hash|pin|password/i.test(k)), []);
eq('api: users list carries the role name', usersPub.role_name, 'owner');
const badLogin = await call('POST', '/api/login', { userId: 1, pin: '0000' });
eq('api: wrong pin refused', badLogin.status, 401);
eq('api: wrong pin message', badLogin.body.error, 'الرقم السري غلط');
const login = await call('POST', '/api/login', { userId: 1, pin: '1234' });
eq('api: right pin accepted', login.status, 200);
const tok = login.body.token;
eq('api: no token refused', (await call('GET', '/api/boot')).status, 401);
eq('api: bad token refused', (await call('GET', '/api/boot', null, 'nope')).status, 401);
const boot = await call('GET', '/api/boot', null, tok);
eq('api: boot returns the cashier', boot.body.user.name, 'عمر');
eq('api: boot has settings', boot.body.settings.restaurant_name, 'Smart ResCafe');

const tables = await call('GET', '/api/tables', null, tok);
eq('api: 13 tables listed', tables.body.tables.length, 13);
eq('api: all tables free at start', tables.body.busy, 0);
const tableId = tables.body.tables[0].id;

const shift = await call('POST', '/api/shifts/open', { openingCash: 500 }, tok);
eq('api: shift opens', shift.status, 200);
eq('api: second shift refused', (await call('POST', '/api/shifts/open', { openingCash: 500 }, tok)).status, 400);

const opened = await call('POST', '/api/orders', { tableId, type: 'dine_in', guests: 4 }, tok);
eq('api: order opens', opened.status, 200);
eq('api: first order number', opened.body.order.number, '0001');
const oid = opened.body.order.id;
eq('api: table marked occupied', (await call('GET', '/api/tables', null, tok)).body.tables.find((t) => t.id === tableId).status, 'occupied');

const shawarma = db.prepare("SELECT * FROM items WHERE name='شاورما فراخ'").get();
const tea = db.prepare("SELECT * FROM items WHERE name='شاي'").get();
let r = await call('POST', `/api/orders/${oid}/items`, { itemId: shawarma.id, qty: 2, modifiers: [{ name: 'جبنة زيادة', price: 10 }] }, tok);
eq('api: item added with modifier price', r.body.order.items[0].unit_price, 85);
r = await call('POST', `/api/orders/${oid}/items`, { itemId: tea.id, qty: 3 }, tok);
eq('api: second line added', r.body.order.items.length, 2);
near('api: subtotal', r.body.order.subtotal, 170 + 45);
const lineId = r.body.order.items[1].id;
r = await call('PATCH', `/api/order-items/${lineId}`, { qty: 1 }, tok);
near('api: qty change recalculates', r.body.order.subtotal, 185);
r = await call('DELETE', `/api/order-items/${lineId}`, null, tok);
near('api: voided line drops out', r.body.order.subtotal, 170);
const o = r.body.order;
near('api: service 12%', o.service_total, 20.4);
near('api: tax 14% on subtotal+service', o.tax_total, 26.66);
near('api: grand total', o.total, 217.06);

const paid = await call('POST', `/api/orders/${oid}/pay`, { method: 'cash', tendered: 250 }, tok);
eq('api: payment accepted', paid.status, 200);
near('api: change returned', paid.body.change, 32.94);
eq('api: order paid', paid.body.order.status, 'paid');
eq('api: table freed after payment', (await call('GET', '/api/tables', null, tok)).body.tables.find((t) => t.id === tableId).status, 'free');
eq('api: paying twice refused', (await call('POST', `/api/orders/${oid}/pay`, { method: 'cash' }, tok)).status, 400);

// kitchen tickets and receipts go through the same pipeline; point both printers at the
// file transport so the bytes are captured instead of sent to hardware we do not have
db.prepare("UPDATE printers SET transport='file'").run();
// kitchen ticket + receipt print on the file printer
const open2 = await call('POST', '/api/orders', { type: 'takeaway' }, tok);
const oid2 = open2.body.order.id;
await call('POST', `/api/orders/${oid2}/items`, { itemId: tea.id, qty: 2 }, tok);
const send = await call('POST', `/api/orders/${oid2}/send`, null, tok);
eq('api: kitchen send ok', send.status, 200);
eq('api: kitchen ticket printed', send.body.print.ok, true);
check('api: kitchen print job recorded', send.body.print.jobId > 0);
eq('api: items marked sent', send.body.order.items[0].status, 'sent');

const printers = (await call('GET', '/api/printers', null, tok)).body.printers;
const filePrinter = printers.find((x) => x.transport === 'file');
const test = await call('POST', `/api/printers/${filePrinter.id}/test`, null, tok);
eq('api: test print ok', test.status, 200);
check('api: test print wrote bytes', test.body.bytes > 500, 'bytes ' + test.body.bytes);
check('api: test print wrote a file', fs.existsSync(test.body.file), test.body.file);
eq('api: print job listed as printed', (await call('GET', '/api/print-jobs', null, tok)).body.jobs.find((j) => j.id === test.body.jobId).status, 'printed');

// a printer that is not reachable must fail loudly, not silently
db.prepare("UPDATE printers SET transport='network', host='127.0.0.1', port=1, is_default=1 WHERE id=?").run(printers.find((x) => x.kind === 'receipt').id);
const failPrint = await call('POST', `/api/orders/${oid2}/print`, null, tok);
eq('api: unreachable printer fails', failPrint.status, 502);
check('api: failure carries a reason', /مش قادر|ECONNREFUSED/.test(failPrint.body.error || ''), failPrint.body.error);
eq('api: failed job recorded', (await call('GET', '/api/print-jobs', null, tok)).body.jobs[0].status, 'failed');

// settings + shift
eq('api: settings update', (await call('PATCH', '/api/settings', { service_rate: 10 }, tok)).status, 200);
eq('api: settings persisted', getSetting(db, 'service_rate'), 10);
await call('PATCH', '/api/settings', { service_rate: 12 }, tok);
const closed = await call('POST', '/api/shifts/close', { closingCash: 720 }, tok);
eq('api: shift closes', closed.status, 200);
near('api: expected cash = opening + cash sales', closed.body.expected, 500 + 217.06);

// read-only guard: an expired licence must block writes but keep reads
db.prepare("UPDATE license_state SET trial_started_at=datetime('now','-30 days'), license_json=NULL WHERE id=1").run();
eq('api: expired copy locks writes', (await call('POST', '/api/orders', { type: 'takeaway' }, tok)).status, 423);
eq('api: expired copy still reads', (await call('GET', '/api/tables', null, tok)).status, 200);
eq('api: expired copy still prints reports data', (await call('GET', '/api/orders-list', null, tok)).status, 200);
eq('api: licence can be activated while locked', (await call('POST', '/api/license/activate', { text: good }, tok)).status, 200);
eq('api: writing works again', (await call('POST', '/api/orders', { type: 'takeaway' }, tok)).status, 200);

// receipt html
const rHtml = await fetch(`${base}/api/receipt/${oid}.html?width=80&t=${tok}`);
const html = await rHtml.text();
eq('receipt: html served', rHtml.status, 200);
check('receipt: has the shop name', html.includes('Smart ResCafe'));
check('receipt: has the total', html.includes('217.06'), 'total missing');
check('receipt: rtl', html.includes('dir="rtl"'));


// ------------------------------------------------------------------ 5. everything is editable
const cat = await call('POST', '/api/categories', { name: 'عصائر طازة', color: '#2E9E5B' }, tok);
eq('edit: category created', cat.status, 200);
const catId = cat.body.category.id;
eq('edit: category renamed', (await call('PATCH', '/api/categories/' + catId, { name: 'عصائر فريش' }, tok)).body.category.name, 'عصائر فريش');

const newItem = await call('POST', '/api/items', { name: 'عصير جوافة', category_id: catId, price: 40, cost: 12 }, tok);
eq('edit: item created', newItem.status, 200);
const newItemId = newItem.body.item.id;
eq('edit: item price changed', (await call('PATCH', '/api/items/' + newItemId, { price: 45 }, tok)).body.item.price, 45);
eq('edit: item appears in the menu', (await call('GET', '/api/menu', null, tok)).body.items.some((i) => i.id === newItemId && i.price === 45), true);
eq('edit: item hidden', (await call('DELETE', '/api/items/' + newItemId, null, tok)).body.hidden, false);
eq('edit: sold item is hidden not erased', (await call('DELETE', '/api/items/' + tea.id, null, tok)).body.hidden, true);
check('edit: sold item still in the database', !!db.prepare('SELECT id FROM items WHERE id=?').get(tea.id));
db.prepare('UPDATE items SET active=1 WHERE id=?').run(tea.id);

const newTable = await call('POST', '/api/tables', { name: 'طاولة ٢٠', seats: 6, area_id: tables.body.areas[1].id }, tok);
eq('edit: table created', newTable.status, 200);
const newTableId = newTable.body.table.id;
eq('edit: table renamed', (await call('PATCH', '/api/tables/' + newTableId, { name: 'طاولة التراس ٢٠', seats: 8 }, tok)).body.table.seats, 8);

// split / merge / move
const big = await call('POST', '/api/orders', { tableId: newTableId, type: 'dine_in', guests: 3 }, tok);
const bigId = big.body.order.id;
await call('POST', `/api/orders/${bigId}/items`, { itemId: tea.id, qty: 2 }, tok);
await call('POST', `/api/orders/${bigId}/items`, { itemId: shawarma.id, qty: 1 }, tok);
const cola = db.prepare("SELECT id FROM items WHERE name='بيبسي'").get().id;
await call('POST', `/api/orders/${bigId}/items`, { itemId: cola, qty: 3 }, tok);
const before = (await call('GET', '/api/orders/' + bigId, null, tok)).body.order;
eq('split: three lines before', before.items.filter((i) => i.status !== 'void').length, 3);
const splitLine = before.items.find((i) => i.item_id === shawarma.id);
const sp = await call('POST', `/api/orders/${bigId}/split`, { lineIds: [splitLine.id] }, tok);
eq('split: accepted', sp.status, 200);
eq('split: source keeps two lines', sp.body.order.items.filter((i) => i.status !== 'void').length, 2);
eq('split: new order has one line', sp.body.split.items.length, 1);
near('split: totals add up', sp.body.order.total + sp.body.split.total, before.total, 0.02);
eq('split: refusing to split every line', (await call('POST', `/api/orders/${bigId}/split`, { lineIds: sp.body.order.items.map((i) => i.id) }, tok)).status, 400);

const mg = await call('POST', `/api/orders/${sp.body.split.id}/merge`, { intoOrderId: bigId }, tok);
eq('merge: accepted', mg.status, 200);
eq('merge: three lines back together', mg.body.order.items.filter((i) => i.status !== 'void').length, 3);
eq('merge: merged order is void', db.prepare('SELECT status FROM orders WHERE id=?').get(sp.body.split.id).status, 'void');

const targetTable = db.prepare('SELECT id FROM tables WHERE id NOT IN (?) AND active=1 ORDER BY id LIMIT 1').get(newTableId).id;
const mv = await call('POST', `/api/orders/${bigId}/move`, { tableId: targetTable }, tok);
eq('move: accepted', mv.status, 200);
eq('move: order on the new table', mv.body.order.table_id, targetTable);
eq('move: old table freed', db.prepare('SELECT status FROM tables WHERE id=?').get(newTableId).status, 'free');
eq('move: new table occupied', db.prepare('SELECT status FROM tables WHERE id=?').get(targetTable).status, 'occupied');

const disc = await call('POST', `/api/orders/${bigId}/discount`, { pct: 10 }, tok);
eq('discount: accepted', disc.status, 200);
near('discount: 10% off the subtotal', disc.body.order.discount, Math.round(disc.body.order.subtotal * 10) / 100, 0.02);
eq('discount: refused above 100%', (await call('POST', `/api/orders/${bigId}/discount`, { pct: 140 }, tok)).status, 400);
await call('POST', `/api/orders/${bigId}/discount`, { pct: 0, amount: 0 }, tok);

eq('hold: order held', (await call('POST', `/api/orders/${bigId}/hold`, null, tok)).body.order.status, 'held');
eq('hold: recalled', (await call('POST', `/api/orders/${bigId}/recall`, null, tok)).body.order.status, 'open');

// staff and customers
const st = await call('POST', '/api/staff', { name: 'ويتر ٢', role: 'waiter', pin: '7788' }, tok);
eq('staff: created', st.status, 200);
eq('staff: short pin refused', (await call('POST', '/api/staff', { name: 'ويتر ٣', role: 'waiter', pin: '1' }, tok)).status, 400);
const stId = st.body.staff.id;
await call('PATCH', '/api/staff/' + stId, { pin: '9999' }, tok);
eq('staff: new pin works', (await call('POST', '/api/login', { userId: stId, pin: '9999' })).status, 200);
eq('staff: old pin dead', (await call('POST', '/api/login', { userId: stId, pin: '7788' })).status, 401);
eq('staff: deactivated user cannot log in', (await call('PATCH', '/api/staff/' + stId, { active: 0 }, tok)).status, 200);
eq('staff: deactivated login refused', (await call('POST', '/api/login', { userId: stId, pin: '9999' })).status, 401);

const cu = await call('POST', '/api/customers', { name: 'أحمد', phone: '01011112222' }, tok);
eq('customer: created', cu.status, 200);
eq('customer: duplicate phone refused', (await call('POST', '/api/customers', { name: 'تاني', phone: '01011112222' }, tok)).status, 400);

const dlv = await call('POST', '/api/orders', { type: 'delivery', deliveryAddress: '٥ ش الجيش، العجوزة', customerId: cu.body.customer.id }, tok);
eq('delivery: order opens', dlv.status, 200);
eq('delivery: type stored', dlv.body.order.type, 'delivery');
eq('delivery: address stored', dlv.body.order.delivery_address, '٥ ش الجيش، العجوزة');
eq('delivery: customer attached', dlv.body.order.customer_id, cu.body.customer.id);

eq('printer: deleted softly', (await call('DELETE', '/api/printers/' + filePrinter.id, null, tok)).status, 200);
eq('printer: gone from the list', (await call('GET', '/api/printers', null, tok)).body.printers.some((x) => x.id === filePrinter.id), false);


// ------------------------------------------------------------------ 6. recipes drive cost, stock and profit
const pizzaId = db.prepare("SELECT id FROM items WHERE name='بيتزا مارجريتا'").get().id;
const flourId = db.prepare("SELECT id FROM stock_items WHERE name='دقيق'").get().id;
const cheeseId = db.prepare("SELECT id FROM stock_items WHERE name='جبنة موتزاريلا'").get().id;
const rep0 = await call('GET', '/api/recipes/' + pizzaId, null, tok);
eq('recipe: read back', rep0.status, 200);
check('recipe: has ingredients', rep0.body.lines.length >= 2, 'lines ' + rep0.body.lines.length);
near('recipe: cost from ingredients', rep0.body.computed_cost, 0.25 * 22 + 0.12 * 180 + 0.08 * 12, 0.05);
near('recipe: profit = price - cost', rep0.body.profit, 120 - rep0.body.computed_cost, 0.02);
eq('recipe: portions left is a whole number', Number.isInteger(rep0.body.portions_left), true);

const put = await call('PUT', '/api/recipes/' + pizzaId, { lines: [{ stock_item_id: flourId, qty: 0.3 }, { stock_item_id: cheeseId, qty: 0.1 }] }, tok);
eq('recipe: saved', put.status, 200);
near('recipe: cost after edit', put.body.computed_cost, 0.3 * 22 + 0.1 * 180, 0.02);
near('recipe: item cost follows the recipe', db.prepare('SELECT cost FROM items WHERE id=?').get(pizzaId).cost, 0.3 * 22 + 0.1 * 180, 0.02);

const clear = await call('PUT', '/api/recipes/' + pizzaId, { lines: [] }, tok);
eq('recipe: cleared', clear.status, 200);
eq('recipe: no lines left', clear.body.lines.length, 0);
near('recipe: hand-typed cost kept when the recipe is emptied', db.prepare('SELECT cost FROM items WHERE id=?').get(pizzaId).cost, 0.3 * 22 + 0.1 * 180, 0.02);
await call('PUT', '/api/recipes/' + pizzaId, { lines: [{ stock_item_id: flourId, qty: 0.25 }, { stock_item_id: cheeseId, qty: 0.12 }] }, tok);

// paying an order consumes the recipe from stock
const flourBefore = db.prepare('SELECT qty FROM stock_items WHERE id=?').get(flourId).qty;
const pizzaOrder = await call('POST', '/api/orders', { type: 'takeaway' }, tok);
const poid = pizzaOrder.body.order.id;
await call('POST', `/api/orders/${poid}/items`, { itemId: pizzaId, qty: 2 }, tok);
await call('POST', `/api/orders/${poid}/pay`, { method: 'cash', print: false }, tok);
const flourAfter = db.prepare('SELECT qty FROM stock_items WHERE id=?').get(flourId).qty;
near('stock: paid order consumed 2 portions of flour', flourBefore - flourAfter, 0.5, 0.001);
eq('stock: the move is recorded', db.prepare("SELECT COUNT(*) c FROM stock_moves WHERE kind='sale' AND ref=?").get('order:' + poid).c, 2);

const st1 = await call('POST', '/api/stock', { name: 'زيت', unit: 'لتر', qty: 10, min_qty: 3, cost: 60 }, tok);
eq('stock: item created', st1.status, 200);
const oilId = st1.body.item.id;
eq('stock: qty adjusted', (await call('POST', `/api/stock/${oilId}/move`, { qty: -2, kind: 'waste' }, tok)).body.item.qty, 8);
eq('stock: cost edit accepted', (await call('PATCH', '/api/stock/' + oilId, { cost: 65 }, tok)).body.item.cost, 65);
eq('stock: used in a recipe cannot be deleted', (await call('DELETE', '/api/stock/' + flourId, null, tok)).status, 400);
eq('stock: unused can be deleted', (await call('DELETE', '/api/stock/' + oilId, null, tok)).status, 200);

const pf = await call('GET', '/api/profit?days=30', null, tok);
eq('profit: endpoint answers', pf.status, 200);
check('profit: pizza shows up', pf.body.items.some((i) => i.item_id === pizzaId), 'pizza missing');
const pizzaRow = pf.body.items.find((i) => i.item_id === pizzaId);
check('profit: cost is above zero', pizzaRow.cost > 0, 'cost ' + pizzaRow.cost);
near('profit: profit = revenue - cost', pizzaRow.profit, pizzaRow.revenue - pizzaRow.cost, 0.02);
check('profit: totals add up', Math.abs(pf.body.totals.profit - (pf.body.totals.revenue - pf.body.totals.cost)) < 0.05, 'totals off');

// ------------------------------------------------------------------ 7. kitchen board
const kOrder = await call('POST', '/api/orders', { type: 'dine_in', tableId: tables.body.tables[2].id }, tok);
const kId = kOrder.body.order.id;
const kItem = await call('POST', `/api/orders/${kId}/items`, { itemId: pizzaId, qty: 1 }, tok);
await call('POST', `/api/orders/${kId}/send`, null, tok);
const board = await call('GET', '/api/kitchen', null, tok);
const ticket = board.body.tickets.find((t) => t.order_id === kId);
check('kitchen: the ticket is on the board', !!ticket, 'no ticket');
eq('kitchen: starts as new', ticket.status, 'sent');
await call('POST', '/api/kitchen/' + ticket.id, { status: 'preparing' }, tok);
eq('kitchen: moved to preparing', (await call('GET', '/api/kitchen', null, tok)).body.tickets.find((t) => t.id === ticket.id).status, 'preparing');
await call('POST', '/api/kitchen/' + ticket.id, { status: 'ready' }, tok);
eq('kitchen: moved to ready', (await call('GET', '/api/kitchen', null, tok)).body.tickets.find((t) => t.id === ticket.id).status, 'ready');
await call('POST', '/api/kitchen/' + ticket.id, { status: 'served' }, tok);
eq('kitchen: served leaves the board', (await call('GET', '/api/kitchen', null, tok)).body.tickets.some((t) => t.id === ticket.id), false);
eq('kitchen: unknown status refused', (await call('POST', '/api/kitchen/' + ticket.id, { status: 'burned' }, tok)).status, 400);


// ------------------------------------------------------------------ 8. modifiers are editable
const mods0 = await call('GET', `/api/items/${shawarma.id}/modifiers`, null, tok);
eq('modifiers: read back', mods0.status, 200);
check('modifiers: the seeded group is there', mods0.body.groups.some((g) => g.name === 'إضافات'), 'no group');
const g = await call('POST', '/api/modifier-groups', { item_id: tea.id, name: 'سكر', max_select: 2 }, tok);
eq('modifiers: group created', g.status, 200);
const gid = g.body.group.id;
const opt = await call('POST', '/api/modifiers', { group_id: gid, name: 'سكر زيادة', price: 0 }, tok);
eq('modifiers: option created', opt.status, 200);
const optId = opt.body.modifier.id;
eq('modifiers: option price changed', (await call('PATCH', '/api/modifiers/' + optId, { price: 5 }, tok)).body.modifier.price, 5);
const menuWithMods = await call('GET', '/api/menu', null, tok);
const teaInMenu = menuWithMods.body.categories.flatMap((c) => c.items).find((i) => i.id === tea.id);
check('modifiers: cashier sees the new option', teaInMenu.modifiers.some((m2) => m2.options.some((o2) => o2.id === optId)), 'option not in menu');
const withMod = await call('POST', '/api/orders', { type: 'takeaway' }, tok);
const wmId = withMod.body.order.id;
const wm = await call('POST', `/api/orders/${wmId}/items`, { itemId: tea.id, qty: 1, modifiers: [{ name: 'سكر زيادة', price: 5 }] }, tok);
near('modifiers: option price lands on the line', wm.body.order.items[0].unit_price, tea.price + 5, 0.02);
eq('modifiers: option deleted', (await call('DELETE', '/api/modifiers/' + optId, null, tok)).status, 200);
eq('modifiers: group deleted', (await call('DELETE', '/api/modifier-groups/' + gid, null, tok)).status, 200);
eq('modifiers: gone from the item', (await call('GET', `/api/items/${tea.id}/modifiers`, null, tok)).body.groups.length, 0);


// ------------------------------------------------------------------ 9. reports, closing, purchases, photos
const day = new Date();
const pad2 = (x) => String(x).padStart(2, '0');
const today = `${day.getFullYear()}-${pad2(day.getMonth() + 1)}-${pad2(day.getDate())}`;
const sum = await call('GET', `/api/reports/summary?from=${encodeURIComponent(today + ' 00:00:00')}&to=${encodeURIComponent(today + ' 23:59:59')}`, null, tok);
eq('reports: summary answers', sum.status, 200);
check('reports: counts the paid invoices', sum.body.orders >= 2, 'orders ' + sum.body.orders);
const paidTotal = db.prepare("SELECT SUM(total) t FROM orders WHERE status='paid' AND closed_at BETWEEN ? AND ?").get(today + ' 00:00:00', today + ' 23:59:59').t;
near('reports: total matches the invoices', sum.body.total, paidTotal, 0.02);
near('reports: gross - discount + service + tax = total', sum.body.gross - sum.body.discount + sum.body.service + sum.body.tax, sum.body.total, 0.05);
near('reports: payment methods add up to the total', sum.body.by_method.reduce((a, b) => a + b.amount, 0), sum.body.total, 0.05);
near('reports: average ticket', sum.body.avg_ticket, sum.body.total / sum.body.orders, 0.02);

const repItems = await call('GET', `/api/reports/items?from=${encodeURIComponent(today + ' 00:00:00')}&to=${encodeURIComponent(today + ' 23:59:59')}`, null, tok);
check('reports: items listed', repItems.body.items.length > 0, 'no items');
near('reports: item profit totals', repItems.body.totals.profit, repItems.body.totals.revenue - repItems.body.totals.cost, 0.05);

const hours = await call('GET', '/api/reports/hours?date=' + today, null, tok);
eq('reports: 24 hours', hours.body.hours.length, 24);
check('reports: some hour has sales', hours.body.hours.some((h) => h.total > 0), 'all zero');

db.prepare("UPDATE printers SET transport='file', active=1 WHERE kind='report'").run();
const repPrint = await call('POST', '/api/reports/print', { from: today + ' 00:00:00', to: today + ' 23:59:59' }, tok);
eq('reports: printed', repPrint.status, 200);
check('reports: print wrote bytes', repPrint.body.bytes > 400, 'bytes ' + repPrint.body.bytes);

// closing: expected cash = opening + cash taken during the shift
const sh = await call('POST', '/api/shifts/open', { openingCash: 300 }, tok);
eq('closing: shift opened', sh.status, 200);
const co = await call('POST', '/api/orders', { type: 'takeaway' }, tok);
await call('POST', `/api/orders/${co.body.order.id}/items`, { itemId: tea.id, qty: 2 }, tok);
const cashPaid = await call('POST', `/api/orders/${co.body.order.id}/pay`, { method: 'cash', print: false }, tok);
const prev = await call('GET', '/api/closings/preview', null, tok);
eq('closing preview: reachable', prev.status, 200);
eq('closing preview: knows it is a shift', prev.body.kind, 'shift');
near('closing preview: expected = opening + cash sales', prev.body.expected_cash, 300 + cashPaid.body.order.total, 0.02);
eq('closing preview: counts the orders', prev.body.orders >= 1, true);
const closing = await call('POST', '/api/closings', { countedCash: 400 }, tok);
eq('closing: saved', closing.status, 200);
near('closing: expected = opening + cash sales', closing.body.closing.data.expected_cash, 300 + cashPaid.body.order.total, 0.02);
near('closing: difference = counted - expected', closing.body.closing.data.difference, 400 - closing.body.closing.data.expected_cash, 0.02);
eq('closing: shift closed by it', db.prepare('SELECT status FROM shifts WHERE id=?').get(sh.body.shift.id).status, 'closed');
eq('closing: listed', (await call('GET', '/api/closings', null, tok)).body.closings.length > 0, true);

// cash taken before a shift opens must not show up in that shift's drawer
const pre = await call('POST', '/api/orders', { type: 'takeaway' }, tok);
await call('POST', `/api/orders/${pre.body.order.id}/items`, { itemId: tea.id, qty: 1 }, tok);
await call('POST', `/api/orders/${pre.body.order.id}/pay`, { method: 'cash', print: false }, tok);
await call('POST', '/api/shifts/open', { openingCash: 100 }, tok);
const pv2 = await call('GET', '/api/closings/preview', null, tok);
near('closing preview: cash from before the shift stays out of the drawer', pv2.body.expected_cash, 100, 0.02);
eq('closing preview: no orders in the fresh shift', pv2.body.orders, 0);
await call('POST', '/api/closings', { countedCash: 100 }, tok);

// purchases raise stock and set the material price
const sup = await call('POST', '/api/suppliers', { name: 'مورد الخضار', phone: '01000000001' }, tok);
eq('purchase: supplier created', sup.status, 200);
const tomato = db.prepare("SELECT id,qty,cost FROM stock_items WHERE name='طماطم'").get();
const pur = await call('POST', '/api/purchases', { supplier_id: sup.body.supplier.id, invoice_no: 'INV-9', lines: [{ stock_item_id: tomato.id, qty: 10, unit_cost: 14 }] }, tok);
eq('purchase: saved', pur.status, 200);
near('purchase: total', pur.body.purchase.total, 140, 0.02);
const tomatoAfter = db.prepare('SELECT qty,cost FROM stock_items WHERE id=?').get(tomato.id);
near('purchase: stock went up', tomatoAfter.qty, tomato.qty + 10, 0.001);
eq('purchase: unit price updated', tomatoAfter.cost, 14);
eq('purchase: movement recorded', db.prepare("SELECT COUNT(*) c FROM stock_moves WHERE kind='purchase'").get().c > 0, true);
eq('purchase: empty invoice refused', (await call('POST', '/api/purchases', { supplier_id: sup.body.supplier.id, lines: [] }, tok)).status, 400);

// item photo
const png1x1 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const ph = await call('POST', `/api/items/${tea.id}/photo`, { dataUrl: png1x1 }, tok);
eq('photo: uploaded', ph.status, 200);
check('photo: item points at the image', (db.prepare('SELECT image FROM items WHERE id=?').get(tea.id).image || '').startsWith('/api/images/'), 'no image path');
const imgRes = await fetch(base + db.prepare('SELECT image FROM items WHERE id=?').get(tea.id).image);
eq('photo: served back', imgRes.status, 200);
eq('photo: served as an image', (imgRes.headers.get('content-type') || '').startsWith('image/'), true);
eq('photo: bad data refused', (await call('POST', `/api/items/${tea.id}/photo`, { dataUrl: 'notanimage' }, tok)).status, 400);


// ------------------------------------------------------------------ phase 1: customers, loyalty, delivery, reservations, roles
const cust = await call('POST', '/api/customers', { name: 'أحمد سمير', phone: '01001112223', address: 'المعادي' }, tok);
eq('customer: created', cust.status, 200);
const custId = cust.body.customer.id;
eq('customer: duplicate phone refused', (await call('POST', '/api/customers', { name: 'تاني', phone: '01001112223' }, tok)).status, 400);
eq('customer: search by phone', (await call('GET', '/api/customers?q=0100111', null, tok)).body.customers.length, 1);
eq('customer: search misses cleanly', (await call('GET', '/api/customers?q=لايوجد', null, tok)).body.customers.length, 0);

// points are earned by the bill itself
const co1 = await call('POST', '/api/orders', { type: 'takeaway', customerId: custId }, tok);
await call('POST', `/api/orders/${co1.body.order.id}/items`, { itemId: tea.id, qty: 4 }, tok);
const pay1 = await call('POST', `/api/orders/${co1.body.order.id}/pay`, { method: 'cash', print: false }, tok);
const earned = Math.floor(pay1.body.order.total / 10);
const custAfter = (await call('GET', '/api/customers/' + custId, null, tok)).body;
eq('loyalty: points earned on the bill', custAfter.customer.points, earned);
eq('loyalty: the movement is recorded', custAfter.moves.filter((m) => m.kind === 'points' && m.order_id === co1.body.order.id).length, 1);

// points spent on the next bill
const co2 = await call('POST', '/api/orders', { type: 'takeaway', customerId: custId }, tok);
await call('POST', `/api/orders/${co2.body.order.id}/items`, { itemId: tea.id, qty: 1 }, tok);
const pay2 = await call('POST', `/api/orders/${co2.body.order.id}/pay`, { method: 'cash', print: false, points: 1 }, tok);
eq('loyalty: paying with points works', pay2.status, 200);
check('loyalty: the points show as their own payment line', pay2.body.order.payments.some((p) => p.method === 'points'), 'no points line');
const custAfter2 = (await call('GET', '/api/customers/' + custId, null, tok)).body;
eq('loyalty: points go down by what was spent and up by what the bill earns',
  custAfter2.customer.points, custAfter.customer.points - 1 + Math.floor(pay2.body.order.total / 10));
eq('loyalty: more points than the customer has is refused',
  (await call('POST', '/api/orders/' + co2.body.order.id + '/pay', { method: 'cash', print: false, points: 99999 }, tok)).status, 400);

// credit goes on the account
const co3 = await call('POST', '/api/orders', { type: 'takeaway', customerId: custId }, tok);
await call('POST', `/api/orders/${co3.body.order.id}/items`, { itemId: tea.id, qty: 1 }, tok);
const pay3 = await call('POST', `/api/orders/${co3.body.order.id}/pay`, { method: 'credit', print: false }, tok);
eq('credit: sale accepted', pay3.status, 200);
const bal = (await call('GET', '/api/customers/' + custId, null, tok)).body.customer.balance;
near('credit: the balance carries the bill', bal, pay3.body.order.total, 0.02);
const freeOrder = await call('POST', '/api/orders', { type: 'takeaway' }, tok);
await call('POST', `/api/orders/${freeOrder.body.order.id}/items`, { itemId: tea.id, qty: 1 }, tok);
eq('credit: refused without a customer',
  (await call('POST', `/api/orders/${freeOrder.body.order.id}/pay`, { method: 'credit', print: false }, tok)).status, 400);
await call('POST', `/api/orders/${freeOrder.body.order.id}/pay`, { method: 'cash', print: false }, tok);

const move = await call('POST', `/api/customers/${custId}/move`, { kind: 'credit', amount: -5, reason: 'دفع جزء' }, tok);
eq('customer: a manual credit movement is accepted', move.status, 200);
near('customer: the balance moved', move.body.customer.balance, bal - 5, 0.02);
const stmt = await call('GET', '/api/customers/' + custId, null, tok);
check('customer: statement lists the bills', stmt.body.orders.length >= 3, 'orders ' + stmt.body.orders.length);
eq('customer: a customer with bills cannot be deleted', (await call('DELETE', '/api/customers/' + custId, null, tok)).status, 400);

// delivery: zones, fees, drivers
const zone = await call('POST', '/api/zones', { name: 'المعادي', fee: 20, min_order: 50, minutes: 35 }, tok);
eq('zone: created', zone.status, 200);
const zoneId = zone.body.zone.id;
const drv = await call('POST', '/api/drivers', { name: 'محمود', phone: '01000000000', zone_id: zoneId }, tok);
eq('driver: created', drv.status, 200);
const deliv = await call('POST', '/api/orders', { type: 'delivery', zoneId, customerId: custId, deliveryAddress: 'شارع ٩' }, tok);
await call('POST', `/api/orders/${deliv.body.order.id}/items`, { itemId: tea.id, qty: 1 }, tok);
const delivFull = (await call('GET', '/api/orders/' + deliv.body.order.id, null, tok)).body.order;
eq('delivery: the zone fee is on the order', delivFull.delivery_fee, 20);
eq('delivery: the zone name comes back', delivFull.zone_name, 'المعادي');
const noFee = await call('POST', '/api/orders', { type: 'takeaway' }, tok);
await call('POST', `/api/orders/${noFee.body.order.id}/items`, { itemId: tea.id, qty: 1 }, tok);
const noFeeFull = (await call('GET', '/api/orders/' + noFee.body.order.id, null, tok)).body.order;
near('delivery: the fee is added on top of the total', delivFull.total - noFeeFull.total, 20, 0.02);
const assigned = await call('PATCH', '/api/orders/' + deliv.body.order.id, { driverId: drv.body.driver.id }, tok);
eq('delivery: the driver is assigned', assigned.body.order.driver_name, 'محمود');
const delBoard = (await call('GET', '/api/delivery', null, tok)).body;
eq('delivery: the board shows the open delivery', delBoard.orders.some((o) => o.id === deliv.body.order.id), true);
eq('delivery: the board lists the drivers', delBoard.drivers.length >= 1, true);
const delivReceipt = receipt.buildReceiptModel(db, deliv.body.order.id);
check('delivery: the receipt prints the delivery line', delivReceipt.totals.some((t) => t.label === 'توصيل'), 'no delivery line');
check('delivery: the receipt names the driver', delivReceipt.meta.some((m) => m.label === 'درايفر' && m.value.includes('محمود')), 'no driver line');
const zoneDel = await call('DELETE', '/api/zones/' + zoneId, null, tok);
eq('zone: a zone used by an order is archived, not erased', zoneDel.body.archived, true);
const drvDel = await call('DELETE', '/api/drivers/' + drv.body.driver.id, null, tok);
eq('driver: deleting deactivates instead of erasing', drvDel.status, 200);
eq('driver: gone from the active list', (await call('GET', '/api/delivery', null, tok)).body.drivers.some((d) => d.id === drv.body.driver.id), false);

// reservations
const freeTable = db.prepare("SELECT id,name FROM tables WHERE status='free' ORDER BY id LIMIT 1").get();
const res = await call('POST', '/api/reservations', { name: 'سارة', phone: '01112223344', at: '2026-12-21 21:30:00', party: 4, tableId: freeTable.id }, tok);
eq('reservation: created', res.status, 200);
const resId = res.body.reservation.id;
eq('reservation: no name refused', (await call('POST', '/api/reservations', { at: '2026-12-21 20:00:00' }, tok)).status, 400);
eq('reservation: listed for its day', (await call('GET', '/api/reservations?date=2026-12-21', null, tok)).body.reservations.length, 1);
const seat = await call('POST', `/api/reservations/${resId}/status`, { status: 'seated' }, tok);
eq('reservation: seated', seat.body.reservation.status, 'seated');
eq('reservation: seating holds the table', db.prepare('SELECT status FROM tables WHERE id=?').get(freeTable.id).status, 'reserved');
await call('POST', `/api/reservations/${resId}/status`, { status: 'done' }, tok);
eq('reservation: finishing frees the table', db.prepare('SELECT status FROM tables WHERE id=?').get(freeTable.id).status, 'free');
eq('reservation: an unknown status is refused', (await call('POST', `/api/reservations/${resId}/status`, { status: 'maybe' }, tok)).status, 400);
eq('reservation: time can be changed', (await call('PATCH', '/api/reservations/' + resId, { at: '2026-12-21 22:00:00' }, tok)).body.reservation.at, '2026-12-21 22:00:00');
eq('reservation: deleted', (await call('DELETE', '/api/reservations/' + resId, null, tok)).status, 200);

// roles and permissions
const roles = (await call('GET', '/api/roles', null, tok)).body;
eq('roles: five built-in roles', roles.roles.filter((r) => r.builtin).length, 5);
check('roles: the permission list is exposed', Object.keys(roles.perms).length >= 18, 'perms ' + Object.keys(roles.perms).length);
check('roles: the owner holds every permission', roles.roles.find((r) => r.name === 'owner').perms.length === Object.keys(roles.perms).length, 'owner perms');
const custom = await call('POST', '/api/roles', { name: 'مشرف صالة', perms: ['pos', 'tables', 'reservations', 'nonsense'] }, tok);
eq('roles: a custom role is created', custom.status, 200);
eq('roles: unknown permission keys are dropped', custom.body.role.perms.length, 3);
const waiterLogin = await call('POST', '/api/login', { userId: 4, pin: '4444' });
eq('roles: the waiter logs in', waiterLogin.status, 200);
const wtok2 = waiterLogin.body.token;
eq('roles: a waiter cannot read the reports', (await call('GET', '/api/reports/summary', null, wtok2)).status, 403);
check('roles: the refusal names the missing permission', (await call('GET', '/api/reports/summary', null, wtok2)).body.error.includes('التقارير'), 'message');
eq('roles: a waiter still sees the menu', (await call('GET', '/api/menu', null, wtok2)).status, 200);
eq('roles: a waiter still opens an order', (await call('POST', '/api/orders', { type: 'takeaway' }, wtok2)).status, 200);
eq('roles: a waiter cannot change the settings', (await call('PATCH', '/api/settings', { tax_rate: 5 }, wtok2)).status, 403);
eq('roles: a waiter cannot activate a licence', (await call('POST', '/api/license/activate', { text: 'x' }, wtok2)).status, 403);
eq('roles: the owner still reads the licence state', (await call('GET', '/api/license', null, tok)).status, 200);
await call('PATCH', '/api/users/4', { role_id: custom.body.role.id }, tok);
eq('roles: a user can be moved to another role', db.prepare('SELECT role_id FROM users WHERE id=4').get().role_id, custom.body.role.id);
eq('roles: the new role takes effect (reports still blocked)', (await call('GET', '/api/reports/summary', null, wtok2)).status, 403);
eq('roles: the owner is never locked out', (await call('GET', '/api/reports/summary', null, tok)).status, 200);
eq('roles: a built-in role cannot be deleted', (await call('DELETE', '/api/roles/' + roles.roles.find((r) => r.name === 'owner').id, null, tok)).status, 400);
eq('roles: a role with users cannot be deleted', (await call('DELETE', '/api/roles/' + custom.body.role.id, null, tok)).status, 400);
await call('PATCH', '/api/users/4', { role_id: null }, tok);
const custom2 = await call('POST', '/api/roles', { name: 'مطبخ مساعد', perms: ['kitchen'] }, tok);
eq('roles: an unused custom role deletes cleanly', (await call('DELETE', '/api/roles/' + custom2.body.role.id, null, tok)).status, 200);

// backup
const backup = await call('POST', '/api/backup', null, tok);
eq('backup: written', backup.status, 200);
check('backup: the file has content', backup.body.backup.bytes > 1000, 'bytes ' + backup.body.backup.bytes);
eq('backup: listed', (await call('GET', '/api/backup', null, tok)).body.backups.length >= 1, true);

// settings drive the loyalty rate
await call('PATCH', '/api/settings', { loyalty_earn_per: 1 }, tok);
const pointsBefore = (await call('GET', '/api/customers/' + custId, null, tok)).body.customer.points;
const co4 = await call('POST', '/api/orders', { type: 'takeaway', customerId: custId }, tok);
await call('POST', `/api/orders/${co4.body.order.id}/items`, { itemId: tea.id, qty: 2 }, tok);
const pay4 = await call('POST', `/api/orders/${co4.body.order.id}/pay`, { method: 'cash', print: false }, tok);
const pointsAfter = (await call('GET', '/api/customers/' + custId, null, tok)).body.customer.points;
near('settings: the earn rate drives the points', pointsAfter - pointsBefore, Math.floor(pay4.body.order.total), 1);
await call('PATCH', '/api/settings', { loyalty_earn_per: 10 }, tok);


// ------------------------------------------------------------------ licence relay (online licensing)
import { startRelay } from '../relay/local.mjs';
import * as relayCore from '../relay/core.mjs';
import { pathToFileURL } from 'node:url';
const relay = require('../app/core/relay.js');
const dbModule = require('../app/core/db.js');

const { relay: relayBox, server: relayServer } = startRelay({ privateKey: priv, adminToken: 'adm-test' });
await new Promise((r) => relayServer.listen(0, '127.0.0.1', r));
const relayBase = `http://127.0.0.1:${relayServer.address().port}`;
const relayCall = async (path, body, token) => {
  const res = await fetch(relayBase + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json', ...(token ? { 'x-admin-token': token } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
};

// the decision table is the thing both the Worker and the tests run
eq('relay: unknown device is pending', relayCore.decide(null).status, 'pending');
eq('relay: a revoked device stays revoked', relayCore.decide({ status: 'revoked' }).status, 'revoked');
eq('relay: an active row with a future date is active', relayCore.decide({ status: 'active', expires: '2099-01-01', days: 365 }).status, 'active');
eq('relay: an expired date is expired', relayCore.decide({ status: 'active', expires: '2020-01-01', days: 365 }).status, 'expired');
const soon = relayCore.addDays(relayCore.today(), 5);
eq('relay: a licence inside 30 days is renewed on check-in', relayCore.decide({ status: 'active', expires: soon, days: 365 }).renew, true);
eq('relay: a lifetime row never expires', relayCore.buildPayload({ device, lifetime: 1 }).expires, null);
eq('relay: a bad device code is refused', Boolean(relayCore.cleanRequest({ device: 'nope' }).error), true);

// the device flow, over HTTP, exactly as the app will do it
const req1 = await relayCall('/api/licence/request', { product: 'smartrescafe', device, shop: 'كافيه الاختبار' });
eq('relay: a device can ask to be registered', req1.body.status, 'pending');
eq('relay: checking before approval is still pending', (await relayCall('/api/licence/check', { product: 'smartrescafe', device })).body.status, 'pending');
eq('relay: the admin list needs the token', (await relayCall('/api/admin/devices', null, 'wrong')).status, 401);
eq('relay: the admin sees the waiting device', (await relayCall('/api/admin/devices', null, 'adm-test')).body.devices.length, 1);
const appr = await relayCall('/api/admin/approve', { device, days: 365 }, 'adm-test');
eq('relay: approval works', appr.body.ok, true);
const checked = await relayCall('/api/licence/check', { product: 'smartrescafe', device });
eq('relay: an approved device gets a licence', checked.body.status, 'active');
check('relay: the licence is a signed file', typeof checked.body.licence === 'string' && checked.body.licence.includes('sig'), 'no sig');
eq('relay: the signed licence verifies with the app key', license.verifyLicense(checked.body.licence).ok, true);

// the app side: it stores what the relay sent, and says where it came from
dbModule.setSetting(db, 'license_relay_url', relayBase);
license.deactivate(db);   // start from nothing, so the relay is the only source
const online = await relay.refresh(db, { force: true, url: relayBase });
eq('relay: the app activates the online licence', online.status, 'active');
const onlineState = license.state(db);
eq('relay: the app is licensed', onlineState.mode, 'licensed');
eq('relay: the app records the relay as the source', onlineState.source, 'relay');
eq('relay: the licence file is cached next to the data', fs.existsSync(path.join(process.cwd(), 'data', 'licence.src')), true);

// a check-in inside the last 30 days rolls the window forward without anyone clicking
const row = relayBox.rows.get('smartrescafe|' + device);
row.expires = relayCore.addDays(relayCore.today(), 3);
const expiringSoon = row.expires;
const renewed = await relayCall('/api/licence/check', { product: 'smartrescafe', device });
check('relay: a check-in renews the window', renewed.body.expires > expiringSoon, `got ${renewed.body.expires} want > ${expiringSoon}`);

// revoking takes an online licence back, and only an online one
await relayCall('/api/admin/revoke', { device }, 'adm-test');
const revoked = await relay.refresh(db, { force: true, url: relayBase });
eq('relay: a revoked device is reported', revoked.status, 'revoked');
eq('relay: a revoked online licence stops being valid', license.state(db).mode !== 'licensed', true);

// an offline relay must never cost a shop its licence
db.prepare("UPDATE license_state SET trial_started_at=datetime('now'), tamper_flag=0, last_seen_at=datetime('now') WHERE id=1").run();
db.prepare("DELETE FROM settings WHERE key='trial_sig'").run();
const offline = await relay.check(db, { url: 'http://127.0.0.1:9' });
eq('relay: an unreachable relay is reported, not thrown', offline.status, 'offline');
eq('relay: an unreachable relay leaves the app usable', license.state(db).writeAllowed, true);

// a lifetime approval is what the owner sets per customer, never automatic
await relayCall('/api/admin/approve', { device, lifetime: true, days: 365 }, 'adm-test');
const life = await relayCall('/api/licence/check', { product: 'smartrescafe', device });
eq('relay: lifetime approval returns no expiry', life.body.lifetime, true);
eq('relay: the lifetime licence verifies', license.verifyLicense(life.body.licence).ok, true);


// the relay names the key it signs with, so a wrong deployment is caught immediately
eq('relay: the app and the relay agree on the key name', (await relayCall('/health')).body.key, license.keyFingerprint());
const otherKeys = crypto.generateKeyPairSync('ed25519');
const other = startRelay({ privateKey: otherKeys.privateKey, adminToken: 'x' });
await new Promise((r) => other.server.listen(0, '127.0.0.1', r));
const otherBase = `http://127.0.0.1:${other.server.address().port}`;
await fetch(otherBase + '/api/licence/request', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ product: 'smartrescafe', device }) });
await fetch(otherBase + '/api/admin/approve', { method: 'POST', headers: { 'content-type': 'application/json', 'x-admin-token': 'x' }, body: JSON.stringify({ device, days: 365 }) });
license.deactivate(db);
const mismatch = await relay.check(db, { url: otherBase });
eq('relay: a relay signing with another key is refused', mismatch.status, 'key_mismatch');
eq('relay: a mismatched relay never activates the app', license.state(db).mode === 'licensed', false);
other.server.close();

// an offline licence file can be produced from the admin page, so no laptop ever needs the key
const issued = await relayCall('/api/admin/issue', { device, days: 120, shop: 'كافيه الاختبار' }, 'adm-test');
eq('relay: the admin can issue an offline file', Boolean(issued.body.licence), true);
eq('relay: the offline file names the device', JSON.parse(issued.body.licence).device, device);
eq('relay: the offline file verifies with the app key', license.verifyLicense(issued.body.licence).ok, true);
const actOffline = license.activate(db, issued.body.licence);
eq('relay: the offline file activates the app', actOffline.ok, true);
eq('relay: an offline file is recorded as a file licence', license.state(db).source, 'file');
const lifetimeFile = await relayCall('/api/admin/issue', { device, lifetime: true }, 'adm-test');
eq('relay: a lifetime offline file has no expiry', JSON.parse(lifetimeFile.body.licence).expires, null);
license.deactivate(db);

// the vendor public key must live in exactly one file, so rotating it is one command
const keyFiles = [];
for (const dir of ['app', 'relay']) {
  const walk = (d) => {
    for (const e of fs.readdirSync(path.join(import.meta.dirname, '..', d), { withFileTypes: true })) {
      // forward slashes so the comparison below is the same on Windows, macOS and Linux
      const rel = path.join(d, e.name).split(path.sep).join('/');
      if (e.isDirectory()) walk(rel);
      else if (/\.(js|mjs|json|pem|html|sql|md)$/.test(e.name) && fs.readFileSync(path.join(import.meta.dirname, '..', rel), 'utf8').includes('BEGIN PUBLIC KEY')) keyFiles.push(rel);
    }
  };
  walk(dir);
}
eq('keys: the vendor public key lives in one file only', keyFiles, ['app/core/vendor-pub.pem']);

relayServer.close();
dbModule.setSetting(db, 'license_relay_url', '');
license.deactivate(db);
db.prepare("UPDATE license_state SET trial_started_at=datetime('now'), tamper_flag=0, last_seen_at=datetime('now') WHERE id=1").run();


// ------------------------------------------------------------------ the single-file Worker
// The dashboard deployment pastes one file with no imports. Prove that exact file runs: it is
// imported here as a module, given a D1 shim over the same schema, and driven through the
// whole device flow.
const bundlePath = path.join(import.meta.dirname, '..', 'relay', 'smartrescafe-licence-worker.js');
check('bundle: the single-file worker exists', fs.existsSync(bundlePath), 'missing relay/smartrescafe-licence-worker.js');
const bundleSrc = fs.readFileSync(bundlePath, 'utf8');
eq('bundle: it carries no imports', /^\s*import\s/m.test(bundleSrc), false);
eq('bundle: it carries the admin page', bundleSrc.includes('تراخيص Smart ResCafe'), true);
const bundleAsModule = path.join(tmp, 'worker-bundle.mjs');
fs.copyFileSync(bundlePath, bundleAsModule);
const workerMod = await import(pathToFileURL(bundleAsModule).href);

const memDb = new (require('better-sqlite3'))(':memory:');
memDb.exec(fs.readFileSync(path.join(import.meta.dirname, '..', 'relay', 'schema.sql'), 'utf8'));
const d1 = {
  prepare(sql) {
    const st = {
      args: [],
      bind(...a) { st.args = a; return st; },
      async first() { return memDb.prepare(sql).get(...st.args) ?? null; },
      async all() { return { results: memDb.prepare(sql).all(...st.args) }; },
      async run() { memDb.prepare(sql).run(...st.args); return { success: true }; },
    };
    return st;
  },
};
const bundleEnv = {
  DB: d1,
  ADMIN_TOKEN: 'bundle-token',
  LICENSE_SIGNING_KEY: testKeys.privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64'),
};
const workerFetch = async (path2, body, token) => {
  const res = await workerMod.default.fetch(new Request('https://relay.test' + path2, {
    method: body ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json', ...(token ? { 'x-admin-token': token } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  }), bundleEnv);
  return { status: res.status, body: await res.json().catch(() => ({})) };
};

const bHealth = await workerFetch('/health');
eq('bundle: health answers', bHealth.status, 200);
eq('bundle: the bundle signs with the key the app trusts', bHealth.body.key, license.keyFingerprint());
eq('bundle: a device registers', (await workerFetch('/api/licence/request', { product: 'smartrescafe', device })).body.status, 'pending');
eq('bundle: the admin list is protected', (await workerFetch('/api/admin/devices', null, 'nope')).status, 401);
eq('bundle: the admin sees it', (await workerFetch('/api/admin/devices', null, 'bundle-token')).body.devices.length, 1);
await workerFetch('/api/admin/approve', { device, days: 90 }, 'bundle-token');
const bCheck = await workerFetch('/api/licence/check', { product: 'smartrescafe', device });
eq('bundle: an approved device gets a licence', bCheck.body.status, 'active');
eq('bundle: the licence verifies', license.verifyLicense(bCheck.body.licence).ok, true);
const bIssue = await workerFetch('/api/admin/issue', { device, days: 30 }, 'bundle-token');
eq('bundle: the admin can issue an offline file', license.verifyLicense(bIssue.body.licence).ok, true);
eq('bundle: the offline file is marked as a file', JSON.parse(bIssue.body.licence).source, 'file');
eq('bundle: revoking works', (await workerFetch('/api/admin/revoke', { device }, 'bundle-token')).body.ok, true);
eq('bundle: a revoked device is refused', (await workerFetch('/api/licence/check', { product: 'smartrescafe', device })).body.status, 'revoked');
eq('bundle: the admin page is served', (await workerFetch('/admin')).status, 200);

// the dashboard carries one line of text, so the secret must accept the shapes a deployer can paste
const derB64 = testKeys.privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64');
const seedHex = testKeys.privateKey.export({ type: 'pkcs8', format: 'der' }).subarray(-32).toString('hex');
const pemWithEscapes = testKeys.privateKey.export({ type: 'pkcs8', format: 'pem' }).trim().replace(/\n/g, '\\n');
const nameFor = async (secret) => {
  const res = await workerMod.default.fetch(new Request('https://relay.test/health'), { DB: d1, ADMIN_TOKEN: 'x', LICENSE_SIGNING_KEY: secret });
  return (await res.json()).key;
};
eq('secret: base64 DER is accepted', await nameFor(derB64), license.keyFingerprint());
eq('secret: a hex seed is accepted', await nameFor(seedHex), license.keyFingerprint());
eq('secret: a PEM with literal \\n is accepted', await nameFor(pemWithEscapes), license.keyFingerprint());
eq('secret: the three shapes name the same key', await nameFor(seedHex) === await nameFor(derB64), true);
const signedWithSeed = await workerMod.default.fetch(new Request('https://relay.test/api/admin/issue', {
  method: 'POST', headers: { 'content-type': 'application/json', 'x-admin-token': 'x' },
  body: JSON.stringify({ device, days: 30 }),
}), { DB: d1, ADMIN_TOKEN: 'x', LICENSE_SIGNING_KEY: seedHex });
eq('secret: a hex seed still produces a verifiable licence', license.verifyLicense((await signedWithSeed.json()).licence).ok, true);


// ------------------------------------------------------------------ home dashboard, order types, number pad
const dash0 = await call('GET', '/api/dashboard', null, tok);
eq('dashboard: reachable', dash0.status, 200);
check('dashboard: six counters', Object.keys(dash0.body.counts).length === 6, JSON.stringify(Object.keys(dash0.body.counts)));
check('dashboard: today strip has the drawer figures',
  ['sales', 'cash', 'credit', 'credit_settled', 'purchases', 'expenses'].every((k) => typeof dash0.body.today[k] === 'number'), 'missing key');

const openBefore = dash0.body.counts.unpaid;
const dOrder = await call('POST', '/api/orders', { type: 'dine_in', tableId: freeTable.id, guests: 2 }, tok);
await call('POST', `/api/orders/${dOrder.body.order.id}/items`, { itemId: tea.id, qty: 2 }, tok);
const dash1 = await call('GET', '/api/dashboard', null, tok);
eq('dashboard: an open order raises the unpaid counter', dash1.body.counts.unpaid, openBefore + 1);
const unpaidList = await call('GET', '/api/dashboard/list?of=unpaid', null, tok);
check('dashboard: the unpaid list carries the order', unpaidList.body.rows.some((r) => r.id === dOrder.body.order.id), 'not listed');

// the type tabs change the charges and free the table
const asDine = (await call('GET', '/api/orders/' + dOrder.body.order.id, null, tok)).body.order;
check('type: a sit-down order carries service', asDine.service_total > 0, 'service ' + asDine.service_total);
const asTake = (await call('PATCH', '/api/orders/' + dOrder.body.order.id, { type: 'takeaway' }, tok)).body.order;
eq('type: takeaway drops the service charge', asTake.service_total, 0);
eq('type: takeaway frees the table', db.prepare('SELECT status FROM tables WHERE id=?').get(freeTable.id).status, 'free');
eq('type: takeaway clears the table from the order', asTake.table_id, null);
const zoneForType = (await call('POST', '/api/zones', { name: 'منطقة النوع', fee: 25, min_order: 0, minutes: 20 }, tok)).body.zone;
const asDeliv = (await call('PATCH', '/api/orders/' + dOrder.body.order.id, { type: 'delivery', zoneId: zoneForType.id, deliveryAddress: 'شارع ٥' }, tok)).body.order;
eq('type: switching to delivery adds the zone fee', asDeliv.delivery_fee, zoneForType.fee);
eq('type: an unknown type is refused', (await call('PATCH', '/api/orders/' + dOrder.body.order.id, { type: 'teleport' }, tok)).status, 400);
await call('PATCH', '/api/orders/' + dOrder.body.order.id, { type: 'dine_in' }, tok);

// the number pad: qty, price, line discount
const line = (await call('GET', '/api/orders/' + dOrder.body.order.id, null, tok)).body.order.items[0];
const qtyUp = (await call('PATCH', '/api/order-items/' + line.id, { qty: 3 }, tok)).body.order;
near('pad: qty key sets the quantity', qtyUp.items.find((i) => i.id === line.id).line_total, line.unit_price * 3, 0.02);
const priced = (await call('PATCH', '/api/order-items/' + line.id, { unit_price: 12 }, tok)).body.order;
near('pad: price key sets the unit price', priced.items.find((i) => i.id === line.id).line_total, 36, 0.02);
const discounted = (await call('PATCH', '/api/order-items/' + line.id, { discount: 6 }, tok)).body.order;
near('pad: discount key comes off the line', discounted.items.find((i) => i.id === line.id).line_total, 30, 0.02);
near('pad: the order subtotal follows the line', discounted.subtotal, 30, 0.02);
const capped = (await call('PATCH', '/api/order-items/' + line.id, { discount: 9999 }, tok)).body.order;
near('pad: a discount cannot exceed the line', capped.items.find((i) => i.id === line.id).line_total, 0, 0.02);
await call('PATCH', '/api/order-items/' + line.id, { discount: 0, unit_price: 25 }, tok);

// complaints feed the dashboard counter and can be closed
const comp = await call('POST', '/api/complaints', { name: 'عميل', phone: '0100', text: 'الطلب اتأخر' }, tok);
eq('complaints: created', comp.status, 200);
eq('complaints: empty text refused', (await call('POST', '/api/complaints', { name: 'x' }, tok)).status, 400);
const dashC = await call('GET', '/api/dashboard', null, tok);
eq('complaints: counted on the dashboard', dashC.body.counts.complaints >= 1, true);
eq('complaints: listed for the counter', (await call('GET', '/api/dashboard/list?of=complaints', null, tok)).body.rows.length >= 1, true);
const compClosed = await call('PATCH', '/api/complaints/' + comp.body.complaint.id, { status: 'closed', resolution: 'اعتذرنا وخصمنا' }, tok);
eq('complaints: can be closed', compClosed.body.complaint.status, 'closed');
eq('complaints: closed ones leave the open counter',
  (await call('GET', '/api/dashboard', null, tok)).body.counts.complaints, dashC.body.counts.complaints - 1);
eq('complaints: deleted', (await call('DELETE', '/api/complaints/' + comp.body.complaint.id, null, tok)).status, 200);

// cash expenses show in the today strip
const exp = await call('POST', '/api/expenses', { amount: 45.5, category: 'نقل', note: 'تاكسي' }, tok);
eq('expenses: recorded', exp.status, 200);
eq('expenses: a zero amount is refused', (await call('POST', '/api/expenses', { amount: 0 }, tok)).status, 400);
const dashE = await call('GET', '/api/dashboard', null, tok);
near('expenses: counted in today cash out', dashE.body.today.expenses, 45.5, 0.02);
const expList = await call('GET', '/api/expenses', null, tok);
near('expenses: listed with a total', expList.body.total, 45.5, 0.02);
eq('expenses: deleted', (await call('DELETE', '/api/expenses/' + exp.body.expense.id, null, tok)).status, 200);
near('expenses: gone from today', (await call('GET', '/api/dashboard', null, tok)).body.today.expenses, 0, 0.02);

// the riders counter means free riders, not every rider
const riders = await call('GET', '/api/dashboard/list?of=riders', null, tok);
eq('dashboard: riders list is reachable', riders.status, 200);
check('dashboard: an assigned rider is not listed as available',
  riders.body.rows.every((r) => r.id !== drv.body.driver.id), 'assigned rider still listed');

await call('POST', `/api/orders/${dOrder.body.order.id}/void`, { reason: 'اختبار' }, tok).catch(() => {});


// ------------------------------------------------------------------ Excel item import
const importer = require('../app/core/import.js');
const fixture = fs.readFileSync(path.join(import.meta.dirname, 'fixtures', 'items.xlsx'));
const fxRows = importer.parseItemFile(fixture, 'items.xlsx');
eq('import: three rows read from the xlsx', fxRows.length, 3);
eq('import: the header row is skipped', fxRows[0].name, 'شاي بالنعناع');
eq('import: the code is kept', fxRows[0].code, '2001');
near('import: a decimal price survives', fxRows[1].price, 32.5, 0.001);
eq('import: the category comes through', fxRows[1].category, 'معجنات');
const csvRows = importer.parseItemFile(Buffer.from('code,name,category,price\n9001,صنف تجربة,قسم,12\n', 'utf8'), 'x.csv');
eq('import: a csv file reads the same way', csvRows.length, 1);
near('import: csv price', csvRows[0].price, 12, 0.001);
eq('import: a header-only file yields nothing', importer.parseItemFile(Buffer.from('code,name,category,price\n', 'utf8'), 'x.csv').length, 0);

const dataUrl = 'data:application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;base64,' + fixture.toString('base64');
const imp1 = await call('POST', '/api/items/import', { dataUrl, filename: 'items.xlsx' }, tok);
eq('import: every row lands, new or updated', imp1.body.created + imp1.body.updated, 3);
check('import: at least the two new items are created', imp1.body.created >= 2, 'created ' + imp1.body.created);
check('import: a new category is created', imp1.body.categories >= 1, 'categories ' + imp1.body.categories);
const menuAfterImport = (await call('GET', '/api/menu', null, tok)).body;
check('import: an imported item shows on the menu', menuAfterImport.items.some((i) => i.name === 'كرواسون'), 'missing');
check('import: its category shows too', menuAfterImport.categories.some((c) => c.name === 'معجنات'), 'missing category');
const imp2 = await call('POST', '/api/items/import', { dataUrl, filename: 'items.xlsx' }, tok);
eq('import: running it twice updates instead of duplicating', imp2.body.created, 0);
eq('import: and reports the updates', imp2.body.updated + imp2.body.created, 3);
eq('import: the menu did not grow', (await call('GET', '/api/menu', null, tok)).body.items.length, menuAfterImport.items.length);
eq('import: a file with no items is refused', (await call('POST', '/api/items/import', { dataUrl: 'data:text/plain;base64,aGVsbG8=', filename: 'x.txt' }, tok)).status, 400);
eq('import: no file at all is refused', (await call('POST', '/api/items/import', {}, tok)).status, 400);
const tplRes = await fetch(base + '/api/items/template?t=' + tok);
eq('import: the template downloads', tplRes.status, 200);
check('import: the template is a csv with the four columns', (await tplRes.text()).split('\n')[0].includes('code,name,category,price'), 'header');



// ------------------------------------------------------------------ opening balance and item minimums
const opening = await call('POST', '/api/stock', { name: 'مادة افتتاحية', unit: 'كجم', opening_qty: 12, cost: 20, min_qty: 3 }, tok);
eq('stock: the opening balance becomes the quantity', opening.body.item.qty, 12);
eq('stock: the opening balance is kept on the record', opening.body.item.opening_qty, 12);
eq('stock: the opening balance is a movement too',
  db.prepare("SELECT COUNT(*) c FROM stock_moves WHERE stock_item_id=? AND kind='opening'").get(opening.body.item.id).c, 1);
const itMin = await call('POST', '/api/items', { name: 'صنف بحد أدنى', category_id: menuAfterImport.categories[0].id, price: 10, min_qty: 5 }, tok);
eq('item: a minimum quantity is stored', itMin.body.item.min_qty, 5);
eq('item: the minimum can be edited', (await call('PATCH', '/api/items/' + itMin.body.item.id, { min_qty: 8 }, tok)).body.item.min_qty, 8);



// ------------------------------------------------------------------ company profile, logo, subscription
await call('PATCH', '/api/settings', { logo_data: 'data:image/png;base64,iVBORw0KGgo=', profile_done: true, restaurant_name: 'كافيه النخلة', restaurant_phone: '0100 000 0000', restaurant_address: 'شارع الجمهورية' }, tok);
const stP = (await call('GET', '/api/settings', null, tok)).body.settings;
eq('profile: the shop name is stored', stP.restaurant_name, 'كافيه النخلة');
eq('profile: the logo is stored', String(stP.logo_data).startsWith('data:image/png'), true);
eq('profile: the first-run flag is stored', stP.profile_done, true);
const rModel = receipt.buildReceiptModel(db, oid);
eq('receipt: the shop logo reaches the receipt model', rModel.shop.logo.startsWith('data:image/png'), true);
const rHtml2 = await (await fetch(`${base}/api/receipt/${oid}.html?width=80&t=${tok}`)).text();
check('receipt: the logo is printed as an image', rHtml2.includes('src="data:image/png'), 'logo img missing');
check('receipt: the shop name comes from the profile', rHtml2.includes('كافيه النخلة'), 'name missing');
// a profile with no name is refused by the screen, so the API keeps the old name when asked for nothing
await call('PATCH', '/api/settings', { restaurant_name: 'Smart ResCafe', logo_data: '' }, tok);
eq('profile: the logo can be removed again', (await call('GET', '/api/settings', null, tok)).body.settings.logo_data, '');



// ------------------------------------------------------------------ invoice search
const invAll = await call('GET', '/api/invoices', null, tok);
check('invoices: paid invoices come back', invAll.body.count > 0, 'no invoices');
eq('invoices: the total adds the rows', invAll.body.total, Number(invAll.body.invoices.reduce((a, v) => a + Number(v.total), 0).toFixed(2)));
const someInv = invAll.body.invoices[0];
const byNumber = await call('GET', '/api/invoices?q=' + encodeURIComponent(someInv.number), null, tok);
check('invoices: found by number', byNumber.body.invoices.some((v) => v.id === someInv.id), 'number search missed');
const invLine = db.prepare("SELECT name FROM order_items WHERE order_id=? AND status<>'void' LIMIT 1").get(someInv.id);
if (invLine) {
  const byItem = await call('GET', '/api/invoices?q=' + encodeURIComponent(invLine.name), null, tok);
  check('invoices: found by an item inside it', byItem.body.invoices.some((v) => v.id === someInv.id), 'item search missed');
}
const noHit = await call('GET', '/api/invoices?q=zzz-no-such-invoice', null, tok);
eq('invoices: a miss returns nothing', noHit.body.count, 0);
const invDay = someInv.closed_at.slice(0, 10);
const byDay = await call('GET', '/api/invoices?from=' + invDay + '&to=' + invDay, null, tok);
check('invoices: the date range keeps that day', byDay.body.invoices.every((v) => v.closed_at.slice(0, 10) === invDay), 'range leaked other days');
const byCash = await call('GET', '/api/invoices?method=cash', null, tok);
check('invoices: payment method filter works', byCash.body.invoices.every((v) => String(v.methods).includes('cash')), 'method filter wrong');
const waiterInv = await fetch(`${base}/api/invoices`, { headers: { 'x-token': wtok2 } });
eq('invoices: a waiter without the reports permission is refused', waiterInv.status, 403);



// ------------------------------------------------------------------ digit direction (bidi)
await call('PATCH', '/api/settings', { restaurant_phone: '0100 555 7788', tax_number: '123-456-789', receipt_show_tax_number: true }, tok);
const bidiHtml = await (await fetch(`${base}/api/receipt/${oid}.html?width=80&t=${tok}`)).text();
check('bidi: the shop phone prints inside an LTR box', bidiHtml.includes('<span class="num">0100 555 7788</span>'), 'phone not isolated');
check('bidi: the tax number prints inside an LTR box', bidiHtml.includes('<span class="num">123-456-789</span>'), 'tax number not isolated');
check('bidi: dates keep their order too', /<span class="num">\d{4}-\d{2}-\d{2} \d{2}:\d{2}<\/span>/.test(bidiHtml), 'date not isolated');



// ------------------------------------------------------------------ call centre
const ccCust = await call('POST', '/api/customers', { name: 'سامي كول سنتر', phone: '0100 777 1234', address: '١٢ شارع الجيش' }, tok);
const ccLook = await call('GET', '/api/callcenter/lookup?phone=' + encodeURIComponent('777 1234'), null, tok);
eq('call centre: the number finds the customer', ccLook.body.customer.id, ccCust.body.customer.id);
eq('call centre: an unknown number returns no customer', (await call('GET', '/api/callcenter/lookup?phone=000', null, tok)).body.customer, null);
const ccCall = await call('POST', '/api/calls', { phone: ccCust.body.customer.phone, customer_id: ccCust.body.customer.id, name: 'سامي كول سنتر', outcome: 'ordered', notes: 'عايز يوصله ٨' }, tok);
eq('call centre: the call is logged', ccCall.body.call.outcome, 'ordered');
const ccOrder = await call('POST', '/api/orders', { type: 'delivery', customerId: ccCust.body.customer.id, deliveryAddress: '١٢ شارع الجيش' }, tok);
eq('call centre: an order can be started for the caller', ccOrder.body.order.type, 'delivery');
await call('PATCH', '/api/calls/' + ccCall.body.call.id, { order_id: ccOrder.body.order.id, outcome: 'ordered' }, tok);
const ccList = await call('GET', '/api/calls', null, tok);
const ccRow = ccList.body.calls.find((x) => x.id === ccCall.body.call.id);
eq('call centre: the logged call points at its order', ccRow.order_id, ccOrder.body.order.id);
// the app stores local time, so the day filter is asked for in local time too: a UTC date
// disagrees with it for two hours every night in Cairo, which is how this caught itself out
const localDay = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const ccToday = await call('GET', '/api/calls?day=' + localDay(new Date()), null, tok);
check('call centre: the day filter keeps today', ccToday.body.calls.some((x) => x.id === ccCall.body.call.id), 'today filter missed');
// waiters carry the customers permission (they take phone orders), the kitchen does not
const kitchenLogin = await call('POST', '/api/login', { userId: 5, pin: '5555' });
const ccKitchen = await fetch(`${base}/api/calls`, { headers: { 'x-token': kitchenLogin.body.token } });
eq('call centre: a role without the customers permission is refused', ccKitchen.status, 403);



// ------------------------------------------------------------------ receipt designer
const designCore = require('../app/core/receipt-design.js');
const rdGet = await call('GET', '/api/receipt-design', null, tok);
eq('designer: the default design has every line', rdGet.body.design.lines.length, 10);
eq('designer: the default shows the shop name first', rdGet.body.design.lines[1].id, 'shop_name');
check('designer: labels come back in Arabic', rdGet.body.labels.lines.meta === 'بيانات الفاتورة');
const rdBare = { lines: rdGet.body.design.lines.map((l) => ({ ...l, show: l.id !== 'phone' && l.id !== 'tax' })), fields: { ...rdGet.body.design.fields, cashier: false } };
const rdSaved = await call('PUT', '/api/receipt-design', { design: rdBare }, tok);
eq('designer: hiding a line is stored', rdSaved.body.design.lines.find((l) => l.id === 'phone').show, false);
const rdHtml = await (await fetch(`${base}/api/receipt/${oid}.html?width=80&t=${tok}`)).text();
check('designer: a hidden phone leaves the receipt', !rdHtml.includes('0100 555 7788'), 'phone still printed');
check('designer: a hidden meta field leaves the receipt', !rdHtml.includes('كاشير'), 'cashier still printed');
const rdShopName = (await call('GET', '/api/settings', null, tok)).body.settings.restaurant_name;
check('designer: the rest of the receipt is still there', rdHtml.includes(rdShopName) && rdHtml.includes('الإجمالي'), 'receipt lost content');
// reordering really moves the block
const rdMoved = { ...rdSaved.body.design, lines: [...rdSaved.body.design.lines.filter((l) => l.id !== 'shop_name'), rdSaved.body.design.lines.find((l) => l.id === 'shop_name')] };
await call('PUT', '/api/receipt-design', { design: rdMoved }, tok);
const rdHtml2 = await (await fetch(`${base}/api/receipt/${oid}.html?width=80&t=${tok}`)).text();
check('designer: the shop name can print after the totals', rdHtml2.indexOf('الإجمالي') < rdHtml2.indexOf(rdShopName), 'order not applied');
// alignment and size reach the markup
const rdStyled = { ...rdMoved, lines: rdMoved.lines.map((l) => (l.id === 'shop_name' ? { ...l, align: 'end', size: 'xl' } : l)) };
await call('PUT', '/api/receipt-design', { design: rdStyled }, tok);
const rdHtml3 = await (await fetch(`${base}/api/receipt/${oid}.html?width=80&t=${tok}`)).text();
check('designer: alignment and size reach the receipt', /<h1 style="text-align:end;font-size:\d+px">/.test(rdHtml3), 'style missing');
// the plain-text path follows the same design
const rdText = receipt.toText(receipt.buildReceiptModel(db, oid), 48, rdStyled);
check('designer: the text path drops the hidden phone too', !rdText.some((l) => l.includes('0100 555 7788')), 'phone in text');
check('designer: the text path follows the order', rdText.findIndex((l) => l.includes(rdShopName)) > rdText.findIndex((l) => l.includes('الإجمالي')), 'text order wrong');
const rdPreview = await call('POST', '/api/receipt-design/preview', { design: rdStyled }, tok);
check('designer: the preview returns receipt html', rdPreview.body.html.includes('<!doctype html>'), 'no preview');
// a broken design is repaired instead of breaking the print
const rdBroken = designCore.normalize({ lines: [{ id: 'nope', show: true }, { id: 'shop_name', align: 'diagonal', size: 'huge' }] });
eq('designer: unknown lines are dropped', rdBroken.lines.some((l) => l.id === 'nope'), false);
eq('designer: a bad alignment falls back', rdBroken.lines.find((l) => l.id === 'shop_name').align, 'center');
eq('designer: a bad size falls back', rdBroken.lines.find((l) => l.id === 'shop_name').size, 'l');
await call('PUT', '/api/receipt-design', { design: designCore.defaultDesign() }, tok);
eq('designer: the default can be restored', (await call('GET', '/api/receipt-design', null, tok)).body.design.lines.find((l) => l.id === 'phone').show, true);



// ------------------------------------------------------------------ the design reaches both printer paths
const printSvc = require('../app/core/print/service.js');
const cpPrinter = { width_mm: 80, code_page: 22, arabic_mode: 'codepage' };
const designNoPhone = { ...designCore.defaultDesign(), lines: designCore.defaultDesign().lines.map((l) => (l.id === 'phone' ? { ...l, show: false } : l)) };
const cpBytes = printSvc.buildCodepageBytes(receipt.buildReceiptModel(db, oid), cpPrinter, designNoPhone).toString('latin1');
check('designer: the code-page printer drops the hidden phone', !cpBytes.includes('0100 555 7788'), 'phone still in bytes');
const cpFull = printSvc.buildCodepageBytes(receipt.buildReceiptModel(db, oid), cpPrinter, designCore.defaultDesign()).toString('latin1');
check('designer: the code-page printer prints the phone when it is shown', cpFull.includes('0100 555 7788'), 'phone missing from bytes');
// the shop name at the largest size is printed with the ESC/POS double multiplier
const designBigName = { ...designCore.defaultDesign(), lines: designCore.defaultDesign().lines.map((l) => (l.id === 'shop_name' ? { ...l, size: 'xl', align: 'end' } : l)) };
const cpBig = printSvc.buildCodepageBytes(receipt.buildReceiptModel(db, oid), cpPrinter, designBigName).toString('latin1');
check('designer: a big line reaches the printer as a size command', cpBig.includes('\x1d!\x11') || cpBig.includes('\x1b!\x11'), 'no size command');
// the raster path renders the designed html, so the same hiding applies
let rasterHtml = '';
await printSvc.buildRasterBytes(receipt.buildReceiptModel(db, oid), { width_mm: 80 }, async (html) => { rasterHtml = html; return Buffer.from([0]); }, designNoPhone).catch(() => null);
check('designer: the raster path renders the design', rasterHtml.includes('<!doctype html>') && !rasterHtml.includes('0100 555 7788'), 'raster html ignored the design');


// ------------------------------------------------------------------ owner dashboard on the phone
// The shop is never exposed: it polls the relay for work and answers from its own database.
const dash = require('../app/core/dashboard.js');
// the licence relay section above closes its server; the dashboard needs one of its own
const { relay: dashRelay, server: dashRelayServer } = startRelay({ privateKey: priv, adminToken: 'adm-test' });
await new Promise((r) => dashRelayServer.listen(0, '127.0.0.1', r));
const dashRelayBase = `http://127.0.0.1:${dashRelayServer.address().port}`;
const { setSetting } = require('../app/core/db.js');
setSetting(db, 'license_relay_url', dashRelayBase);
setSetting(db, 'restaurant_name', 'كافيه الاختبار');
const dashCall = async (p2, body) => {
  const res = await fetch(dashRelayBase + p2, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { status: res.status, body: await res.json().catch(() => ({})) };
};

eq('dash: the settings screen starts with the board off', (await call('GET', '/api/dashboard-phone', null, tok)).body.enabled, false);
const madeCode = await call('POST', '/api/dashboard-phone/code', null, tok);
eq('dash: a pairing code is six digits', /^[0-9]{6}$/.test(String(madeCode.body.code)), true);
check('dash: the code carries an expiry', !!madeCode.body.code_expires, 'no expiry');
eq('dash: the board turns on with the code', madeCode.body.enabled, true);
eq('dash: the dashboard link points at the relay', madeCode.body.dashboard_url, dashRelayBase + '/d');

const pairRes = await dashCall('/api/dash/pair', { code: madeCode.body.code, phone_id: 'phone-test', name: 'موبايل عمر' });
eq('dash: a phone pairs with the code', pairRes.status, 200);
check('dash: pairing returns a token', (pairRes.body.token || '').length >= 24, String(pairRes.body.token).slice(0, 8));
eq('dash: the code is single use', (await dashCall('/api/dash/pair', { code: madeCode.body.code, phone_id: 'x' })).status, 409);
eq('dash: a wrong code is refused', (await dashCall('/api/dash/pair', { code: '000000', phone_id: 'x' })).status, 404);
eq('dash: an unknown token cannot ask anything', (await dashCall('/api/dash/ask', { token: 'nope', path: 'summary' })).status, 401);
eq('dash: a path outside the whitelist never reaches the shop', (await dashCall('/api/dash/ask', { token: pairRes.body.token, path: 'orders_all' })).status, 400);

// the phone asks, the shop answers from its own data
const askSummary = await dashCall('/api/dash/ask', { token: pairRes.body.token, path: 'summary' });
check('dash: the request is queued', !!askSummary.body.id, JSON.stringify(askSummary.body));
const polled = await dash.pollOnce(db);
eq('dash: the shop picks up the request and answers it', polled.answered, 1);
const summaryRes = await dashCall('/api/dash/result', { token: pairRes.body.token, id: askSummary.body.id });
eq('dash: the phone gets an answer', summaryRes.body.status, 'ok');
eq('dash: the answer is this shop', summaryRes.body.body.data.shop, 'كافيه الاختبار');
check('dash: the answer carries today numbers', typeof summaryRes.body.body.data.today.total === 'number', JSON.stringify(summaryRes.body.body).slice(0, 120));
const answeredAgain = await dashCall('/api/dash/result', { token: pairRes.body.token, id: askSummary.body.id });
eq('dash: an answer is handed over once, then the request is gone', answeredAgain.status, 404);

// the shop only knows the paths it is willing to answer
let refusedPath = false;
try { dash.execute(db, 'drop_everything', {}, 1); } catch { refusedPath = true; }
check('dash: the shop refuses a path it does not know', refusedPath, 'executed anyway');
const closeAsk = await dashCall('/api/dash/ask', { token: pairRes.body.token, path: 'close_complaint', params: { id: 1 } });
await dash.pollOnce(db);
const closedRes = await dashCall('/api/dash/result', { token: pairRes.body.token, id: closeAsk.body.id });
eq('dash: the one write path answers', closedRes.body.status, 'ok');

// revoking from the app stops the phone at the relay, before the shop is asked anything
const revokedRes = await call('POST', '/api/dashboard-phone/revoke', { phone_id: 'phone-test' }, tok);
eq('dash: the app lists no phone after the revoke', revokedRes.body.phones.length, 0);
eq('dash: a revoked phone is refused', (await dashCall('/api/dash/ask', { token: pairRes.body.token, path: 'summary' })).status, 401);

// a code left lying around expires
const clock = { t: Date.now() };
const { relay: relayBox2, server: relayServer2 } = startRelay({ privateKey: priv, adminToken: 'x', now: () => new Date(clock.t) });
await new Promise((r) => relayServer2.listen(0, '127.0.0.1', r));
const relay2 = `http://127.0.0.1:${relayServer2.address().port}`;
const call2 = async (p2, body) => {
  const res = await fetch(relay2 + p2, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { status: res.status, body: await res.json().catch(() => ({})) };
};
await call2('/api/dash/code', { device, secret: 'x'.repeat(32), code: '123456', shop: 'كافيه' });
eq('dash: a fresh code pairs', (await call2('/api/dash/pair', { code: '123456', phone_id: 'a' })).status, 200);
await call2('/api/dash/code', { device, secret: 'x'.repeat(32), code: '654321', shop: 'كافيه' });
clock.t += 11 * 60e3;
eq('dash: a code older than ten minutes is refused', (await call2('/api/dash/pair', { code: '654321', phone_id: 'b' })).status, 410);
relayServer2.close();

// the phone page itself is served by the relay and asks for the code
const pageRes = await fetch(dashRelayBase + '/d');
const pageHtml = await pageRes.text();
eq('dash: the relay serves the phone page', pageRes.status, 200);
check('dash: the page asks for the pairing code', pageHtml.includes('اربط الموبايل') && pageHtml.includes('id="code"'), 'no pairing form');

// a role without settings cannot open the dashboard controls
const kitchenUser2 = db.prepare("SELECT id FROM users WHERE role='kitchen' AND active=1 LIMIT 1").get();
if (kitchenUser2) {
  await call('PATCH', '/api/staff/' + kitchenUser2.id, { pin: '2468' }, tok);
  const kTok = (await call('POST', '/api/login', { userId: kitchenUser2.id, pin: '2468' })).body.token;
  eq('dash: the kitchen cannot read the dashboard state', (await call('GET', '/api/dashboard-phone', null, kTok)).status, 403);
  eq('dash: the kitchen cannot make a pairing code', (await call('POST', '/api/dashboard-phone/code', null, kTok)).status, 403);
}
dashRelayServer.close();


// ------------------------------------------------------------------ reaching the shop from outside
// The tunnel itself is Cloudflare's binary; the suite uses a stand-in that prints the same
// line, so the start/stop/URL handling is exercised without opening anything to the internet.
const tunnelCore = require('../app/core/tunnel.js');
const fakeBin = path.join(import.meta.dirname, 'fixtures', 'fake-cloudflared.mjs');
const fakeSh = path.join(tmp, 'cloudflared');
fs.writeFileSync(fakeSh, `#!/bin/sh\nexec "${process.execPath}" "${fakeBin}" "$@"\n`);
fs.chmodSync(fakeSh, 0o755);
require('../app/core/db.js').setSetting(db, 'tunnel_binary', fakeSh);

eq('tunnel: starts off', (await call('GET', '/api/remote', null, tok)).body.running, false);
const started = await call('POST', '/api/remote/start', null, tok);
eq('tunnel: start answers with a running tunnel', started.body.running, true);
await new Promise((r) => setTimeout(r, 600));
const tunnelState = (await call('GET', '/api/remote', null, tok)).body;
// The stand-in binary above is a /bin/sh shim, so it only runs where a POSIX shell exists. On
// Windows the spawn never reaches the fake and there is no output to read; the same parsing is
// exercised by this check on the macOS and Linux jobs, so it is skipped here rather than failed.
if (process.platform === 'win32') {
  console.log('skip: tunnel URL parsing needs the POSIX shim (covered on macOS/Linux)');
} else {
  check('tunnel: the public link is picked up from the tunnel output', /^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/.test(String(tunnelState.url)), String(tunnelState.url));
}

// a request through the tunnel is refused until the device pairs
const remoteHeaders = { 'cf-connecting-ip': '203.0.113.9' };
const unpaired = await fetch(base + '/api/boot', { headers: remoteHeaders });
eq('tunnel: an unpaired device cannot read the shop', unpaired.status, 428);
const unpairedPage = await fetch(base + '/', { headers: remoteHeaders, redirect: 'manual' });
eq('tunnel: an unpaired browser is sent to the pairing page', unpairedPage.status, 302);
const pairPage = await fetch(base + '/pair', { headers: remoteHeaders });
check('tunnel: the pairing page asks for the code', (await pairPage.text()).includes('ربط الجهاز بالمحل'), 'no pairing page');

const tunCode = (await call('POST', '/api/remote/code', null, tok)).body.code;
eq('tunnel: the code is six digits', /^[0-9]{6}$/.test(String(tunCode)), true);
const wrong = await fetch(base + '/api/pair', { method: 'POST', headers: { ...remoteHeaders, 'content-type': 'application/json' }, body: JSON.stringify({ code: '000000', name: 'x' }) });
eq('tunnel: a wrong code is refused', wrong.status, 400);
const paired = await fetch(base + '/api/pair', { method: 'POST', headers: { ...remoteHeaders, 'content-type': 'application/json' }, body: JSON.stringify({ code: tunCode, name: 'لابتوب عمر' }) });
eq('tunnel: the right code pairs the device', paired.status, 200);
const cookie = String(paired.headers.get('set-cookie') || '').split(';')[0];
check('tunnel: pairing hands back an HttpOnly cookie', /^srcf_remote=[0-9a-f]{48}$/.test(cookie), cookie.slice(0, 24));
const withCookie = await fetch(base + '/api/boot', { headers: { ...remoteHeaders, cookie } });
// past the gate, the shop still asks who you are: pairing lets a device in, it does not log it in
eq('tunnel: a paired device gets through the gate to the normal login', withCookie.status, 401);
const pairedBoot = await fetch(base + '/api/boot', { headers: { ...remoteHeaders, cookie, 'x-token': tok } });
eq('tunnel: the paired device with a login opens the shop', pairedBoot.status, 200);
eq('tunnel: the code is single use', (await fetch(base + '/api/pair', { method: 'POST', headers: { ...remoteHeaders, 'content-type': 'application/json' }, body: JSON.stringify({ code: tunCode, name: 'x' }) })).status, 400);
const listed = (await call('GET', '/api/remote', null, tok)).body.devices;
eq('tunnel: the paired device is listed', listed.filter((d) => d.active).length, 1);
eq('tunnel: it is listed by name', listed[0].name, 'لابتوب عمر');

const cutOff = await call('POST', '/api/remote/revoke', { id: listed[0].id }, tok);
eq('tunnel: the device is marked cut off', cutOff.body.devices[0].active, 0);
eq('tunnel: a cut-off device is refused on its next request', (await fetch(base + '/api/boot', { headers: { ...remoteHeaders, cookie } })).status, 428);

const stopped = await call('POST', '/api/remote/stop', null, tok);
eq('tunnel: stop closes it', stopped.body.running, false);
eq('tunnel: the link is gone after stop', stopped.body.url, null);

// a role without settings cannot open the shop to the internet
const kitchenUser3 = db.prepare("SELECT id FROM users WHERE role='kitchen' AND active=1 LIMIT 1").get();
if (kitchenUser3) {
  await call('PATCH', '/api/staff/' + kitchenUser3.id, { pin: '9753' }, tok);
  const kTok = (await call('POST', '/api/login', { userId: kitchenUser3.id, pin: '9753' })).body.token;
  eq('tunnel: the kitchen cannot read the tunnel state', (await call('GET', '/api/remote', null, kTok)).status, 403);
  eq('tunnel: the kitchen cannot start a tunnel', (await call('POST', '/api/remote/start', null, kTok)).status, 403);
}
eq('tunnel: a local request is not gated', (await call('GET', '/api/boot', null, tok)).status, 200);


// ------------------------------------------------------------------ the customer's own menu
const onlineMod = require('../app/core/online.js');
await call('PATCH', '/api/settings', { online_ordering: true }, tok);
const menuToken = onlineMod.token(db);
const menuRes = await fetch(base + '/api/menu/' + menuToken);
eq('online: the menu answers with its token', menuRes.status, 200);
const menuJson = await menuRes.json();
check('online: the menu carries the shop items', Array.isArray(menuJson.items) && menuJson.items.length > 0, 'no items');
check('online: the menu has categories', Array.isArray(menuJson.categories) && menuJson.categories.length > 0, 'no categories');
const custPageRes = await fetch(base + '/m/' + menuToken);
eq('online: the customer page opens with no login', custPageRes.status, 200);
const custPageText = await custPageRes.text();
check('online: the page is the menu, not the staff app', custPageText.includes('السلة') && !custPageText.includes('data-entity'), 'wrong page');
eq('online: a wrong token is refused', (await fetch(base + '/api/menu/deadbeef')).status, 404);
eq('online: a wrong token cannot order', (await fetch(base + '/api/menu/deadbeef/order', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ lines: [{ itemId: 1, qty: 1 }] }) })).status, 404);

const custFirst = menuJson.items[0];
const postOrder = (body, t) => fetch(base + '/api/menu/' + (t || menuToken) + '/order', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const placedRes = await postOrder({ client_ref: 'test-ref-1', lines: [{ itemId: custFirst.id, qty: 2 }] });
eq('online: an order comes back ok', placedRes.status, 200);
const custPlaced = await placedRes.json();
check('online: the order has a number and a total', Boolean(custPlaced.order && custPlaced.order.number) && custPlaced.order.total > 0, JSON.stringify(custPlaced.order));
const placedFull = (await call('GET', '/api/orders/' + custPlaced.order.id, null, tok)).body.order;
eq('online: the order is priced from the database', placedFull.items[0].unit_price, custFirst.price);
eq('online: the order carries the quantity asked for', placedFull.items[0].qty, 2);
check('online: the order is open and marked as an online order', placedFull.status === 'open' && Boolean(db.prepare('SELECT id FROM online_orders WHERE order_id=?').get(placedFull.id)), 'not marked');

const custRepeat = await (await postOrder({ client_ref: 'test-ref-1', lines: [{ itemId: custFirst.id, qty: 2 }] })).json();
eq('online: a double tap makes one order', custRepeat.order.id, custPlaced.order.id);
eq('online: the repeat is flagged', custRepeat.repeat, true);

const custTampered = await (await postOrder({ client_ref: 'test-ref-2', lines: [{ itemId: custFirst.id, qty: 1, price: 0.01, unit_price: 0.01 }] })).json();
const tamperedFull = (await call('GET', '/api/orders/' + custTampered.order.id, null, tok)).body.order;
eq('online: a price sent by the browser is ignored', tamperedFull.items[0].unit_price, custFirst.price);

eq('online: an item that is not on the menu is refused', (await postOrder({ client_ref: 'test-ref-3', lines: [{ itemId: 999999, qty: 1 }] })).status, 400);
eq('online: an empty order is refused', (await postOrder({ client_ref: 'test-ref-4', lines: [] })).status, 400);

const custNotif = (await call('GET', '/api/notify', null, tok)).body;
check('online: the shop is notified of the new order', custNotif.unseen >= 2 && custNotif.notifications.some((n) => n.kind === 'online_order'), JSON.stringify(custNotif.unseen));
await call('POST', '/api/notify/seen', {}, tok);
eq('online: marking seen clears the badge', (await call('GET', '/api/notify', null, tok)).body.unseen, 0);

await call('PATCH', '/api/settings', { online_ordering: false }, tok);
eq('online: switching it off closes the menu api', (await fetch(base + '/api/menu/' + menuToken)).status, 404);
eq('online: switching it off closes the page', (await fetch(base + '/m/' + menuToken)).status, 404);
await call('PATCH', '/api/settings', { online_ordering: true }, tok);


// ------------------------------------------------------------------ the QR on the table card
const qrMod = require('../app/core/qr.js');
const m1 = qrMod.matrix('https://smartrescafe.pages.dev/m/abcdefgh');
const m2 = qrMod.matrix('https://smartrescafe.pages.dev/m/abcdefgh');
const m3 = qrMod.matrix('https://smartrescafe.pages.dev/m/zzzzzzzz');
eq('qr: the same text gives the same code', JSON.stringify(m1), JSON.stringify(m2));
check('qr: a different link gives a different code', JSON.stringify(m1) !== JSON.stringify(m3), 'identical');
eq('qr: the grid is square and a legal size', m1.length === m1[0].length && (m1.length - 17) % 4 === 0, true);
check('qr: the three finder patterns are where a scanner looks for them',
  m1[0][0] && m1[0][6] && m1[6][0] && m1[0][m1.length - 1] && m1[m1.length - 1][0], 'missing finder');
const svgOut = qrMod.svg('https://smartrescafe.pages.dev/m/abcdefgh', { scale: 4, margin: 2 });
check('qr: the svg carries a path and a quiet zone', svgOut.startsWith('<svg') && svgOut.includes('<path d="M'), svgOut.slice(0, 40));
const qrRes = await fetch(base + '/api/online/qr.svg');
eq('qr: the app serves the code as an image', qrRes.status, 200);
eq('qr: with the right content type', qrRes.headers.get('content-type'), 'image/svg+xml; charset=utf-8');
const cardRes = await fetch(base + '/card');
eq('qr: the table card page opens', cardRes.status, 200);
const cardText = await cardRes.text();
check('qr: the card carries the code and the line the customer reads',
  cardText.includes('<svg') && cardText.includes('امسح الكود'), 'card is missing the code or the line');

// ------------------------------------------------------------------ the relay's half of ordering
const { relayOrderSuite, collectSuite } = await import('./relay-orders.mjs');
await relayOrderSuite({ eq, check });
await collectSuite({ eq, check });

// ------------------------------------------------------------------ more than one branch
const { branchSuite } = await import('./branches.mjs');
await branchSuite({ call, tok, eq, check });

// ------------------------------------------------------------------ the relay's own housekeeping
const { securitySuite, bindingSuite } = await import('./security.mjs');
await securitySuite({ eq, check, call, tok });
await bindingSuite({ eq, check, call, tok });

// ------------------------------------------------------------------ the in-app assistant
const { assistantSuite } = await import('./assistant.mjs');
await assistantSuite({ eq, check, call, tok });

// ------------------------------------------------------------------ full edit pass
await fullEditSuite({ call, db, tok, check, eq });

console.log(`\n${pass} passed, ${fail} failed`);
console.log('\nper area:');
for (const [k, v] of [...areas.entries()].sort((a, b) => (b[1].pass + b[1].fail) - (a[1].pass + a[1].fail))) {
  console.log(`  ${(AREA_AR[k] || k).padEnd(34)} ${String(v.pass).padStart(4)} passed  ${v.fail ? v.fail + ' FAILED' : ''}`);
}
if (fail) { console.log('\nFAILURES:'); for (const f of failures) console.log(' - ' + f); }

// close the app's HTTP server before leaving: without this the process waits on it forever
// after a fully green run, which is what hung the CI runners until their timeout
server.close();
if (fail) process.exit(1);
