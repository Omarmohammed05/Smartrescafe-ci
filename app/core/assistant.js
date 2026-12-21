'use strict';
// The in-app assistant: a photo of a supplier invoice becomes a purchase the user confirms.
//
// The app never holds a provider key. It sends the photo and the question to the licence
// relay, which adds the key and enforces the shop's daily allowance. What comes back is a
// proposal, never a write: nothing reaches the database until the user approves the summary.
const { getSetting, setSetting, nowLocal, r2 } = require('./db');
const license = require('./license');
const dashboard = require('./dashboard');

function relayUrl(db) {
  return String(getSetting(db, 'license_relay_url', '') || '').replace(/\/+$/, '');
}

async function post(url, body) {
  let r;
  try {
    r = await fetch(url, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body || {}), signal: AbortSignal.timeout(25000),
    });
  } catch (e) {
    throw new Error('مش قادر أوصل للسيرفر — اتأكد من النت');
  }
  const out = await r.json().catch(() => ({}));
  return { status: r.status, body: out };
}

// The photo the shop takes carries its own metadata (where it was taken, on what, when). Only
// the pixels are sent: the renderer hands us a canvas re-encode, and this strips any data-url
// prefix so nothing but base64 image data leaves the machine.
function cleanImage(dataUrl) {
  const s = String(dataUrl || '');
  const comma = s.indexOf(',');
  const base64 = comma === -1 ? s : s.slice(comma + 1);
  return base64.replace(/[^A-Za-z0-9+/=]/g, '');
}

async function ask(db, { prompt, image, mime } = {}) {
  const url = relayUrl(db);
  if (!url) throw new Error('مفيش رابط سيرفر — المساعد محتاج الاتصال');
  if (!getSetting(db, 'assistant_enabled', true)) throw new Error('المساعد مقفول من الإعدادات');
  const creds = { device: license.deviceCode(), secret: dashboard.secret(db) };
  const out = await post(url + '/api/assistant/ask', { ...creds, prompt: String(prompt || '').slice(0, 2000), image: cleanImage(image), mime: mime || 'image/jpeg' });
  if (out.status !== 200) throw new Error(out.body.error || 'المساعد مش راد');
  const text = String(out.body.text || '');
  let proposal = null;
  try {
    const json = text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1);
    proposal = JSON.parse(json);
  } catch { proposal = { kind: 'answer', answer: text }; }
  setSetting(db, 'assistant_last_at', nowLocal());
  return { proposal, used: out.body.used || null, limit: out.body.limit || null };
}

// How much of the shop's daily allowance is gone. The relay owns the counter; the app only asks.
async function usage(db) {
  const url = relayUrl(db);
  if (!url) return { used: null, limit: null, off: true };
  const creds = { device: license.deviceCode(), secret: dashboard.secret(db) };
  const qs = new URLSearchParams(creds).toString();
  let r;
  try { r = await fetch(url + '/api/assistant/usage?' + qs, { signal: AbortSignal.timeout(8000) }); }
  catch (e) { throw new Error('مش قادر أوصل للسيرفر — اتأكد من النت'); }
  const out = await r.json().catch(() => ({}));
  if (r.status !== 200) throw new Error(out.error || 'مش قادر أقرأ العداد');
  return { used: out.used, limit: out.limit, day: out.day };
}

// Turning the approved proposal into rows. Everything goes through the same tables the screens
// use, and the audit log records that it came from the assistant.
function apply(db, userId, proposal, audit, userName) {
  if (!proposal || typeof proposal !== 'object') throw new Error('مفيش حاجة نعتمدها');
  const kind = String(proposal.kind || 'answer');
  if (kind === 'answer') throw new Error('الرد ده مش بيتحول لفاتورة');

  if (kind === 'purchase') {
    const lines = Array.isArray(proposal.lines) ? proposal.lines.filter((l) => l && l.name) : [];
    if (!lines.length) throw new Error('الفاتورة مفيهاش بنود');
    const tx = db.transaction(() => {
      let supplierId = null;
      const supplier = String(proposal.supplier || '').trim();
      if (supplier) {
        const found = db.prepare('SELECT id FROM suppliers WHERE name=? COLLATE NOCASE').get(supplier);
        supplierId = found ? found.id : db.prepare('INSERT INTO suppliers(name) VALUES(?)').run(supplier).lastInsertRowid;
      }
      const total = r2(lines.reduce((s, l) => s + (Number(l.qty) || 0) * (Number(l.price) || 0), 0));
      const id = db.prepare('INSERT INTO purchases(supplier_id,at,total,status,notes,user_id,invoice_no) VALUES(?,?,?,?,?,?,?)')
        .run(supplierId, proposal.date || nowLocal(), total, 'received',
          'من المساعد — باعتماد ' + (userName || 'المستخدم'), userId || null,
          String(proposal.invoice_no || '').slice(0, 40) || null).lastInsertRowid;
      const made = [];
      for (const l of lines) {
        const name = String(l.name).trim().slice(0, 90);
        const qty = Number(l.qty) || 0;
        const price = Number(l.price ?? l.unit_cost) || 0;
        // A supplier invoice lists materials. Each line lands on a stock item: the one with the
        // same name, or a new one, so the stock and the recipe costs move with the purchase.
        let st = db.prepare('SELECT id, name FROM stock_items WHERE name=? COLLATE NOCASE').get(name);
        if (!st) {
          const unit = String(l.unit || '').trim().slice(0, 12) || 'كجم';
          const sid = db.prepare('INSERT INTO stock_items(name,unit,qty,cost) VALUES(?,?,?,?)')
            .run(name, unit, 0, price).lastInsertRowid;
          st = { id: sid, name, created: true };
          made.push(name);
        }
        db.prepare('INSERT INTO purchase_items(purchase_id,stock_item_id,qty,unit_cost) VALUES(?,?,?,?)')
          .run(id, st.id, qty, price);
        db.prepare('UPDATE stock_items SET qty=qty+?, cost=? WHERE id=?').run(qty, price, st.id);
        db.prepare('INSERT INTO stock_moves(stock_item_id,qty,kind,ref,user_id,at) VALUES(?,?,?,?,?,?)')
          .run(st.id, qty, 'purchase', 'purchase:' + id, userId || null, nowLocal());
      }
      return { id, total, made };
    });
    const done = tx();
    if (audit) audit(db, userId, 'purchase_create', 'purchase', done.id, { source: 'assistant', lines: lines.length, new_materials: done.made });
    return { kind: 'purchase', id: done.id, total: done.total, lines: lines.length, new_materials: done.made };
  }

  if (kind === 'items') {
    const lines = Array.isArray(proposal.lines) ? proposal.lines.filter((l) => l && l.name) : [];
    if (!lines.length) throw new Error('مفيش أصناف نضيفها');
    const made = [];
    for (const l of lines) {
      const id = db.prepare('INSERT INTO items(name,price,cost) VALUES(?,?,?)')
        .run(String(l.name).slice(0, 90), Number(l.price) || 0, 0).lastInsertRowid;
      made.push(id);
    }
    if (audit) audit(db, userId, 'item_create', 'item', made[0] || null, { source: 'assistant', count: made.length });
    return { kind: 'items', ids: made };
  }

  throw new Error('نوع الرد مش معروف');
}

module.exports = { ask, apply, cleanImage, usage };
