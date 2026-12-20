'use strict';
const { EscPos } = require('./escpos');
const { send } = require('./transport');
const { pngToRaster } = require('./png-raster');
const receipt = require('../receipt');
const receiptDesign = require('../receipt-design');
const { getSetting, audit } = require('../db');

function defaultPrinter(db, kind = 'receipt') {
  return db.prepare('SELECT * FROM printers WHERE active=1 AND kind=? ORDER BY is_default DESC, id LIMIT 1').get(kind)
    || db.prepare('SELECT * FROM printers WHERE active=1 ORDER BY is_default DESC, id LIMIT 1').get();
}

// The code-page path walks the same design as the on-screen receipt: same order, same
// hidden lines, same alignment. Size becomes the ESC/POS character multiplier, because
// a code-page printer has no fonts to scale.
function buildCodepageBytes(model, printer, design) {
  const p = new EscPos({ widthMm: printer.width_mm, codePage: printer.code_page });
  const w = p.charsPerLine;
  const d = receiptDesign.normalize(design || model.design);
  const ALIGN = { start: 'right', center: 'center', end: 'left' };
  const MULT = { s: 1, m: 1, l: 2, xl: 2 };
  p.init().codePageSelect(printer.code_page);
  const put = (text, line) => {
    const mult = MULT[line.size] || 1;
    p.align(ALIGN[line.align] || 'right');
    if (mult > 1) p.size(mult, mult).bold(1);
    p.line(text);
    if (mult > 1) p.size(1, 1).bold(0);
  };
  for (const line of d.lines) {
    if (!line.show) continue;
    if (line.id === 'shop_name' && model.shop.name) put(model.shop.name, line);
    else if (line.id === 'address' && model.shop.address) put(model.shop.address, line);
    else if (line.id === 'phone' && model.shop.phone) put(model.shop.phone, line);
    else if (line.id === 'tax' && model.shop.taxNumber) put('س.ت ' + model.shop.taxNumber, line);
    else if (line.id === 'meta') {
      p.align('right').hr();
      for (const m of model.meta) if (d.fields[m.key] !== false) p.line(receipt.padLine(m.label, m.value, w));
    } else if (line.id === 'items') {
      p.align('right');
      for (const it of model.items) {
        p.line(receipt.padLine(`${it.qty} x ${it.name}`, it.total, w));
        for (const mod of it.modifiers) p.line('  + ' + (mod.name || mod));
        if (it.notes) p.line('  * ' + it.notes);
      }
      p.hr();
    } else if (line.id === 'totals') {
      p.align('right');
      for (const t of model.totals) p.line(receipt.padLine(t.label, t.value, w));
      p.hr();
    } else if (line.id === 'footer' && model.shop.footer) put(model.shop.footer, line);
    else if (line.id === 'uuid' && model.uuid) put('ETA: ' + model.uuid, line);
  }
  p.feed(3).cut();
  return p.bytes();
}

async function buildRasterBytes(model, printer, renderPng, design) {
  if (typeof renderPng !== 'function') {
    throw new Error('وضع طباعة الصور محتاج محرك رسم (Electron) — مش متاح من هنا');
  }
  const html = receipt.toHtml(model, { widthMm: printer.width_mm, design: design || model.design });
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
    // the kitchen ticket keeps its own fixed layout; the customer receipt follows the design
    const design = opts.kind === 'kitchen' ? null : receiptDesign.getDesign(db);
    bytes = printer.arabic_mode === 'raster'
      ? await buildRasterBytes(model, printer, opts.renderPng, design)
      : buildCodepageBytes(model, printer, design);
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
