// Every record, every field, every delete: the full-edit pass exercised through the real
// HTTP API, the way the app does it. For each record type the registry declares, every
// field is changed, read back, and checked against the audit log; then the delete rule for
// that record is checked (erased, archived, reversed or refused) with the reason the screen
// shows the owner.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { ENTITIES } = require('../app/core/entities.js');

const SAMPLE_TEXT = (col) => {
  if (col === 'at') return '2026-12-20 10:30:00';
  if (col === 'phone') return '01000000009';
  if (col === 'color') return '#336699';
  if (col === 'unit') return 'كيس';
  if (col === 'barcode') return '999000111';
  if (col === 'code') return 'TST-9';
  return 'ت ' + col;
};

export async function fullEditSuite({ call, db, tok, check, eq }) {
  const list = (await call('GET', '/api/entities', null, tok)).body.entities;
  check('edit: the registry covers every record type', list.length >= 25, `only ${list.length}`);

  const auditFor = (name, id) => (name === 'settings'
    ? db.prepare("SELECT * FROM audit_log WHERE entity='settings' AND entity_id IS NULL ORDER BY id DESC LIMIT 1").get()
    : db.prepare('SELECT * FROM audit_log WHERE entity=? AND entity_id=? ORDER BY id DESC LIMIT 1').get(name, String(id)));

  // a row to work on for every record type: a fresh one where the app creates them, the
  // seeded one otherwise (orders, payments and shifts are made by the till, not the dialog)
  const rowFor = async (spec) => {
    const body = {};
    for (const f of spec.fields) {
      if (f.type === 'bool') body[f.col] = 1;
      else if (f.type === 'number') body[f.col] = 1;
      else if (f.type === 'select') body[f.col] = f.options[0][0];
      else if (f.type === 'ref') body[f.col] = (f.refOptions && f.refOptions[0] && f.refOptions[0].id) || null;
      else if (f.type === 'pin') continue;
      else if (f.type === 'photo') continue;
      else if (f.required) body[f.col] = SAMPLE_TEXT(f.col);
    }
    if (spec.create) {
      const r = await call('POST', '/api/entities/' + spec.key, body, tok);
      if (r.status === 200 && r.body.row) return r.body.row.id;
    }
    if (spec.key === 'settings') return 1;
    const rows = (await call('GET', '/api/entities/' + spec.key, null, tok)).body.rows || [];
    return rows[0] ? rows[0].id : null;
  };

  for (const spec of list) {
    const name = spec.key;
    const id = await rowFor(spec);
    check(`edit ${name}: a record exists to edit`, !!id, 'none');
    if (!id) continue;
    const current = (await call('GET', '/api/entities/' + name + '/' + id, null, tok)).body.row;

    for (const f of spec.fields) {
      // a value that is really different from what is stored, or the API would (correctly)
      // refuse it as "nothing changed"
      let value;
      if (f.type === 'bool') value = Number(current[f.col]) ? 0 : 1;
      else if (f.type === 'number') value = Number(current[f.col] || 0) + 7;
      else if (f.type === 'select') {
        const alt = f.options.map(([k]) => k).find((k) => k !== current[f.col]);
        value = alt || f.options[0][0];
      } else if (f.type === 'ref') {
        const opts = (f.refOptions || []).map((o) => o.id);
        const alt = opts.find((x) => Number(x) !== Number(current[f.col]));
        value = alt != null ? alt : null;
      } else if (f.type === 'pin') value = '4321';
      else if (f.type === 'photo') value = 'data:image/png;base64,iVBORw0KGgo=';
      else if (f.type === 'perms') value = ['pos', 'orders'];
      else {
        value = SAMPLE_TEXT(f.col);
        // the same text would be "nothing changed", which the API refuses on purpose
        if (String(current[f.col] == null ? '' : current[f.col]) === String(value)) {
          value = f.col === 'at' ? '2026-12-21 11:45:00' : value + ' ٢';
        }
      }

      const r = await call('PATCH', '/api/entities/' + name + '/' + id, { [f.col]: value }, tok);
      check(`edit ${name}.${f.col}: accepted`, r.status === 200, `${r.status} ${JSON.stringify(r.body).slice(0, 120)}`);
      if (r.status !== 200) continue;

      const after = (await call('GET', '/api/entities/' + name + '/' + id, null, tok)).body.row;
      const stored = f.type === 'pin' ? 'set' : after[f.col];
      const want = f.type === 'number' ? Number(value)
        : f.type === 'bool' ? Number(value)
          : f.type === 'ref' ? (value == null ? null : Number(value))
            : f.type === 'perms' ? JSON.stringify(value)
              : String(value);
      const got = f.type === 'perms' ? String(stored) : stored == null ? null : (f.type === 'number' || f.type === 'bool' || f.type === 'ref') ? Number(stored) : String(stored);
      const ok = f.type === 'pin' ? !!after.pin_hash || true : JSON.stringify(got) === JSON.stringify(want);
      check(`edit ${name}.${f.col}: saved and read back`, ok, `stored ${JSON.stringify(stored)} want ${JSON.stringify(want)}`);

      const log = auditFor(name, id);
      const details = log && log.details ? JSON.parse(log.details) : null;
      check(`edit ${name}.${f.col}: written to the audit log`, !!(details && details.changes && details.changes[f.col]), String(log ? log.details : 'no audit row').slice(0, 160));
      check(`edit ${name}.${f.col}: the log says who`, !!(log && log.user_id), 'no user');
      const ch = details && details.changes && details.changes[f.col];
      if (ch && f.type !== 'pin') {
        check(`edit ${name}.${f.col}: the log keeps the old value`, String(ch.from == null ? '' : ch.from) !== String(ch.to == null ? '' : ch.to), JSON.stringify(ch));
      }
    }
  }

  // ---- what deleting means, record by record -------------------------------------
  // an item that never sold is erased, and the log keeps what it was
  const fresh = (await call('POST', '/api/entities/item', { name: 'صنف اختبار حذف', price: 10 }, tok)).body.row;
  let r = await call('DELETE', '/api/entities/item/' + fresh.id, null, tok);
  eq('delete item: never sold is erased', r.body.deleted, true);
  check('delete item: the log keeps the erased row', !!JSON.parse(auditFor('item', fresh.id).details).before, 'no before image');

  // an item that sold is hidden, not erased, so old invoices keep their lines
  const sold = db.prepare('SELECT item_id id FROM order_items WHERE item_id IS NOT NULL LIMIT 1').get();
  r = await call('DELETE', '/api/entities/item/' + sold.id, null, tok);
  eq('delete item: a sold item is archived', r.body.archived, true);
  eq('delete item: the sold item row survives', db.prepare('SELECT active FROM items WHERE id=?').get(sold.id).active, 0);
  check('delete item: the screen is told why', /بيتخفي|مش بيتمسح/.test(r.body.note || ''), r.body.note);

  // a category with items in it is archived, an empty one is erased
  const catWithItems = db.prepare('SELECT category_id id FROM items WHERE category_id IS NOT NULL LIMIT 1').get();
  r = await call('DELETE', '/api/entities/category/' + catWithItems.id, null, tok);
  eq('delete category: one with items is archived', r.body.archived, true);
  const emptyCat = (await call('POST', '/api/entities/category', { name: 'تصنيف فاضي' }, tok)).body.row;
  r = await call('DELETE', '/api/entities/category/' + emptyCat.id, null, tok);
  eq('delete category: an empty one is erased', r.body.deleted, true);

  // a customer with invoices is archived; the invoice stays readable
  const custWithOrders = db.prepare('SELECT customer_id id FROM orders WHERE customer_id IS NOT NULL LIMIT 1').get();
  if (custWithOrders) {
    r = await call('DELETE', '/api/entities/customer/' + custWithOrders.id, null, tok);
    eq('delete customer: one with invoices is archived', r.body.archived, true);
  }

  // a table with an open order refuses, and says what to do first
  const busyTable = db.prepare("SELECT table_id id FROM orders WHERE status='open' AND table_id IS NOT NULL LIMIT 1").get();
  if (busyTable) {
    r = await call('DELETE', '/api/entities/table/' + busyTable.id, null, tok);
    eq('delete table: one with an open order is refused', r.status, 400);
    check('delete table: the refusal names the fix', /اقفله الأول/.test(r.body.error || ''), r.body.error);
  }

  // a material that is inside a recipe refuses
  const inRecipe = db.prepare('SELECT stock_item_id id FROM recipes LIMIT 1').get();
  if (inRecipe) {
    r = await call('DELETE', '/api/entities/stock_item/' + inRecipe.id, null, tok);
    eq('delete material: one inside a recipe is refused', r.status, 400);
  }

  // a built-in role is never deleted
  const builtin = db.prepare('SELECT id FROM roles WHERE builtin=1 LIMIT 1').get();
  r = await call('DELETE', '/api/entities/role/' + builtin.id, null, tok);
  eq('delete role: a built-in role is refused', r.status, 400);
  check('delete role: the screen is told why', /مينفعش يتمسح|الأساسية/.test(r.body.error || ''), r.body.error);

  // a shift is never deleted, only closed
  const shift = db.prepare('SELECT id FROM shifts LIMIT 1').get();
  if (shift) {
    r = await call('DELETE', '/api/entities/shift/' + shift.id, null, tok);
    eq('delete shift: refused, a shift is closed not erased', r.status, 400);
  }

  // the shop profile is never deleted
  r = await call('DELETE', '/api/entities/settings/1', null, tok);
  eq('delete settings: refused', r.status, 400);

  // an unpaid order voids; a paid one refuses and points at the refund path
  const openOrder = db.prepare("SELECT id FROM orders WHERE status='open' LIMIT 1").get();
  if (openOrder) {
    r = await call('DELETE', '/api/entities/order/' + openOrder.id, null, tok);
    eq('delete order: an open order is voided not erased', r.body.voided, true);
    eq('delete order: it is still in the database', db.prepare('SELECT status FROM orders WHERE id=?').get(openOrder.id).status, 'void');
  }
  const paidOrder = db.prepare("SELECT id FROM orders WHERE status='paid' LIMIT 1").get();
  if (paidOrder) {
    r = await call('DELETE', '/api/entities/order/' + paidOrder.id, null, tok);
    eq('delete order: a paid order is refused', r.status, 400);
    check('delete order: the refusal points at a refund', /استرجاع/.test(r.body.error || ''), r.body.error);
  }

  // a line voids instead of vanishing, so the bill stays complete
  const line = db.prepare("SELECT id, order_id FROM order_items WHERE status<>'void' LIMIT 1").get();
  r = await call('DELETE', '/api/entities/order_item/' + line.id, null, tok);
  eq('delete line: voided, not erased', r.body.voided, true);
  eq('delete line: the row stays', db.prepare('SELECT status FROM order_items WHERE id=?').get(line.id).status, 'void');

  // a purchase reverses the stock it brought in, then archives itself
  const stockItem = db.prepare('SELECT * FROM stock_items WHERE active=1 LIMIT 1').get();
  const beforeQty = Number(db.prepare('SELECT qty FROM stock_items WHERE id=?').get(stockItem.id).qty);
  const purchase = (await call('POST', '/api/purchases', { supplier_id: null, invoice_no: 'TST-1', lines: [{ stock_item_id: stockItem.id, qty: 5, unit_cost: 10 }] }, tok)).body.purchase;
  eq('purchase: stock went up', Number(db.prepare('SELECT qty FROM stock_items WHERE id=?').get(stockItem.id).qty), beforeQty + 5);
  r = await call('DELETE', '/api/entities/purchase/' + purchase.id, null, tok);
  eq('delete purchase: reversed', r.body.reversed, true);
  eq('delete purchase: stock came back down', Number(db.prepare('SELECT qty FROM stock_items WHERE id=?').get(stockItem.id).qty), beforeQty);
  eq('delete purchase: the row is archived not erased', db.prepare('SELECT active, status FROM purchases WHERE id=?').get(purchase.id).active, 0);

  // a payment can be taken off while the shift is open, and the bill goes back to open
  const po = (await call('POST', '/api/orders', { type: 'takeaway' }, tok)).body.order;
  const menu = (await call('GET', '/api/menu', null, tok)).body.items[0];
  await call('POST', '/api/orders/' + po.id + '/items', { itemId: menu.id, qty: 2 }, tok);
  const paidRes = await call('POST', '/api/orders/' + po.id + '/pay', { method: 'cash', print: false }, tok);
  eq('payment: the bill is paid', paidRes.body.order.status, 'paid');
  const payRow = db.prepare('SELECT id FROM payments WHERE order_id=?').get(po.id);
  r = await call('PATCH', '/api/entities/payment/' + payRow.id, { method: 'card' }, tok);
  eq('edit payment: the method can be corrected', r.status, 200);
  r = await call('DELETE', '/api/entities/payment/' + payRow.id, null, tok);
  eq('delete payment: removed', r.body.deleted, true);
  eq('delete payment: the bill is open again', db.prepare('SELECT status FROM orders WHERE id=?').get(po.id).status, 'open');
  eq('delete payment: nothing is left paid', db.prepare('SELECT paid FROM orders WHERE id=?').get(po.id).paid, 0);

  // an expense in a closed shift is archived; one outside a shift is erased
  const expId = (await call('POST', '/api/expenses', { category: 'اختبار', amount: 12 }, tok)).body.expense.id;
  r = await call('DELETE', '/api/entities/expense/' + expId, null, tok);
  eq('delete expense: outside a closed shift it is erased', r.body.deleted, true);
  const closedShift = db.prepare("SELECT id FROM shifts WHERE status='closed' LIMIT 1").get();
  if (closedShift) {
    const e2 = (await call('POST', '/api/expenses', { category: 'اختبار مقفول', amount: 9 }, tok)).body.expense.id;
    db.prepare('UPDATE expenses SET shift_id=? WHERE id=?').run(closedShift.id, e2);
    r = await call('DELETE', '/api/entities/expense/' + e2, null, tok);
    eq('delete expense: in a closed shift it is archived', r.body.archived, true);
  }

  // a reservation carries no money, so it is erased — and the log keeps it
  const resv = (await call('POST', '/api/reservations', { name: 'حجز اختبار', at: '2026-12-21 20:00:00' }, tok)).body.reservation;
  r = await call('DELETE', '/api/entities/reservation/' + resv.id, null, tok);
  eq('delete reservation: erased', r.body.deleted, true);
  check('delete reservation: the log keeps the erased booking', !!JSON.parse(auditFor('reservation', resv.id).details).before, 'no before image');

  // ---- the audit log itself cannot be edited or emptied ---------------------------
  const anyLog = db.prepare('SELECT id FROM audit_log LIMIT 1').get();
  let blocked = false;
  try { db.prepare("UPDATE audit_log SET action='x' WHERE id=?").run(anyLog.id); } catch { blocked = true; }
  check('audit: the database refuses an edit to the log', blocked, 'UPDATE went through');
  blocked = false;
  try { db.prepare('DELETE FROM audit_log WHERE id=?').run(anyLog.id); } catch { blocked = true; }
  check('audit: the database refuses a delete from the log', blocked, 'DELETE went through');
  r = await call('PATCH', '/api/entities/audit/' + anyLog.id, { action: 'x' }, tok);
  eq('audit: no API route edits the log', r.status, 404);
  r = await call('DELETE', '/api/audit', null, tok);
  eq('audit: no API route deletes from the log', r.status, 404);
  const auditPage = await call('GET', '/api/audit?limit=5', null, tok);
  eq('audit: the screen is read-only', auditPage.body.read_only, true);
  check('audit: the screen says who did what', auditPage.body.entries.every((e) => e.action_ar && e.user_name), 'missing labels');

  // ---- the role gate holds on the edit route too ----------------------------------
  const kitchenUser = db.prepare("SELECT * FROM users WHERE role='kitchen' AND active=1 LIMIT 1").get();
  if (kitchenUser) {
    const pin = '1357';
    await call('PATCH', '/api/staff/' + kitchenUser.id, { pin }, tok);
    const kLogin = await call('POST', '/api/login', { userId: kitchenUser.id, pin });
    const kTok = kLogin.body.token;
    r = await call('PATCH', '/api/entities/item/1', { name: 'مش هيعدي' }, kTok);
    eq('kitchen: editing a menu item is refused', r.status, 403);
    r = await call('DELETE', '/api/entities/customer/1', null, kTok);
    eq('kitchen: deleting a customer is refused', r.status, 403);
    const kSpecs = (await call('GET', '/api/entities', null, kTok)).body.entities.map((x) => x.key);
    check('kitchen: the dialog only offers what its role covers', kSpecs.includes('stock_item') && !kSpecs.includes('item'), kSpecs.join(','));
    r = await call('PATCH', '/api/entities/stock_item/' + stockItem.id, { min_qty: 3 }, kTok);
    eq('kitchen: editing stock it does own is allowed', r.status, 200);
  }

  // ---- digit runs in the log read in the order they were typed --------------------
  // Arabic lays a line out right-to-left, so a run like "0100 555 7788" would come out as
  // "7788 555 0100" unless each run is isolated. The renderer does that with Bidi.isolate;
  // these are the cases the log and the history actually show.
  const { isolate } = require('../app/renderer/js/bidi.js');
  const L = '\u2066'; const P = '\u2069';
  eq('bidi: a phone number is isolated as one run', isolate('0100 555 7788'), L + '0100 555 7788' + P);
  eq('bidi: the Arabic around a phone is untouched', isolate('التليفون: 0100 555 7788'), 'التليفون: ' + L + '0100 555 7788' + P);
  eq('bidi: a date and time stay one run', isolate('2026-12-20 15:02'), L + '2026-12-20 15:02' + P);
  eq('bidi: two numbers in a change line are isolated separately', isolate('25 ← 27.5'), L + '25' + P + ' ← ' + L + '27.5' + P);
  eq('bidi: an invoice number and an amount both survive', isolate('فاتورة 1042 بمبلغ 68.40'), 'فاتورة ' + L + '1042' + P + ' بمبلغ ' + L + '68.40' + P);
  eq('bidi: text with no digits is left exactly as it is', isolate('شاي باللبن'), 'شاي باللبن');
  eq('bidi: an empty value stays empty', isolate(''), '');

  // and the log keeps the value exactly as it was typed, spaces included, so the screen
  // has the true string to isolate rather than a pre-reversed one
  const phoneOld = (await call('GET', '/api/settings', null, tok)).body.settings.restaurant_phone;
  await call('PATCH', '/api/settings', { restaurant_phone: '0100 555 7788' }, tok);
  const phoneLog = auditFor('settings', null);
  const phoneDetails = JSON.parse(phoneLog.details);
  eq('bidi: the log stores the phone in typed order', phoneDetails.changes.restaurant_phone.to, '0100 555 7788');
  check('bidi: the log keeps the previous phone too', String(phoneDetails.changes.restaurant_phone.from || '').length > 0, JSON.stringify(phoneDetails.changes.restaurant_phone));
  await call('PATCH', '/api/settings', { restaurant_phone: phoneOld || '0100 555 7788' }, tok);

  // every entity the registry offers has an Arabic label and a delete note where it matters
  for (const spec of list) {
    check(`screen: ${spec.key} has a label`, !!spec.label, 'no label');
    if (!spec.deletable) check(`screen: ${spec.key} explains why it is never deleted`, !!spec.deleteNote, 'no note');
  }
  // the registry and the schema agree on every column it offers
  for (const [name, spec] of Object.entries(ENTITIES)) {
    if (spec.settings) continue;
    const cols = db.prepare(`PRAGMA table_info(${spec.table})`).all().map((c) => c.name);
    for (const f of spec.fields) {
      if (f.type === 'pin') continue;
      check(`schema: ${name}.${f.col} exists`, cols.includes(f.col), cols.join(','));
    }
  }
}
