-- LOCAL TESTING ONLY. The real menu_snapshots table already exists in the shop's D1
-- (it belongs to the menu worker); this copy exists so the API can be tested on a laptop.
CREATE TABLE IF NOT EXISTS menu_snapshots (
  token     TEXT PRIMARY KEY,
  payload   TEXT,
  shop      TEXT,
  pushed_at TEXT,
  key_hash  TEXT
);

INSERT OR REPLACE INTO menu_snapshots(token, payload, shop, pushed_at, key_hash) VALUES (
  'demo-shop-token',
  '{"shop":"مطعم النيل","currency":"ج.م","categories":[{"id":1,"name":"سندوتشات","color":"#1c7a4f"},{"id":2,"name":"مشروبات","color":"#0f5c3a"}],"items":[{"id":101,"category_id":1,"name":"برجر لحم","name_en":"Beef burger","price":85,"image":null,"sort":1},{"id":102,"category_id":1,"name":"شاورما فراخ","name_en":"Chicken shawarma","price":70,"image":null,"sort":2},{"id":103,"category_id":1,"name":"ساندوتش فلافل","name_en":"Falafel","price":25,"image":null,"sort":3},{"id":201,"category_id":2,"name":"شاي","name_en":"Tea","price":10,"image":null,"sort":1},{"id":202,"category_id":2,"name":"عصير مانجو","name_en":"Mango juice","price":35,"image":null,"sort":2}]}',
  'مطعم النيل',
  '2026-12-25T08:00:00.000Z',
  NULL
);
