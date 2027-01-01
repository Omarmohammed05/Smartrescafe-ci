'use strict';
const { setSetting, hashPin, nowLocal } = require('./db');

const DEFAULT_SETTINGS = {
  // a real first run starts with no shop: the setup screen asks for the name, and the
  // phone and address stay empty until the owner fills them in
  restaurant_name: '',
  restaurant_phone: '',
  restaurant_address: '',
  currency: 'ج.م',
  tax_rate: 14,
  service_rate: 12,
  tax_inclusive: false,
  order_prefix: '',
  service_enabled: true,
  receipt_footer: 'شكراً لزيارتكم',
  receipt_show_logo: true,
  receipt_show_tax_number: false,
  tax_number: '',
  receipt_copies: 1,
  receipt_show_cashier: true,
  receipt_show_table: true,
  scale_paper_mm: 80,
  language: 'ar',
  theme: 'classic',
  kitchen_print_on_send: true,
  license_trial_days: 7,
  loyalty_enabled: true,
  loyalty_earn_per: 10,
  loyalty_point_value: 0.25,
  delivery_enabled: true,
  // the assistant is on by default; its key lives on the relay, never in the app
  assistant_enabled: true,
  reservations_enabled: true,
  receipt_show_driver: true,
  // the relay that is already deployed for this product: online licensing and the owner
  // dashboard both point at it, so a fresh install works without anyone typing a URL
  license_relay_url: 'https://smartrescafe-licences.gym-software.workers.dev',
  // the public ordering menu worker, already deployed: a fresh install that turns online
  // ordering on gets a public link and order pulling without anyone typing a URL
  online_public_base: 'https://smartrescafe-menu.gym-software.workers.dev',
};

// What every database gets, empty or not: the settings a screen reads on its first paint.
// No shop, no users, no menu — a real first run shows the setup screen and the owner fills
// those in. Nothing else is written here.
function seedBase(db) {
  if (db.prepare('SELECT COUNT(*) c FROM settings').get().c > 0) return false;
  const tx = db.transaction(() => {
    for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) setSetting(db, k, v);
  });
  tx();
  return true;
}

// The demo café: users, tables, menu, stock, recipes, printers, a customer and a supplier.
// Used by the tests and by our own recording rigs (SRCF_DEMO=1), never by a buyer's install.
function seed(db, opts = {}) {
  seedBase(db);
  if (db.prepare('SELECT COUNT(*) c FROM users').get().c > 0) return false;
  const tx = db.transaction(() => {
    // the demo shop has a name of its own; a real install gets one from the setup screen
    setSetting(db, 'restaurant_name', 'Smart ResCafe');
    setSetting(db, 'restaurant_phone', '01097860960');
    setSetting(db, 'restaurant_address', 'القاهرة');
    setSetting(db, 'profile_done', '1');
    const branch = db.prepare('INSERT INTO branches(name,phone,address) VALUES(?,?,?)')
      .run(opts.branchName || 'الفرع الرئيسي', '01097860960', 'القاهرة').lastInsertRowid;

    const users = [
      ['عمر', 'owner', '1234'],
      ['مدير الفرع', 'manager', '2222'],
      ['كاشير ١', 'cashier', '3333'],
      ['ويتر ١', 'waiter', '4444'],
      ['المطبخ', 'kitchen', '5555'],
    ];
    for (const [name, role, pin] of users) {
      db.prepare('INSERT INTO users(branch_id,name,role,pin_hash) VALUES(?,?,?,?)')
        .run(branch, name, role, hashPin(pin));
    }

    const receiptPrinter = db.prepare(`INSERT INTO printers(name,kind,transport,host,port,width_mm,code_page,arabic_mode,is_default)
      VALUES('طابعة الكاشير','receipt','network','192.168.1.50',9100,80,22,'codepage',1)`).run().lastInsertRowid;
    const kitchenPrinter = db.prepare(`INSERT INTO printers(name,kind,transport,host,port,width_mm,code_page,arabic_mode)
      VALUES('طابعة المطبخ','kitchen','network','192.168.1.51',9100,80,22,'codepage')`).run().lastInsertRowid;
    db.prepare(`INSERT INTO printers(name,kind,transport,width_mm,code_page,arabic_mode,is_default)
      VALUES('طابعة تجريبية (ملف)','report','file',80,22,'codepage',0)`).run();

    const areas = {};
    for (const [i, name] of ['الصالة', 'التراس', 'الكافيه'].entries()) {
      areas[name] = db.prepare('INSERT INTO areas(branch_id,name,sort) VALUES(?,?,?)').run(branch, name, i).lastInsertRowid;
    }
    const tableSeed = [
      ['الصالة', ['طاولة ١', 'طاولة ٢', 'طاولة ٣', 'طاولة ٤', 'طاولة ٥', 'طاولة ٦'], 4],
      ['التراس', ['تراس ١', 'تراس ٢', 'تراس ٣', 'تراس ٤'], 4],
      ['الكافيه', ['كافيه ١', 'كافيه ٢', 'كافيه ٣'], 2],
    ];
    for (const [area, names, seats] of tableSeed) {
      names.forEach((n, idx) => {
        db.prepare('INSERT INTO tables(branch_id,area_id,name,seats,shape) VALUES(?,?,?,?,?)')
          .run(branch, areas[area], n, seats, idx % 3 === 2 ? 'round' : 'square');
      });
    }

    const menu = [
      ['مشروبات ساخنة', '#E8C92C', [
        ['شاي', 15, 4], ['شاي باللبن', 25, 8], ['قهوة تركي', 25, 7], ['قهوة فرنساوي', 30, 9],
        ['نسكافيه', 35, 11], ['كابتشينو', 45, 15], ['لاتيه', 50, 17], ['إسبريسو دوبل', 40, 13],
      ]],
      ['مشروبات باردة', '#3B8FD9', [
        ['عصير مانجو', 45, 16], ['عصير برتقال', 35, 12], ['ليمون بالنعناع', 30, 9],
        ['كركديه', 20, 5], ['تمرهندي', 20, 5], ['مياه معدنية', 10, 4], ['بيبسي', 20, 8],
      ]],
      ['فطور', '#2E9E5B', [
        ['فول مدمس', 30, 9], ['طعمية (٤ قطع)', 25, 7], ['بيض عيون', 35, 11],
        ['جبنة بيضاء', 30, 10], ['عسل ومش', 40, 13],
      ]],
      ['ساندوتشات', '#D6398A', [
        ['شاورما فراخ', 75, 32], ['شاورما لحمة', 90, 42], ['برجر لحم', 85, 38],
        ['برجر فراخ', 75, 30], ['فاهيتا', 80, 34], ['تونة', 55, 22],
      ]],
      ['أطباق رئيسية', '#A63A1E', [
        ['بيتزا مارجريتا', 120, 45], ['بيتزا سجق', 145, 58], ['مكرونة بشاميل', 110, 42],
        ['طاجن بطاطس باللحمة', 160, 70], ['كفتة مشوية', 180, 85], ['فراخ مشوية (نص)', 190, 90],
      ]],
      ['حلويات', '#4B2142', [
        ['أم علي', 60, 22], ['بسبوسة', 40, 14], ['تشيز كيك', 65, 25], ['كريم كراميل', 45, 16],
      ]],
    ];
    menu.forEach(([catName, color, items], ci) => {
      const catId = db.prepare('INSERT INTO categories(name,color,printer_id,sort) VALUES(?,?,?,?)')
        .run(catName, color, catName === 'مشروبات ساخنة' || catName === 'مشروبات باردة' ? kitchenPrinter : kitchenPrinter, ci).lastInsertRowid;
      items.forEach(([name, price, cost], ii) => {
        db.prepare('INSERT INTO items(category_id,name,price,cost,kitchen_printer_id,sort,barcode) VALUES(?,?,?,?,?,?,?)')
          .run(catId, name, price, cost, kitchenPrinter, ii, String(200000 + ci * 100 + ii));
      });
    });

    const shawarma = db.prepare("SELECT id FROM items WHERE name='شاورما فراخ'").get();
    if (shawarma) {
      const g = db.prepare('INSERT INTO modifier_groups(item_id,name,required,max_select) VALUES(?,?,?,?)')
        .run(shawarma.id, 'إضافات', 0, 3).lastInsertRowid;
      for (const [n, p] of [['جبنة زيادة', 10], ['بطاطس داخل', 10], ['حار', 0], ['بدون مخلل', 0]]) {
        db.prepare('INSERT INTO modifiers(group_id,name,price) VALUES(?,?,?)').run(g, n, p);
      }
    }

    for (const [name, unit, qty, min, cost] of [
      ['فراخ', 'كجم', 24, 10, 85], ['لحمة مفرومة', 'كجم', 12, 6, 220], ['جبنة موتزاريلا', 'كجم', 8, 4, 180],
      ['دقيق', 'كجم', 40, 15, 22], ['سكر', 'كجم', 25, 10, 28], ['بن', 'كجم', 6, 3, 400], ['شاي', 'كجم', 5, 2, 180],
      ['بطاطس', 'كجم', 30, 10, 15], ['طماطم', 'كجم', 18, 8, 12], ['لبن', 'لتر', 20, 8, 34],
      ['مانجو', 'كجم', 10, 4, 60], ['مشروبات كانز', 'علبة', 120, 48, 8],
    ]) {
      db.prepare('INSERT INTO stock_items(name,unit,qty,min_qty,cost) VALUES(?,?,?,?,?)')
        .run(name, unit, qty, min, cost);
    }
    // Recipes: what one portion actually consumes, so the item's cost and the profit
    // come from the ingredients rather than from a number typed by hand.
    const stock = Object.fromEntries(db.prepare('SELECT id,name FROM stock_items').all().map((r) => [r.name, r.id]));
    const dish = (n) => db.prepare('SELECT id FROM items WHERE name=?').get(n);
    const recipes = {
      'شاي': [['شاي', 0.005], ['سكر', 0.01]],
      'شاي باللبن': [['شاي', 0.005], ['سكر', 0.01], ['لبن', 0.08]],
      'قهوة تركي': [['بن', 0.008]],
      'قهوة فرنساوي': [['بن', 0.009]],
      'نسكافيه': [['بن', 0.006], ['لبن', 0.05], ['سكر', 0.008]],
      'كابتشينو': [['بن', 0.01], ['لبن', 0.1]],
      'لاتيه': [['بن', 0.012], ['لبن', 0.15]],
      'إسبريسو دوبل': [['بن', 0.016]],
      'عصير مانجو': [['مانجو', 0.25], ['سكر', 0.03]],
      'ليمون بالنعناع': [['سكر', 0.03]],
      'بيبسي': [['مشروبات كانز', 1]],
      'مياه معدنية': [['مشروبات كانز', 1]],
      'شاورما فراخ': [['فراخ', 0.15], ['دقيق', 0.05], ['طماطم', 0.02]],
      'برجر لحم': [['لحمة مفرومة', 0.12], ['دقيق', 0.05]],
      'برجر فراخ': [['فراخ', 0.12], ['دقيق', 0.05]],
      'كفتة مشوية': [['لحمة مفرومة', 0.25], ['طماطم', 0.03]],
      'فراخ مشوية (نص)': [['فراخ', 0.4]],
      'بيتزا مارجريتا': [['دقيق', 0.25], ['جبنة موتزاريلا', 0.12], ['طماطم', 0.08]],
      'بيتزا سجق': [['دقيق', 0.25], ['جبنة موتزاريلا', 0.12], ['لحمة مفرومة', 0.08]],
      'أم علي': [['لبن', 0.2], ['سكر', 0.05], ['دقيق', 0.03]],
      'بسبوسة': [['دقيق', 0.08], ['سكر', 0.06], ['لبن', 0.05]],
      'طاجن بطاطس باللحمة': [['بطاطس', 0.3], ['لحمة مفرومة', 0.12]],
    };
    for (const [itemName, parts] of Object.entries(recipes)) {
      const it = dish(itemName);
      if (!it) continue;
      let cost = 0;
      for (const [sname, q] of parts) {
        if (!stock[sname]) continue;
        db.prepare('INSERT INTO recipes(item_id,stock_item_id,qty) VALUES(?,?,?)').run(it.id, stock[sname], q);
        const sc = db.prepare('SELECT cost FROM stock_items WHERE id=?').get(stock[sname]).cost;
        cost += q * sc;
      }
      db.prepare('UPDATE items SET cost=? WHERE id=?').run(Math.round(cost * 100) / 100, it.id);
    }

    db.prepare('INSERT INTO customers(name,phone,points) VALUES(?,?,?)').run('عميل نقدي', null, 0);
    db.prepare('INSERT INTO suppliers(name,phone) VALUES(?,?)').run('مورد الفراخ', '01000000000');
  });
  tx();
  return true;
}

module.exports = { seed, seedBase, DEFAULT_SETTINGS };
