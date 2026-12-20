'use strict';
// One registry for every record the shop can hold, so "every field is editable" and
// "every edit is written to the audit log" are true everywhere instead of per screen.
//
// Each entry names the table, the fields the owner may change after creation, the
// permission that guards it, and what deleting means for that record: a record that
// carries movements (a sale, a stock move, a purchase, a payment) is archived or
// reversed instead of erased, so old invoices, reports and closings keep adding up.
const crypto = require('node:crypto');
const { audit, hashPin, r2, nowLocal, PERMS } = require('./db');

const SHAPE = [['square', 'مربع'], ['round', 'دائري'], ['rect', 'مستطيل']];
const TABLE_STATUS = [['free', 'فاضية'], ['occupied', 'مشغولة'], ['reserved', 'محجوزة'], ['cleaning', 'تنظيف']];
const ORDER_TYPE = [['dine_in', 'صالة'], ['takeaway', 'تيك أواي'], ['delivery', 'دليفري'], ['pickup', 'استلام']];
const ORDER_STATUS = [['open', 'مفتوح'], ['held', 'معلّق'], ['paid', 'مدفوع'], ['void', 'ملغي']];
const LINE_STATUS = [['new', 'جديد'], ['sent', 'اتبعت'], ['preparing', 'بيتجهز'], ['ready', 'جاهز'], ['served', 'اتقدم'], ['void', 'ملغي']];
const PAY_METHOD = [['cash', 'كاش'], ['card', 'فيزا'], ['wallet', 'محفظة'], ['credit', 'آجل'], ['points', 'نقاط']];
const RES_STATUS = [['booked', 'محجوز'], ['seated', 'جالس'], ['done', 'خلص'], ['cancelled', 'ملغي'], ['no_show', 'مجاش']];
const CALL_DIR = [['in', 'وارد'], ['out', 'صادر']];
const CALL_OUTCOME = [['ordered', 'طلب'], ['no_answer', 'مردش'], ['info', 'استفسار'], ['cancelled', 'ألغى'], ['complaint', 'شكوى']];
const COMPLAINT_STATUS = [['open', 'مفتوحة'], ['closed', 'مقفولة']];
const PURCHASE_STATUS = [['received', 'مستلمة'], ['reversed', 'معكوسة']];
const PRINTER_KIND = [['receipt', 'فاتورة'], ['kitchen', 'مطبخ'], ['report', 'تقارير']];
const PRINTER_TRANSPORT = [['network', 'شبكة'], ['usb', 'USB'], ['spooler', 'طابور الويندوز'], ['file', 'ملف']];
const ARABIC_MODE = [['codepage', 'كود بيج ١٢٥٦'], ['raster', 'صورة (أي طابعة)']];
const USER_ROLE = [['owner', 'صاحب المحل'], ['manager', 'مدير'], ['cashier', 'كاشير'], ['waiter', 'ويتر'], ['kitchen', 'مطبخ']];
const DEVICE_KIND = [['main', 'رئيسي'], ['client', 'فرعي']];

// count helpers: does this record already carry a movement that must survive it?
const cnt = (db, sql, ...args) => Number(db.prepare(sql).get(...args).c || 0);

function trim(v, max) {
  const s = v == null ? '' : String(v);
  return max ? s.slice(0, max) : s;
}

function coerce(field, raw) {
  if (raw === undefined) return undefined;
  if (field.type === 'number') {
    if (raw === '' || raw == null) return field.required ? 0 : null;
    const n = Number(raw);
    if (!Number.isFinite(n)) throw new Error(`«${field.label}» لازم يكون رقم`);
    return n;
  }
  if (field.type === 'bool') return (raw === true || raw === 1 || raw === '1' || raw === 'true') ? 1 : 0;
  if (field.type === 'ref') {
    if (raw === '' || raw == null) return null;
    const n = Number(raw);
    if (!Number.isFinite(n)) throw new Error(`«${field.label}» مش مظبوط`);
    return n;
  }
  if (field.type === 'select') {
    const v = String(raw);
    if (!field.options.some(([k]) => k === v)) throw new Error(`«${field.label}» فيه قيمة مش معروفة`);
    return v;
  }
  const s = trim(raw, field.max || 500);
  if (field.required && !s.trim()) throw new Error(`«${field.label}» مطلوب`);
  return s;
}

// One entity per record type. `del` says what deleting means:
//   { mode: 'delete' }                          erase it (nothing else points at it)
//   { mode: 'archive' }                         keep the row, hide it from the screens
//   { mode: 'archiveIf', test: (db,id)=>bool }  erase only if it never moved
//   { mode: 'refuse', reason }                  never deleted, only closed/reversed
//   { mode: 'fn', fn: (db,id,userId)=>result }  bespoke (order void, payment undo)
const ENTITIES = {
  item: {
    table: 'items', label: 'صنف', perm: 'menu',
    fields: [
      { col: 'name', label: 'الاسم', required: true, max: 90 },
      { col: 'name_en', label: 'الاسم بالإنجليزي', max: 90 },
      { col: 'category_id', label: 'التصنيف', type: 'ref', ref: 'categories' },
      { col: 'code', label: 'الكود', max: 40 },
      { col: 'barcode', label: 'الباركود', max: 60 },
      { col: 'price', label: 'سعر البيع', type: 'number' },
      { col: 'cost', label: 'التكلفة', type: 'number' },
      { col: 'tax_rate', label: 'الضريبة % (فاضي = ضريبة المحل)', type: 'number' },
      { col: 'unit', label: 'الوحدة', max: 20 },
      { col: 'kitchen_printer_id', label: 'طابعة المطبخ', type: 'ref', ref: 'printers' },
      { col: 'min_qty', label: 'أقل كمية', type: 'number' },
      { col: 'sort', label: 'الترتيب', type: 'number' },
      { col: 'notes', label: 'ملاحظات', type: 'textarea', max: 400 },
      { col: 'image', label: 'الصورة', type: 'photo' },
      { col: 'active', label: 'ظاهر في المنيو', type: 'bool' },
    ],
    del: { mode: 'archiveIf', test: (db, id) => cnt(db, 'SELECT COUNT(*) c FROM order_items WHERE item_id=?', id) > 0,
      note: 'الصنف اللي اتباع قبل كده بيتخفي من المنيو ومش بيتمسح، عشان الفواتير والتقارير القديمة تفضل صح.' },
  },
  category: {
    table: 'categories', label: 'تصنيف', perm: 'menu',
    fields: [
      { col: 'name', label: 'الاسم', required: true, max: 60 },
      { col: 'name_en', label: 'الاسم بالإنجليزي', max: 60 },
      { col: 'color', label: 'اللون', max: 20 },
      { col: 'printer_id', label: 'طابعة التصنيف', type: 'ref', ref: 'printers' },
      { col: 'sort', label: 'الترتيب', type: 'number' },
      { col: 'active', label: 'ظاهر', type: 'bool' },
    ],
    del: { mode: 'archiveIf', test: (db, id) => cnt(db, 'SELECT COUNT(*) c FROM items WHERE category_id=?', id) > 0,
      note: 'التصنيف اللي فيه أصناف بيتخفي ومش بيتمسح.' },
  },
  modifier_group: {
    table: 'modifier_groups', label: 'مجموعة إضافات', perm: 'menu',
    fields: [
      { col: 'item_id', label: 'الصنف', type: 'ref', ref: 'items', required: true },
      { col: 'name', label: 'اسم المجموعة', required: true, max: 60 },
      { col: 'required', label: 'إجباري', type: 'bool' },
      { col: 'max_select', label: 'أقصى عدد اختيارات', type: 'number' },
      { col: 'sort', label: 'الترتيب', type: 'number' },
    ],
    del: { mode: 'delete', before: (db, id) => db.prepare('DELETE FROM modifiers WHERE group_id=?').run(id), note: 'بتتمسح مع اختياراتها.' },
  },
  modifier: {
    table: 'modifiers', label: 'إضافة', perm: 'menu',
    fields: [
      { col: 'group_id', label: 'المجموعة', type: 'ref', ref: 'modifier_groups', required: true },
      { col: 'name', label: 'الاسم', required: true, max: 60 },
      { col: 'price', label: 'السعر', type: 'number' },
      { col: 'sort', label: 'الترتيب', type: 'number' },
    ],
    del: { mode: 'delete' },
  },
  table: {
    table: 'tables', label: 'طاولة', perm: 'tables',
    fields: [
      { col: 'name', label: 'الاسم', required: true, max: 40 },
      { col: 'area_id', label: 'المنطقة', type: 'ref', ref: 'areas' },
      { col: 'seats', label: 'عدد الكراسي', type: 'number' },
      { col: 'shape', label: 'الشكل', type: 'select', options: SHAPE },
      { col: 'status', label: 'الحالة', type: 'select', options: TABLE_STATUS },
      { col: 'active', label: 'ظاهرة', type: 'bool' },
    ],
    del: { mode: 'archiveIf', test: (db, id) => cnt(db, 'SELECT COUNT(*) c FROM orders WHERE table_id=?', id) > 0,
      guard: (db, id) => (cnt(db, "SELECT COUNT(*) c FROM orders WHERE table_id=? AND status IN ('open','held')", id) ? 'الطاولة عليها طلب مفتوح — اقفله الأول' : null),
      note: 'الطاولة اللي اشتغلت قبل كده بتتخفي ومش بتتمسح.' },
  },
  area: {
    table: 'areas', label: 'منطقة', perm: 'tables',
    fields: [
      { col: 'name', label: 'الاسم', required: true, max: 60 },
      { col: 'sort', label: 'الترتيب', type: 'number' },
      { col: 'active', label: 'ظاهرة', type: 'bool' },
    ],
    del: { mode: 'archiveIf', test: (db, id) => cnt(db, 'SELECT COUNT(*) c FROM tables WHERE area_id=?', id) > 0,
      note: 'المنطقة اللي فيها طاولات بتتخفي ومش بتتمسح.' },
  },
  customer: {
    table: 'customers', label: 'عميل', perm: 'customers',
    fields: [
      { col: 'name', label: 'الاسم', max: 80 },
      { col: 'phone', label: 'التليفون', max: 30 },
      { col: 'address', label: 'العنوان', max: 200 },
      { col: 'notes', label: 'ملاحظات', type: 'textarea', max: 400 },
      { col: 'points', label: 'النقاط', type: 'number' },
      { col: 'balance', label: 'الرصيد', type: 'number' },
      { col: 'active', label: 'ظاهر', type: 'bool' },
    ],
    del: { mode: 'archiveIf', test: (db, id) => cnt(db, 'SELECT COUNT(*) c FROM orders WHERE customer_id=?', id) + cnt(db, 'SELECT COUNT(*) c FROM customer_moves WHERE customer_id=?', id) > 0,
      note: 'العميل اللي ليه فواتير أو حركات بيتأرشف ومش بيتمسح، وكشف حسابه بيفضل موجود.' },
  },
  supplier: {
    table: 'suppliers', label: 'مورد', perm: 'purchases',
    fields: [
      { col: 'name', label: 'الاسم', required: true, max: 80 },
      { col: 'phone', label: 'التليفون', max: 30 },
      { col: 'notes', label: 'ملاحظات', type: 'textarea', max: 400 },
      { col: 'active', label: 'ظاهر', type: 'bool' },
    ],
    del: { mode: 'archiveIf', test: (db, id) => cnt(db, 'SELECT COUNT(*) c FROM purchases WHERE supplier_id=?', id) > 0,
      note: 'المورد اللي ليه فواتير شراء بيتأرشف ومش بيتمسح.' },
  },
  purchase: {
    table: 'purchases', label: 'فاتورة شراء', perm: 'purchases', create: false,
    fields: [
      { col: 'supplier_id', label: 'المورد', type: 'ref', ref: 'suppliers' },
      { col: 'invoice_no', label: 'رقم الفاتورة', max: 40 },
      { col: 'at', label: 'التاريخ', max: 20 },
      { col: 'notes', label: 'ملاحظات', type: 'textarea', max: 400 },
      { col: 'status', label: 'الحالة', type: 'select', options: PURCHASE_STATUS },
      { col: 'active', label: 'ظاهرة', type: 'bool' },
    ],
    del: { mode: 'fn', note: 'فاتورة الشراء بتحرّك المخزون، فبتتعكس (المخزون يرجع زي ما كان) وبتتأرشف — مش بتتمسح.',
      fn: (db, id, userId) => {
        const pu = db.prepare('SELECT * FROM purchases WHERE id=?').get(id);
        if (!pu) throw new Error('الفاتورة مش موجودة');
        if (pu.status === 'reversed') throw new Error('الفاتورة معكوسة أصلاً');
        const lines = db.prepare('SELECT * FROM purchase_items WHERE purchase_id=?').all(id);
        for (const l of lines) {
          db.prepare('UPDATE stock_items SET qty=qty-? WHERE id=?').run(Number(l.qty), l.stock_item_id);
          db.prepare('INSERT INTO stock_moves(stock_item_id,qty,kind,ref,user_id,at) VALUES(?,?,?,?,?,?)')
            .run(l.stock_item_id, -Number(l.qty), 'purchase_reverse', 'عكس فاتورة شراء #' + id, userId, nowLocal());
        }
        db.prepare("UPDATE purchases SET status='reversed', active=0 WHERE id=?").run(id);
        return { archived: true, reversed: true, lines: lines.length };
      } },
  },
  driver: {
    table: 'drivers', label: 'درايفر', perm: 'delivery',
    fields: [
      { col: 'name', label: 'الاسم', required: true, max: 80 },
      { col: 'phone', label: 'التليفون', max: 30 },
      { col: 'zone_id', label: 'المنطقة', type: 'ref', ref: 'zones' },
      { col: 'notes', label: 'ملاحظات', type: 'textarea', max: 300 },
      { col: 'active', label: 'شغال', type: 'bool' },
    ],
    del: { mode: 'archive', note: 'الدرايفر بيتأرشف ومش بيتمسح عشان طلباته القديمة تفضل منسوبة له.' },
  },
  zone: {
    table: 'zones', label: 'منطقة توصيل', perm: 'delivery',
    fields: [
      { col: 'name', label: 'الاسم', required: true, max: 60 },
      { col: 'fee', label: 'رسوم التوصيل', type: 'number' },
      { col: 'min_order', label: 'أقل طلب', type: 'number' },
      { col: 'minutes', label: 'المدة (دقيقة)', type: 'number' },
      { col: 'active', label: 'شغالة', type: 'bool' },
    ],
    del: { mode: 'archiveIf', test: (db, id) => cnt(db, 'SELECT COUNT(*) c FROM orders WHERE zone_id=?', id) > 0,
      note: 'المنطقة اللي عليها طلبات بتتوقف ومش بتتمسح.' },
  },
  reservation: {
    table: 'reservations', label: 'حجز', perm: 'reservations',
    fields: [
      { col: 'name', label: 'الاسم', required: true, max: 80 },
      { col: 'phone', label: 'التليفون', max: 30 },
      { col: 'at', label: 'الميعاد', required: true, max: 20 },
      { col: 'party', label: 'عدد الأفراد', type: 'number' },
      { col: 'table_id', label: 'الطاولة', type: 'ref', ref: 'tables' },
      { col: 'customer_id', label: 'العميل', type: 'ref', ref: 'customers' },
      { col: 'status', label: 'الحالة', type: 'select', options: RES_STATUS },
      { col: 'notes', label: 'ملاحظات', type: 'textarea', max: 300 },
    ],
    del: { mode: 'delete', note: 'الحجز مش بيحرّك فلوس ولا مخزون، فبيتمسح خالص والسجل بيحفظ اللي كان فيه.' },
  },
  user: {
    table: 'users', label: 'موظف', perm: 'staff',
    fields: [
      { col: 'name', label: 'الاسم', required: true, max: 60 },
      { col: 'role', label: 'الدور القديم', type: 'select', options: USER_ROLE },
      { col: 'role_id', label: 'الصلاحية', type: 'ref', ref: 'roles' },
      { col: 'branch_id', label: 'الفرع', type: 'ref', ref: 'branches' },
      { col: 'pin', label: 'رقم سري جديد (فاضي = من غير تغيير)', type: 'pin', max: 8 },
      { col: 'active', label: 'شغال', type: 'bool' },
    ],
    del: { mode: 'archive', note: 'الموظف بيتوقف ومش بيتمسح، عشان الفواتير والورديات تفضل باسمه.',
      guard: (db, id, userId) => (Number(id) === Number(userId) ? 'مينفعش توقف حسابك انت' : null) },
  },
  role: {
    table: 'roles', label: 'دور', perm: 'staff',
    fields: [
      { col: 'name', label: 'اسم الدور', required: true, max: 40 },
      { col: 'perms', label: 'الصلاحيات', type: 'perms' },
    ],
    del: { mode: 'refuse', note: 'الأدوار الأساسية مينفعش تتمسح، والدور اللي عليه موظفين لازم يتفرّغ الأول.' },
  },
  stock_item: {
    table: 'stock_items', label: 'مادة', perm: 'stock',
    fields: [
      { col: 'name', label: 'الاسم', required: true, max: 80 },
      { col: 'unit', label: 'الوحدة', max: 20 },
      { col: 'opening_qty', label: 'رصيد افتتاحي', type: 'number' },
      { col: 'qty', label: 'الكمية الحالية', type: 'number' },
      { col: 'min_qty', label: 'أقل كمية', type: 'number' },
      { col: 'cost', label: 'سعر الوحدة', type: 'number' },
      { col: 'active', label: 'ظاهرة', type: 'bool' },
    ],
    del: { mode: 'archiveIf', test: (db, id) => cnt(db, 'SELECT COUNT(*) c FROM stock_moves WHERE stock_item_id=?', id) + cnt(db, 'SELECT COUNT(*) c FROM recipes WHERE stock_item_id=?', id) > 0,
      guard: (db, id) => (cnt(db, 'SELECT COUNT(*) c FROM recipes WHERE stock_item_id=?', id) ? 'المادة داخلة في وصفة — شيلها من الوصفة الأول' : null),
      note: 'المادة اللي عليها حركات مخزون أو داخلة في وصفة بتتخفي ومش بتتمسح.' },
  },
  expense: {
    table: 'expenses', label: 'مصروف', perm: 'closing',
    fields: [
      { col: 'at', label: 'التاريخ', max: 20 },
      { col: 'category', label: 'البند', max: 60 },
      { col: 'amount', label: 'المبلغ', type: 'number', required: true },
      { col: 'note', label: 'ملاحظات', type: 'textarea', max: 300 },
      { col: 'active', label: 'محسوب', type: 'bool' },
    ],
    del: { mode: 'archiveIf', test: (db, id) => {
        const e = db.prepare('SELECT e.*, s.status st FROM expenses e LEFT JOIN shifts s ON s.id=e.shift_id WHERE e.id=?').get(id);
        return !!(e && e.st && e.st === 'closed');
      },
      note: 'المصروف اللي واقع في وردية مقفولة بيتأرشف عشان تقفيل الوردية يفضل صح، وغير كده بيتمسح.' },
  },
  shift: {
    table: 'shifts', label: 'وردية', perm: 'closing', create: false,
    fields: [
      { col: 'notes', label: 'ملاحظات', type: 'textarea', max: 300 },
      { col: 'opening_cash', label: 'النقدية الافتتاحية', type: 'number' },
      { col: 'closing_cash', label: 'النقدية عند الإقفال', type: 'number' },
    ],
    del: { mode: 'refuse', note: 'الوردية مش بتتمسح — بتتقفل، والتقفيل بيفضل في سجل التقفيلات.' },
  },
  branch: {
    table: 'branches', label: 'فرع', perm: 'settings',
    fields: [
      { col: 'name', label: 'اسم الفرع', required: true, max: 80 },
      { col: 'phone', label: 'التليفون', max: 30 },
      { col: 'address', label: 'العنوان', max: 200 },
      { col: 'active', label: 'شغال', type: 'bool' },
    ],
    del: { mode: 'archiveIf', test: (db, id) => cnt(db, 'SELECT COUNT(*) c FROM users WHERE branch_id=?', id) + cnt(db, 'SELECT COUNT(*) c FROM orders WHERE branch_id=?', id) > 0,
      note: 'الفرع اللي عليه موظفين أو فواتير بيتوقف ومش بيتمسح.' },
  },
  printer: {
    table: 'printers', label: 'طابعة', perm: 'settings',
    fields: [
      { col: 'name', label: 'الاسم', required: true, max: 60 },
      { col: 'kind', label: 'النوع', type: 'select', options: PRINTER_KIND },
      { col: 'transport', label: 'طريقة الاتصال', type: 'select', options: PRINTER_TRANSPORT },
      { col: 'host', label: 'IP أو المسار', max: 120 },
      { col: 'port', label: 'البورت', type: 'number' },
      { col: 'width_mm', label: 'عرض الورق (مم)', type: 'number' },
      { col: 'code_page', label: 'الكود بيج', type: 'number' },
      { col: 'arabic_mode', label: 'طريقة العربي', type: 'select', options: ARABIC_MODE },
      { col: 'chars_per_line', label: 'حروف في السطر', type: 'number' },
      { col: 'is_default', label: 'افتراضية', type: 'bool' },
      { col: 'active', label: 'شغالة', type: 'bool' },
    ],
    del: { mode: 'archive', note: 'الطابعة بتتوقف ومش بتتمسح عشان سجل الطباعة يفضل مظبوط.' },
  },
  device: {
    table: 'devices', label: 'جهاز', perm: 'settings',
    fields: [
      { col: 'name', label: 'الاسم', required: true, max: 60 },
      { col: 'kind', label: 'النوع', type: 'select', options: DEVICE_KIND },
      { col: 'active', label: 'شغال', type: 'bool' },
    ],
    del: { mode: 'archive', note: 'الجهاز بيتشال من الحساب (بيتأرشف) وسجله بيفضل.' },
  },
  complaint: {
    table: 'complaints', label: 'شكوى', perm: 'customers',
    fields: [
      { col: 'name', label: 'الاسم', max: 80 },
      { col: 'phone', label: 'التليفون', max: 30 },
      { col: 'text', label: 'الشكوى', type: 'textarea', required: true, max: 800 },
      { col: 'status', label: 'الحالة', type: 'select', options: COMPLAINT_STATUS },
      { col: 'resolution', label: 'اللي اتعمل', type: 'textarea', max: 500 },
    ],
    del: { mode: 'delete' },
  },
  call: {
    table: 'calls', label: 'مكالمة', perm: 'customers',
    fields: [
      { col: 'phone', label: 'التليفون', max: 30 },
      { col: 'name', label: 'الاسم', max: 80 },
      { col: 'direction', label: 'الاتجاه', type: 'select', options: CALL_DIR },
      { col: 'outcome', label: 'النتيجة', type: 'select', options: CALL_OUTCOME },
      { col: 'notes', label: 'ملاحظات', type: 'textarea', max: 400 },
    ],
    del: { mode: 'delete' },
  },
  order: {
    table: 'orders', label: 'طلب', perm: 'orders', create: false,
    fields: [
      { col: 'type', label: 'النوع', type: 'select', options: ORDER_TYPE },
      { col: 'guests', label: 'عدد الأفراد', type: 'number' },
      { col: 'customer_id', label: 'العميل', type: 'ref', ref: 'customers' },
      { col: 'table_id', label: 'الطاولة', type: 'ref', ref: 'tables' },
      { col: 'delivery_address', label: 'عنوان التوصيل', max: 200 },
      { col: 'delivery_fee', label: 'رسوم التوصيل', type: 'number' },
      { col: 'zone_id', label: 'منطقة التوصيل', type: 'ref', ref: 'zones' },
      { col: 'driver_id', label: 'الدرايفر', type: 'ref', ref: 'drivers' },
      { col: 'notes', label: 'ملاحظات', type: 'textarea', max: 400 },
    ],
    del: { mode: 'fn', note: 'الطلب بيلغي (void) مش بيتمسح، عشان التقارير والدرج يفضلوا صح.',
      guard: (db, id) => (db.prepare("SELECT status FROM orders WHERE id=?").get(id).status === 'paid' ? 'الطلب مدفوع — اعمل استرجاع بدل الإلغاء' : null),
      fn: (db, id, userId) => {
        db.prepare("UPDATE orders SET status='void' WHERE id=?").run(id);
        db.prepare("UPDATE tables SET current_order_id=NULL, status='free' WHERE current_order_id=?").run(id);
        return { archived: true, voided: true };
      } },
  },
  order_item: {
    table: 'order_items', label: 'سطر طلب', perm: 'pos', create: false,
    fields: [
      { col: 'name', label: 'الاسم', required: true, max: 120 },
      { col: 'qty', label: 'الكمية', type: 'number' },
      { col: 'unit_price', label: 'سعر الوحدة', type: 'number' },
      { col: 'discount', label: 'خصم السطر', type: 'number' },
      { col: 'seat_no', label: 'رقم الجلسة', type: 'number' },
      { col: 'notes', label: 'ملاحظات', type: 'textarea', max: 200 },
      { col: 'status', label: 'الحالة', type: 'select', options: LINE_STATUS },
    ],
    del: { mode: 'fn', note: 'السطر بيتلغي (void) مش بيتمسح، عشان الفاتورة تفضل مكتملة.',
      fn: (db, id) => {
        db.prepare("UPDATE order_items SET status='void', void_reason='اتلغى من شاشة التعديل' WHERE id=?").run(id);
        return { archived: true, voided: true };
      } },
    after: (db, id) => {
      const li = db.prepare('SELECT * FROM order_items WHERE id=?').get(id);
      if (!li) return;
      const sub = r2(Number(li.qty) * Number(li.unit_price));
      const tot = r2(sub - Number(li.discount || 0));
      db.prepare('UPDATE order_items SET line_subtotal=?, line_total=? WHERE id=?').run(sub, tot, id);
      require('./orders').recalc(db, li.order_id);
    },
  },
  payment: {
    table: 'payments', label: 'دفعة', perm: 'pos', create: false,
    fields: [
      { col: 'method', label: 'طريقة الدفع', type: 'select', options: PAY_METHOD },
      { col: 'amount', label: 'المبلغ', type: 'number', required: true },
      { col: 'tendered', label: 'المدفوع', type: 'number' },
      { col: 'ref', label: 'مرجع', max: 60 },
    ],
    del: { mode: 'fn', note: 'الدفعة بتتشال والطلب يترجع مفتوح لو المدفوع بقى أقل من الإجمالي، وده مسموح طول ما الوردية مفتوحة.',
      guard: (db, id) => {
        const p = db.prepare('SELECT p.*, o.shift_id, o.status FROM payments p JOIN orders o ON o.id=p.order_id WHERE p.id=?').get(id);
        if (!p) return 'الدفعة مش موجودة';
        if (p.status === 'void') return 'الطلب ملغي';
        const sh = p.shift_id ? db.prepare('SELECT status FROM shifts WHERE id=?').get(p.shift_id) : null;
        return sh && sh.status === 'closed' ? 'الدفعة في وردية مقفولة — مينفعش تتشال' : null;
      },
      fn: (db, id) => {
        const p = db.prepare('SELECT * FROM payments WHERE id=?').get(id);
        db.prepare('DELETE FROM payments WHERE id=?').run(id);
        return { deleted: true, order: require('./orders').recalcPayments(db, p.order_id) };
      } },
    after: (db, id) => {
      const p = db.prepare('SELECT * FROM payments WHERE id=?').get(id);
      if (p) require('./orders').recalcPayments(db, p.order_id);
    },
  },
  settings: {
    table: 'settings', label: 'بيانات المحل', perm: 'settings', create: false, settings: true,
    fields: [
      { col: 'restaurant_name', label: 'اسم المحل', required: true, max: 90 },
      { col: 'restaurant_phone', label: 'التليفون', max: 40 },
      { col: 'restaurant_address', label: 'العنوان', max: 200 },
      { col: 'tax_number', label: 'الرقم الضريبي', max: 40 },
      { col: 'currency', label: 'العملة', max: 10 },
      { col: 'receipt_footer', label: 'تذييل الفاتورة', type: 'textarea', max: 300 },
      { col: 'tax_rate', label: 'الضريبة %', type: 'number' },
      { col: 'service_rate', label: 'الخدمة %', type: 'number' },
      { col: 'loyalty_earn_per', label: 'كل كام جنيه = نقطة', type: 'number' },
      { col: 'loyalty_point_value', label: 'قيمة النقطة', type: 'number' },
      { col: 'logo_data', label: 'اللوجو', type: 'photo' },
    ],
    del: { mode: 'refuse', note: 'بيانات المحل مش بتتمسح.' },
  },
};

const KEYS = Object.keys(ENTITIES);

function spec(name) {
  const s = ENTITIES[name];
  if (!s) { const e = new Error('نوع البيانات مش معروف'); e.status = 404; throw e; }
  return s;
}

// The field list as the screen needs it: no internal keys, refs resolved to labels.
function publicSpec(name, db) {
  const s = spec(name);
  return {
    key: name, label: s.label, perm: s.perm, table: s.table,
    create: s.create !== false,
    deleteNote: (s.del && s.del.note) || '',
    deletable: !(s.del && s.del.mode === 'refuse'),
    fields: s.fields.map((f) => ({
      col: f.col, label: f.label, type: f.type || 'text', required: !!f.required,
      options: f.options || null, ref: f.ref || null,
      refOptions: f.ref && db ? db.prepare(`SELECT id, ${refLabel(f.ref)} AS label FROM ${f.ref} ORDER BY ${refLabel(f.ref)}`).all() : null,
    })),
  };
}

function refLabel(table) {
  if (table === 'roles') return 'name';
  if (table === 'branches') return 'name';
  if (table === 'areas') return 'name';
  if (table === 'zones') return 'name';
  if (table === 'drivers') return 'name';
  if (table === 'customers') return "COALESCE(NULLIF(name,''), phone, 'عميل #'||id)";
  if (table === 'printers') return 'name';
  if (table === 'modifier_groups') return 'name';
  if (table === 'items') return 'name';
  return 'name';
}

function rowOf(db, name, id) {
  const s = spec(name);
  if (s.settings) {
    const out = {};
    for (const f of s.fields) out[f.col] = db.prepare('SELECT value FROM settings WHERE key=?').get(f.col)
      ? JSON.parse(db.prepare('SELECT value FROM settings WHERE key=?').get(f.col).value) : null;
    return out;
  }
  return db.prepare(`SELECT * FROM ${s.table} WHERE id=?`).get(id) || null;
}

function logValue(v) {
  if (v == null) return null;
  const s = typeof v === 'string' ? v : JSON.stringify(v);
  return s.length > 240 ? s.slice(0, 240) + '…' : s;
}

// Build the update from the posted body: only known fields, coerced to their type,
// with a before/after pair for every field that actually changed.
function diffUpdate(db, name, id, body, userId) {
  const s = spec(name);
  const before = rowOf(db, name, id);
  if (!before) { const e = new Error('السجل مش موجود'); e.status = 404; throw e; }
  const changes = {};
  const sets = [];
  const vals = [];
  for (const f of s.fields) {
    if (body[f.col] === undefined) continue;
    const raw = coerce(f, body[f.col]);
    if (f.type === 'pin') {
      const pin = String(body[f.col] || '');
      if (!pin) continue;
      if (pin.length < 4) throw new Error('الرقم السري ٤ أرقام على الأقل');
      sets.push('pin_hash=?'); vals.push(hashPin(pin));
      changes.pin = { from: '••••', to: '•••• (اتغير)' };
      continue;
    }
    const old = before[f.col];
    const same = (f.type === 'number')
      ? Number(old || 0) === Number(raw || 0)
      : String(old == null ? '' : old) === String(raw == null ? '' : raw);
    if (same) continue;
    if (f.col === 'perms') {
      const perms = (Array.isArray(body.perms) ? body.perms : String(body.perms || '').split(',')).filter((k) => PERMS[k]);
      sets.push('perms=?'); vals.push(JSON.stringify(perms));
      changes.perms = { from: logValue(JSON.parse(old || '[]')), to: logValue(perms) };
      continue;
    }
    sets.push(`${f.col}=?`); vals.push(raw);
    changes[f.col] = { from: logValue(old), to: logValue(raw) };
  }
  if (!sets.length) { const e = new Error('مفيش حاجة اتغيرت'); e.status = 400; throw e; }
  vals.push(id);
  db.prepare(`UPDATE ${s.table} SET ${sets.join(',')} WHERE id=?`).run(...vals);
  if (s.after) s.after(db, id);
  audit(db, userId, `${name}_update`, name, id, { changes });
  return { changed: Object.keys(changes), row: rowOf(db, name, id) };
}

function updateSettings(db, body, userId) {
  const s = ENTITIES.settings;
  const before = rowOf(db, 'settings', 1);
  const changes = {};
  for (const f of s.fields) {
    if (body[f.col] === undefined) continue;
    const raw = coerce(f, body[f.col]);
    if (String(before[f.col] == null ? '' : before[f.col]) === String(raw == null ? '' : raw)) continue;
    db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value')
      .run(f.col, JSON.stringify(raw));
    changes[f.col] = { from: logValue(before[f.col]), to: logValue(raw) };
  }
  if (!Object.keys(changes).length) { const e = new Error('مفيش حاجة اتغيرت'); e.status = 400; throw e; }
  audit(db, userId, 'settings_update', 'settings', null, { changes });
  return { changed: Object.keys(changes), row: rowOf(db, 'settings', 1) };
}

function create(db, name, body, userId) {
  const s = spec(name);
  if (s.settings || s.create === false) { const e = new Error('النوع ده بيتعمل من شاشته مش من هنا'); e.status = 400; throw e; }
  const cols = []; const vals = [];
  for (const f of s.fields) {
    if (f.type === 'pin') continue;
    if (f.col === 'perms') {
      const perms = (Array.isArray(body.perms) ? body.perms : ['pos']).filter((k) => PERMS[k]);
      cols.push('perms'); vals.push(JSON.stringify(perms)); continue;
    }
    if (f.col === 'active' && body.active === undefined) { cols.push('active'); vals.push(1); continue; }
    if (body[f.col] === undefined) {
      if (f.required && f.type !== 'bool') { const e = new Error(`«${f.label}» مطلوب`); e.status = 400; throw e; }
      continue;
    }
    cols.push(f.col); vals.push(coerce(f, body[f.col]));
  }
  // columns the record needs but the dialog does not ask for (when it was created, the
  // device fingerprint) get a sane value, so adding a record from the dialog always works
  for (const c of db.prepare(`PRAGMA table_info(${s.table})`).all()) {
    if (c.pk || cols.includes(c.name) || !c.notnull || c.dflt_value != null) continue;
    const v = /_at$|^at$/.test(c.name) ? nowLocal()
      : c.name === 'fingerprint' ? 'gen-' + crypto.randomBytes(6).toString('hex')
        : c.name === 'uuid' ? crypto.randomUUID()
          : /qty|amount|total|price|cost|seats|party|sort|minutes|fee|max_select|port|width_mm|code_page|chars_per_line|guests|paid|points|balance|opening/.test(c.name) ? 0
            : '';
    cols.push(c.name); vals.push(v);
  }
  if (!cols.length) { const e = new Error('مفيش بيانات'); e.status = 400; throw e; }
  const id = db.prepare(`INSERT INTO ${s.table}(${cols.join(',')}) VALUES(${cols.map(() => '?').join(',')})`).run(...vals).lastInsertRowid;
  audit(db, userId, `${name}_create`, name, id, { fields: cols });
  return { row: rowOf(db, name, id) };
}

function remove(db, name, id, userId) {
  const s = spec(name);
  const before = rowOf(db, name, id);
  if (!before) { const e = new Error('السجل مش موجود'); e.status = 404; throw e; }
  const rule = s.del || { mode: 'delete' };
  if (rule.guard) {
    const msg = rule.guard(db, id, userId);
    if (msg) { const e = new Error(msg); e.status = 400; throw e; }
  }
  if (rule.mode === 'refuse') { const e = new Error(rule.note || 'السجل ده مش بيتمسح'); e.status = 400; throw e; }
  if (rule.mode === 'fn') {
    const r = rule.fn(db, id, userId);
    audit(db, userId, `${name}_archive`, name, id, { ...r, before: logValue(before) });
    return { ...r, note: rule.note || '' };
  }
  if (rule.mode === 'archive' || (rule.mode === 'archiveIf' && rule.test(db, id))) {
    if (s.table === 'settings') { const e = new Error('مش بيتمسح'); e.status = 400; throw e; }
    const has = db.prepare(`PRAGMA table_info(${s.table})`).all().some((c) => c.name === 'active');
    if (has) db.prepare(`UPDATE ${s.table} SET active=0 WHERE id=?`).run(id);
    else db.prepare(`DELETE FROM ${s.table} WHERE id=?`).run(id);
    audit(db, userId, `${name}_archive`, name, id, { archived: true, note: rule.note || '', before: logValue(before) });
    return { archived: true, note: rule.note || '' };
  }
  if (rule.before) rule.before(db, id);
  db.prepare(`DELETE FROM ${s.table} WHERE id=?`).run(id);
  audit(db, userId, `${name}_delete`, name, id, { before: logValue(before) });
  return { deleted: true, note: rule.note || '' };
}

function list(db, name) {
  const s = spec(name);
  if (s.settings) return [rowOf(db, 'settings', 1)];
  const has = db.prepare(`PRAGMA table_info(${s.table})`).all().some((c) => c.name === 'active');
  return db.prepare(`SELECT * FROM ${s.table}${has ? ' WHERE active=1' : ''} ORDER BY id DESC LIMIT 500`).all();
}

module.exports = { ENTITIES, KEYS, spec, publicSpec, rowOf, diffUpdate, updateSettings, create, remove, list, logValue };
