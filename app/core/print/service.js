'use strict';
const { EscPos } = require('./escpos');
const { send } = require('./transport');
const { pngToRaster } = require('./png-raster');
const receipt = require('../receipt');
const { getSetting, audit } = require('../db');

function defaultPrinter(db, kind = 'receipt') {
  return db.prepare('SELECT * FROM printers WHERE active=1 AND kind=? ORDER BY is_default DESC, id LIMIT 1').get(kind)
    || db.prepare('SELECT * FROM printers WHERE active=1 ORDER BY is_default DESC, id LIMIT 1').get();
}

function buildCodepageBytes(model, printer) {
  const p = new EscPos({ widthMm: printer.width_mm, codePage: printer.code_page });
  const w = p.charsPerLine;
  p.init().codePageSelect(printer.code_page).align('center');
  p.size(2, 2).bold(1).line(model.shop.name).size(1, 1).bold(0);
  if (model.shop.address) p.line(model.shop.address);
  if (model.shop.phone) p.line(model.shop.phone);
  p.align('right');
  const lines = receipt.toText(model, w);
  let started = false;
  for (const line of lines) {
    if (/^-+$/.test(line)) { p.hr(); started = true; continue; }
    if (!started && (line === model.shop.name || line === model.shop.address || line === model.shop.phone)) continue;
    p.line(line);
  }
  p.feed(3).cut();
  return p.bytes();
}

async function buildRasterBytes(model, printer, renderPng) {
  if (typeof renderPng !== 'function') {
    throw new Error('وضع طباعة الصور محتاج محرك رسم (Electron) — مش متاح من هنا');
  }
  const html = receipt.toHtml(model, { widthMm: printer.width_mm });
  const png = await renderPng(html, printer.width_mm === 58 ? 384 : 576);
  const { bits, width, height } = pngToRaster(png, { threshold: 170 });
  const p = new EscPos({ widthMm: printer.width_mm });
  p.init().raster(bits, width, height).feed(3).cut();
  return p.bytes();
}

async function printModel(db, model, opts = {}) {
  const printer = opts.printer || defaultPrinter(db, opts.kind === 'kitchen' ? 'kitchen' : 'receipt');
  if (!printer) throw new Error('مفيش طابعة متظبطة');
  const job = db.prepare(`INSERT INTO print_jobs(printer_id,kind,order_id,text,status,created_at)
    VALUES(?,?,?,?,'pending',?)`).run(printer.id, opts.kind || 'receipt', opts.orderId || null, JSON.stringify(model), new Date().toISOString()).lastInsertRowid;

  let bytes;
  try {
    bytes = printer.arabic_mode === 'raster'
      ? await buildRasterBytes(model, printer, opts.renderPng)
      : buildCodepageBytes(model, printer);
  } catch (e) {
    db.prepare('UPDATE print_jobs SET status=?, error=?, attempts=attempts+1 WHERE id=?').run('failed', e.message, job);
    return { ok: false, jobId: job, error: e.message, printer: { id: printer.id, name: printer.name } };
  }

  try {
    const res = await send(printer, bytes, { outDir: opts.outDir, timeoutMs: opts.timeoutMs || 4000 });
    db.prepare("UPDATE print_jobs SET status='printed', attempts=attempts+1, printed_at=? WHERE id=?")
      .run(new Date().toISOString(), job);
    audit(db, opts.userId, 'print', 'order', opts.orderId, { printer: printer.name, kind: opts.kind, bytes: bytes.length });
    return { ok: true, jobId: job, printer: { id: printer.id, name: printer.name }, bytes: bytes.length, ...res };
  } catch (e) {
    db.prepare('UPDATE print_jobs SET status=?, error=?, attempts=attempts+1 WHERE id=?').run('failed', e.message, job);
    return { ok: false, jobId: job, error: e.message, printer: { id: printer.id, name: printer.name }, bytes: bytes.length };
  }
}

async function printOrder(db, orderId, opts = {}) {
  const model = receipt.buildReceiptModel(db, orderId, { kind: opts.kind });
  return printModel(db, model, { ...opts, orderId });
}

async function testPrint(db, printerId, opts = {}) {
  const printer = db.prepare('SELECT * FROM printers WHERE id=?').get(printerId);
  if (!printer) throw new Error('الطابعة مش موجودة');
  const model = {
    shop: {
      name: getSetting(db, 'restaurant_name', 'Smart ResCafe'),
      address: getSetting(db, 'restaurant_address', ''),
      phone: getSetting(db, 'restaurant_phone', ''),
      taxNumber: '', footer: 'صفحة تجربة — لو الكلام العربي مظبوط كده الطباعة تمام',
      showLogo: true,
    },
    meta: [{ label: 'نوع', value: 'صفحة تجربة' }, { label: 'الطابعة', value: printer.name },
      { label: 'العرض', value: printer.width_mm + ' مم' }, { label: 'الاتصال', value: printer.transport }],
    items: [
      { qty: 1, name: 'شاي', modifiers: [], unit: '15.00', total: '15.00', notes: '' },
      { qty: 2, name: 'قهوة تركي', modifiers: [], unit: '25.00', total: '50.00', notes: '' },
      { qty: 1, name: 'شاورما فراخ', modifiers: [{ name: 'جبنة زيادة' }], unit: '85.00', total: '85.00', notes: 'حار' },
    ],
    totals: [{ label: 'إجمالي الأصناف', value: '150.00' }, { label: 'الإجمالي', value: '150.00', bold: true, big: true }],
    currency: getSetting(db, 'currency', 'ج.م'), uuid: '',
  };
  return printModel(db, model, { ...opts, printer, kind: 'test' });
}

module.exports = { defaultPrinter, printModel, printOrder, testPrint, buildCodepageBytes, buildRasterBytes };
