'use strict';
// The receipt is a list of lines the shop arranges itself: which lines show, in what
// order, how each one is aligned, and how big it prints. The design lives in settings
// as JSON, so it travels with the backup and both printer paths read the same thing.

const { getSetting, setSetting } = require('./db');

const LINE_LABELS = {
  logo: 'اللوجو',
  shop_name: 'اسم المحل',
  address: 'العنوان',
  phone: 'التليفون',
  tax: 'الرقم الضريبي',
  meta: 'بيانات الفاتورة',
  items: 'الأصناف',
  totals: 'الإجماليات',
  footer: 'تذييل الفاتورة',
  uuid: 'كود الفاتورة الإلكتروني',
};

const FIELD_LABELS = {
  number: 'رقم الفاتورة',
  date: 'التاريخ',
  type: 'نوع الطلب',
  table: 'الطاولة',
  guests: 'عدد الأفراد',
  waiter: 'الويتر',
  driver: 'الدرايفر',
  address: 'عنوان التوصيل',
  cashier: 'الكاشير',
};

const LINE_ORDER = ['logo', 'shop_name', 'address', 'phone', 'tax', 'meta', 'items', 'totals', 'footer', 'uuid'];
const ALIGNS = ['start', 'center', 'end'];
const SIZES = ['s', 'm', 'l', 'xl'];

function defaultDesign() {
  return {
    lines: [
      { id: 'logo', show: true, align: 'center', size: 'm' },
      { id: 'shop_name', show: true, align: 'center', size: 'l' },
      { id: 'address', show: true, align: 'center', size: 's' },
      { id: 'phone', show: true, align: 'center', size: 's' },
      { id: 'tax', show: true, align: 'center', size: 's' },
      { id: 'meta', show: true, align: 'start', size: 's' },
      { id: 'items', show: true, align: 'start', size: 'm' },
      { id: 'totals', show: true, align: 'start', size: 'm' },
      { id: 'footer', show: true, align: 'center', size: 's' },
      { id: 'uuid', show: true, align: 'center', size: 's' },
    ],
    fields: {
      number: true, date: true, type: true, table: true, guests: true,
      waiter: true, driver: true, address: true, cashier: true,
    },
  };
}

// Anything stored earlier, or hand-edited, comes back as a complete design: unknown
// lines are dropped, missing ones are appended in the default order, and bad values
// fall back to the default rather than breaking a print job.
function normalize(raw) {
  const base = defaultDesign();
  const d = raw && typeof raw === 'object' ? raw : {};
  const seen = new Set();
  const lines = [];
  for (const l of Array.isArray(d.lines) ? d.lines : []) {
    const id = l && LINE_ORDER.includes(l.id) ? l.id : null;
    if (!id || seen.has(id)) continue;
    seen.add(id);
    lines.push({
      id,
      show: l.show !== false,
      align: ALIGNS.includes(l.align) ? l.align : (base.lines.find((x) => x.id === id) || {}).align || 'start',
      size: SIZES.includes(l.size) ? l.size : (base.lines.find((x) => x.id === id) || {}).size || 'm',
    });
  }
  for (const id of LINE_ORDER) if (!seen.has(id)) lines.push({ ...base.lines.find((x) => x.id === id) });
  const fields = {};
  for (const k of Object.keys(base.fields)) fields[k] = d.fields && d.fields[k] === false ? false : true;
  return { lines, fields };
}

function getDesign(db) {
  const raw = getSetting(db, 'receipt_design', null);
  return normalize(raw);
}

function saveDesign(db, design) {
  const clean = normalize(design);
  setSetting(db, 'receipt_design', clean);
  return clean;
}

function lineOf(design, id) {
  return (design.lines || []).find((l) => l.id === id) || { id, show: true, align: 'start', size: 'm' };
}

module.exports = { defaultDesign, normalize, getDesign, saveDesign, lineOf, LINE_LABELS, FIELD_LABELS, LINE_ORDER, ALIGNS, SIZES };
