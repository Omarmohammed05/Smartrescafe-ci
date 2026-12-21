// The assistant: the relay side (key held there, quota enforced) and the app side (a proposal
// becomes a purchase only when the user approves it).
import crypto from 'node:crypto';
import { assistantRoute, ASSISTANT_PER_LICENCE_DAY } from '../relay/core.mjs';
import { openDb, setSetting, getSetting } from '../app/core/db.js';
import { seed } from '../app/core/seed.js';
import * as assistant from '../app/core/assistant.js';

const hash = async (v) => crypto.createHash('sha256').update(String(v)).digest('hex');

function memoryStore() {
  const m = new Map();
  return {
    async get(t, k) { return m.get(t + ':' + k) || null; },
    async put(t, k, v) { m.set(t + ':' + k, v); },
    async del(t, k) { m.delete(t + ':' + k); },
    async list(t) { return [...m.entries()].filter(([k]) => k.startsWith(t + ':')).map(([, v]) => v); },
  };
}

export async function assistantSuite({ eq, check, call, tok }) {
  // ---- the relay
  const store = memoryStore();
  // devices belong to licences: SHOP-1 and SHOP-1B share one licence, SHOP-2 has its own
  const LICENCES = { 'SHOP-1': 'lic-a', 'SHOP-1B': 'lic-a', 'SHOP-2': 'lic-b' };
  const shopOf = async (b) => {
    const device = b && b.device;
    if (!device || !LICENCES[device]) return null;
    return { device, licence: LICENCES[device] };
  };
  const route = (path, method, body = {}, now) => assistantRoute({ store, hash, path, method, body, shopOf, now });

  eq('assistant: asking without a registered shop is refused', (await route('/api/assistant/ask', 'POST', { prompt: 'x' })).status, 401);
  const stub = await route('/api/assistant/ask', 'POST', { device: 'SHOP-1', prompt: 'اقرأ الفاتورة' });
  eq('assistant: the stub answers while no provider is wired', stub.status, 200);
  eq('assistant: and says so plainly', stub.body.stub, true);
  eq('assistant: the first question counts one', stub.body.used, 1);
  const usage = await route('/api/assistant/usage', 'GET', { device: 'SHOP-1' });
  eq('assistant: usage reports what is left of the day', usage.body.limit, ASSISTANT_PER_LICENCE_DAY);
  eq('assistant: the licence starts the day at 30', ASSISTANT_PER_LICENCE_DAY, 30);

  // a second device on the same licence shares the same 30
  const secondDevice = await route('/api/assistant/ask', 'POST', { device: 'SHOP-1B', prompt: 'x' });
  eq('assistant: a second device on the licence counts against the same 30', secondDevice.body.used, 2);
  eq('assistant: and sees the same limit', secondDevice.body.limit, 30);
  const usageB = await route('/api/assistant/usage', 'GET', { device: 'SHOP-1B' });
  eq('assistant: the second device reads the licence count', usageB.body.used, 2);

  // the licence is the unit, not the device: one licence running out leaves the other alone
  for (let i = 2; i < ASSISTANT_PER_LICENCE_DAY; i++) await route('/api/assistant/ask', 'POST', { device: i % 2 ? 'SHOP-1' : 'SHOP-1B', prompt: 'x' });
  const over = await route('/api/assistant/ask', 'POST', { device: 'SHOP-1', prompt: 'x' });
  eq('assistant: the 30 stops the licence', over.status, 429);
  eq('assistant: and says how many were used', over.body.used, 30);
  const overB = await route('/api/assistant/ask', 'POST', { device: 'SHOP-1B', prompt: 'x' });
  eq('assistant: the second device on that licence is refused too', overB.status, 429);
  const otherLicence = await route('/api/assistant/ask', 'POST', { device: 'SHOP-2', prompt: 'x' });
  eq('assistant: a different licence still has its own 30', otherLicence.status, 200);
  eq('assistant: and starts at one', otherLicence.body.used, 1);

  // tomorrow the counter starts again
  const tomorrow = new Date(Date.now() + 24 * 3600e3);
  const reset = await route('/api/assistant/usage', 'GET', { device: 'SHOP-1' }, tomorrow);
  eq('assistant: the count resets the next day', reset.body.used, 0);
  const nextAsk = await route('/api/assistant/ask', 'POST', { device: 'SHOP-1', prompt: 'x' }, tomorrow);
  eq('assistant: and the licence can ask again', nextAsk.status, 200);

  // a photo is checked before it costs the key anything
  const big = await route('/api/assistant/ask', 'POST', { device: 'SHOP-2', image: 'A'.repeat(4_000_001) });
  eq('assistant: a photo is refused before it counts against the licence', (await route('/api/assistant/usage', 'GET', { device: 'SHOP-2' })).body.used, 1);
  eq('assistant: an oversized photo is refused', big.status, 400);

  // ---- the app side
  const db = openDb(':memory:');
  seed(db);
  const milk = db.prepare('SELECT qty FROM stock_items WHERE name=?').get('لبن').qty;
  const proposal = {
    kind: 'purchase', supplier: 'شركة الألبان', date: '2026-12-21', total: 0,
    lines: [{ name: 'لبن', qty: 10, unit: 'كرتونة', price: 25 }, { name: 'سكر', qty: 5, price: 40 }],
  };
  const applied = assistant.apply(db, 1, proposal, () => {});
  eq('assistant: an approved invoice becomes a purchase', applied.kind, 'purchase');
  eq('assistant: with the total the lines add up to', applied.total, 450);
  eq('assistant: the purchase has its lines', db.prepare('SELECT COUNT(*) c FROM purchase_items WHERE purchase_id=?').get(applied.id).c, 2);
  eq('assistant: each invoice line lands on a stock item', db.prepare('SELECT COUNT(*) c FROM stock_items WHERE name IN (?,?)').get('لبن', 'سكر').c, 2);
  eq('assistant: the stock goes up by what the invoice says', db.prepare('SELECT qty FROM stock_items WHERE name=?').get('لبن').qty, milk + 10);
  eq('assistant: and the material cost follows the invoice', db.prepare('SELECT cost FROM stock_items WHERE name=?').get('لبن').cost, 25);
  eq('assistant: the movement is on record', db.prepare("SELECT COUNT(*) c FROM stock_moves WHERE kind='purchase'").get().c, 2);
  eq('assistant: the supplier is created when it is new', db.prepare('SELECT COUNT(*) c FROM suppliers WHERE name=?').get('شركة الألبان').c, 1);
  const second = assistant.apply(db, 1, proposal, () => {});
  eq('assistant: the same supplier is reused, not duplicated', db.prepare('SELECT COUNT(*) c FROM suppliers WHERE name=?').get('شركة الألبان').c, 1);
  eq('assistant: a known material is reused, not duplicated', db.prepare('SELECT COUNT(*) c FROM stock_items WHERE name=?').get('لبن').c, 1);
  eq('assistant: the second invoice stacks on the stock', db.prepare('SELECT qty FROM stock_items WHERE name=?').get('لبن').qty, milk + 20);
  check('assistant: two approvals make two purchases', second.id !== applied.id, 'same purchase reused');

  eq('assistant: a plain answer is never turned into a purchase',
    (() => { try { assistant.apply(db, 1, { kind: 'answer', answer: 'أهلاً' }, () => {}); return false; } catch { return true; } })(), true);
  eq('assistant: an empty invoice is refused',
    (() => { try { assistant.apply(db, 1, { kind: 'purchase', lines: [] }, () => {}); return false; } catch { return true; } })(), true);

  // items from a price list
  const itemsApplied = assistant.apply(db, 1, { kind: 'items', lines: [{ name: 'صنف جديد', price: 30 }] }, () => {});
  eq('assistant: a price list becomes items', itemsApplied.kind, 'items');
  eq('assistant: the item is on the menu', db.prepare('SELECT COUNT(*) c FROM items WHERE name=?').get('صنف جديد').c, 1);

  // the photo leaves the machine with nothing but pixels
  eq('assistant: the image data-url prefix is stripped', assistant.cleanImage('data:image/jpeg;base64,AAAA'), 'AAAA');
  eq('assistant: and anything that is not image data goes too', assistant.cleanImage('data:image/png;base64,AA{{BB'), 'AABB');

  // ---- through the app's own API: the proposal is not written until it is approved
  setSetting(db, 'license_relay_url', '');
  const before = (await call('GET', '/api/purchases', null, tok)).body.purchases.length;
  const askFail = await call('POST', '/api/assistant/ask', { prompt: 'اقرأ' }, tok);
  check('assistant: with no relay configured the app says so instead of writing', askFail.status === 400 && /سيرفر/.test(askFail.body.error || ''), JSON.stringify(askFail.body));
  const after = (await call('GET', '/api/purchases', null, tok)).body.purchases.length;
  eq('assistant: asking wrote nothing', after, before);
  const applyRes = await call('POST', '/api/assistant/apply', { proposal: { kind: 'purchase', lines: [{ name: 'بند', qty: 1, price: 10 }] } }, tok);
  eq('assistant: approving writes it', applyRes.status, 200);
  eq('assistant: and the purchase is there', (await call('GET', '/api/purchases', null, tok)).body.purchases.length, before + 1);
}
