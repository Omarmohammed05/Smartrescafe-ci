p = 'app/core/receipt.js'
s = open(p, encoding='utf-8').read()

s = s.replace("const PAY_AR = { cash: 'كاش', card: 'فيزا', wallet: 'محفظة', credit: 'آجل' };",
              "const PAY_AR = { cash: 'كاش', card: 'فيزا', wallet: 'محفظة', credit: 'آجل', points: 'نقاط' };", 1)

old = """  if (order.tax_total) totals.push({ label: `ضريبة ${order.tax_rate}%`, value: money(order.tax_total) });"""
new = """  if (order.tax_total) totals.push({ label: `ضريبة ${order.tax_rate}%`, value: money(order.tax_total) });
  if (order.delivery_fee) totals.push({ label: 'توصيل', value: money(order.delivery_fee) });"""
assert old in s
s = s.replace(old, new, 1)

old = """  const waiter = order.waiter_id ? db.prepare('SELECT name FROM users WHERE id=?').get(order.waiter_id) : null;"""
new = """  const waiter = order.waiter_id ? db.prepare('SELECT name FROM users WHERE id=?').get(order.waiter_id) : null;
  const driver = order.driver_id ? db.prepare('SELECT name,phone FROM drivers WHERE id=?').get(order.driver_id) : null;"""
assert old in s
s = s.replace(old, new, 1)

old = """      ...(cashier && getSetting(db, 'receipt_show_cashier', true) ? [{ label: 'كاشير', value: cashier.name }] : []),"""
new = """      ...(driver && getSetting(db, 'receipt_show_driver', true) ? [{ label: 'درايفر', value: driver.name + (driver.phone ? ' · ' + driver.phone : '') }] : []),
      ...(order.delivery_address ? [{ label: 'العنوان', value: order.delivery_address }] : []),
      ...(cashier && getSetting(db, 'receipt_show_cashier', true) ? [{ label: 'كاشير', value: cashier.name }] : []),"""
assert old in s
s = s.replace(old, new, 1)

open(p, 'w', encoding='utf-8').write(s)
print('receipt ok')
