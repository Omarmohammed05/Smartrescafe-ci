// Prepares a throwaway database for the end-to-end run and writes the menu the worker will serve.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { openDb } = require('../app/core/db.js');
const { seed } = require('../app/core/seed.js');
const online = require('../app/core/online.js');
const { setSetting } = require('../app/core/db.js');

const dir = '/tmp/e2e';
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });

const db = openDb(path.join(dir, 'app.db'));
seed(db);

// The shop's side of the switchboard: online ordering on, the worker's address, and the
// token the worker knows this shop by.
setSetting(db, 'online_ordering', true);
setSetting(db, 'api_base', 'http://127.0.0.1:8787');
setSetting(db, 'online_token', 'e2e-shop-token');
setSetting(db, 'menu_push_key', 'test-push-key-1234');
setSetting(db, 'restaurant_name', 'مطعم التجربة');

// Opening hours and the confirmation window are what the API enforces.
const hours = {
  tz: 'Africa/Cairo',
  week: {
    sun: [{ from: '00:00', to: '24:00' }], mon: [{ from: '00:00', to: '24:00' }],
    tue: [{ from: '00:00', to: '24:00' }], wed: [{ from: '00:00', to: '24:00' }],
    thu: [{ from: '00:00', to: '24:00' }], fri: [{ from: '00:00', to: '24:00' }],
    sat: [{ from: '00:00', to: '24:00' }],
  },
  closures: [],
  closed_until: null,
};
db.prepare("INSERT INTO settings(key,value) VALUES('opening_hours',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
  .run(JSON.stringify(hours));

const menu = online.menuFor(db);
menu.confirm_timeout_minutes = 10;
fs.writeFileSync(path.join(dir, 'menu.json'), JSON.stringify(menu, null, 2));
console.log(JSON.stringify({
  token: 'e2e-shop-token',
  items: menu.items.slice(0, 3).map((i) => ({ id: i.id, name: i.name, price: i.price })),
  hours: !!menu.hours,
}));
