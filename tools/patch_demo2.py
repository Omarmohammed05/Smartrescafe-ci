p = 'tools/demo-data.mjs'
s = open(p, encoding='utf-8').read()

# makeOrder can belong to a customer, so the customers screen shows real history
s = s.replace("  function makeOrder({ tableId = null, type = 'dine_in', guests = 2, lines, paid = false, number }) {",
              "  function makeOrder({ tableId = null, type = 'dine_in', guests = 2, lines, paid = false, number, customerId = null }) {", 1)
s = s.replace("""    const id = db.prepare(`INSERT INTO orders(number,branch_id,type,table_id,waiter_id,cashier_id,guests,service_rate,tax_rate,status,created_at)
      VALUES(?,1,?,?,?,?,?,?,?,'open',?)`).run(number, type, tableId, waiter, user, guests, svc, tax, at(lines.age)).lastInsertRowid;""",
"""    const id = db.prepare(`INSERT INTO orders(number,branch_id,type,table_id,waiter_id,cashier_id,guests,service_rate,tax_rate,status,created_at,customer_id)
      VALUES(?,1,?,?,?,?,?,?,?,'open',?,?)`).run(number, type, tableId, waiter, user, guests, svc, tax, at(lines.age), customerId).lastInsertRowid;""", 1)

# the customers must exist before the orders that point at them
start = s.index("  // ---- phase 1 demo: customers with points and credit")
end = s.index("  const zoneA = db.prepare(", start)
chunk = s[start:end]
s = s[:start] + s[end:]
anchor = "  const openOrder = makeOrder({"
s = s.replace(anchor, chunk + anchor, 1)
open(p, 'w', encoding='utf-8').write(s)
print('demo reordered')
