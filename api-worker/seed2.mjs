// Phase 2 seed: two shops (one open now, one closed), a key for each, and a webhook.
// Prints SQL on stdout; the secrets go to key2.json and never into the database in the clear.
import crypto from 'node:crypto';
import fs from 'node:fs';

const master = fs.readFileSync(new URL('./.dev.vars', import.meta.url), 'utf8')
  .split('\n').find((l) => l.startsWith('API_MASTER=')).split('=')[1].trim();

const PUSH_KEY = 'test-push-key-1234';
const pushHash = crypto.createHash('sha256').update(PUSH_KEY).digest('hex');

function encrypt(secret) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', Buffer.from(master, 'hex'), iv);
  const ct = Buffer.concat([c.update(secret, 'utf8'), c.final(), c.getAuthTag()]);
  return Buffer.concat([iv, ct]).toString('base64');
}

function key(keyId, shop, scopes, rate, webhook) {
  const secret = crypto.randomBytes(32).toString('base64url');
  const now = new Date().toISOString();
  const sql = [
    `INSERT OR REPLACE INTO api_keys(key_id,shop_token,name,secret_enc,scopes,rate_per_min,status,created_at) VALUES('${keyId}','${shop}','Demo partner','${encrypt(secret)}','${JSON.stringify(scopes)}',${rate},'active','${now}');`,
  ];
  if (webhook) sql.push(`INSERT OR REPLACE INTO api_webhooks(key_id,url,active) VALUES('${keyId}','${webhook}',1);`);
  return { keyId, secret, sql };
}

const allDay = {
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

// Two periods a day, and shut until later today: this is the "shop is closed" case.
const twoShifts = {
  tz: 'Africa/Cairo',
  week: {
    sun: [{ from: '12:00', to: '16:00' }, { from: '19:00', to: '23:59' }],
    mon: [{ from: '12:00', to: '16:00' }, { from: '19:00', to: '23:59' }],
    tue: [{ from: '12:00', to: '16:00' }, { from: '19:00', to: '23:59' }],
    wed: [{ from: '12:00', to: '16:00' }, { from: '19:00', to: '23:59' }],
    thu: [{ from: '12:00', to: '16:00' }, { from: '19:00', to: '23:59' }],
    fri: [{ from: '12:00', to: '16:00' }, { from: '19:00', to: '23:59' }],
    sat: [{ from: '12:00', to: '16:00' }, { from: '19:00', to: '23:59' }],
  },
  closures: [],
  closed_until: new Date(Date.now() + 3 * 3600 * 1000).toISOString(),
};

const menu = (shopName) => JSON.stringify({
  shop: shopName,
  currency: 'ج.م',
  categories: [{ id: 1, name: 'سندوتشات', color: '#1c7a4f' }, { id: 2, name: 'مشروبات', color: '#0f5c3a' }],
  items: [
    { id: 101, category_id: 1, name: 'برجر لحم', name_en: 'Beef burger', price: 85, image: null, sort: 1 },
    { id: 102, category_id: 1, name: 'شاورما فراخ', name_en: 'Chicken shawarma', price: 70, image: null, sort: 2 },
    { id: 103, category_id: 1, name: 'ساندوتش فلافل', name_en: 'Falafel', price: 25, image: null, sort: 3 },
    { id: 201, category_id: 2, name: 'شاي', name_en: 'Tea', price: 10, image: null, sort: 1 },
    { id: 202, category_id: 2, name: 'عصير مانجو', name_en: 'Mango juice', price: 35, image: null, sort: 2 },
  ],
  hours: null,
});

const openSnap = JSON.parse(menu('مطعم النيل'));
openSnap.hours = allDay;
openSnap.confirm_timeout_minutes = 10;
const closedSnap = JSON.parse(menu('مطعم النيل'));
closedSnap.hours = twoShifts;
closedSnap.confirm_timeout_minutes = 10;

const openKey = key('sk_live_open0001', 'demo-shop-token', ['read.menu', 'read.orders', 'write.orders'], 200, 'http://127.0.0.1:9099/hook');
const closedKey = key('sk_live_closed001', 'closed-shop-token', ['read.menu', 'read.orders', 'write.orders'], 200, 'http://127.0.0.1:9099/hook');
const slowKey = key('sk_live_slow00001', 'slow-shop-token', ['read.menu', 'read.orders', 'write.orders'], 200, 'http://127.0.0.1:9099/hook');

const slowSnap = JSON.parse(menu('مطعم النيل'));
slowSnap.hours = allDay;
slowSnap.confirm_timeout_minutes = 0.05;

const sql = [
  ...openKey.sql, ...closedKey.sql, ...slowKey.sql,
  `INSERT OR REPLACE INTO menu_snapshots(token,payload,shop,pushed_at,key_hash) VALUES('demo-shop-token','${JSON.stringify(openSnap).replace(/'/g, "''")}','مطعم النيل','${new Date().toISOString()}','${pushHash}');`,
  `INSERT OR REPLACE INTO menu_snapshots(token,payload,shop,pushed_at,key_hash) VALUES('closed-shop-token','${JSON.stringify(closedSnap).replace(/'/g, "''")}','مطعم النيل','${new Date().toISOString()}','${pushHash}');`,
  `INSERT OR REPLACE INTO menu_snapshots(token,payload,shop,pushed_at,key_hash) VALUES('slow-shop-token','${JSON.stringify(slowSnap).replace(/'/g, "''")}','مطعم النيل','${new Date().toISOString()}','${pushHash}');`,
].join('\n');

console.log(sql);
fs.writeFileSync(new URL('./key2.json', import.meta.url), JSON.stringify({
  push_key: PUSH_KEY,
  open: { key_id: openKey.keyId, secret: openKey.secret, shop_token: 'demo-shop-token' },
  closed: { key_id: closedKey.keyId, secret: closedKey.secret, shop_token: 'closed-shop-token' },
  slow: { key_id: slowKey.keyId, secret: slowKey.secret, shop_token: 'slow-shop-token' },
}, null, 2));
