import io
# 1) fresh databases: payments may carry a points line
p = 'app/core/schema.sql'
s = open(p, encoding='utf-8').read()
s = s.replace("method TEXT NOT NULL CHECK(method IN ('cash','card','wallet','credit')),",
              "method TEXT NOT NULL CHECK(method IN ('cash','card','wallet','credit','points')),", 1)
open(p, 'w', encoding='utf-8').write(s)

# 2) existing databases: rebuild the payments table so the check allows points
p = 'app/core/db.js'
s = open(p, encoding='utf-8').read()
old = "  seedRoles(db);\n}"
new = """  // the payments check has to grow to accept a loyalty-points line, so rebuild the table
  const paySql = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='payments'").get();
  if (paySql && !paySql.sql.includes("'points'")) {
    db.exec(`PRAGMA foreign_keys=OFF;
      BEGIN;
      CREATE TABLE payments_new (
        id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
        method TEXT NOT NULL CHECK(method IN ('cash','card','wallet','credit','points')),
        amount REAL NOT NULL, tendered REAL, change REAL, ref TEXT,
        user_id INTEGER, created_at TEXT NOT NULL);
      INSERT INTO payments_new(id,order_id,method,amount,tendered,change,ref,user_id,created_at)
        SELECT id,order_id,method,amount,tendered,change,ref,user_id,created_at FROM payments;
      DROP TABLE payments;
      ALTER TABLE payments_new RENAME TO payments;
      COMMIT;
      PRAGMA foreign_keys=ON;`);
  }
  seedRoles(db);
}"""
assert old in s
s = s.replace(old, new, 1)
open(p, 'w', encoding='utf-8').write(s)
print('payments migration ok')
