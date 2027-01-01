'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { getSetting, setSetting, audit, verifyPin, hashPin, nextOrderNumber, r2, nowLocal, permsOf, can, PERMS } = require('../core/db');
const license = require('../core/license');
const relay = require('../core/relay');
const itemImport = require('../core/import');
const receipt = require('../core/receipt');
const receiptDesign = require('../core/receipt-design');
const lan = require('../core/lan');
const printService = require('../core/print/service');
const { recalc } = require('../core/orders');
const entities = require('../core/entities');
const dash = require('../core/dashboard');
const tunnel = require('../core/tunnel');
const restore = require('../core/restore');

const VERSION = require('../../package.json').version;
const RENDERER = path.join(__dirname, '..', 'renderer');


// A copy of everything the shop has, made by the program itself before anything destructive.
// The name carries the shop's name and the minute, so a file found later says whose shop it is
// and when it was taken; the copy is opened again before it is trusted, because a backup that
// does not open is worse than none at all.
function autoBackup(db, dataDir, tag) {
  const Database = require('better-sqlite3');
  const dir = path.join(dataDir || path.join(process.cwd(), 'data'), 'backups');
  fs.mkdirSync(dir, { recursive: true });
  const shop = String(getSetting(db, 'restaurant_name', '') || '').trim()
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  const name = 'smartrescafe' + (shop ? '-' + shop : '') + '-' + tag + '-' + nowLocal().replace(/[: ]/g, '-') + '.db';
  const file = path.join(dir, name);
  try { db.prepare('VACUUM INTO ?').run(file); }
  catch {
    // WAL mode: the database and its two side files together are what makes a usable copy
    fs.copyFileSync(db.name, file);
    for (const ext of ['-wal', '-shm']) if (fs.existsSync(db.name + ext)) fs.copyFileSync(db.name + ext, file + ext);
  }
  const probe = new Database(file, { readonly: true });
  try {
    const tables = probe.prepare("SELECT COUNT(*) c FROM sqlite_master WHERE type='table'").get().c;
    if (!tables) throw new Error('النسخة طلعت فاضية');
  } finally { probe.close(); }
  return { file: name, dir, bytes: fs.statSync(file).size, at: nowLocal() };
}

// Which permission a route needs. Reads stay open where the screen is the gate (a waiter
// has to see the menu to sell); writes are checked by the module they change.
function permFor(method, p) {
  const write = !['GET', 'HEAD'].includes(method);
  if (p.startsWith('/api/license')) return 'license';
  if (p.startsWith('/api/backup')) return 'backup';
  if (p.startsWith('/api/restore')) return 'backup';
  if (p.startsWith('/api/notify')) return null;
  if (p === '/api/settings') return write ? 'settings' : null;
  if (p.startsWith('/api/roles')) return 'staff';
  if (p.startsWith('/api/staff') || p.startsWith('/api/users')) return write ? 'staff' : null;
  if (p.startsWith('/api/reports')) return 'reports';
  if (p.startsWith('/api/invoices')) return 'reports';
  if (p.startsWith('/api/closings')) return write ? 'closing' : 'reports';
  if (p.startsWith('/api/profit')) return 'profit';
  if (p.startsWith('/api/customers')) return 'customers';
  if (p === '/api/dashboard' || p.startsWith('/api/dashboard/list')) return null;
  if (p.startsWith('/api/complaints')) return 'customers';
  if (p.startsWith('/api/calls') || p.startsWith('/api/callcenter')) return 'customers';
  if (p.startsWith('/api/receipt-design')) return 'settings';
  if (p.startsWith('/api/devices')) return 'settings';
  if (p.startsWith('/api/lan')) return 'settings';
  // the edit dialog asks for the whole registry and then checks each record's own permission
  if (p.startsWith('/api/entities')) return null;
  if (p.startsWith('/api/audit')) return 'settings';
  if (p.startsWith('/api/dashboard-phone')) return 'settings';
  if (p.startsWith('/api/remote')) return 'settings';
  if (p.startsWith('/api/branch')) return 'settings';
  // asking is open to any signed-in user; what an answer may write is checked when it is approved
  if (p.startsWith('/api/assistant/ask')) return null;
  if (p.startsWith('/api/assistant/apply')) return null;
  if (p === '/api/pair' || p === '/pair') return null;
  if (p.startsWith('/api/expenses')) return write ? 'closing' : null;
  if (p.startsWith('/api/zones') || p.startsWith('/api/drivers')) return 'delivery';
  if (p.startsWith('/api/reservations')) return 'reservations';
  if (p.startsWith('/api/suppliers') || p.startsWith('/api/purchases')) return 'purchases';
  if (p.startsWith('/api/stock')) return write ? 'stock' : null;
  if (p.startsWith('/api/items') || p.startsWith('/api/categories') || p.startsWith('/api/menu')
    || p.startsWith('/api/modifier')) return write ? 'menu' : null;
  if (p.startsWith('/api/kitchen')) return 'kitchen';
  if (/\/discount$/.test(p)) return 'discount';
  if (/\/void$/.test(p)) return 'void';
  if (p.startsWith('/api/order-items') && write) return 'void';
  return null;
}


// The audit screen reads in Arabic: every row says who, when, on what, and which fields
// moved from which value to which.
const ACTION_AR = {
  login: 'دخول', login_failed: 'محاولة دخول فاشلة', logout: 'خروج',
  order_pay: 'دفع', order_void: 'إلغاء طلب', order_item_void: 'إلغاء سطر', order_open: 'فتح طلب',
  order_update: 'تعديل طلب', order_print: 'طباعة', print: 'طباعة', print_test: 'طباعة تجربة',
  license_activated: 'تفعيل ترخيص', settings_update: 'تعديل إعدادات', backup: 'نسخة احتياطية',
  device_update: 'تعديل جهاز', device_revoke: 'خروج جهاز', receipt_design: 'تعديل تصميم الفاتورة',
  reservation_status: 'تغيير حالة حجز', customer_move: 'حركة عميل', stock_move: 'حركة مخزون',
  items_import: 'استيراد أصناف', user_role: 'تغيير دور موظف',
};
function actionAr(action) {
  if (ACTION_AR[action]) return ACTION_AR[action];
  if (/_create$/.test(action)) return 'إضافة';
  if (/_update$/.test(action)) return 'تعديل';
  if (/_archive$/.test(action)) return 'أرشفة';
  if (/_delete$/.test(action)) return 'حذف';
  return action;
}
function auditRow(a, entityName) {
  let details = null;
  try { details = a.details ? JSON.parse(a.details) : null; } catch { details = a.details; }
  const changes = details && details.changes ? details.changes : null;
  const spec = entities.ENTITIES[entityName];
  const COMMON = { id: 'المعرّف', created_at: 'تاريخ الإنشاء', updated_at: 'آخر تعديل', active: 'ظاهر', user_id: 'المستخدم', at: 'الوقت' };
  const labelOf = (k) => {
    const f = spec && spec.fields.find((x) => x.col === k);
    return (f && f.label) || COMMON[k] || k;
  };
  const fields = changes ? Object.keys(changes).map((k) => ({ col: k, label: labelOf(k), from: changes[k].from, to: changes[k].to })) : [];
  const label = (entities.ENTITIES[entityName] || {}).label || entityName || '';
  // an archive or a delete keeps the record as it was: show that as readable rows, not JSON
  let beforeRows = [];
  let note = '';
  if (details && typeof details === 'object' && details.before) {
    let snap = details.before;
    if (typeof snap === 'string') { try { snap = JSON.parse(snap); } catch { snap = null; } }
    if (snap && typeof snap === 'object') {
      beforeRows = Object.keys(snap).slice(0, 40).map((k) => ({ col: k, label: labelOf(k), value: snap[k] }));
    }
    note = details.note || '';
  }
  return {
    id: a.id, at: a.at, user_id: a.user_id, user_name: a.user_name || 'النظام',
    action: a.action, action_ar: actionAr(a.action),
    entity: a.entity, entity_label: label, entity_id: a.entity_id,
    changes: fields, before: beforeRows, note, details: changes ? null : details,
  };
}

function cookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

// A request that arrived through the Cloudflare tunnel carries Cloudflare's own headers. The
// shop only answers those when the device paired with a code from the settings screen, and
// the owner can cut any paired device off from the same screen.
const PAIR_HTML = `<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>ربط الجهاز</title>
<style>body{font-family:-apple-system,Tahoma,Arial,sans-serif;background:#F4F5F8;margin:0;padding:34px 18px;color:#111827}
.card{max-width:380px;margin:0 auto;background:#fff;border-radius:14px;padding:20px;box-shadow:0 1px 3px rgba(16,24,40,.08)}
h1{font-size:18px;margin:0 0 8px}p{color:#6B7280;font-size:13px;line-height:1.7;margin:0 0 16px}
input{width:100%;font-size:28px;letter-spacing:10px;text-align:center;padding:12px;border:1px solid #D9DCE6;border-radius:10px;direction:ltr;font-weight:800}
button{width:100%;margin-top:12px;background:#2E9E5B;color:#fff;border:none;border-radius:10px;padding:13px;font-size:15px;font-weight:800}
.err{background:#FDECEC;color:#B4242B;border-radius:8px;padding:9px;font-size:12.5px;margin-top:10px}</style>
<div class="card"><h1>ربط الجهاز بالمحل</h1>
<p>افتح البرنامج على جهاز الكاشير ← الإعدادات ← الوصول من بره، وهات الكود الستة أرقام.</p>
<input id="c" inputmode="numeric" maxlength="6" placeholder="000000">
<button id="go">ربط</button><div id="m"></div></div>
<script>
document.getElementById('go').onclick = async () => {
  const code = document.getElementById('c').value.replace(/\D/g,'');
  const r = await fetch('/api/pair', { method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({ code, name: navigator.platform || 'جهاز' }) });
  const d = await r.json().catch(() => ({}));
  if (d.ok) location.href = '/';
  else document.getElementById('m').innerHTML = '<div class="err">' + (d.error || 'الكود غلط') + '</div>';
};
</script></html>`;

function json(res, code, body) {
  const data = JSON.stringify(body);
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(data);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (c) => { raw += c; if (raw.length > 2e6) req.destroy(); });
    req.on('end', () => {
      if (!raw) return resolve({});
      try { resolve(JSON.parse(raw)); } catch { reject(new Error('JSON غير صالح')); }
    });
    req.on('error', reject);
  });
}

const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };

function serveStatic(req, res, urlPath) {
  const rel = urlPath === '/' ? '/index.html' : urlPath;
  const file = path.join(RENDERER, path.normalize(rel).replace(/^([/\\])+/, ''));
  if (!file.startsWith(RENDERER)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(buf);
  });
}

function orderFull(db, orderId) {
  const o = db.prepare(`SELECT o.*, t.name AS table_name, u.name AS cashier_name, w.name AS waiter_name,
      d.name AS driver_name, z.name AS zone_name
    FROM orders o LEFT JOIN tables t ON t.id=o.table_id LEFT JOIN users u ON u.id=o.cashier_id
    LEFT JOIN users w ON w.id=o.waiter_id LEFT JOIN drivers d ON d.id=o.driver_id
    LEFT JOIN zones z ON z.id=o.zone_id WHERE o.id=?`).get(orderId);
  if (!o) return null;
  o.items = db.prepare(`SELECT oi.*, COALESCE(i.unit,'حبة') unit, COALESCE(i.weighed,0) weighed
      FROM order_items oi LEFT JOIN items i ON i.id=oi.item_id WHERE oi.order_id=? ORDER BY oi.id`).all(orderId)
    .map((i) => ({ ...i, modifiers: i.modifiers ? JSON.parse(i.modifiers) : [] }));
  o.payments = db.prepare('SELECT * FROM payments WHERE order_id=? ORDER BY id').all(orderId);
  return o;
}


function hasRecipe(db, itemId) {
  return db.prepare('SELECT COUNT(*) c FROM recipes WHERE item_id=?').get(itemId).c > 0;
}

function recipeCost(db, itemId) {
  const rows = db.prepare(`SELECT r.qty, s.cost FROM recipes r JOIN stock_items s ON s.id=r.stock_item_id WHERE r.item_id=?`).all(itemId);
  return r2(rows.reduce((a, b) => a + Number(b.qty) * Number(b.cost), 0));
}

function recipeReport(db, itemId) {
  const item = db.prepare('SELECT * FROM items WHERE id=?').get(itemId);
  const lines = db.prepare(`SELECT r.id, r.stock_item_id, r.qty, s.name, s.unit, s.cost, s.qty AS on_hand
    FROM recipes r JOIN stock_items s ON s.id=r.stock_item_id WHERE r.item_id=? ORDER BY r.id`).all(itemId);
  const fromRecipe = r2(lines.reduce((a, b) => a + Number(b.qty) * Number(b.cost), 0));
  const cost = lines.length ? fromRecipe : Number(item.cost || 0);
  const price = Number(item.price || 0);
  const profit = r2(price - cost);
  const stockItems = db.prepare('SELECT id,name,unit,cost,qty FROM stock_items WHERE active=1 ORDER BY name').all();
  return {
    item: { id: item.id, name: item.name, price, cost: Number(item.cost || 0) },
    lines: lines.map((l) => ({ ...l, line_cost: r2(Number(l.qty) * Number(l.cost)) })),
    computed_cost: cost, profit, margin: price ? Math.round((profit / price) * 1000) / 10 : 0,
    portions_left: lines.length ? Math.floor(Math.min(...lines.map((l) => (Number(l.on_hand) / Number(l.qty))))) : null,
    stock_items: stockItems,
  };
}

function recalcAllCosts(db) {
  for (const it of db.prepare('SELECT id FROM items').all()) {
    if (hasRecipe(db, it.id)) db.prepare('UPDATE items SET cost=? WHERE id=?').run(recipeCost(db, it.id), it.id);
  }
}

// A paid order consumes its recipes: stock goes down and the move is recorded, so the
// stock count and the profit figure come from the same numbers.
function consumeStock(db, orderId, userId) {
  const lines = db.prepare("SELECT * FROM order_items WHERE order_id=? AND status<>'void'").all(orderId);
  let moved = 0;
  for (const line of lines) {
    const rec = db.prepare(`SELECT r.qty, r.stock_item_id FROM recipes r WHERE r.item_id=?`).all(line.item_id);
    for (const r of rec) {
      const take = r2(Number(r.qty) * Number(line.qty));
      if (take <= 0) continue;
      db.prepare('UPDATE stock_items SET qty=qty-? WHERE id=?').run(take, r.stock_item_id);
      db.prepare('INSERT INTO stock_moves(stock_item_id,qty,kind,ref,user_id,at) VALUES(?,?,?,?,?,?)')
        .run(r.stock_item_id, -take, 'sale', 'order:' + orderId, userId, nowLocal());
      moved++;
    }
  }
  return moved;
}
function money2(n) { return (Math.round((Number(n) || 0) * 100) / 100).toFixed(2); }

function safeJson(s) { try { return JSON.parse(s); } catch { return null; } }

function rangeOf(url) {
  const day = nowLocal().slice(0, 10);
  const from = url.searchParams.get('from') || day + ' 00:00:00';
  const to = url.searchParams.get('to') || nowLocal();
  return { from, to };
}

function reportSummary(db, range, shiftId = null) {
  // A shift closing is scoped by order.shift_id; a date report is scoped by clock time.
  // Attribution by shift_id keeps payments made in the same second the shift opened in the right bucket.
  const where = shiftId ? 'shift_id = ?' : 'closed_at BETWEEN ? AND ?';
  const args = shiftId ? [shiftId] : [range.from, range.to];
  const paid = db.prepare(`SELECT * FROM orders WHERE status='paid' AND ${where}`).all(...args);
  const gross = r2(paid.reduce((a, o) => a + Number(o.subtotal), 0));
  const discount = r2(paid.reduce((a, o) => a + Number(o.discount), 0));
  const service = r2(paid.reduce((a, o) => a + Number(o.service_total), 0));
  const tax = r2(paid.reduce((a, o) => a + Number(o.tax_total), 0));
  const total = r2(paid.reduce((a, o) => a + Number(o.total), 0));
  const by_method = db.prepare(`SELECT p.method, SUM(p.amount) amount FROM payments p JOIN orders o ON o.id=p.order_id
    WHERE o.status='paid' AND o.${where} GROUP BY p.method`).all(...args)
    .map((m) => ({ method: m.method, amount: r2(m.amount) }));
  const by_type = db.prepare(`SELECT type, COUNT(*) orders, SUM(total) total FROM orders
    WHERE status='paid' AND ${where} GROUP BY type`).all(...args)
    .map((t) => ({ type: t.type, orders: t.orders, total: r2(t.total) }));
  const voidWhere = shiftId ? 'shift_id = ?' : 'created_at BETWEEN ? AND ?';
  const voids = db.prepare(`SELECT COUNT(*) c FROM orders WHERE status='void' AND ${voidWhere}`).get(...args).c;
  return {
    from: range.from, to: range.to,
    orders: paid.length, guests: paid.reduce((a, o) => a + Number(o.guests || 0), 0),
    gross, discount, service, tax, total, voids,
    avg_ticket: paid.length ? r2(total / paid.length) : 0,
    by_method, by_type,
  };
}

// Cash actually taken on one shift. Attribution is by order.shift_id, not by clock time,
// so a payment made in the same second the shift opened still lands in the right drawer.
function shiftCash(db, shift) {
  const s = db.prepare(`SELECT COALESCE(SUM(p.amount),0) s FROM payments p JOIN orders o ON o.id=p.order_id
    WHERE o.shift_id=? AND o.status='paid' AND p.method='cash'`).get(shift.id).s;
  return r2(Number(s));
}

function reportItems(db, range) {
  const rows = db.prepare(`SELECT oi.item_id, oi.name, SUM(oi.qty) qty, SUM(oi.line_total) revenue
    FROM order_items oi JOIN orders o ON o.id=oi.order_id
    WHERE o.status='paid' AND oi.status<>'void' AND o.closed_at BETWEEN ? AND ?
    GROUP BY oi.item_id, oi.name ORDER BY revenue DESC`).all(range.from, range.to);
  const items = rows.map((r) => {
    const it = db.prepare('SELECT cost FROM items WHERE id=?').get(r.item_id) || { cost: 0 };
    const cost = r2(Number(it.cost || 0) * Number(r.qty));
    const revenue = r2(r.revenue);
    return { item_id: r.item_id, name: r.name, qty: Number(r.qty), revenue, cost, profit: r2(revenue - cost),
      margin: revenue ? Math.round(((revenue - cost) / revenue) * 1000) / 10 : 0 };
  });
  return { items, totals: {
    qty: items.reduce((a, b) => a + b.qty, 0),
    revenue: r2(items.reduce((a, b) => a + b.revenue, 0)),
    cost: r2(items.reduce((a, b) => a + b.cost, 0)),
    profit: r2(items.reduce((a, b) => a + b.profit, 0)),
  } };
}

// One row per install. The device names itself with a fingerprint kept in its own storage,
// so the same laptop is the same device every time it signs in, and the shop can see and
// sign out any device without touching the others.
function deviceFor(db, req, user) {
  const fingerprint = String(req.headers['x-device-id'] || '').trim();
  if (!fingerprint) return null;
  let rawName = String(req.headers['x-device-name'] || '').trim();
  // a device name is Arabic, and an HTTP header only carries Latin-1: the client sends it
  // percent-encoded and the server turns it back into words here
  try { rawName = decodeURIComponent(rawName); } catch { /* plain ASCII name */ }
  const name = rawName || 'جهاز';
  const ip = String(req.headers['x-forwarded-for'] || (req.socket && req.socket.remoteAddress) || '').replace('::ffff:', '');
  const now = nowLocal();
  let row = db.prepare('SELECT * FROM devices WHERE fingerprint=?').get(fingerprint);
  if (!row) {
    // a copy registers with the role it is configured for, but a branch only has one main
    // device: if one is already registered, a newcomer joins as a client
    const wanted = getSetting(db, 'device_role', 'main') === 'client' ? 'client' : 'main';
    const existingMain = db.prepare("SELECT id FROM devices WHERE kind='main' AND active=1 LIMIT 1").get();
    const kind = wanted === 'main' && existingMain ? 'client' : wanted;
    const id = db.prepare('INSERT INTO devices(branch_id,name,kind,fingerprint,ip,last_seen,created_at) VALUES(?,?,?,?,?,?,?)')
      .run(user ? user.branch_id : null, name, kind, fingerprint, ip, now, now).lastInsertRowid;
    row = db.prepare('SELECT * FROM devices WHERE id=?').get(id);
  } else {
    db.prepare('UPDATE devices SET name=?, ip=?, last_seen=? WHERE id=?').run(name, ip, now, row.id);
    row = db.prepare('SELECT * FROM devices WHERE id=?').get(row.id);
  }
  return row;
}

function createServer(opts = {}) {
  const db = opts.db;
  const renderPng = opts.renderPng || null;
  const outDir = opts.outDir;

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const p = url.pathname;

    // ---- reaching the shop from outside: the tunnel link is public, the app is the lock.
    // This sits before the static files, so even the app's own page and its assets wait for
    // the device to pair; the pairing page and the pairing call are the only way in.
    // ---- the customer's menu. Its own token stands in for the pairing code, and it can only
    // read the menu and place an order: no staff route is reachable through it. It sits in
    // front of the tunnel gate on purpose, because a customer scanning a QR code has no code.
    const online = require('../core/online');
    if (p.startsWith('/m/') || p.startsWith('/api/menu/')) {
      const rest = p.startsWith('/m/') ? p.slice(3) : p.slice('/api/menu/'.length);
      const tok = rest.split('/')[0];
      const live = online.featureOn(db, 'online_ordering');
      if (!live || !tok || tok !== online.token(db)) {
        if (p.startsWith('/api/')) return json(res, 404, { error: 'المنيو الأونلاين مقفول' });
        res.writeHead(404, { 'content-type': 'text/html; charset=utf-8' });
        return res.end('<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><body style="font-family:system-ui;padding:48px 24px;text-align:center">المنيو ده مش متاح</body></html>');
      }
      if (p.startsWith('/api/menu/') && rest.endsWith('/order') && req.method === 'POST') {
        const b = await readBody(req);
        const out = online.submitOrder(db, b, { requireAddress: true });
        return json(res, out.status, out.body);
      }
      if (p.startsWith('/api/menu/') && rest.endsWith('/status') && req.method === 'GET') {
        // the same tracking the relay answers, from the shop's own database, so a customer on
        // the shop's wifi sees the stage without a round trip to the internet
        const ref = String(url.searchParams.get('client_ref') || '').slice(0, 80);
        const row = ref ? db.prepare('SELECT order_id FROM online_orders WHERE client_ref=?').get(ref) : null;
        if (!row) return json(res, 404, { state: 'unknown' });
        const o = db.prepare('SELECT number FROM orders WHERE id=?').get(row.order_id);
        return json(res, 200, {
          state: 'accepted', progress: online.progressOf(db, row.order_id),
          order_number: o ? o.number : null, at: nowLocal(),
        });
      }
      if (p.startsWith('/api/menu/') && req.method === 'GET') return json(res, 200, online.menuFor(db));
      if (p.startsWith('/m/') && req.method === 'GET') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
        return res.end(fs.readFileSync(path.join(__dirname, 'customer.html')));
      }
      return json(res, 404, { error: 'مش موجود' });
    }

    const viaTunnel = Boolean(req.headers['cf-connecting-ip'] || req.headers['cf-ray']);
    // the pairing page answers on its own too, so it can be opened directly on a device
    if (p === '/pair' && req.method === 'GET') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      return res.end(PAIR_HTML);
    }
    if (viaTunnel) {
      const paired = tunnel.checkToken(db, cookies(req).srcf_remote || req.headers['x-remote-token']);
      if (!paired && !(p === '/api/pair' && req.method === 'POST')) {
        if (p.startsWith('/api/')) return json(res, 428, { error: 'الجهاز ده محتاج كود ربط من البرنامج', pair: true });
        res.writeHead(302, { location: '/pair' });
        return res.end();
      }
    }
    if (p === '/api/pair' && req.method === 'POST') {
      const b = await readBody(req);
      try {
        const r = tunnel.pair(db, b.code, b.name, req.headers['cf-connecting-ip'] || '');
        res.setHeader('set-cookie', `srcf_remote=${r.token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000`);
        return json(res, 200, { ok: true, id: r.id });
      } catch (e) { return json(res, e.status || 400, { error: e.message }); }
    }

    // ---- the QR for the menu link. Public on purpose: it carries the same link the customer
    // gets from the printed card, and an <img> tag cannot send a session token.
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && /^\/api\/(items|categories|menu|settings)/.test(p)) {
      try { require('../core/online').schedulePush(db); } catch (e) { /* a push must never fail a save */ }
    }
    if (p === '/api/online/state' && req.method === 'GET') {
      return json(res, 200, require('../core/online').menuState(db));
    }

    // ---- who is calling: the same session the rest of the API uses. These routes sit in front
    // of the main /api block, so they resolve the session themselves instead of leaning on it.
    const actorToken = req.headers['x-token'] || (cookies(req).srcf_session || '');
    const actorSession = actorToken ? db.prepare('SELECT user_id FROM sessions WHERE token=?').get(actorToken) : null;
    const actorId = actorSession ? actorSession.user_id : null;

    // ---- online orders waiting for a phone call before anything is cooked
    if (p === '/api/online/confirmations' && req.method === 'GET') {
      const online = require('../core/online');
      await online.expireConfirmations(db).catch(() => {});
      const rows = online.waiting(db);
      return json(res, 200, {
        orders: rows,
        count: rows.length,
        minutes: online.confirmMinutes(db),
        api: online.apiState(db),
      });
    }
    const confirmMatch = p.match(/^\/api\/online\/confirmations\/(\d+)\/confirm$/);
    if (confirmMatch && req.method === 'POST') {
      const orderId = Number(confirmMatch[1]);
      const r = await require('../core/online').decideApiOrder(db, orderId, true);
      if (!r.ok) return json(res, 409, { error: r.error });
      audit(db, actorId, 'online_confirm', 'order', orderId, { number: r.number });
      return json(res, 200, r);
    }
    const rejectMatch = p.match(/^\/api\/online\/confirmations\/(\d+)\/reject$/);
    if (rejectMatch && req.method === 'POST') {
      const orderId = Number(rejectMatch[1]);
      const b = await readBody(req);
      const r = await require('../core/online').decideApiOrder(db, orderId, false, String(b.reason || '').slice(0, 120));
      if (!r.ok) return json(res, 409, { error: r.error });
      audit(db, actorId, 'online_reject', 'order', orderId, { number: r.number, reason: b.reason || null });
      return json(res, 200, r);
    }
    // ---- opening hours: the shop's week, its holidays and a temporary close
    // ---- developer keys: the screen never sees the push key, the app adds it
    if (p === '/api/developer/keys' && req.method === 'GET') {
      const out = await require('../core/online').devKeys(db);
      return json(res, 200, { ...out, base: getSetting(db, 'api_base', '') });
    }
    if (p === '/api/developer/keys' && req.method === 'POST') {
      const b = await readBody(req);
      const r = await require('../core/online').devKeyAction(db, '', { name: b.name, scopes: b.scopes, rate_per_min: b.rate_per_min });
      if (!r.ok) return json(res, 400, { error: r.error });
      audit(db, actorId, 'developer_key_created', 'api_key', r.key ? r.key.key_id : null, { name: b.name });
      return json(res, 201, r);
    }
    if (p === '/api/developer/keys/revoke' && req.method === 'POST') {
      const b = await readBody(req);
      const r = await require('../core/online').devKeyAction(db, '/revoke', { key_id: b.key_id });
      if (!r.ok) return json(res, 400, { error: r.error });
      audit(db, actorId, 'developer_key_revoked', 'api_key', b.key_id, {});
      return json(res, 200, r);
    }
    if (p === '/api/developer/keys/rotate' && req.method === 'POST') {
      const b = await readBody(req);
      const r = await require('../core/online').devKeyAction(db, '/rotate', { key_id: b.key_id });
      if (!r.ok) return json(res, 400, { error: r.error });
      audit(db, actorId, 'developer_key_rotated', 'api_key', b.key_id, {});
      return json(res, 200, r);
    }
    if (p === '/api/developer/address' && req.method === 'POST') {
      const b = await readBody(req);
      setSetting(db, 'api_base', String(b.api_base || '').trim().replace(/\/+$/, ''));
      audit(db, actorId, 'developer_address', 'setting', null, { api_base: String(b.api_base || '') });
      return json(res, 200, { ok: true, api_base: getSetting(db, 'api_base', '') });
    }
    if (p === '/api/online/refused' && req.method === 'GET') {
      const online = require('../core/online');
      const rows = online.refused(db, 50);
      return json(res, 200, { orders: rows, count: rows.length });
    }
    if (p === '/api/hours' && req.method === 'GET') {
      return json(res, 200, require('../core/hours').state(db));
    }
    if (p === '/api/hours' && req.method === 'POST') {
      const b = await readBody(req);
      try {
        const hours = require('../core/hours');
        const cleaned = hours.clean(b);
        hours.setHours(db, cleaned);
        audit(db, actorId, 'hours_saved', 'setting', null, { days: Object.keys(cleaned.week).length });
        require('../core/online').schedulePush(db);
        return json(res, 200, hours.state(db));
      } catch (e) {
        return json(res, 400, { error: e.message });
      }
    }
    if (p === '/api/hours/close' && req.method === 'POST') {
      const b = await readBody(req);
      const minutes = Number(b.minutes);
      if (!Number.isFinite(minutes) || minutes < 0 || minutes > 60 * 24 * 30) return json(res, 400, { error: 'المدة غير مفهومة' });
      const hours = require('../core/hours');
      const current = hours.getHours(db) || { tz: 'Africa/Cairo', week: {}, closures: [] };
      current.closed_until = minutes ? new Date(Date.now() + minutes * 60000).toISOString() : null;
      hours.setHours(db, current);
      audit(db, actorId, 'hours_closed_until', 'setting', null, { minutes });
      require('../core/online').schedulePush(db);
      return json(res, 200, hours.state(db));
    }
    if (p === '/api/online/confirm-settings' && req.method === 'POST') {
      const b = await readBody(req);
      const minutes = Number(b.minutes);
      if (!Number.isFinite(minutes) || minutes < 1 || minutes > 240) return json(res, 400, { error: 'المدة لازم تكون من دقيقة لـ٢٤٠' });
      setSetting(db, 'online_confirm_minutes', Math.round(minutes));
      audit(db, actorId, 'online_confirm_minutes', 'setting', null, { minutes: Math.round(minutes) });
      return json(res, 200, { ok: true, minutes: Math.round(minutes) });
    }
    // ---- devices of one branch, over the internet through the branch hub
    if (p === '/api/branch' && req.method === 'GET') {
      return json(res, 200, require('../core/branchlink').state(db));
    }
    if (p === '/api/branch/on' && req.method === 'POST') {
      const b = await readBody(req);
      if (b.hub) setSetting(db, 'branch_hub', String(b.hub).replace(/\/+$/, ''));
      setSetting(db, 'branch_link', true);
      const bl = require('../core/branchlink');
      const st = bl.state(db);
      if (st.role === 'main' && !st.connected) bl.startMain(db, { port: req.socket.localPort, token: bl.internalToken(db) }).catch(() => {});
      return json(res, 200, bl.state(db));
    }
    if (p === '/api/branch/health' && req.method === 'GET') {
      return json(res, 200, await require('../core/branchlink').health(db));
    }
    // the waiter page lives on the hub; the shop's screen hands out this link and its QR
    if (p === '/api/branch/qr.svg' && req.method === 'GET') {
      const bl = require('../core/branchlink');
      const st = bl.state(db);
      if (!st.waiter_url) return json(res, 400, { error: 'مفيش عنوان للـ hub' });
      res.writeHead(200, { 'content-type': 'image/svg+xml', 'cache-control': 'no-store' });
      return res.end(require('../core/qr').svg(st.waiter_url, { scale: 5, margin: 2 }));
    }
    if (p === '/api/branch/code' && req.method === 'POST') {
      try { return json(res, 200, await require('../core/branchlink').newCode(db)); }
      catch (e) { return json(res, 400, { error: e.message }); }
    }
    if (p === '/api/branch/pair' && req.method === 'POST') {
      const b = await readBody(req);
      try { return json(res, 200, await require('../core/branchlink').pair(db, { code: b.code })); }
      catch (e) { return json(res, 400, { error: e.message }); }
    }
    if (p === '/api/branch/revoke' && req.method === 'POST') {
      const b = await readBody(req);
      try { return json(res, 200, await require('../core/branchlink').revoke(db, String(b.session || ''))); }
      catch (e) { return json(res, 400, { error: e.message }); }
    }
    if (p === '/api/branch/off' && req.method === 'POST') {
      const bl = require('../core/branchlink');
      bl.stopMain(); bl.stopSecondary();
      setSetting(db, 'branch_link', false);
      return json(res, 200, bl.state(db));
    }
    if (p === '/api/online/push' && req.method === 'POST') {
      try { return json(res, 200, await require('../core/online').pushMenu(db)); }
      catch (e) { return json(res, 400, { error: e.message }); }
    }
    if (p === '/api/online/test' && req.method === 'POST') {
      const online = require('../core/online');
      const link = online.publicMenuLink(db);
      if (!link) return json(res, 400, { error: 'مفيش عنوان للمنيو' });
      try {
        const r = await fetch(link.replace('/m/', '/api/menu/'), { signal: AbortSignal.timeout(8000) });
        const body = await r.json();
        if (!r.ok) return json(res, 200, { ok: false, error: body.error || ('HTTP ' + r.status), link });
        return json(res, 200, { ok: true, link, items: (body.items || []).length, shop: body.shop || '', stale: !!body.stale, pushed_at: body.pushed_at || null });
      } catch (e) { return json(res, 200, { ok: false, error: e.message, link }); }
    }
    if (p === '/api/online/qr.svg' && req.method === 'GET') {
      const qr = require('./../core/qr');
      const onlineMod = require('./../core/online');
      const tok = onlineMod.token(db);
      const link = onlineMod.publicMenuLink(db) || ('http://' + (req.headers.host || 'localhost') + '/m/' + tok);
      const scale = Math.max(2, Math.min(20, Number(url.searchParams.get('scale')) || 6));
      res.writeHead(200, { 'content-type': 'image/svg+xml; charset=utf-8', 'cache-control': 'no-store' });
      return res.end(qr.svg(link, { scale, margin: 3 }));
    }

    // ---- a printable table card: the QR, the shop name, and the line the customer reads
      if (p === '/card' && req.method === 'GET') {
        const qr = require('../core/qr');
        const tok = online.token(db);
        const link = online.publicMenuLink(db) || ('http://' + (req.headers.host || 'localhost') + '/m/' + tok);
        const name = String(getSetting(db, 'restaurant_name', '') || 'المنيو').replace(/[<>&]/g, '');
        const card = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
<title>بطاقة الطاولة</title><style>
 @page { size: A6; margin: 8mm; }
 body { font-family: "Segoe UI", Tahoma, system-ui, sans-serif; margin:0; display:grid; place-items:center; height:100vh; }
 .card { border:2px solid #0e1a2b; border-radius:16px; padding:18px 22px; text-align:center; max-width:320px; }
 h1 { font-size:20px; margin:0 0 2px; color:#0e1a2b; }
 p { margin:2px 0 10px; color:#5d6b7c; font-size:14px; }
 svg { display:block; margin:0 auto; }
 small { display:block; margin-top:10px; color:#8a7a45; font-size:12px; }
</style></head><body>
<div class="card"><h1>${name}</h1><p>امسح الكود، اطلب من موبايلك</p>${qr.svg(link, { scale: 5, margin: 2 })}<small>${link.replace(/^https?:\/\//, '').replace(/[<>&]/g, '')}</small></div>
</body></html>`;
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
        return res.end(card);
      }

    if (!p.startsWith('/api/')) return serveStatic(req, res, p);

    try {
      const token = req.headers['x-token'] || url.searchParams.get('t');
      const session = token ? db.prepare('SELECT * FROM sessions WHERE token=?').get(token) : null;
      const user = session ? db.prepare('SELECT id,name,role,role_id,branch_id FROM users WHERE id=?').get(session.user_id) : null;
      // a session that predates device tracking (an upgrade, or a token handed over from
      // another screen) belongs to the device that is using it, so it can be signed out
      if (session && !session.device_id && req.headers['x-device-id']) {
        const bound = deviceFor(db, req, user);
        if (bound) {
          db.prepare('UPDATE sessions SET device_id=? WHERE token=?').run(bound.id, session.token);
          session.device_id = bound.id;
        }
      }
      const lic = license.state(db);

      // ---- public routes

      if (p === '/api/health' && req.method === 'GET') {
        return json(res, 200, { ok: true, version: VERSION, time: new Date().toISOString() });
      }
      // what another device on the LAN asks before it opens this one
      if (p === '/api/ping' && req.method === 'GET') {
        return json(res, 200, {
          ok: true, app: 'smartrescafe', version: VERSION,
          name: getSetting(db, 'restaurant_name', 'Smart ResCafe'),
          device: opts.deviceName || 'الجهاز الرئيسي',
          branch: (db.prepare('SELECT name FROM branches LIMIT 1').get() || {}).name || '',
          time: new Date().toISOString(),
        });
      }
      // Which mode this device is in, and whether the main device answers right now. Public
      // on purpose: the second device has to decide this before anyone signs in on it.
      if (p === '/api/device-mode' && req.method === 'GET') {
        const role = getSetting(db, 'device_role', 'main');
        const mainUrl = getSetting(db, 'main_server_url', '');
        let ping = null;
        if (role === 'client' && mainUrl) ping = await lan.probe(mainUrl);
        return json(res, 200, { role, main_url: mainUrl, name: getSetting(db, 'device_name', ''), ping, version: VERSION });
      }
      if (p === '/api/lan/servers' && req.method === 'GET') {
        const device = deviceFor(db, req, null);
        return json(res, 200, {
          servers: lan.list(),
          self: { device: device ? device.name : null, addresses: lan.lanAddresses(), port: opts.port || null, beacon: lan.BEACON_PORT },
        });
      }
      if (p === '/api/login' && req.method === 'POST') {
        const { userId, pin } = await readBody(req);
        const u = db.prepare('SELECT * FROM users WHERE id=? AND active=1').get(userId);
        if (!u) return json(res, 401, { error: 'المستخدم مش موجود' });
        if (!verifyPin(pin, u.pin_hash)) {
          audit(db, u.id, 'login_failed', 'user', u.id, {});
          return json(res, 401, { error: 'الرقم السري غلط' });
        }
        const t = crypto.randomBytes(24).toString('hex');
        const now = new Date();
        // the session belongs to the device that signed in, so signing a device out later
        // leaves every other device exactly where it was
        const device = deviceFor(db, req, u);
        db.prepare('INSERT INTO sessions(token,user_id,created_at,expires_at,device_id) VALUES(?,?,?,?,?)')
          .run(t, u.id, now.toISOString(), new Date(now.getTime() + 12 * 3600e3).toISOString(), device ? device.id : null);
        audit(db, u.id, 'login', 'user', u.id, { role: u.role, device: device ? device.name : null });
        return json(res, 200, {
          token: t, user: { id: u.id, name: u.name, role: u.role },
          device: device ? { id: device.id, name: device.name } : null,
        });
      }
      const imgMatch = p.match(/^\/api\/images\/(.+)$/);
      if (imgMatch && req.method === 'GET') {
        const dir = path.join(opts.dataDir || path.join(process.cwd(), 'data'), 'images');
        const file = path.join(dir, path.basename(imgMatch[1]));
        if (!fs.existsSync(file)) { res.writeHead(404); return res.end(); }
        res.writeHead(200, { 'content-type': 'image/' + (file.endsWith('.png') ? 'png' : 'jpeg'), 'cache-control': 'max-age=300' });
        return res.end(fs.readFileSync(file));
      }
      // The very first run. Until a user exists there is nobody to sign in as, so the setup
      // screen is allowed to create the shop and its owner — and only while the table is empty.
      if (p === '/api/setup' && req.method === 'POST') {
        if (db.prepare('SELECT COUNT(*) c FROM users').get().c > 0) return json(res, 409, { error: 'البرنامج متسجل بالفعل' });
        const b = await readBody(req);
        const shopName = String(b.shopName || '').trim();
        const ownerName = String(b.ownerName || '').trim();
        const pin = String(b.pin || '').trim();
        if (!shopName) return json(res, 400, { error: 'اكتب اسم المطعم' });
        if (!ownerName) return json(res, 400, { error: 'اكتب اسمك' });
        if (!/^[0-9]{4,8}$/.test(pin)) return json(res, 400, { error: 'الرقم السري ٤ أرقام على الأقل' });
        let created;
        const tx = db.transaction(() => {
          const branch = db.prepare('INSERT INTO branches(name,phone,address) VALUES(?,?,?)').run(shopName, '', '').lastInsertRowid;
          setSetting(db, 'restaurant_name', shopName);
          setSetting(db, 'profile_done', '1');
          const id = db.prepare('INSERT INTO users(branch_id,name,role,pin_hash) VALUES(?,?,?,?)')
            .run(branch, ownerName, 'owner', hashPin(pin)).lastInsertRowid;
          created = { id, branch };
        });
        tx();
        const t = crypto.randomBytes(24).toString('hex');
        const now = new Date();
        const device = deviceFor(db, req, { id: created.id, role: 'owner' });
        db.prepare('INSERT INTO sessions(token,user_id,created_at,expires_at,device_id) VALUES(?,?,?,?,?)')
          .run(t, created.id, now.toISOString(), new Date(now.getTime() + 12 * 3600e3).toISOString(), device ? device.id : null);
        audit(db, created.id, 'setup', 'user', created.id, { shop: shopName });
        return json(res, 200, { token: t, user: { id: created.id, name: ownerName, role: 'owner' } });
      }
      if (p === '/api/users' && req.method === 'GET') {
        return json(res, 200, { users: db.prepare(`SELECT u.id,u.name,u.role,u.role_id,COALESCE(r.name,u.role) role_name FROM users u LEFT JOIN roles r ON r.id=u.role_id WHERE u.active=1 ORDER BY u.id`).all() });
      }
      if (p === '/api/license' && req.method === 'GET') {
        return json(res, 200, { ...lic, product: license.PRODUCT, version: VERSION, key: license.keyFingerprint() });
      }
      if (!user) return json(res, 401, { error: 'محتاج تسجيل دخول' });

      // read-only guard: after the trial or an expired licence, everything that writes is refused
      const WRITE = !['GET', 'HEAD'].includes(req.method);
      const ALLOWED_WHEN_LOCKED = ['/api/license', '/api/license/activate', '/api/logout', '/api/backup', '/api/restore', '/api/restore/check', '/api/reset'];
      if (WRITE && !lic.writeAllowed && !ALLOWED_WHEN_LOCKED.includes(p)) {
        return json(res, 423, {
          error: 'النسخة دي وقفت عن الكتابة. البيانات والتقارير والنسخ الاحتياطي شغالين، بس مش هينفع تبيع أو تعدل لحد ما تفعّل الترخيص.',
          license: lic,
        });
      }

      // role permissions: the screen hides what a role cannot do, and this refuses it anyway
      const perms = permsOf(db, user);
      const need = permFor(req.method, p);
      // a waiter owns his own line until the kitchen has it: changing or dropping that line is his
      // job, so the void permission does not stand in the way of a line that has not been sent.
      // branchperm decides whether this particular line is his and still unsent.
      const linePath = /^\/api\/order-items\/\d+$/.test(p) && ['PATCH', 'DELETE'].includes(req.method);
      const ownUnsentLine = user.role === 'waiter' && linePath
        && require('../core/branchperm').check(db, { path: p.replace(/^\/api/, ''), method: req.method, body: {} }, user).ok;
      // taking an order includes fixing it: the counter and the manager may change a quantity or
      // drop a line without holding the whole void/refund permission. Prices stay behind 'void',
      // and a paid invoice is refused by the route itself.
      const lineFix = linePath && ['owner', 'manager', 'cashier'].includes(user.role);
      if (need && !can(perms, need) && !ownUnsentLine && !lineFix) return json(res, 403, { error: `مالكش صلاحية: ${PERMS[need] || need}` });



      // ---------------------------------------------------------------- owner dashboard on the phone
      // The branch is never exposed: the app polls the relay for work and answers it here.
      if (p === '/api/dashboard-phone' && req.method === 'GET') {
        return json(res, 200, { ...dash.state(db), relay: relay.state(db) });
      }
      if (p === '/api/dashboard-phone/code' && req.method === 'POST') {
        try { return json(res, 200, await dash.newCode(db, user.id)); }
        catch (e) { return json(res, e.status || 400, { error: e.message }); }
      }
      if (p === '/api/dashboard-phone/revoke' && req.method === 'POST') {
        const b = await readBody(req);
        if (!b.phone_id) return json(res, 400, { error: 'حدد الموبايل' });
        return json(res, 200, await dash.revoke(db, String(b.phone_id), user.id));
      }
      if (p === '/api/dashboard-phone/off' && req.method === 'POST') {
        return json(res, 200, dash.off(db, user.id));
      }
      if (p === '/api/remote' && req.method === 'GET') {
        return json(res, 200, tunnel.stateFor(db));
      }
      if (p === '/api/remote/start' && req.method === 'POST') {
        tunnel.start(db, { port: opts.port || server.address().port });
        audit(db, user.id, 'tunnel_start', 'tunnel', null, {});
        return json(res, 200, tunnel.stateFor(db));
      }
      if (p === '/api/remote/stop' && req.method === 'POST') {
        tunnel.stop(db, user.id);
        return json(res, 200, tunnel.stateFor(db));
      }
      if (p === '/api/remote/code' && req.method === 'POST') {
        tunnel.newCode(db, user.id);
        return json(res, 200, tunnel.stateFor(db));
      }
      if (p === '/api/remote/revoke' && req.method === 'POST') {
        const b = await readBody(req);
        if (!b.id) return json(res, 400, { error: 'حدد الجهاز' });
        tunnel.revoke(db, b.id, user.id);
        return json(res, 200, tunnel.stateFor(db));
      }
      if (p === '/api/dashboard-phone/poll-now' && req.method === 'POST') {
        return json(res, 200, await dash.pollOnce(db));
      }

      // ---------------------------------------------------------------- every record: edit, delete, audit
      // One dialog for the whole app. The registry names the fields a record has and what
      // deleting it means, so nothing has to be re-implemented per screen, and every change
      // lands in the audit log with who did it, when, and what the value was before.
      if (p === '/api/entities' && req.method === 'GET') {
        return json(res, 200, { entities: entities.KEYS.map((k) => entities.publicSpec(k, db)).filter((s2) => can(perms, s2.perm)) });
      }
      const entMatch = p.match(/^\/api\/entities\/([a-z_]+)(?:\/(\d+))?$/);
      if (entMatch) {
        const name = entMatch[1];
        const id = entMatch[2] ? Number(entMatch[2]) : null;
        try {
          const sp = entities.spec(name);
          if (!can(perms, sp.perm)) return json(res, 403, { error: `مالكش صلاحية: ${PERMS[sp.perm] || sp.perm}` });
          if (req.method === 'GET') {
            const spec2 = entities.publicSpec(name, db);
            if (id == null) return json(res, 200, { entity: spec2, rows: entities.list(db, name) });
            const row = entities.rowOf(db, name, id);
            if (!row) return json(res, 404, { error: 'السجل مش موجود' });
            const history = db.prepare(`SELECT a.*, u.name user_name FROM audit_log a LEFT JOIN users u ON u.id=a.user_id
              WHERE a.entity=? AND a.entity_id=? ORDER BY a.id DESC LIMIT 60`).all(name, String(id));
            return json(res, 200, { entity: spec2, row, history: history.map((a) => auditRow(a, name)) });
          }
          if (req.method === 'POST') {
            if (name === 'settings') return json(res, 400, { error: 'بيانات المحل بتتعدل مش بتتضاف' });
            const b = await readBody(req);
            const r = entities.create(db, name, b, user.id);
            return json(res, 200, r);
          }
          if (req.method === 'PATCH') {
            const b = await readBody(req);
            if (name === 'settings') return json(res, 200, entities.updateSettings(db, b, user.id));
            if (id == null) return json(res, 400, { error: 'حدد السجل' });
            return json(res, 200, entities.diffUpdate(db, name, id, b, user.id));
          }
          if (req.method === 'DELETE') {
            if (id == null) return json(res, 400, { error: 'حدد السجل' });
            return json(res, 200, entities.remove(db, name, id, user.id));
          }
        } catch (e) {
          return json(res, e.status || 400, { error: e.message });
        }
      }
      if (p === '/api/audit' && req.method === 'GET') {
        const q = url.searchParams;
        const where = []; const args = [];
        if (q.get('entity')) { where.push('a.entity=?'); args.push(q.get('entity')); }
        if (q.get('entity_id')) { where.push('a.entity_id=?'); args.push(String(q.get('entity_id'))); }
        if (q.get('user')) { where.push('a.user_id=?'); args.push(Number(q.get('user'))); }
        if (q.get('from')) { where.push('a.at >= ?'); args.push(q.get('from')); }
        if (q.get('to')) { where.push('a.at <= ?'); args.push(q.get('to')); }
        const text = (q.get('q') || '').trim();
        if (text) { where.push('(a.action LIKE ? OR a.details LIKE ? OR u.name LIKE ?)'); args.push('%' + text + '%', '%' + text + '%', '%' + text + '%'); }
        const limit = Math.min(500, Math.max(1, Number(q.get('limit') || 200)));
        const rows = db.prepare(`SELECT a.*, u.name user_name FROM audit_log a LEFT JOIN users u ON u.id=a.user_id
          ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY a.id DESC LIMIT ${limit}`).all(...args);
        return json(res, 200, {
          entries: rows.map((a) => auditRow(a, a.entity)),
          total: db.prepare('SELECT COUNT(*) c FROM audit_log').get().c,
          users: db.prepare('SELECT id,name FROM users ORDER BY name').all(),
          entities: entities.KEYS.map((k) => ({ key: k, label: entities.ENTITIES[k].label })),
          read_only: true,
          note: 'السجل ده بيتكتب لوحده مع كل تعديل أو حذف، ومحدش يقدر يعدل فيه أو يمسح منه — قاعدة البيانات نفسها بترفض.',
        });
      }

      // ---- devices and the shop network
      let dm;
      if (p === '/api/devices' && req.method === 'GET') {
        const me = deviceFor(db, req, user);
        const rows = db.prepare(`SELECT d.*, (SELECT COUNT(*) FROM sessions s WHERE s.device_id=d.id) sessions,
            (SELECT u.name FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.device_id=d.id ORDER BY s.created_at DESC LIMIT 1) user_name
          FROM devices d ORDER BY d.last_seen DESC`).all();
        return json(res, 200, {
          devices: rows.map((d) => ({ ...d, current: !!(me && me.id === d.id) })),
          current: me ? me.id : null,
          network: lan.list(),
          self: { addresses: lan.lanAddresses(), port: opts.port || null },
        });
      }
      if ((dm = p.match(/^\/api\/devices\/(\d+)$/)) && req.method === 'PATCH') {
        const b = await readBody(req);
        const id = Number(dm[1]);
        const dev = db.prepare('SELECT * FROM devices WHERE id=?').get(id);
        if (!dev) return json(res, 404, { error: 'الجهاز مش موجود' });
        if (b.name !== undefined) db.prepare('UPDATE devices SET name=? WHERE id=?').run(String(b.name).slice(0, 60) || dev.name, id);
        if (b.kind === 'main' || b.kind === 'client') {
          db.prepare("UPDATE devices SET kind='client' WHERE kind='main'").run();
          db.prepare('UPDATE devices SET kind=? WHERE id=?').run(b.kind, id);
        }
        audit(db, user.id, 'device_update', 'device', id, b);
        return json(res, 200, { device: db.prepare('SELECT * FROM devices WHERE id=?').get(id) });
      }
      if ((dm = p.match(/^\/api\/devices\/(\d+)\/revoke$/)) && req.method === 'POST') {
        const id = Number(dm[1]);
        const dev = db.prepare('SELECT * FROM devices WHERE id=?').get(id);
        if (!dev) return json(res, 404, { error: 'الجهاز مش موجود' });
        const info = db.prepare('DELETE FROM sessions WHERE device_id=?').run(id);
        db.prepare('UPDATE devices SET active=0 WHERE id=?').run(id);
        audit(db, user.id, 'device_revoke', 'device', id, { sessions: info.changes });
        return json(res, 200, { revoked: info.changes, device: db.prepare('SELECT * FROM devices WHERE id=?').get(id) });
      }
      if (p === '/api/lan/probe' && req.method === 'POST') {
        const b = await readBody(req);
        const r = await lan.probe(String(b.url || ''));
        return json(res, 200, { result: r });
      }

      if (p === '/api/license/relay' && req.method === 'GET') {
        return json(res, 200, { relay: relay.state(db), license: license.state(db) });
      }
      if (p === '/api/license/relay/check' && req.method === 'POST') {
        const r = await relay.refresh(db, { force: true, version: VERSION, dataDir: opts.dataDir });
        return json(res, 200, { result: r, relay: relay.state(db), license: license.state(db) });
      }

      if (p === '/api/license/activate' && req.method === 'POST') {
        const { text } = await readBody(req);
        const r = license.activate(db, text);
        if (!r.ok) return json(res, 400, { error: r.error });
        audit(db, user.id, 'license_activated', 'license', 1, { customer: r.payload.customer });
        return json(res, 200, { ok: true, license: license.state(db) });
      }

      if (p === '/api/logout' && req.method === 'POST') {
        db.prepare('DELETE FROM sessions WHERE token=?').run(token);
        return json(res, 200, { ok: true });
      }

      // ---- more than one branch on one account
      if (p === '/api/branches' && req.method === 'GET') {
        const branches = require('../core/branches');
        branches.ensureDefault(db);
        return json(res, 200, { branches: branches.all(db), current: branches.current(db) });
      }
      if (p === '/api/branches' && req.method === 'POST') {
        const branches = require('../core/branches');
        const b = await readBody(req);
        try {
          const row = branches.create(db, b);
          audit(db, user.id, 'branch_create', 'branch', row.id, { name: row.name });
          return json(res, 200, { branch: row });
        } catch (e) { return json(res, 400, { error: e.message }); }
      }
      const branchMatch = p.match(/^\/api\/branches\/(\d+)$/);
      if (branchMatch && req.method === 'PATCH') {
        const branches = require('../core/branches');
        const b = await readBody(req);
        try {
          const row = branches.update(db, Number(branchMatch[1]), b);
          audit(db, user.id, 'branch_update', 'branch', row.id, b);
          return json(res, 200, { branch: row });
        } catch (e) { return json(res, 400, { error: e.message }); }
      }
      if (p === '/api/branch/switch' && req.method === 'POST') {
        const branches = require('../core/branches');
        const b = await readBody(req);
        try {
          const row = branches.setCurrent(db, Number(b.id));
          db.prepare('UPDATE users SET branch_id=? WHERE id=?').run(row.id, user.id);
          return json(res, 200, { branch: row });
        } catch (e) { return json(res, 400, { error: e.message }); }
      }

      // Start over: wipe everything the shop put in, keep the licence state (the trial clock
      // and an activated licence are not the shop's data), and let the setup screen run again.
      if (p === '/api/reset' && req.method === 'POST') {
        if (user.role !== 'owner') return json(res, 403, { error: 'صاحب المحل بس اللي يقدر يمسح' });
        const b = await readBody(req);
        if (String(b.confirm || '').trim() !== 'امسح') return json(res, 400, { error: 'اكتب «امسح» للتأكيد' });
        // Nothing is wiped before a copy of everything exists. A shop with a real trading day
        // behind it must never lose that day to a button, so a copy that cannot be made stops
        // the reset instead of warning about it afterwards.
        let backup;
        try { backup = autoBackup(db, opts.dataDir, 'before-reset'); }
        catch (e) { return json(res, 500, { error: 'مش قادر أعمل نسخة احتياطية قبل المسح (' + e.message + ') — مفيش حاجة اتمسحت' }); }
        // a paired phone is cut off at the relay too, not just in the list that is about to go
        for (const ph of (dash.state(db).phones || [])) {
          try { await dash.revoke(db, ph.phone_id, user.id); } catch { /* the local list goes with the wipe */ }
        }
        // the tunnel and the branch link are live processes, so they are stopped, not just unset
        try { tunnel.stop(db, user.id); } catch {}
        try { require('../core/branchlink').stopMain(); } catch {}
        const keep = new Set(['license_state', 'sqlite_sequence']);
        const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all()
          .map((r) => r.name).filter((n) => !keep.has(n));
        db.pragma('foreign_keys = OFF');
        db.exec('DROP TRIGGER IF EXISTS audit_log_no_delete');
        try {
          const tx = db.transaction(() => { for (const n of tables) db.prepare('DELETE FROM "' + n + '"').run(); });
          tx();
        } finally {
          db.exec("CREATE TRIGGER IF NOT EXISTS audit_log_no_delete BEFORE DELETE ON audit_log BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;");
          db.pragma('foreign_keys = ON');
        }
        require('../core/seed').seedBase(db);
        try { db.exec('VACUUM'); } catch {}
        return json(res, 200, { ok: true, wiped: tables.length, backup });
      }

      if (p === '/api/boot' && req.method === 'GET') {
        const printers = db.prepare('SELECT * FROM printers WHERE active=1 ORDER BY is_default DESC, id').all();
        return json(res, 200, {
          user, perms: permsOf(db, user), license: lic, version: VERSION,
          settings: Object.fromEntries(db.prepare('SELECT key,value FROM settings').all().map((r) => {
            try { return [r.key, JSON.parse(r.value)]; } catch { return [r.key, r.value]; }
          })),
          printers,
          branch: db.prepare('SELECT * FROM branches WHERE id=?').get(user.branch_id) || db.prepare('SELECT * FROM branches LIMIT 1').get(),
          branches: require('../core/branches').all(db),
          shift: db.prepare("SELECT * FROM shifts WHERE user_id=? AND status='open' ORDER BY id DESC LIMIT 1").get(user.id) || null,
          shifts: db.prepare(`SELECT s.*, u.name user_name FROM shifts s LEFT JOIN users u ON u.id=s.user_id
            ORDER BY s.id DESC LIMIT 10`).all(),
        });
      }

      if (p === '/api/tables' && req.method === 'GET') {
        const areas = db.prepare('SELECT * FROM areas ORDER BY sort, id').all();
        const tables = db.prepare('SELECT * FROM tables WHERE active=1 ORDER BY area_id, id').all();
        const openOrders = db.prepare("SELECT id, table_id, number, total, guests, created_at, status FROM orders WHERE status IN ('open','held') AND table_id IS NOT NULL").all();
        const byTable = new Map(openOrders.map((o) => [o.table_id, o]));
        return json(res, 200, {
          areas,
          tables: tables.map((t) => ({ ...t, order: byTable.get(t.id) || null, status: byTable.has(t.id) ? 'occupied' : t.status })),
          free: tables.filter((t) => !byTable.has(t.id)).length,
          busy: byTable.size,
        });
      }

      if (p === '/api/menu' && req.method === 'GET') {
        const cats = db.prepare('SELECT * FROM categories WHERE active=1 ORDER BY sort, id').all();
        const items = db.prepare(`SELECT * FROM items WHERE active=1
          AND (branch_id IS NULL OR branch_id=?) ORDER BY sort, id`).all(user.branch_id || null);
        const groups = db.prepare('SELECT * FROM modifier_groups').all();
        const mods = db.prepare('SELECT * FROM modifiers ORDER BY sort, id').all();
        return json(res, 200, {
          categories: cats.map((c) => ({ ...c, items: items.filter((i) => i.category_id === c.id).map((i) => ({
            ...i, modifiers: groups.filter((g) => g.item_id === i.id).map((g) => ({ ...g, options: mods.filter((m) => m.group_id === g.id) })),
          })) })),
          items,
        });
      }

      if (p === '/api/orders-list' && req.method === 'GET') {
        const orders = db.prepare(`SELECT o.id,o.number,o.type,o.total,o.created_at,o.guests,t.name AS table_name
          FROM orders o LEFT JOIN tables t ON t.id=o.table_id
          WHERE o.status IN ('open','held') ORDER BY o.created_at DESC`).all();
        return json(res, 200, { orders });
      }

      // Invoice search: one place to find any paid invoice by number, customer, phone,
      // an item inside it, date range, order type or payment method.
      if (p === '/api/invoices' && req.method === 'GET') {
        const qs = new URL(req.url, 'http://localhost').searchParams;
        const term = (qs.get('q') || '').trim();
        const from = (qs.get('from') || '').trim();
        const to = (qs.get('to') || '').trim();
        const type = (qs.get('type') || '').trim();
        const method = (qs.get('method') || '').trim();
        const limit = Math.min(Number(qs.get('limit') || 100) || 100, 300);
        const where = ["o.status='paid'"];
        const args = [];
        if (from) { where.push('o.closed_at >= ?'); args.push(from.length === 10 ? from + ' 00:00:00' : from); }
        if (to) { where.push('o.closed_at <= ?'); args.push(to.length === 10 ? to + ' 23:59:59' : to); }
        if (type) { where.push('o.type = ?'); args.push(type); }
        if (method) { where.push('EXISTS(SELECT 1 FROM payments p WHERE p.order_id=o.id AND p.method=?)'); args.push(method); }
        if (term) {
          where.push(`(o.number LIKE ? OR IFNULL(c.name,'') LIKE ? OR IFNULL(c.phone,'') LIKE ?
            OR EXISTS(SELECT 1 FROM order_items oi WHERE oi.order_id=o.id AND oi.status<>'void' AND oi.name LIKE ?))`);
          const like = '%' + term + '%';
          args.push(like, like, like, like);
        }
        const invoices = db.prepare(`SELECT o.id,o.number,o.type,o.total,o.discount,o.created_at,o.closed_at,
            c.name AS customer_name, c.phone AS customer_phone, t.name AS table_name, u.name AS cashier_name,
            (SELECT group_concat(DISTINCT method) FROM payments WHERE order_id=o.id) AS methods,
            (SELECT COUNT(*) FROM order_items oi WHERE oi.order_id=o.id AND oi.status<>'void') AS lines
          FROM orders o
          LEFT JOIN customers c ON c.id=o.customer_id
          LEFT JOIN tables t ON t.id=o.table_id
          LEFT JOIN users u ON u.id=o.cashier_id
          WHERE ${where.join(' AND ')}
          ORDER BY o.closed_at DESC, o.id DESC LIMIT ?`).all(...args, limit);
        return json(res, 200, {
          invoices,
          count: invoices.length,
          total: r2(invoices.reduce((a, x) => a + Number(x.total || 0), 0)),
        });
      }

      if (p === '/api/orders' && req.method === 'POST') {
        const b = await readBody(req);
        const now = nowLocal();
        const branchId = user.branch_id;
        const shift = db.prepare("SELECT * FROM shifts WHERE user_id=? AND status='open' ORDER BY id DESC LIMIT 1").get(user.id);
        const number = nextOrderNumber(db, branchId);
        const taxRate = Number(getSetting(db, 'tax_rate', 14));
        const serviceRate = getSetting(db, 'service_enabled', true) ? Number(getSetting(db, 'service_rate', 12)) : 0;
        const zone = b.zoneId ? db.prepare('SELECT * FROM zones WHERE id=?').get(b.zoneId) : null;
        const info = db.prepare(`INSERT INTO orders(number,branch_id,type,table_id,waiter_id,cashier_id,shift_id,customer_id,guests,service_rate,tax_rate,delivery_address,notes,created_at,zone_id,driver_id,delivery_fee)
          VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
          .run(number, branchId, b.type || 'dine_in', b.tableId || null, b.waiterId || null, user.id, shift ? shift.id : null,
            b.customerId || null, b.guests || 1, serviceRate, taxRate, b.deliveryAddress || null, b.notes || null, now,
            zone ? zone.id : null, b.driverId || null, zone ? r2(zone.fee) : 0);
        const id = info.lastInsertRowid;
        if (b.tableId) db.prepare("UPDATE tables SET status='occupied', current_order_id=? WHERE id=?").run(id, b.tableId);
        audit(db, user.id, 'order_open', 'order', id, { table: b.tableId, type: b.type });
        return json(res, 200, { order: orderFull(db, id) });
      }

      let m;
      if ((m = p.match(/^\/api\/orders\/(\d+)$/)) && req.method === 'GET') {
        const o = orderFull(db, Number(m[1]));
        if (!o) return json(res, 404, { error: 'الطلب مش موجود' });
        return json(res, 200, { order: o });
      }

      if ((m = p.match(/^\/api\/orders\/(\d+)$/)) && req.method === 'PATCH') {
        const b = await readBody(req);
        const orderId = Number(m[1]);
        const o = db.prepare('SELECT * FROM orders WHERE id=?').get(orderId);
        if (!o) return json(res, 404, { error: 'الطلب مش موجود' });
        if (b.type !== undefined) {
          const t = String(b.type);
          if (!['dine_in', 'takeaway', 'delivery', 'pickup'].includes(t)) return json(res, 400, { error: 'نوع الطلب مش معروف' });
          db.prepare('UPDATE orders SET type=? WHERE id=?').run(t, orderId);
          // leaving the hall frees the table, so the floor plan cannot show a ghost
          if (t !== 'dine_in' && o.table_id) {
            db.prepare("UPDATE tables SET status='free', current_order_id=NULL WHERE id=?").run(o.table_id);
            db.prepare('UPDATE orders SET table_id=NULL WHERE id=?').run(orderId);
          }
        }
        if (b.customerId !== undefined) db.prepare('UPDATE orders SET customer_id=? WHERE id=?').run(b.customerId || null, orderId);
        if (b.guests !== undefined) db.prepare('UPDATE orders SET guests=? WHERE id=?').run(Number(b.guests) || 1, orderId);
        if (b.notes !== undefined) db.prepare('UPDATE orders SET notes=? WHERE id=?').run(b.notes, orderId);
        if (b.deliveryAddress !== undefined) db.prepare('UPDATE orders SET delivery_address=? WHERE id=?').run(b.deliveryAddress, orderId);
        if (b.zoneId !== undefined) {
          const zone = b.zoneId ? db.prepare('SELECT * FROM zones WHERE id=?').get(b.zoneId) : null;
          db.prepare('UPDATE orders SET zone_id=?, delivery_fee=?, type=? WHERE id=?')
            .run(zone ? zone.id : null, zone ? r2(zone.fee) : 0, zone || o.type === 'delivery' ? 'delivery' : o.type, orderId);
        }
        if (b.driverId !== undefined) db.prepare('UPDATE orders SET driver_id=? WHERE id=?').run(b.driverId || null, orderId);
        recalc(db, orderId);
        audit(db, user.id, 'order_update', 'order', orderId, Object.keys(b));
        return json(res, 200, { order: orderFull(db, orderId) });
      }

      if ((m = p.match(/^\/api\/orders\/(\d+)\/items$/)) && req.method === 'POST') {
        const b = await readBody(req);
        const orderId = Number(m[1]);
        const item = db.prepare('SELECT * FROM items WHERE id=?').get(b.itemId);
        if (!item) return json(res, 400, { error: 'الصنف مش موجود' });
        const mods = Array.isArray(b.modifiers) ? b.modifiers : [];
        const modPrice = mods.reduce((s, x) => s + Number(x.price || 0), 0);
        const qty = Number(b.qty || 1);
        const unit = r2(item.price + modPrice);
        const line = r2(unit * qty);
        const info = db.prepare(`INSERT INTO order_items(order_id,item_id,name,qty,unit_price,modifiers,notes,line_subtotal,line_total,status,printer_id,created_at)
          VALUES(?,?,?,?,?,?,?,?,?,'new',?,?)`)
          .run(orderId, item.id, item.name, qty, unit, mods.length ? JSON.stringify(mods) : null, b.notes || null, line, line, item.kitchen_printer_id, nowLocal());
        recalc(db, orderId);
        return json(res, 200, { itemId: info.lastInsertRowid, order: orderFull(db, orderId) });
      }

      if ((m = p.match(/^\/api\/order-items\/(\d+)$/))) {
        const id = Number(m[1]);
        const row = db.prepare('SELECT * FROM order_items WHERE id=?').get(id);
        if (!row) return json(res, 404, { error: 'السطر مش موجود' });
        const parent = db.prepare('SELECT status FROM orders WHERE id=?').get(row.order_id) || {};
        if (req.method === 'PATCH' && parent.status === 'paid') {
          return json(res, 400, { error: 'الفاتورة مدفوعة — تعديل السطور بعد الدفع مش بيغير المبلغ اللي اتحصّل. اعمل مرتجع أو فاتورة تصحيح.' });
        }
        if (req.method === 'DELETE' && parent.status === 'paid') {
          return json(res, 400, { error: 'الفاتورة مدفوعة — حذف سطر بعد الدفع مش بيغير المبلغ اللي اتحصّل. اعمل مرتجع أو فاتورة تصحيح.' });
        }
        if (req.method === 'PATCH') {
          const b = await readBody(req);
          if (b.qty != null) {
            const qty = Number(b.qty);
            if (qty <= 0) db.prepare("UPDATE order_items SET status='void', void_reason=? WHERE id=?").run(b.reason || 'حذف', id);
            else {
              const disc = Number(row.discount || 0);
              db.prepare('UPDATE order_items SET qty=?, line_subtotal=?, line_total=? WHERE id=?')
                .run(qty, r2(row.unit_price * qty), r2(Math.max(0, row.unit_price * qty - disc)), id);
            }
          }
          if (b.unit_price != null) {
            // a price is not a quantity: changing what a line costs stays with the void/refund
            // permission, so a cashier cannot reprice a bill without that right
            if (!can(permsOf(db, user), 'void')) return json(res, 403, { error: 'تغيير السعر مش من صلاحيتك' });
            const unit = r2(Math.max(0, Number(b.unit_price)));
            const disc = Number(row.discount || 0);
            db.prepare('UPDATE order_items SET unit_price=?, line_subtotal=?, line_total=? WHERE id=?')
              .run(unit, r2(unit * Number(row.qty)), r2(Math.max(0, unit * Number(row.qty) - disc)), id);
          }
          if (b.discount != null) {
            const unit = r2(Number(row.unit_price));
            const disc = r2(Math.max(0, Math.min(Number(b.discount), unit * Number(row.qty))));
            db.prepare('UPDATE order_items SET discount=?, line_total=? WHERE id=?')
              .run(disc, r2(unit * Number(row.qty) - disc), id);
          }
          if (b.notes != null) db.prepare('UPDATE order_items SET notes=? WHERE id=?').run(b.notes, id);
          recalc(db, row.order_id);
          return json(res, 200, { order: orderFull(db, row.order_id) });
        }
        if (req.method === 'DELETE') {
          db.prepare("UPDATE order_items SET status='void', void_reason=? WHERE id=?").run('حذف من الكاشير', id);
          recalc(db, row.order_id);
          audit(db, user.id, 'order_item_void', 'order_item', id, { order: row.order_id });
          return json(res, 200, { order: orderFull(db, row.order_id) });
        }
      }

      if ((m = p.match(/^\/api\/orders\/(\d+)\/send$/)) && req.method === 'POST') {
        const orderId = Number(m[1]);
        const b2 = await readBody(req);
        const pending = db.prepare("SELECT * FROM order_items WHERE order_id=? AND status='new'").all(orderId);
        if (!pending.length) return json(res, 400, { error: 'مفيش أصناف جديدة تتبعت' });
        // Sending belongs to the kitchen, not to the printer: a shop with no printer, or one whose
        // printer is off, still gets its lines marked as sent, and the answer says what happened to
        // the ticket instead of refusing the send.
        let printed = null;
        if (b2.print !== false) {
          const model = receipt.buildReceiptModel(db, orderId, { kind: 'kitchen' });
          model.meta = [{ label: 'مطبخ', value: 'طلب جديد' }, ...model.meta];
          try {
            printed = await printService.printModel(db, model, { kind: 'kitchen', orderId, renderPng, outDir, userId: user.id });
          } catch (e) {
            printed = { ok: false, error: e.message };
          }
        }
        db.prepare("UPDATE order_items SET status='sent', sent_at=? WHERE order_id=? AND status='new'").run(nowLocal(), orderId);
        return json(res, 200, { print: printed, sent: pending.length, order: orderFull(db, orderId) });
      }

      if ((m = p.match(/^\/api\/orders\/(\d+)\/pay$/)) && req.method === 'POST') {
        const b = await readBody(req);
        const orderId = Number(m[1]);
        const o = db.prepare('SELECT * FROM orders WHERE id=?').get(orderId);
        if (!o) return json(res, 404, { error: 'الطلب مش موجود' });
        if (o.status === 'paid') return json(res, 400, { error: 'الطلب مدفوع بالفعل' });
        // A sale paid while a shift is open belongs to that shift, even if the order was
        // opened before the shift started; otherwise the drawer total comes out short.
        if (!o.shift_id) {
          const openShift = db.prepare("SELECT id FROM shifts WHERE user_id=? AND status='open' ORDER BY id DESC LIMIT 1").get(user.id)
            || db.prepare("SELECT id FROM shifts WHERE branch_id=? AND status='open' ORDER BY id DESC LIMIT 1").get(user.branch_id);
          if (openShift) { db.prepare('UPDATE orders SET shift_id=? WHERE id=?').run(openShift.id, orderId); o.shift_id = openShift.id; }
        }
        const cust = o.customer_id ? db.prepare('SELECT * FROM customers WHERE id=?').get(o.customer_id) : null;
        const beforeRow = db.prepare('SELECT COALESCE(SUM(amount),0) s FROM payments WHERE order_id=?').get(orderId);
        const alreadyPaid = r2(beforeRow.s);
        const pointValue = Number(getSetting(db, 'loyalty_point_value', 0.25));
        // loyalty points spent on this bill become a payment line of their own, so the invoice,
        // the drawer and the customer's balance all agree on what happened.
        const usePoints = Math.max(0, Math.floor(Number(b.points || 0)));
        let pointsValue = 0;
        if (usePoints > 0) {
          if (!cust) return json(res, 400, { error: 'الطلب مش مربوط بعميل' });
          if (usePoints > Number(cust.points)) return json(res, 400, { error: 'نقاط العميل أقل من كده' });
          const due = r2(Number(o.total) - alreadyPaid);
          pointsValue = r2(Math.min(r2(usePoints * pointValue), due));
          if (pointsValue <= 0) return json(res, 400, { error: 'النقاط مش هتغطي أي جزء من الفاتورة' });
          db.prepare('INSERT INTO payments(order_id,method,amount,tendered,change,ref,user_id,created_at) VALUES(?,?,?,?,?,?,?,?)')
            .run(orderId, 'points', pointsValue, pointsValue, 0, usePoints + ' نقطة', user.id, nowLocal());
          db.prepare('UPDATE customers SET points=points-? WHERE id=?').run(usePoints, cust.id);
          db.prepare('INSERT INTO customer_moves(customer_id,kind,amount,order_id,reason,user_id,at) VALUES(?,?,?,?,?,?,?)')
            .run(cust.id, 'points', -usePoints, orderId, 'استخدام نقاط في فاتورة', user.id, nowLocal());
        }
        const method = b.method || 'cash';
        if (method === 'credit' && !cust) return json(res, 400, { error: 'البيع الآجل محتاج عميل' });
        const remaining = r2(Number(o.total) - alreadyPaid - pointsValue);
        // paying more than the bill is change for the customer, not extra revenue: the
        // recorded amount never exceeds what is due, and the excess comes back as change
        const asked = r2(b.amount != null ? b.amount : Math.max(0, remaining));
        const amount = r2(Math.min(Math.max(0, asked), Math.max(0, remaining)));
        const tendered = r2(Math.max(b.tendered != null ? Number(b.tendered) : 0, asked, amount));
        const change = r2(Math.max(0, tendered - amount));
        db.prepare('INSERT INTO payments(order_id,method,amount,tendered,change,ref,user_id,created_at) VALUES(?,?,?,?,?,?,?,?)')
          .run(orderId, method, amount, tendered, change, b.ref || null, user.id, nowLocal());
        const paidRow = db.prepare('SELECT SUM(amount) s FROM payments WHERE order_id=?').get(orderId);
        const paid = r2(paidRow.s);
        const done = paid + 0.009 >= Number(o.total);
        db.prepare('UPDATE orders SET paid=?, change_due=?, status=?, closed_at=? WHERE id=?')
          .run(paid, change, done ? 'paid' : 'open', done ? nowLocal() : null, orderId);
        if (done && o.table_id) db.prepare("UPDATE tables SET status='free', current_order_id=NULL WHERE id=?").run(o.table_id);
        if (done) consumeStock(db, orderId, user.id);
        // a credit sale goes on the customer's account instead of into the drawer
        if (done && method === 'credit' && cust) {
          db.prepare('UPDATE customers SET balance=balance+? WHERE id=?').run(amount, cust.id);
          db.prepare('INSERT INTO customer_moves(customer_id,kind,amount,order_id,reason,user_id,at) VALUES(?,?,?,?,?,?,?)')
            .run(cust.id, 'credit', amount, orderId, 'بيع آجل', user.id, nowLocal());
        }
        // and the bill earns points, so the loyalty balance moves without anyone typing it
        if (done && cust && getSetting(db, 'loyalty_enabled', true)) {
          const per = Number(getSetting(db, 'loyalty_earn_per', 10)) || 10;
          const earned = Math.floor(Number(o.total) / per);
          if (earned > 0) {
            db.prepare('UPDATE customers SET points=points+? WHERE id=?').run(earned, cust.id);
            db.prepare('INSERT INTO customer_moves(customer_id,kind,amount,order_id,reason,user_id,at) VALUES(?,?,?,?,?,?,?)')
              .run(cust.id, 'points', earned, orderId, 'نقاط من فاتورة', user.id, nowLocal());
          }
        }
        // payment success never depends on the printer: a missing or dead printer is a
        // warning on a successful payment, not a 500 after the money was recorded
        let printed = null;
        if (done && b.print !== false) {
          try { printed = await printService.printOrder(db, orderId, { renderPng, outDir, userId: user.id }); }
          catch (e) { printed = { ok: false, error: e.message }; }
        }
        audit(db, user.id, 'order_pay', 'order', orderId, { method, amount, done });
        return json(res, 200, { order: orderFull(db, orderId), print: printed,
          print_warning: printed && printed.ok === false ? (printed.error || 'الطباعة ما تمتش') : null, change });
      }

      if ((m = p.match(/^\/api\/orders\/(\d+)\/print$/)) && req.method === 'POST') {
        const r = await printService.printOrder(db, Number(m[1]), { renderPng, outDir, userId: user.id });
        return json(res, r.ok ? 200 : 502, r);
      }

      if ((m = p.match(/^\/api\/orders\/(\d+)\/void$/)) && req.method === 'POST') {
        const orderId = Number(m[1]);
        const o = db.prepare('SELECT * FROM orders WHERE id=?').get(orderId);
        if (!o) return json(res, 404, { error: 'الطلب مش موجود' });
        db.prepare("UPDATE orders SET status='void', closed_at=? WHERE id=?").run(nowLocal(), orderId);
        if (o.table_id) db.prepare("UPDATE tables SET status='free', current_order_id=NULL WHERE id=?").run(o.table_id);
        audit(db, user.id, 'order_void', 'order', orderId, {});
        return json(res, 200, { ok: true });
      }

      // Receipt designer: the stored layout, a live 80mm preview of it, and a reset.
      if (p === '/api/receipt-design' && req.method === 'GET') {
        return json(res, 200, {
          design: receiptDesign.getDesign(db),
          labels: { lines: receiptDesign.LINE_LABELS, fields: receiptDesign.FIELD_LABELS },
          defaults: receiptDesign.defaultDesign(),
          sizes: receiptDesign.SIZES, aligns: receiptDesign.ALIGNS,
        });
      }
      if (p === '/api/receipt-design' && (req.method === 'PUT' || req.method === 'POST')) {
        const b = await readBody(req);
        const clean = receiptDesign.saveDesign(db, b.design || b);
        audit(db, user.id, 'receipt_design', 'settings', null, { lines: clean.lines.length });
        return json(res, 200, { design: clean });
      }
      if (p === '/api/receipt-design/preview' && req.method === 'POST') {
        const b = await readBody(req).catch(() => ({}));
        const design = receiptDesign.normalize(b.design || receiptDesign.getDesign(db));
        let orderId = Number(b.orderId) || 0;
        if (!orderId) {
          const last = db.prepare("SELECT id FROM orders WHERE status='paid' ORDER BY id DESC LIMIT 1").get()
            || db.prepare('SELECT id FROM orders ORDER BY id DESC LIMIT 1').get();
          orderId = last ? last.id : 0;
        }
        let model;
        if (orderId) {
          model = receipt.buildReceiptModel(db, orderId);
        } else {
          model = {
            kind: 'receipt',
            shop: { name: getSetting(db, 'restaurant_name', 'Smart ResCafe'), address: getSetting(db, 'restaurant_address', ''),
              phone: getSetting(db, 'restaurant_phone', ''), taxNumber: getSetting(db, 'tax_number', ''),
              footer: getSetting(db, 'receipt_footer', ''), showLogo: true, logo: getSetting(db, 'logo_data', '') },
            meta: [{ key: 'number', label: 'فاتورة', value: '#1001' }, { key: 'date', label: 'التاريخ', value: nowLocal().slice(0, 16) },
              { key: 'type', label: 'النوع', value: 'صالة' }, { key: 'cashier', label: 'كاشير', value: user.name }],
            items: [{ qty: 1, name: 'كوباية شاي', modifiers: [], unit: '15.00', total: '15.00', notes: '' }],
            totals: [{ label: 'إجمالي الأصناف', value: '15.00' }, { label: 'الإجمالي', value: '15.00', bold: true, big: true }],
            currency: 'ج.م', uuid: '',
          };
        }
        return json(res, 200, { html: receipt.toHtml(model, { widthMm: 80, design }), orderId });
      }

      if ((m = p.match(/^\/api\/receipt\/(\d+)\.html$/)) && req.method === 'GET') {
        const width = Number(url.searchParams.get('width') || 80);
        const model = receipt.buildReceiptModel(db, Number(m[1]));
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        return res.end(receipt.toHtml(model, { widthMm: width, design: receiptDesign.getDesign(db) })
          .replace('</head>', '<link rel="stylesheet" href="/fonts/cairo.css"></head>'));
      }

      if (p === '/api/printers' && req.method === 'GET') {
        return json(res, 200, { printers: db.prepare('SELECT * FROM printers WHERE active=1 ORDER BY is_default DESC, id').all() });
      }

      if ((m = p.match(/^\/api\/printers\/(\d+)$/)) && req.method === 'PATCH') {
        const b = await readBody(req);
        const id = Number(m[1]);
        const fields = ['name', 'transport', 'host', 'port', 'width_mm', 'code_page', 'arabic_mode', 'active', 'is_default', 'kind'];
        const sets = []; const vals = [];
        for (const f of fields) if (b[f] !== undefined) { sets.push(`${f}=?`); vals.push(b[f]); }
        if (!sets.length) return json(res, 400, { error: 'مفيش حاجة تتعدل' });
        vals.push(id);
        db.prepare(`UPDATE printers SET ${sets.join(',')} WHERE id=?`).run(...vals);
        audit(db, user.id, 'printer_update', 'printer', id, b);
        return json(res, 200, { printer: db.prepare('SELECT * FROM printers WHERE id=?').get(id) });
      }

      if ((m = p.match(/^\/api\/printers\/(\d+)\/test$/)) && req.method === 'POST') {
        const r = await printService.testPrint(db, Number(m[1]), { renderPng, outDir, userId: user.id });
        return json(res, r.ok ? 200 : 502, r);
      }

      if (p === '/api/print-jobs' && req.method === 'GET') {
        return json(res, 200, { jobs: db.prepare('SELECT id,printer_id,kind,order_id,status,attempts,error,created_at,printed_at FROM print_jobs ORDER BY id DESC LIMIT 30').all() });
      }

      if (p === '/api/shifts/open' && req.method === 'POST') {
        const b = await readBody(req);
        const open = db.prepare("SELECT * FROM shifts WHERE user_id=? AND status='open'").get(user.id);
        if (open) return json(res, 400, { error: 'فيه وردية مفتوحة بالفعل' });
        const id = db.prepare("INSERT INTO shifts(branch_id,user_id,opened_at,opening_cash,status) VALUES(?,?,?,?,'open')")
          .run(user.branch_id, user.id, nowLocal(), Number(b.openingCash || 0)).lastInsertRowid;
        return json(res, 200, { shift: db.prepare('SELECT * FROM shifts WHERE id=?').get(id) });
      }

      if (p === '/api/shifts/close' && req.method === 'POST') {
        const b = await readBody(req);
        const shift = db.prepare("SELECT * FROM shifts WHERE user_id=? AND status='open' ORDER BY id DESC LIMIT 1").get(user.id);
        if (!shift) return json(res, 400, { error: 'مفيش وردية مفتوحة' });
        const cash = db.prepare(`SELECT COALESCE(SUM(p.amount),0) s FROM payments p JOIN orders o ON o.id=p.order_id
          WHERE o.shift_id=? AND p.method='cash'`).get(shift.id).s;
        const expected = r2(Number(shift.opening_cash) + Number(cash));
        db.prepare("UPDATE shifts SET status='closed', closed_at=?, closing_cash=?, expected_cash=? WHERE id=?")
          .run(nowLocal(), Number(b.closingCash || 0), expected, shift.id);
        return json(res, 200, { shift: db.prepare('SELECT * FROM shifts WHERE id=?').get(shift.id), expected });
      }

      // ---- the online ordering link the QR carries, and a fresh one on request
      if (p === '/api/online/link' && req.method === 'GET') {
        const tok = online.token(db);
        return json(res, 200, {
          token: tok, url: online.publicMenuLink(db) || ('/m/' + tok),
          short: online.storedLink(db), short_stale: online.shortLinkStale(db),
          on: online.featureOn(db, 'online_ordering'),
          registered_at: getSetting(db, 'online_registered_at', null),
        });
      }
      if (p === '/api/online/link/new' && req.method === 'POST') {
        setSetting(db, 'online_token', crypto.randomBytes(12).toString('hex'));
        const tok = online.token(db);
        let registered = null;
        try { registered = await online.registerBranch(db); } catch (e) { registered = { error: e.message }; }
        const short = await online.regeneratePublicLink(db);
        return json(res, 200, { token: tok, url: online.publicMenuLink(db) || ('/m/' + tok), short, registered });
      }

      // ---- the assistant: the photo goes to the relay, the proposal comes back for approval
      if (p === '/api/assistant/ask' && req.method === 'POST') {
        const b = await readBody(req);
        try {
          const out = await require('../core/assistant').ask(db, { prompt: b.prompt, image: b.image, mime: b.mime });
          audit(db, user.id, 'assistant_ask', 'assistant', null, { kind: out.proposal && out.proposal.kind, photo: Boolean(b.image) });
          return json(res, 200, out);
        } catch (e) { return json(res, 400, { error: e.message }); }
      }
      if (p === '/api/license/release' && req.method === 'POST') {
        const out = await relay.release(db);
        if (!out.ok) return json(res, 502, { error: out.error });
        audit(db, user.id, 'license_release', 'license', null, { device: out.device });
        return json(res, 200, out);
      }
      if (p === '/api/assistant/usage' && req.method === 'GET') {
        try { return json(res, 200, await require('../core/assistant').usage(db)); }
        catch (e) { return json(res, 400, { error: e.message, used: null, limit: null, off: true }); }
      }
      if (p === '/api/assistant/apply' && req.method === 'POST') {
        const b = await readBody(req);
        // the assistant acts with the asking user's own rights: what it writes needs that perm
        const kind = String((b.proposal && b.proposal.kind) || '');
        const need = kind === 'items' ? 'menu' : kind === 'purchase' ? 'purchases' : null;
        if (!need) return json(res, 400, { error: 'مفيش حاجة تتعتمد' });
        if (!can(perms, need)) return json(res, 403, { error: `مالكش صلاحية: ${PERMS[need] || need}` });
        try {
          const out = require('../core/assistant').apply(db, user.id, b.proposal, audit, user.name);
          return json(res, 200, out);
        } catch (e) { return json(res, 400, { error: e.message }); }
      }

      // ---- what the shop is told about while it works
      if (p === '/api/notify' && req.method === 'GET') {
        return json(res, 200, online.listNotifications(db, url.searchParams.get('since')));
      }
      if (p === '/api/notify/seen' && req.method === 'POST') {
        const b = await readBody(req);
        online.markSeen(db, b.ids);
        return json(res, 200, { ok: true });
      }

      if (p === '/api/settings' && req.method === 'GET') {
        return json(res, 200, { settings: Object.fromEntries(db.prepare('SELECT key,value FROM settings').all().map((r) => {
          try { return [r.key, JSON.parse(r.value)]; } catch { return [r.key, r.value]; }
        })) });
      }
      if (p === '/api/settings' && req.method === 'PATCH') {
        const b = await readBody(req);
        const changes = {};
        for (const [k, v] of Object.entries(b)) {
          const before = getSetting(db, k, null);
          if (JSON.stringify(before) !== JSON.stringify(v)) {
            changes[k] = { from: entities.logValue(before), to: entities.logValue(v) };
          }
          setSetting(db, k, v);
        }
        // the device's role is stored twice on purpose: the setting says how this copy is
        // configured, the devices row says how the shop sees it. Keep them in step here so
        // the screen can never show «رئيسي» in one place and «فرعي» in another.
        if (b.device_role === 'main' || b.device_role === 'client') {
          const me = deviceFor(db, req, user);
          if (me) {
            if (b.device_role === 'main') db.prepare("UPDATE devices SET kind='client' WHERE kind='main' AND id<>?").run(me.id);
            db.prepare('UPDATE devices SET kind=?, active=1 WHERE id=?').run(b.device_role, me.id);
          }
        }
        audit(db, user.id, 'settings_update', 'settings', null, { changes });
        // turning ordering on publishes the menu and makes the public link right away,
        // so a fresh install works from the switch alone
        if (b.online_ordering === true || b.online_ordering === 1 || b.online_ordering === '1') {
          const online = require('../core/online');
          online.ensurePublicLink(db).catch(() => {});
          online.pushMenu(db).catch(() => {});
        }
        return json(res, 200, { ok: true });
      }


      // ---------------------------------------------------------------- editable entities
      if (p === '/api/items' && req.method === 'POST') {
        const b = await readBody(req);
        if (!b.name) return json(res, 400, { error: 'الاسم مطلوب' });
        // branch_id left empty means the item belongs to every branch, which is how a shop with
        // one menu keeps working; a branch id makes it that branch's own item and price
        const id = db.prepare(`INSERT INTO items(category_id,name,name_en,code,barcode,price,cost,tax_rate,unit,kitchen_printer_id,notes,sort,min_qty,branch_id,weighed)
          VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(b.category_id || null, b.name, b.name_en || null, b.code || null, b.barcode || null,
          Number(b.price || 0), Number(b.cost || 0), b.tax_rate ?? null, b.unit || 'حبة', b.kitchen_printer_id || null, b.notes || null, b.sort || 0,
          Number(b.min_qty || 0), b.branch_id ? Number(b.branch_id) : null, b.weighed ? 1 : 0).lastInsertRowid;
        audit(db, user.id, 'item_create', 'item', id, b);
        return json(res, 200, { item: db.prepare('SELECT * FROM items WHERE id=?').get(id) });
      }

      if ((m = p.match(/^\/api\/items\/(\d+)$/))) {
        const id = Number(m[1]);
        const row = db.prepare('SELECT * FROM items WHERE id=?').get(id);
        if (!row) return json(res, 404, { error: 'الصنف مش موجود' });
        if (req.method === 'PATCH') {
          const b = await readBody(req);
          const fields = ['category_id', 'name', 'name_en', 'code', 'barcode', 'price', 'cost', 'tax_rate', 'unit', 'kitchen_printer_id', 'active', 'notes', 'sort', 'min_qty', 'weighed'];
          const sets = []; const vals = [];
          for (const f of fields) if (b[f] !== undefined) { sets.push(`${f}=?`); vals.push(b[f]); }
          if (!sets.length) return json(res, 400, { error: 'مفيش حاجة تتعدل' });
          vals.push(id);
          db.prepare(`UPDATE items SET ${sets.join(',')} WHERE id=?`).run(...vals);
          audit(db, user.id, 'item_update', 'item', id, b);
          return json(res, 200, { item: db.prepare('SELECT * FROM items WHERE id=?').get(id) });
        }
        if (req.method === 'DELETE') {
          // an item that has ever been sold is hidden, never erased, so old invoices keep their lines
          const used = db.prepare('SELECT COUNT(*) c FROM order_items WHERE item_id=?').get(id).c;
          if (used) db.prepare('UPDATE items SET active=0 WHERE id=?').run(id);
          else db.prepare('DELETE FROM items WHERE id=?').run(id);
          audit(db, user.id, used ? 'item_hide' : 'item_delete', 'item', id, { used });
          return json(res, 200, { ok: true, hidden: !!used });
        }
      }

      if (p === '/api/categories' && req.method === 'POST') {
        const b = await readBody(req);
        if (!b.name) return json(res, 400, { error: 'الاسم مطلوب' });
        const id = db.prepare('INSERT INTO categories(name,color,printer_id,sort) VALUES(?,?,?,?)')
          .run(b.name, b.color || '#3B8FD9', b.printer_id || null, b.sort || 0).lastInsertRowid;
        audit(db, user.id, 'category_create', 'category', id, b);
        return json(res, 200, { category: db.prepare('SELECT * FROM categories WHERE id=?').get(id) });
      }

      if ((m = p.match(/^\/api\/categories\/(\d+)$/)) && req.method === 'PATCH') {
        const b = await readBody(req);
        const id = Number(m[1]);
        const fields = ['name', 'name_en', 'color', 'printer_id', 'sort', 'active'];
        const sets = []; const vals = [];
        for (const f of fields) if (b[f] !== undefined) { sets.push(`${f}=?`); vals.push(b[f]); }
        if (!sets.length) return json(res, 400, { error: 'مفيش حاجة تتعدل' });
        vals.push(id);
        db.prepare(`UPDATE categories SET ${sets.join(',')} WHERE id=?`).run(...vals);
        audit(db, user.id, 'category_update', 'category', id, b);
        return json(res, 200, { category: db.prepare('SELECT * FROM categories WHERE id=?').get(id) });
      }

      if (p === '/api/tables' && req.method === 'POST') {
        const b = await readBody(req);
        if (!b.name) return json(res, 400, { error: 'اسم الطاولة مطلوب' });
        const id = db.prepare('INSERT INTO tables(branch_id,area_id,name,seats,shape) VALUES(?,?,?,?,?)')
          .run(user.branch_id, b.area_id || null, b.name, Number(b.seats || 4), b.shape || 'square').lastInsertRowid;
        audit(db, user.id, 'table_create', 'table', id, b);
        return json(res, 200, { table: db.prepare('SELECT * FROM tables WHERE id=?').get(id) });
      }

      if ((m = p.match(/^\/api\/tables\/(\d+)$/))) {
        const id = Number(m[1]);
        const row = db.prepare('SELECT * FROM tables WHERE id=?').get(id);
        if (!row) return json(res, 404, { error: 'الطاولة مش موجودة' });
        if (req.method === 'PATCH') {
          const b = await readBody(req);
          const fields = ['name', 'seats', 'area_id', 'shape', 'status', 'active'];
          const sets = []; const vals = [];
          for (const f of fields) if (b[f] !== undefined) { sets.push(`${f}=?`); vals.push(b[f]); }
          if (!sets.length) return json(res, 400, { error: 'مفيش حاجة تتعدل' });
          vals.push(id);
          db.prepare(`UPDATE tables SET ${sets.join(',')} WHERE id=?`).run(...vals);
          audit(db, user.id, 'table_update', 'table', id, b);
          return json(res, 200, { table: db.prepare('SELECT * FROM tables WHERE id=?').get(id) });
        }
        if (req.method === 'DELETE') {
          const busy = db.prepare("SELECT COUNT(*) c FROM orders WHERE table_id=? AND status IN ('open','held')").get(id).c;
          if (busy) return json(res, 400, { error: 'الطاولة عليها طلب مفتوح — اقفله الأول' });
          db.prepare('UPDATE tables SET active=0 WHERE id=?').run(id);
          audit(db, user.id, 'table_delete', 'table', id, {});
          return json(res, 200, { ok: true });
        }
      }

      // ---------------------------------------------------------------- cashier actions
      if ((m = p.match(/^\/api\/orders\/(\d+)\/split$/)) && req.method === 'POST') {
        const b = await readBody(req);
        const orderId = Number(m[1]);
        const o = db.prepare('SELECT * FROM orders WHERE id=?').get(orderId);
        if (!o) return json(res, 404, { error: 'الطلب مش موجود' });
        const lineIds = (b.lineIds || []).map(Number).filter(Boolean);
        if (!lineIds.length) return json(res, 400, { error: 'اختار الأصناف اللي هتتقسم' });
        const marks = lineIds.map(() => '?').join(',');
        const lines = db.prepare(`SELECT * FROM order_items WHERE order_id=? AND id IN (${marks}) AND status<>'void'`).all(orderId, ...lineIds);
        if (!lines.length) return json(res, 400, { error: 'مفيش أصناف صالحة للتقسيم' });
        if (lines.length === db.prepare("SELECT COUNT(*) c FROM order_items WHERE order_id=? AND status<>'void'").get(orderId).c) {
          return json(res, 400, { error: 'الطلب كله في سطر واحد — مفيش حاجة تتقسم' });
        }
        const number = nextOrderNumber(db, o.branch_id);
        const newId = db.prepare(`INSERT INTO orders(number,branch_id,type,table_id,waiter_id,cashier_id,shift_id,guests,service_rate,tax_rate,created_at,notes)
          VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`).run(number, o.branch_id, o.type, b.targetTableId || null, o.waiter_id, user.id, o.shift_id, 1,
          o.service_rate, o.tax_rate, nowLocal(), 'تقسيم من #' + o.number).lastInsertRowid;
        db.prepare(`UPDATE order_items SET order_id=? WHERE id IN (${marks})`).run(newId, ...lineIds);
        if (b.targetTableId) db.prepare("UPDATE tables SET status='occupied', current_order_id=? WHERE id=?").run(newId, b.targetTableId);
        recalc(db, orderId); recalc(db, newId);
        audit(db, user.id, 'order_split', 'order', orderId, { newId, lines: lineIds.length });
        return json(res, 200, { order: orderFull(db, orderId), split: orderFull(db, newId) });
      }

      if ((m = p.match(/^\/api\/orders\/(\d+)\/merge$/)) && req.method === 'POST') {
        const b = await readBody(req);
        const srcId = Number(m[1]);
        const dstId = Number(b.intoOrderId);
        if (srcId === dstId) return json(res, 400, { error: 'مش ممكن تدمج الطلب مع نفسه' });
        const src = db.prepare('SELECT * FROM orders WHERE id=?').get(srcId);
        const dst = db.prepare('SELECT * FROM orders WHERE id=?').get(dstId);
        if (!src || !dst) return json(res, 404, { error: 'طلب مش موجود' });
        if (src.status === 'paid' || dst.status === 'paid') return json(res, 400, { error: 'فيه طلب مدفوع — مش هينفع' });
        db.prepare('UPDATE order_items SET order_id=? WHERE order_id=?').run(dstId, srcId);
        db.prepare("UPDATE orders SET status='void', closed_at=?, notes=? WHERE id=?").run(nowLocal(), 'اتدمج في #' + dst.number, srcId);
        if (src.table_id) db.prepare("UPDATE tables SET status='free', current_order_id=NULL WHERE id=?").run(src.table_id);
        recalc(db, dstId);
        audit(db, user.id, 'order_merge', 'order', srcId, { into: dstId });
        return json(res, 200, { order: orderFull(db, dstId) });
      }

      if ((m = p.match(/^\/api\/orders\/(\d+)\/move$/)) && req.method === 'POST') {
        const b = await readBody(req);
        const orderId = Number(m[1]);
        const o = db.prepare('SELECT * FROM orders WHERE id=?').get(orderId);
        if (!o) return json(res, 404, { error: 'الطلب مش موجود' });
        const target = db.prepare('SELECT * FROM tables WHERE id=?').get(b.tableId);
        if (!target) return json(res, 404, { error: 'الطاولة مش موجودة' });
        const taken = db.prepare("SELECT id FROM orders WHERE table_id=? AND status IN ('open','held') AND id<>?").get(b.tableId, orderId);
        if (taken) return json(res, 400, { error: 'الطاولة عليها طلب تاني' });
        if (o.table_id) db.prepare("UPDATE tables SET status='free', current_order_id=NULL WHERE id=?").run(o.table_id);
        db.prepare('UPDATE orders SET table_id=? WHERE id=?').run(b.tableId, orderId);
        db.prepare("UPDATE tables SET status='occupied', current_order_id=? WHERE id=?").run(orderId, b.tableId);
        audit(db, user.id, 'order_move', 'order', orderId, { table: b.tableId });
        return json(res, 200, { order: orderFull(db, orderId) });
      }

      if ((m = p.match(/^\/api\/orders\/(\d+)\/discount$/)) && req.method === 'POST') {
        const b = await readBody(req);
        const orderId = Number(m[1]);
        if (b.pct != null && (Number(b.pct) < 0 || Number(b.pct) > 100)) return json(res, 400, { error: 'النسبة لازم تكون بين ٠ و١٠٠' });
        db.prepare('UPDATE orders SET discount=?, discount_pct=? WHERE id=?')
          .run(Number(b.amount || 0), Number(b.pct || 0), orderId);
        const o = recalc(db, orderId);
        if (o.discount > o.subtotal) return json(res, 400, { error: 'الخصم أكبر من الإجمالي' });
        audit(db, user.id, 'order_discount', 'order', orderId, b);
        return json(res, 200, { order: orderFull(db, orderId) });
      }

      if ((m = p.match(/^\/api\/orders\/(\d+)\/hold$/)) && req.method === 'POST') {
        const orderId = Number(m[1]);
        db.prepare("UPDATE orders SET status='held' WHERE id=? AND status='open'").run(orderId);
        audit(db, user.id, 'order_hold', 'order', orderId, {});
        return json(res, 200, { order: orderFull(db, orderId) });
      }

      if ((m = p.match(/^\/api\/orders\/(\d+)\/recall$/)) && req.method === 'POST') {
        const orderId = Number(m[1]);
        db.prepare("UPDATE orders SET status='open' WHERE id=? AND status='held'").run(orderId);
        audit(db, user.id, 'order_recall', 'order', orderId, {});
        return json(res, 200, { order: orderFull(db, orderId) });
      }

      if ((m = p.match(/^\/api\/order-items\/(\d+)\/send$/)) && req.method === 'POST') {
        const id = Number(m[1]);
        const row = db.prepare('SELECT * FROM order_items WHERE id=?').get(id);
        if (!row) return json(res, 404, { error: 'السطر مش موجود' });
        db.prepare("UPDATE order_items SET status='sent', sent_at=? WHERE id=?").run(nowLocal(), id);
        return json(res, 200, { order: orderFull(db, row.order_id) });
      }

      // ---------------------------------------------------------------- customers + staff
      if (p === '/api/customers' && req.method === 'GET') {
        const q = url.searchParams.get('q');
        const all = url.searchParams.get('all') === '1';
        // an archived customer keeps its invoices and its statement, so it stays readable
        // but out of the way unless the screen asks for it
        const live = all ? '1=1' : 'active=1';
        const rows = q
          ? db.prepare(`SELECT * FROM customers WHERE ${live} AND (name LIKE ? OR phone LIKE ?) ORDER BY id DESC LIMIT 200`).all('%' + q + '%', '%' + q + '%')
          : db.prepare(`SELECT * FROM customers WHERE ${live} ORDER BY id DESC LIMIT 200`).all();
        const stat = db.prepare("SELECT COUNT(*) orders, MAX(closed_at) last_visit, COALESCE(SUM(total),0) spent FROM orders WHERE customer_id=? AND status='paid'");
        return json(res, 200, { customers: rows.map((c) => ({ ...c, ...stat.get(c.id) })) });
      }
      if (p === '/api/customers' && req.method === 'POST') {
        const b = await readBody(req);
        try {
          const id = db.prepare('INSERT INTO customers(name,phone,address,notes) VALUES(?,?,?,?)')
            .run(b.name || null, b.phone || null, b.address || null, b.notes || null).lastInsertRowid;
          audit(db, user.id, 'customer_create', 'customer', id, {});
          return json(res, 200, { customer: db.prepare('SELECT * FROM customers WHERE id=?').get(id) });
        } catch (e) { return json(res, 400, { error: 'رقم التليفون مستخدم بالفعل' }); }
      }
      if ((m = p.match(/^\/api\/customers\/(\d+)$/)) && req.method === 'PATCH') {
        const b = await readBody(req);
        const id = Number(m[1]);
        const fields = ['name', 'phone', 'address', 'notes', 'points', 'balance'];
        const sets = []; const vals = [];
        for (const f of fields) if (b[f] !== undefined) { sets.push(`${f}=?`); vals.push(b[f]); }
        if (!sets.length) return json(res, 400, { error: 'مفيش حاجة تتعدل' });
        vals.push(id);
        db.prepare(`UPDATE customers SET ${sets.join(',')} WHERE id=?`).run(...vals);
        return json(res, 200, { customer: db.prepare('SELECT * FROM customers WHERE id=?').get(id) });
      }

      if (p === '/api/staff' && req.method === 'GET') {
        return json(res, 200, { staff: db.prepare('SELECT id,name,role,active,created_at FROM users ORDER BY id').all() });
      }
      if (p === '/api/staff' && req.method === 'POST') {
        const b = await readBody(req);
        if (!b.name) return json(res, 400, { error: 'الاسم مطلوب' });
        const pin = String(b.pin || '');
        if (pin.length < 4) return json(res, 400, { error: 'الرقم السري ٤ أرقام على الأقل' });
        const id = db.prepare('INSERT INTO users(branch_id,name,role,pin_hash) VALUES(?,?,?,?)')
          .run(user.branch_id, b.name, b.role || 'cashier', require('../core/db').hashPin(pin)).lastInsertRowid;
        audit(db, user.id, 'staff_create', 'user', id, { role: b.role });
        return json(res, 200, { staff: db.prepare('SELECT id,name,role,active FROM users WHERE id=?').get(id) });
      }
      if ((m = p.match(/^\/api\/staff\/(\d+)$/)) && req.method === 'PATCH') {
        const b = await readBody(req);
        const id = Number(m[1]);
        const sets = []; const vals = [];
        for (const f of ['name', 'role', 'active']) if (b[f] !== undefined) { sets.push(`${f}=?`); vals.push(b[f]); }
        if (b.pin) { sets.push('pin_hash=?'); vals.push(require('../core/db').hashPin(String(b.pin))); }
        if (!sets.length) return json(res, 400, { error: 'مفيش حاجة تتعدل' });
        vals.push(id);
        db.prepare(`UPDATE users SET ${sets.join(',')} WHERE id=?`).run(...vals);
        audit(db, user.id, 'staff_update', 'user', id, { ...b, pin: b.pin ? '***' : undefined });
        return json(res, 200, { staff: db.prepare('SELECT id,name,role,active FROM users WHERE id=?').get(id) });
      }

      if ((m = p.match(/^\/api\/printers\/(\d+)$/)) && req.method === 'DELETE') {
        const id = Number(m[1]);
        db.prepare('UPDATE printers SET active=0, is_default=0 WHERE id=?').run(id);
        audit(db, user.id, 'printer_delete', 'printer', id, {});
        return json(res, 200, { ok: true });
      }


      // ---------------------------------------------------------------- recipes, stock, profit
      if (p === '/api/stock' && req.method === 'GET') {
        const rows = db.prepare('SELECT * FROM stock_items WHERE active=1 ORDER BY name').all()
          .map((x) => ({ ...x, value: r2(x.qty * x.cost), low: x.qty <= x.min_qty }));
        return json(res, 200, { stock: rows, total_value: r2(rows.reduce((a, b) => a + b.value, 0)) });
      }
      if (p === '/api/stock' && req.method === 'POST') {
        const b = await readBody(req);
        if (!b.name) return json(res, 400, { error: 'الاسم مطلوب' });
        const opening = Number(b.opening_qty != null ? b.opening_qty : (b.qty || 0));
        const id = db.prepare('INSERT INTO stock_items(name,unit,qty,min_qty,cost,opening_qty) VALUES(?,?,?,?,?,?)')
          .run(b.name, b.unit || 'كجم', opening, Number(b.min_qty || 0), Number(b.cost || 0), opening).lastInsertRowid;
        // the balance it starts with is a movement like any other, so the history adds up
        if (opening) {
          db.prepare('INSERT INTO stock_moves(stock_item_id,qty,kind,ref,user_id,at) VALUES(?,?,?,?,?,?)')
            .run(id, opening, 'opening', 'رصيد افتتاحي', user.id, nowLocal());
        }
        audit(db, user.id, 'stock_create', 'stock', id, b);
        return json(res, 200, { item: db.prepare('SELECT * FROM stock_items WHERE id=?').get(id) });
      }
      if ((m = p.match(/^\/api\/stock\/(\d+)$/))) {
        const id = Number(m[1]);
        if (req.method === 'PATCH') {
          const b = await readBody(req);
          const sets = []; const vals = [];
          for (const f of ['name', 'unit', 'qty', 'min_qty', 'cost', 'active']) if (b[f] !== undefined) { sets.push(`${f}=?`); vals.push(b[f]); }
          if (!sets.length) return json(res, 400, { error: 'مفيش حاجة تتعدل' });
          vals.push(id);
          db.prepare(`UPDATE stock_items SET ${sets.join(',')} WHERE id=?`).run(...vals);
          if (b.cost !== undefined) recalcAllCosts(db);
          audit(db, user.id, 'stock_update', 'stock', id, b);
          return json(res, 200, { item: db.prepare('SELECT * FROM stock_items WHERE id=?').get(id) });
        }
        if (req.method === 'DELETE') {
          const used = db.prepare('SELECT COUNT(*) c FROM recipes WHERE stock_item_id=?').get(id).c;
          if (used) return json(res, 400, { error: 'المادة داخلة في وصفة — شيلها من الوصفة الأول' });
          db.prepare('UPDATE stock_items SET active=0 WHERE id=?').run(id);
          return json(res, 200, { ok: true });
        }
      }
      if ((m = p.match(/^\/api\/stock\/(\d+)\/move$/)) && req.method === 'POST') {
        const b = await readBody(req);
        const id = Number(m[1]);
        const qty = Number(b.qty || 0);
        if (!qty) return json(res, 400, { error: 'الكمية مطلوبة' });
        db.prepare('UPDATE stock_items SET qty=qty+? WHERE id=?').run(qty, id);
        db.prepare('INSERT INTO stock_moves(stock_item_id,qty,kind,ref,user_id,at) VALUES(?,?,?,?,?,?)')
          .run(id, qty, b.kind || 'adjust', b.ref || null, user.id, nowLocal());
        audit(db, user.id, 'stock_move', 'stock', id, { qty, kind: b.kind });
        return json(res, 200, { item: db.prepare('SELECT * FROM stock_items WHERE id=?').get(id) });
      }

      if ((m = p.match(/^\/api\/recipes\/(\d+)$/))) {
        const itemId = Number(m[1]);
        const item = db.prepare('SELECT * FROM items WHERE id=?').get(itemId);
        if (!item) return json(res, 404, { error: 'الصنف مش موجود' });
        if (req.method === 'GET') {
          return json(res, 200, recipeReport(db, itemId));
        }
        if (req.method === 'PUT') {
          const b = await readBody(req);
          const lines = (b.lines || []).filter((l) => l.stock_item_id && Number(l.qty) > 0);
          const tx = db.transaction(() => {
            db.prepare('DELETE FROM recipes WHERE item_id=?').run(itemId);
            for (const l of lines) {
              db.prepare('INSERT INTO recipes(item_id,stock_item_id,qty) VALUES(?,?,?)').run(itemId, Number(l.stock_item_id), Number(l.qty));
            }
            // a recipe sets the cost; removing the last line leaves the hand-typed cost alone
            if (lines.length) db.prepare('UPDATE items SET cost=? WHERE id=?').run(recipeCost(db, itemId), itemId);
          });
          tx();
          audit(db, user.id, 'recipe_update', 'item', itemId, { lines: lines.length });
          return json(res, 200, recipeReport(db, itemId));
        }
      }

      if (p === '/api/profit' && req.method === 'GET') {
        const days = Number(url.searchParams.get('days') || 30);
        const since = new Date(Date.now() - days * 86400000).toISOString().slice(0, 19).replace('T', ' ');
        const rows = db.prepare(`SELECT oi.item_id, oi.name, SUM(oi.qty) qty, SUM(oi.line_total) revenue
          FROM order_items oi JOIN orders o ON o.id=oi.order_id
          WHERE o.status='paid' AND oi.status<>'void' AND o.closed_at >= ?
          GROUP BY oi.item_id, oi.name ORDER BY revenue DESC`).all(since);
        const items = rows.map((r) => {
          const it = db.prepare('SELECT price, cost FROM items WHERE id=?').get(r.item_id) || { price: 0, cost: 0 };
          const cost = r2(Number(it.cost || 0) * Number(r.qty));
          const revenue = r2(r.revenue);
          const profit = r2(revenue - cost);
          return { item_id: r.item_id, name: r.name, qty: Number(r.qty), revenue, cost, profit,
            margin: revenue ? Math.round((profit / revenue) * 1000) / 10 : 0, has_recipe: !!db.prepare('SELECT COUNT(*) c FROM recipes WHERE item_id=?').get(r.item_id).c };
        });
        const totals = items.reduce((a, b) => ({ revenue: a.revenue + b.revenue, cost: a.cost + b.cost, profit: a.profit + b.profit, qty: a.qty + b.qty }), { revenue: 0, cost: 0, profit: 0, qty: 0 });
        return json(res, 200, { days, items, totals: { ...totals, revenue: r2(totals.revenue), cost: r2(totals.cost), profit: r2(totals.profit) },
          missing_recipe: items.filter((i) => !i.has_recipe).length });
      }

      // ---------------------------------------------------------------- kitchen
      if (p === '/api/kitchen' && req.method === 'GET') {
        const rows = db.prepare(`SELECT oi.id, oi.name, oi.qty, oi.notes, oi.modifiers, oi.status, oi.sent_at, oi.order_id,
            o.number, o.type, t.name AS table_name, o.created_at
          FROM order_items oi JOIN orders o ON o.id=oi.order_id LEFT JOIN tables t ON t.id=o.table_id
          WHERE o.status IN ('open','held') AND oi.status IN ('sent','preparing','ready')
          ORDER BY oi.sent_at, oi.id`).all();
        return json(res, 200, { tickets: rows.map((r) => ({ ...r, modifiers: r.modifiers ? JSON.parse(r.modifiers) : [] })) });
      }
      if ((m = p.match(/^\/api\/kitchen\/(\d+)$/)) && req.method === 'POST') {
        const b = await readBody(req);
        const id = Number(m[1]);
        const allowed = ['sent', 'preparing', 'ready', 'served'];
        if (!allowed.includes(b.status)) return json(res, 400, { error: 'حالة غير معروفة' });
        db.prepare('UPDATE order_items SET status=? WHERE id=?').run(b.status, id);
        audit(db, user.id, 'kitchen_status', 'order_item', id, { status: b.status });
        return json(res, 200, { ok: true });
      }


      // ---------------------------------------------------------------- modifiers editor
      if ((m = p.match(/^\/api\/items\/(\d+)\/modifiers$/)) && req.method === 'GET') {
        const itemId = Number(m[1]);
        const groups = db.prepare('SELECT * FROM modifier_groups WHERE item_id=? ORDER BY sort, id').all(itemId);
        return json(res, 200, { groups: groups.map((g) => ({ ...g, options: db.prepare('SELECT * FROM modifiers WHERE group_id=? ORDER BY sort, id').all(g.id) })) });
      }
      if (p === '/api/modifier-groups' && req.method === 'POST') {
        const b = await readBody(req);
        if (!b.name || !b.item_id) return json(res, 400, { error: 'الاسم والصنف مطلوبين' });
        const id = db.prepare('INSERT INTO modifier_groups(item_id,name,required,max_select) VALUES(?,?,?,?)')
          .run(Number(b.item_id), b.name, b.required ? 1 : 0, Number(b.max_select || 1)).lastInsertRowid;
        audit(db, user.id, 'modifier_group_create', 'item', b.item_id, b);
        return json(res, 200, { group: db.prepare('SELECT * FROM modifier_groups WHERE id=?').get(id) });
      }
      if ((m = p.match(/^\/api\/modifier-groups\/(\d+)$/))) {
        const id = Number(m[1]);
        if (req.method === 'PATCH') {
          const b = await readBody(req);
          const sets = []; const vals = [];
          for (const f of ['name', 'required', 'max_select', 'sort']) if (b[f] !== undefined) { sets.push(`${f}=?`); vals.push(b[f]); }
          if (!sets.length) return json(res, 400, { error: 'مفيش حاجة تتعدل' });
          vals.push(id);
          db.prepare(`UPDATE modifier_groups SET ${sets.join(',')} WHERE id=?`).run(...vals);
          return json(res, 200, { group: db.prepare('SELECT * FROM modifier_groups WHERE id=?').get(id) });
        }
        if (req.method === 'DELETE') {
          db.prepare('DELETE FROM modifiers WHERE group_id=?').run(id);
          db.prepare('DELETE FROM modifier_groups WHERE id=?').run(id);
          audit(db, user.id, 'modifier_group_delete', 'modifier_group', id, {});
          return json(res, 200, { ok: true });
        }
      }
      if (p === '/api/modifiers' && req.method === 'POST') {
        const b = await readBody(req);
        if (!b.name || !b.group_id) return json(res, 400, { error: 'الاسم مطلوب' });
        const id = db.prepare('INSERT INTO modifiers(group_id,name,price) VALUES(?,?,?)')
          .run(Number(b.group_id), b.name, Number(b.price || 0)).lastInsertRowid;
        return json(res, 200, { modifier: db.prepare('SELECT * FROM modifiers WHERE id=?').get(id) });
      }
      if ((m = p.match(/^\/api\/modifiers\/(\d+)$/))) {
        const id = Number(m[1]);
        if (req.method === 'PATCH') {
          const b = await readBody(req);
          const sets = []; const vals = [];
          for (const f of ['name', 'price', 'sort']) if (b[f] !== undefined) { sets.push(`${f}=?`); vals.push(b[f]); }
          if (!sets.length) return json(res, 400, { error: 'مفيش حاجة تتعدل' });
          vals.push(id);
          db.prepare(`UPDATE modifiers SET ${sets.join(',')} WHERE id=?`).run(...vals);
          return json(res, 200, { modifier: db.prepare('SELECT * FROM modifiers WHERE id=?').get(id) });
        }
        if (req.method === 'DELETE') {
          db.prepare('DELETE FROM modifiers WHERE id=?').run(id);
          return json(res, 200, { ok: true });
        }
      }

      // ---------------------------------------------------------------- reports
      if (p === '/api/reports/summary' && req.method === 'GET') {
        return json(res, 200, reportSummary(db, rangeOf(url)));
      }
      if (p === '/api/reports/hours' && req.method === 'GET') {
        const date = url.searchParams.get('date') || nowLocal().slice(0, 10);
        const rows = db.prepare(`SELECT substr(closed_at,12,2) h, COUNT(*) c, SUM(total) t
          FROM orders WHERE status='paid' AND substr(closed_at,1,10)=? GROUP BY h ORDER BY h`).all(date);
        const hours = [];
        for (let i = 0; i < 24; i++) {
          const hh = String(i).padStart(2, '0');
          const row = rows.find((r) => r.h === hh);
          hours.push({ hour: hh, orders: row ? row.c : 0, total: r2(row ? row.t : 0) });
        }
        return json(res, 200, { date, hours });
      }
      if (p === '/api/reports/items' && req.method === 'GET') {
        return json(res, 200, reportItems(db, rangeOf(url)));
      }
      if (p === '/api/reports/print' && req.method === 'POST') {
        const b = await readBody(req);
        const range = { from: b.from || nowLocal().slice(0, 10) + ' 00:00:00', to: b.to || nowLocal() };
        const sum = reportSummary(db, range);
        const items = reportItems(db, range).items.slice(0, 18);
        const model = {
          shop: { name: getSetting(db, 'restaurant_name', 'Smart ResCafe'), address: 'تقرير مبيعات', phone: '', taxNumber: '', footer: 'تقرير من Smart ResCafe', showLogo: true },
          meta: [{ label: 'من', value: range.from.slice(0, 16) }, { label: 'إلى', value: range.to.slice(0, 16) }, { label: 'فواتير', value: String(sum.orders) }],
          items: items.map((i) => ({ qty: i.qty, name: i.name, modifiers: [], unit: money2(i.revenue), total: money2(i.revenue), notes: '' })),
          totals: [
            { label: 'إجمالي المبيعات', value: money2(sum.gross) },
            { label: 'الخصم', value: money2(sum.discount) },
            { label: 'الخدمة', value: money2(sum.service) },
            { label: 'الضريبة', value: money2(sum.tax) },
            { label: 'الصافي', value: money2(sum.total), bold: true, big: true },
            ...sum.by_method.map((m) => ({ label: 'دفع ' + (m.method === 'cash' ? 'كاش' : m.method === 'card' ? 'فيزا' : m.method === 'wallet' ? 'محفظة' : m.method), value: money2(m.amount) })),
          ],
          currency: getSetting(db, 'currency', 'ج.م'), uuid: '',
        };
        const out = await printService.printModel(db, model, { kind: 'report', renderPng, outDir, userId: user.id });
        audit(db, user.id, 'report_print', 'report', null, range);
        return json(res, out.ok ? 200 : 502, out);
      }
      if (p === '/api/closings/preview' && req.method === 'GET') {
        const shift = db.prepare("SELECT * FROM shifts WHERE status='open' ORDER BY id DESC LIMIT 1").get();
        const day = nowLocal().slice(0, 10);
        const range = shift ? { from: shift.opened_at, to: nowLocal() } : { from: day + ' 00:00:00', to: nowLocal() };
        const sum = shift ? reportSummary(db, range, shift.id) : reportSummary(db, range);
        const cash = shift ? shiftCash(db, shift) : (sum.by_method.find((m) => m.method === 'cash') || { amount: 0 }).amount;
        const opening = shift ? Number(shift.opening_cash) : 0;
        return json(res, 200, { shift_id: shift ? shift.id : null, kind: shift ? 'shift' : 'day', opening_cash: opening,
          cash_sales: cash, expected_cash: r2(opening + cash),
          orders: sum.orders, total: sum.total, from: range.from });
      }
      if (p === '/api/closings' && req.method === 'GET') {
        return json(res, 200, { closings: db.prepare('SELECT id,at,shift_id,kind,data FROM closings ORDER BY id DESC LIMIT 30').all().map((c) => ({ ...c, data: safeJson(c.data) })) });
      }
      if (p === '/api/closings' && req.method === 'POST') {
        const b = await readBody(req);
        const shift = db.prepare("SELECT * FROM shifts WHERE status='open' ORDER BY id DESC LIMIT 1").get();
        const day = nowLocal().slice(0, 10);
        const range = shift ? { from: shift.opened_at, to: nowLocal() } : { from: day + ' 00:00:00', to: nowLocal() };
        const sum = shift ? reportSummary(db, range, shift.id) : reportSummary(db, range);
        const cash = shift ? shiftCash(db, shift) : (sum.by_method.find((m) => m.method === 'cash') || { amount: 0 }).amount;
        const opening = shift ? Number(shift.opening_cash) : 0;
        const expected = r2(opening + cash);
        const counted = Number(b.countedCash || 0);
        const data = { ...sum, shift_id: shift ? shift.id : null, opening_cash: opening, cash_sales: cash, expected_cash: expected, counted_cash: counted,
          difference: r2(counted - expected), closed_by: user.name, range };
        const id = db.prepare('INSERT INTO closings(at,shift_id,kind,data) VALUES(?,?,?,?)')
          .run(nowLocal(), shift ? shift.id : null, shift ? 'shift' : 'day', JSON.stringify(data)).lastInsertRowid;
        if (shift) {
          db.prepare("UPDATE shifts SET status='closed', closed_at=?, closing_cash=?, expected_cash=? WHERE id=?")
            .run(nowLocal(), counted, expected, shift.id);
        }
        audit(db, user.id, 'closing', 'closing', id, { expected, counted });
        return json(res, 200, { closing: { id, data } });
      }

      // ---------------------------------------------------------------- home dashboard
      if (p === '/api/dashboard' && req.method === 'GET') {
        const day = nowLocal().slice(0, 10);
        const from = day + ' 00:00:00', to = day + ' 23:59:59';
        const branches = require('../core/branches');
        const scope = branches.scope(db, url.searchParams.get('branch'));
        const one = (sql, ...a) => db.prepare(sql).get(...a).c || 0;
        const sum = (sql, ...a) => r2(db.prepare(sql).get(...a).s || 0);
        const bArg = scope.all ? [] : [scope.branchId];
        const bAnd = scope.all ? '' : ' AND branch_id=?';
        const payAnd = scope.all ? '' : ' AND p.order_id IN (SELECT id FROM orders WHERE branch_id=?)';
        const openShift = scope.all
          ? db.prepare("SELECT * FROM shifts WHERE status='open' ORDER BY id DESC LIMIT 1").get()
          : db.prepare("SELECT * FROM shifts WHERE status='open' AND branch_id=? ORDER BY id DESC LIMIT 1").get(scope.branchId);
        const perBranch = branches.active(db).map((b) => ({
          id: b.id, name: b.name,
          open: db.prepare("SELECT COUNT(*) c FROM orders WHERE status='open' AND branch_id=?").get(b.id).c,
          sales: r2(db.prepare("SELECT COALESCE(SUM(total),0) s FROM orders WHERE status='paid' AND closed_at BETWEEN ? AND ? AND branch_id=?").get(from, to, b.id).s),
          shift: db.prepare("SELECT id,opened_at,opening_cash FROM shifts WHERE status='open' AND branch_id=? ORDER BY id DESC LIMIT 1").get(b.id) || null,
        }));
        return json(res, 200, {
          day,
          scope: scope.all ? 'all' : 'branch',
          branch: scope.branch,
          branches: perBranch,
          counts: {
            unpaid: one("SELECT COUNT(*) c FROM orders WHERE status='open'" + bAnd, ...bArg),
            pending: one("SELECT COUNT(*) c FROM orders WHERE status='held'" + bAnd, ...bArg),
            deleted: one("SELECT COUNT(*) c FROM orders WHERE status='void' AND created_at BETWEEN ? AND ?" + bAnd, from, to, ...bArg),
            complaints: one("SELECT COUNT(*) c FROM complaints WHERE status='open'"),
            new_customers: one("SELECT COUNT(*) c FROM customers WHERE substr(created_at,1,10)=?", day),
            riders: one(`SELECT COUNT(*) c FROM drivers d WHERE d.active=1 AND NOT EXISTS (
              SELECT 1 FROM orders o WHERE o.driver_id=d.id AND o.status IN ('open','held'))`),
          },
          today: {
            sales: sum("SELECT COALESCE(SUM(total),0) s FROM orders WHERE status='paid' AND closed_at BETWEEN ? AND ?" + bAnd, from, to, ...bArg),
            cash: sum("SELECT COALESCE(SUM(p.amount),0) s FROM payments p WHERE p.method='cash' AND p.created_at BETWEEN ? AND ?" + payAnd, from, to, ...bArg),
            credit: sum("SELECT COALESCE(SUM(p.amount),0) s FROM payments p WHERE p.method='credit' AND p.created_at BETWEEN ? AND ?" + payAnd, from, to, ...bArg),
            credit_settled: sum("SELECT COALESCE(SUM(-m.amount),0) s FROM customer_moves m WHERE m.kind='credit' AND m.amount<0 AND m.at BETWEEN ? AND ?", from, to),
            // purchases and expenses carry no branch column yet, so they stay shop-wide until
            // they do: better an honest shop-wide figure than one that pretends to be per branch
            purchases: sum("SELECT COALESCE(SUM(total),0) s FROM purchases WHERE at BETWEEN ? AND ?", from, to),
            expenses: sum("SELECT COALESCE(SUM(amount),0) s FROM expenses WHERE at BETWEEN ? AND ?", from, to),
            orders: one("SELECT COUNT(*) c FROM orders WHERE status='paid' AND closed_at BETWEEN ? AND ?" + bAnd, from, to, ...bArg),
            shifts_closed: one("SELECT COUNT(*) c FROM shifts WHERE status='closed' AND closed_at BETWEEN ? AND ?" + bAnd, from, to, ...bArg),
            shift_open: openShift ? { id: openShift.id, at: openShift.opened_at, opening_cash: Number(openShift.opening_cash) } : null,
          },
        });
      }
      if (p === '/api/dashboard/list' && req.method === 'GET') {
        const of = url.searchParams.get('of');
        const day = nowLocal().slice(0, 10);
        const from = day + ' 00:00:00', to = day + ' 23:59:59';
        if (of === 'unpaid' || of === 'pending' || of === 'deleted') {
          const status = of === 'unpaid' ? 'open' : of === 'pending' ? 'held' : 'void';
          const rows = db.prepare(`SELECT o.id,o.number,o.type,o.total,o.created_at,o.status,t.name table_name, c.name customer_name
            FROM orders o LEFT JOIN tables t ON t.id=o.table_id LEFT JOIN customers c ON c.id=o.customer_id
            WHERE o.status=? ${of === 'deleted' ? 'AND o.created_at BETWEEN ? AND ?' : ''}
            ORDER BY o.id DESC LIMIT 200`).all(...(of === 'deleted' ? [status, from, to] : [status]));
          return json(res, 200, { of, rows });
        }
        if (of === 'complaints') {
          return json(res, 200, { of, rows: db.prepare('SELECT * FROM complaints ORDER BY id DESC LIMIT 200').all() });
        }
        if (of === 'new_customers') {
          return json(res, 200, { of, rows: db.prepare('SELECT * FROM customers WHERE substr(created_at,1,10)=? ORDER BY id DESC').all(day) });
        }
        if (of === 'riders') {
          return json(res, 200, { of, rows: db.prepare(`SELECT d.*, z.name zone_name FROM drivers d LEFT JOIN zones z ON z.id=d.zone_id
            WHERE d.active=1 AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.driver_id=d.id AND o.status IN ('open','held')) ORDER BY d.name`).all() });
        }
        return json(res, 400, { error: 'قائمة غير معروفة' });
      }

      // ---------------------------------------------------------------- complaints
      // Call centre: who is on the line, what they ordered before, and a log of the calls.
      if (p === '/api/callcenter/lookup' && req.method === 'GET') {
        const qs = new URL(req.url, 'http://localhost').searchParams;
        const phone = (qs.get('phone') || '').trim();
        if (!phone) return json(res, 400, { error: 'اكتب رقم التليفون' });
        const customer = db.prepare('SELECT * FROM customers WHERE phone LIKE ? ORDER BY id DESC LIMIT 1').get('%' + phone + '%') || null;
        const orders = customer ? db.prepare(`SELECT id,number,type,total,closed_at,created_at FROM orders
          WHERE customer_id=? AND status='paid' ORDER BY id DESC LIMIT 5`).all(customer.id) : [];
        const stats = customer
          ? db.prepare("SELECT COUNT(*) orders, COALESCE(SUM(total),0) spent, MAX(closed_at) last FROM orders WHERE customer_id=? AND status='paid'").get(customer.id)
          : { orders: 0, spent: 0, last: null };
        const calls = db.prepare('SELECT * FROM calls WHERE phone LIKE ? ORDER BY id DESC LIMIT 5').all('%' + phone + '%');
        return json(res, 200, { customer, orders, stats, calls });
      }
      if (p === '/api/calls') {
        if (req.method === 'GET') {
          const qs = new URL(req.url, 'http://localhost').searchParams;
          const day = (qs.get('day') || '').trim();
          const rows = day
            ? db.prepare('SELECT * FROM calls WHERE at LIKE ? ORDER BY id DESC LIMIT 300').all(day + '%')
            : db.prepare('SELECT * FROM calls ORDER BY id DESC LIMIT 200').all();
          return json(res, 200, { calls: rows });
        }
        if (req.method === 'POST') {
          const b = await readBody(req);
          const id = db.prepare(`INSERT INTO calls(at,phone,customer_id,name,direction,outcome,order_id,notes,user_id)
            VALUES(?,?,?,?,?,?,?,?,?)`).run(nowLocal(), b.phone || null, b.customer_id || null, b.name || null,
            b.direction === 'out' ? 'out' : 'in', b.outcome || 'ordered', b.order_id || null, b.notes || null, user.id).lastInsertRowid;
          audit(db, user.id, 'call_log', 'call', id, { outcome: b.outcome });
          return json(res, 200, { call: db.prepare('SELECT * FROM calls WHERE id=?').get(id) });
        }
      }
      if ((m = p.match(/^\/api\/calls\/(\d+)$/)) && req.method === 'PATCH') {
        const b = await readBody(req);
        const id = Number(m[1]);
        const call = db.prepare('SELECT * FROM calls WHERE id=?').get(id);
        if (!call) return json(res, 404, { error: 'المكالمة مش موجودة' });
        const sets = []; const vals = [];
        for (const f of ['outcome', 'notes', 'order_id', 'name', 'phone']) if (b[f] !== undefined) { sets.push(`${f}=?`); vals.push(b[f]); }
        if (sets.length) db.prepare(`UPDATE calls SET ${sets.join(', ')} WHERE id=?`).run(...vals, id);
        return json(res, 200, { call: db.prepare('SELECT * FROM calls WHERE id=?').get(id) });
      }

      if (p === '/api/complaints') {
        if (req.method === 'GET') return json(res, 200, { complaints: db.prepare('SELECT * FROM complaints ORDER BY id DESC LIMIT 200').all() });
        if (req.method === 'POST') {
          const b = await readBody(req);
          if (!b.text) return json(res, 400, { error: 'اكتب الشكوى' });
          const id = db.prepare('INSERT INTO complaints(at,customer_id,order_id,name,phone,text,user_id) VALUES(?,?,?,?,?,?,?)')
            .run(nowLocal(), b.customer_id || null, b.order_id || null, b.name || null, b.phone || null, b.text, user.id).lastInsertRowid;
          audit(db, user.id, 'complaint_create', 'complaint', id, {});
          return json(res, 200, { complaint: db.prepare('SELECT * FROM complaints WHERE id=?').get(id) });
        }
      }
      if ((m = p.match(/^\/api\/complaints\/(\d+)$/))) {
        const id = Number(m[1]);
        if (req.method === 'PATCH') {
          const b = await readBody(req);
          const sets = []; const vals = [];
          for (const f of ['text', 'status', 'resolution', 'name', 'phone']) if (b[f] !== undefined) { sets.push(`${f}=?`); vals.push(b[f]); }
          if (!sets.length) return json(res, 400, { error: 'مفيش حاجة تتعدل' });
          vals.push(id);
          db.prepare(`UPDATE complaints SET ${sets.join(',')} WHERE id=?`).run(...vals);
          return json(res, 200, { complaint: db.prepare('SELECT * FROM complaints WHERE id=?').get(id) });
        }
        if (req.method === 'DELETE') { db.prepare('DELETE FROM complaints WHERE id=?').run(id); return json(res, 200, { ok: true }); }
      }

      // ---------------------------------------------------------------- cash expenses
      if (p === '/api/expenses') {
        if (req.method === 'GET') {
          const day = url.searchParams.get('date') || nowLocal().slice(0, 10);
          const rows = db.prepare('SELECT * FROM expenses WHERE substr(at,1,10)=? ORDER BY id DESC').all(day);
          return json(res, 200, { date: day, expenses: rows, total: r2(rows.reduce((a, x) => a + Number(x.amount), 0)) });
        }
        if (req.method === 'POST') {
          const b = await readBody(req);
          if (!Number(b.amount)) return json(res, 400, { error: 'اكتب المبلغ' });
          const shift = db.prepare("SELECT id FROM shifts WHERE status='open' ORDER BY id DESC LIMIT 1").get();
          const id = db.prepare('INSERT INTO expenses(at,category,amount,note,user_id,shift_id) VALUES(?,?,?,?,?,?)')
            .run(nowLocal(), b.category || 'مصروف', r2(b.amount), b.note || null, user.id, shift ? shift.id : null).lastInsertRowid;
          return json(res, 200, { expense: db.prepare('SELECT * FROM expenses WHERE id=?').get(id) });
        }
      }
      if ((m = p.match(/^\/api\/expenses\/(\d+)$/)) && req.method === 'DELETE') {
        db.prepare('DELETE FROM expenses WHERE id=?').run(Number(m[1]));
        return json(res, 200, { ok: true });
      }

      // ---------------------------------------------------------------- customers: detail, moves, delete
      if ((m = p.match(/^\/api\/customers\/(\d+)$/))) {
        const id = Number(m[1]);
        const c = db.prepare('SELECT * FROM customers WHERE id=?').get(id);
        if (!c) return json(res, 404, { error: 'العميل مش موجود' });
        if (req.method === 'GET') {
          return json(res, 200, {
            customer: c,
            orders: db.prepare("SELECT id,number,type,total,closed_at FROM orders WHERE customer_id=? AND status='paid' ORDER BY id DESC LIMIT 50").all(id),
            moves: db.prepare('SELECT * FROM customer_moves WHERE customer_id=? ORDER BY id DESC LIMIT 100').all(id),
          });
        }
        if (req.method === 'DELETE') {
          const used = db.prepare('SELECT COUNT(*) c FROM orders WHERE customer_id=?').get(id).c;
          if (used) return json(res, 400, { error: 'العميل عليه فواتير — مينفعش يتمسح، اقدر تعدله أو تقفله' });
          db.prepare('DELETE FROM customer_moves WHERE customer_id=?').run(id);
          db.prepare('DELETE FROM customers WHERE id=?').run(id);
          audit(db, user.id, 'customer_delete', 'customer', id, {});
          return json(res, 200, { ok: true });
        }
      }
      if ((m = p.match(/^\/api\/customers\/(\d+)\/move$/)) && req.method === 'POST') {
        const id = Number(m[1]);
        const c = db.prepare('SELECT * FROM customers WHERE id=?').get(id);
        if (!c) return json(res, 404, { error: 'العميل مش موجود' });
        const b = await readBody(req);
        const kind = b.kind === 'credit' ? 'credit' : 'points';
        const amount = Number(b.amount || 0);
        if (!amount) return json(res, 400, { error: 'اكتب قيمة' });
        if (kind === 'points') db.prepare('UPDATE customers SET points=points+? WHERE id=?').run(Math.round(amount), id);
        else db.prepare('UPDATE customers SET balance=balance+? WHERE id=?').run(r2(amount), id);
        db.prepare('INSERT INTO customer_moves(customer_id,kind,amount,order_id,reason,user_id,at) VALUES(?,?,?,?,?,?,?)')
          .run(id, kind, amount, null, b.reason || (kind === 'points' ? 'تعديل نقاط يدوي' : 'تسديد رصيد'), user.id, nowLocal());
        audit(db, user.id, 'customer_move', 'customer', id, { kind, amount });
        return json(res, 200, { customer: db.prepare('SELECT * FROM customers WHERE id=?').get(id) });
      }

      // ---------------------------------------------------------------- delivery: zones + drivers
      if (p === '/api/zones') {
        if (req.method === 'GET') return json(res, 200, { zones: db.prepare('SELECT * FROM zones ORDER BY name').all() });
        if (req.method === 'POST') {
          const b = await readBody(req);
          if (!b.name) return json(res, 400, { error: 'اسم المنطقة مطلوب' });
          const id = db.prepare('INSERT INTO zones(name,fee,min_order,minutes,active) VALUES(?,?,?,?,?)')
            .run(b.name, r2(b.fee || 0), r2(b.min_order || 0), Number(b.minutes || 30), b.active === 0 ? 0 : 1).lastInsertRowid;
          return json(res, 200, { zone: db.prepare('SELECT * FROM zones WHERE id=?').get(id) });
        }
      }
      if ((m = p.match(/^\/api\/zones\/(\d+)$/))) {
        const id = Number(m[1]);
        if (req.method === 'PATCH') {
          const b = await readBody(req);
          const sets = []; const vals = [];
          for (const f of ['name', 'fee', 'min_order', 'minutes', 'active']) if (b[f] !== undefined) { sets.push(`${f}=?`); vals.push(b[f]); }
          if (!sets.length) return json(res, 400, { error: 'مفيش حاجة تتعدل' });
          vals.push(id);
          db.prepare(`UPDATE zones SET ${sets.join(',')} WHERE id=?`).run(...vals);
          return json(res, 200, { zone: db.prepare('SELECT * FROM zones WHERE id=?').get(id) });
        }
        if (req.method === 'DELETE') {
          const used = db.prepare('SELECT COUNT(*) c FROM orders WHERE zone_id=?').get(id).c;
          if (used) { db.prepare('UPDATE zones SET active=0 WHERE id=?').run(id); return json(res, 200, { ok: true, archived: true }); }
          db.prepare('DELETE FROM zones WHERE id=?').run(id);
          return json(res, 200, { ok: true });
        }
      }
      if (p === '/api/drivers') {
        if (req.method === 'GET') {
          return json(res, 200, { drivers: db.prepare(`SELECT d.*, z.name zone_name FROM drivers d LEFT JOIN zones z ON z.id=d.zone_id ORDER BY d.name`).all() });
        }
        if (req.method === 'POST') {
          const b = await readBody(req);
          if (!b.name) return json(res, 400, { error: 'اسم الدرايفر مطلوب' });
          const id = db.prepare('INSERT INTO drivers(name,phone,zone_id,active,notes) VALUES(?,?,?,?,?)')
            .run(b.name, b.phone || null, b.zone_id || null, b.active === 0 ? 0 : 1, b.notes || null).lastInsertRowid;
          return json(res, 200, { driver: db.prepare('SELECT * FROM drivers WHERE id=?').get(id) });
        }
      }
      if ((m = p.match(/^\/api\/drivers\/(\d+)$/))) {
        const id = Number(m[1]);
        if (req.method === 'PATCH') {
          const b = await readBody(req);
          const sets = []; const vals = [];
          for (const f of ['name', 'phone', 'zone_id', 'active', 'notes']) if (b[f] !== undefined) { sets.push(`${f}=?`); vals.push(b[f]); }
          if (!sets.length) return json(res, 400, { error: 'مفيش حاجة تتعدل' });
          vals.push(id);
          db.prepare(`UPDATE drivers SET ${sets.join(',')} WHERE id=?`).run(...vals);
          return json(res, 200, { driver: db.prepare('SELECT * FROM drivers WHERE id=?').get(id) });
        }
        if (req.method === 'DELETE') {
          db.prepare('UPDATE drivers SET active=0 WHERE id=?').run(id);
          return json(res, 200, { ok: true, archived: true });
        }
      }
      if (p === '/api/delivery' && req.method === 'GET') {
        // the board: what is out with a driver right now, plus who is free to take it
        const orders = db.prepare(`SELECT o.id,o.number,o.status,o.total,o.delivery_fee,o.delivery_address,o.created_at,
            o.zone_id,o.driver_id, z.name zone_name, d.name driver_name, c.name customer_name, c.phone customer_phone
          FROM orders o LEFT JOIN zones z ON z.id=o.zone_id LEFT JOIN drivers d ON d.id=o.driver_id
          LEFT JOIN customers c ON c.id=o.customer_id
          WHERE o.type='delivery' AND o.status IN ('open','held') ORDER BY o.created_at`).all();
        return json(res, 200, { orders,
          drivers: db.prepare('SELECT * FROM drivers WHERE active=1 ORDER BY name').all(),
          zones: db.prepare('SELECT * FROM zones WHERE active=1 ORDER BY name').all() });
      }

      // ---------------------------------------------------------------- reservations
      if (p === '/api/reservations') {
        if (req.method === 'GET') {
          const day = url.searchParams.get('date') || nowLocal().slice(0, 10);
          const rows = db.prepare(`SELECT r.*, t.name table_name FROM reservations r LEFT JOIN tables t ON t.id=r.table_id
            WHERE substr(r.at,1,10)=? ORDER BY r.at`).all(day);
          return json(res, 200, { date: day, reservations: rows });
        }
        if (req.method === 'POST') {
          const b = await readBody(req);
          if (!b.name) return json(res, 400, { error: 'اسم صاحب الحجز مطلوب' });
          if (!b.at) return json(res, 400, { error: 'ميعاد الحجز مطلوب' });
          const id = db.prepare('INSERT INTO reservations(table_id,customer_id,name,phone,at,party,notes) VALUES(?,?,?,?,?,?,?)')
            .run(b.tableId || null, b.customerId || null, b.name, b.phone || null, b.at, Number(b.party || 2), b.notes || null).lastInsertRowid;
          audit(db, user.id, 'reservation_create', 'reservation', id, { at: b.at });
          return json(res, 200, { reservation: db.prepare('SELECT * FROM reservations WHERE id=?').get(id) });
        }
      }
      if ((m = p.match(/^\/api\/reservations\/(\d+)$/))) {
        const id = Number(m[1]);
        const r = db.prepare('SELECT * FROM reservations WHERE id=?').get(id);
        if (!r) return json(res, 404, { error: 'الحجز مش موجود' });
        if (req.method === 'GET') return json(res, 200, { reservation: r });
        if (req.method === 'PATCH') {
          const b = await readBody(req);
          const sets = []; const vals = [];
          for (const f of ['table_id', 'name', 'phone', 'at', 'party', 'notes', 'customer_id']) if (b[f] !== undefined) { sets.push(`${f}=?`); vals.push(b[f]); }
          if (!sets.length) return json(res, 400, { error: 'مفيش حاجة تتعدل' });
          vals.push(id);
          db.prepare(`UPDATE reservations SET ${sets.join(',')} WHERE id=?`).run(...vals);
          return json(res, 200, { reservation: db.prepare('SELECT * FROM reservations WHERE id=?').get(id) });
        }
        if (req.method === 'DELETE') {
          db.prepare('DELETE FROM reservations WHERE id=?').run(id);
          return json(res, 200, { ok: true });
        }
      }
      if ((m = p.match(/^\/api\/reservations\/(\d+)\/status$/)) && req.method === 'POST') {
        const id = Number(m[1]);
        const r = db.prepare('SELECT * FROM reservations WHERE id=?').get(id);
        if (!r) return json(res, 404, { error: 'الحجز مش موجود' });
        const b = await readBody(req);
        const status = b.status;
        if (!['booked', 'seated', 'done', 'cancelled', 'no_show'].includes(status)) return json(res, 400, { error: 'حالة غير معروفة' });
        db.prepare('UPDATE reservations SET status=? WHERE id=?').run(status, id);
        // seating holds the table so the floor plan shows it, and closing the booking frees it again
        if (r.table_id) {
          if (status === 'seated') db.prepare("UPDATE tables SET status='reserved' WHERE id=? AND status='free'").run(r.table_id);
          if (['done', 'cancelled', 'no_show'].includes(status)) db.prepare("UPDATE tables SET status='free' WHERE id=? AND status='reserved'").run(r.table_id);
        }
        audit(db, user.id, 'reservation_status', 'reservation', id, { status });
        return json(res, 200, { reservation: db.prepare('SELECT * FROM reservations WHERE id=?').get(id) });
      }

      // ---------------------------------------------------------------- roles + permissions
      if (p === '/api/roles' && req.method === 'GET') {
        // a user counts towards a role through role_id, or through the legacy role name
        const counts = db.prepare('SELECT role_id, COUNT(*) c FROM users WHERE active=1 AND role_id IS NOT NULL GROUP BY role_id').all();
        const byName = db.prepare('SELECT role, COUNT(*) c FROM users WHERE active=1 AND role_id IS NULL GROUP BY role').all();
        return json(res, 200, {
          perms: PERMS,
          roles: db.prepare('SELECT * FROM roles ORDER BY builtin DESC, id').all()
            .map((r) => ({ ...r, perms: JSON.parse(r.perms),
              users: (counts.find((c) => c.role_id === r.id) || { c: 0 }).c + (byName.find((b) => b.role === r.name) || { c: 0 }).c })),
        });
      }
      if (p === '/api/roles' && req.method === 'POST') {
        const b = await readBody(req);
        if (!b.name) return json(res, 400, { error: 'اسم الدور مطلوب' });
        const perms = (b.perms || []).filter((k) => PERMS[k]);
        try {
          const id = db.prepare('INSERT INTO roles(name,perms,builtin) VALUES(?,?,0)').run(b.name, JSON.stringify(perms)).lastInsertRowid;
          audit(db, user.id, 'role_create', 'role', id, { perms });
          return json(res, 200, { role: { id, name: b.name, perms, builtin: 0 } });
        } catch { return json(res, 400, { error: 'فيه دور بالاسم ده' }); }
      }
      if ((m = p.match(/^\/api\/roles\/(\d+)$/))) {
        const id = Number(m[1]);
        const role = db.prepare('SELECT * FROM roles WHERE id=?').get(id);
        if (!role) return json(res, 404, { error: 'الدور مش موجود' });
        if (req.method === 'PATCH') {
          const b = await readBody(req);
          if (b.perms) {
            const perms = b.perms.filter((k) => PERMS[k]);
            db.prepare('UPDATE roles SET perms=? WHERE id=?').run(JSON.stringify(perms), id);
          }
          if (b.name && !role.builtin) db.prepare('UPDATE roles SET name=? WHERE id=?').run(b.name, id);
          audit(db, user.id, 'role_update', 'role', id, { perms: b.perms });
          return json(res, 200, { role: db.prepare('SELECT * FROM roles WHERE id=?').get(id) });
        }
        if (req.method === 'DELETE') {
          if (role.builtin) return json(res, 400, { error: 'الدور الأساسي مينفعش يتمسح' });
          const used = db.prepare('SELECT COUNT(*) c FROM users WHERE role_id=?').get(id).c;
          if (used) return json(res, 400, { error: 'فيه موظفين على الدور ده' });
          db.prepare('DELETE FROM roles WHERE id=?').run(id);
          return json(res, 200, { ok: true });
        }
      }
      if ((m = p.match(/^\/api\/users\/(\d+)$/)) && req.method === 'PATCH') {
        const id = Number(m[1]);
        const b = await readBody(req);
        if (b.role_id !== undefined) db.prepare('UPDATE users SET role_id=? WHERE id=?').run(b.role_id || null, id);
        audit(db, user.id, 'user_role', 'user', id, { role_id: b.role_id });
        return json(res, 200, { ok: true });
      }

      // ---------------------------------------------------------------- backup
      if (p === '/api/backup' && req.method === 'POST') {
        const dir = path.join(opts.dataDir || path.join(process.cwd(), 'data'), 'backups');
        fs.mkdirSync(dir, { recursive: true });
        const name = 'smartrescafe-' + nowLocal().replace(/[: ]/g, '-') + '.db';
        const file = path.join(dir, name);
        try { db.prepare('VACUUM INTO ?').run(file); }
        catch { fs.copyFileSync(db.name, file); }
        const st = fs.statSync(file);
        audit(db, user.id, 'backup', 'db', null, { file: name });
        return json(res, 200, { backup: { file: name, bytes: st.size, at: nowLocal() } });
      }
      if (p === '/api/backup' && req.method === 'GET') {
        const dir = path.join(opts.dataDir || path.join(process.cwd(), 'data'), 'backups');
        const files = fs.existsSync(dir)
          ? fs.readdirSync(dir).filter((f) => f.endsWith('.db')).map((f) => ({ file: f, bytes: fs.statSync(path.join(dir, f)).size }))
            .sort((a, b2) => (a.file < b2.file ? 1 : -1)).slice(0, 20)
          : [];
        return json(res, 200, { backups: files });
      }

      // ---------------------------------------------------------------- restore
      if (p === '/api/restore/check' && req.method === 'POST') {
        const b = await readBody(req);
        try {
          return json(res, 200, restore.check(db, opts.dataDir, b.file));
        } catch (e) { return json(res, 400, { error: e.message }); }
      }
      if (p === '/api/restore' && req.method === 'POST') {
        const b = await readBody(req);
        try {
          const r = restore.apply(db, opts.dataDir, user.id, b.file, b.mode, b.confirm);
          return json(res, 200, { restored: r });
        } catch (e) { return json(res, 400, { error: e.message }); }
      }

      // ---------------------------------------------------------------- suppliers + purchases
      if (p === '/api/suppliers' && req.method === 'GET') {
        return json(res, 200, { suppliers: db.prepare('SELECT * FROM suppliers ORDER BY name').all() });
      }
      if (p === '/api/suppliers' && req.method === 'POST') {
        const b = await readBody(req);
        if (!b.name) return json(res, 400, { error: 'اسم المورد مطلوب' });
        const id = db.prepare('INSERT INTO suppliers(name,phone,notes) VALUES(?,?,?)').run(b.name, b.phone || null, b.notes || null).lastInsertRowid;
        return json(res, 200, { supplier: db.prepare('SELECT * FROM suppliers WHERE id=?').get(id) });
      }
      if ((m = p.match(/^\/api\/suppliers\/(\d+)$/)) && req.method === 'PATCH') {
        const b = await readBody(req);
        const sets = []; const vals = [];
        for (const f of ['name', 'phone', 'notes']) if (b[f] !== undefined) { sets.push(`${f}=?`); vals.push(b[f]); }
        if (!sets.length) return json(res, 400, { error: 'مفيش حاجة تتعدل' });
        vals.push(Number(m[1]));
        db.prepare(`UPDATE suppliers SET ${sets.join(',')} WHERE id=?`).run(...vals);
        return json(res, 200, { supplier: db.prepare('SELECT * FROM suppliers WHERE id=?').get(Number(m[1])) });
      }
      if (p === '/api/purchases' && req.method === 'GET') {
        const rows = db.prepare(`SELECT pu.*, s.name supplier_name FROM purchases pu LEFT JOIN suppliers s ON s.id=pu.supplier_id ORDER BY pu.id DESC LIMIT 40`).all()
          .map((x) => ({ ...x, lines: db.prepare('SELECT pi.*, st.name FROM purchase_items pi LEFT JOIN stock_items st ON st.id=pi.stock_item_id WHERE pi.purchase_id=?').all(x.id) }));
        return json(res, 200, { purchases: rows });
      }
      if (p === '/api/purchases' && req.method === 'POST') {
        const b = await readBody(req);
        const lines = (b.lines || []).filter((l) => l.stock_item_id && Number(l.qty) > 0);
        if (!lines.length) return json(res, 400, { error: 'ضيف مادة واحدة على الأقل' });
        const total = r2(lines.reduce((a, l) => a + Number(l.qty) * Number(l.unit_cost || 0), 0));
        const tx = db.transaction(() => {
          const id = db.prepare('INSERT INTO purchases(supplier_id,at,total,status,notes,user_id,invoice_no) VALUES(?,?,?,?,?,?,?)')
            .run(b.supplier_id || null, nowLocal(), total, 'received', b.notes || null, user.id, b.invoice_no || null).lastInsertRowid;
          for (const l of lines) {
            db.prepare('INSERT INTO purchase_items(purchase_id,stock_item_id,qty,unit_cost) VALUES(?,?,?,?)')
              .run(id, Number(l.stock_item_id), Number(l.qty), Number(l.unit_cost || 0));
            db.prepare('UPDATE stock_items SET qty=qty+?, cost=? WHERE id=?')
              .run(Number(l.qty), Number(l.unit_cost || 0), Number(l.stock_item_id));
            db.prepare('INSERT INTO stock_moves(stock_item_id,qty,kind,ref,user_id,at) VALUES(?,?,?,?,?,?)')
              .run(Number(l.stock_item_id), Number(l.qty), 'purchase', 'purchase:' + id, user.id, nowLocal());
          }
          return id;
        });
        const id = tx();
        recalcAllCosts(db);
        audit(db, user.id, 'purchase_create', 'purchase', id, { total, lines: lines.length });
        return json(res, 200, { purchase: { id, total }, purchase_id: id });
      }

      // ---------------------------------------------------------------- item photos
      if (p === '/api/items/template' && req.method === 'GET') {
        res.writeHead(200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="smartrescafe-items.csv"' });
        return res.end(itemImport.TEMPLATE_CSV);
      }
      if (p === '/api/items/import' && req.method === 'POST') {
        const b = await readBody(req);
        const mm = String(b.dataUrl || '').match(/^data:[^;]*;base64,(.*)$/);
        if (!mm) return json(res, 400, { error: 'الملف مش مقروء — اختار ملف Excel أو CSV' });
        let rows;
        try { rows = itemImport.parseItemFile(Buffer.from(mm[1], 'base64'), b.filename || ''); }
        catch (e) { return json(res, 400, { error: e.message }); }
        if (!rows.length) return json(res, 400, { error: 'مفيش صفوف فيها اسم صنف' });
        let created = 0, updated = 0, madeCats = 0;
        const tx = db.transaction(() => {
          for (const r of rows) {
            let cat = db.prepare('SELECT id FROM categories WHERE name=?').get(r.category);
            if (!cat) {
              const cid = db.prepare('INSERT INTO categories(name,sort) VALUES(?,?)').run(r.category, 99).lastInsertRowid;
              cat = { id: cid }; madeCats++;
            }
            const existing = r.code
              ? db.prepare('SELECT id FROM items WHERE barcode=?').get(r.code) || db.prepare('SELECT id FROM items WHERE name=?').get(r.name)
              : db.prepare('SELECT id FROM items WHERE name=?').get(r.name);
            if (existing) {
              db.prepare('UPDATE items SET name=?, category_id=?, price=?, barcode=COALESCE(?,barcode) WHERE id=?')
                .run(r.name, cat.id, r.price, r.code || null, existing.id);
              updated++;
            } else {
              db.prepare('INSERT INTO items(name,category_id,price,cost,barcode,active) VALUES(?,?,?,0,?,1)')
                .run(r.name, cat.id, r.price, r.code || null);
              created++;
            }
          }
        });
        tx();
        audit(db, user.id, 'items_import', 'item', null, { created, updated, categories: madeCats });
        return json(res, 200, { created, updated, categories: madeCats, rows: rows.length });
      }

      if ((m = p.match(/^\/api\/items\/(\d+)\/photo$/)) && req.method === 'POST') {
        const b = await readBody(req);
        const itemId = Number(m[1]);
        const dataUrl = String(b.dataUrl || '');
        const mm = dataUrl.match(/^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/);
        if (!mm) return json(res, 400, { error: 'الملف مش صورة مدعومة' });
        const buf = Buffer.from(mm[2], 'base64');
        if (buf.length > 1.5e6) return json(res, 400, { error: 'الصورة كبيرة — خليها أقل من ١.٥ ميجا' });
        const ext = mm[1] === 'jpeg' ? 'jpg' : mm[1];
        const dir = path.join(opts.dataDir || path.join(process.cwd(), 'data'), 'images');
        fs.mkdirSync(dir, { recursive: true });
        const file = `item-${itemId}.${ext}`;
        fs.writeFileSync(path.join(dir, file), buf);
        db.prepare('UPDATE items SET image=? WHERE id=?').run('/api/images/' + file, itemId);
        return json(res, 200, { image: '/api/images/' + file });
      }
      return json(res, 404, { error: 'مسار غير معروف: ' + p });
    } catch (e) {
      return json(res, 500, { error: e.message });
    }
  });

  server.on('close', () => {});
  return server;
}

module.exports = { createServer, recalc, orderFull, recipeCost, recipeReport, consumeStock, recalcAllCosts, reportSummary, reportItems };
