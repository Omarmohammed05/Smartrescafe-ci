// Leaves one online order waiting for confirmation in the app's database, so the screen has
// something real to show.
import fs from 'node:fs';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { openDb } = require('../app/core/db.js');
const online = require('../app/core/online.js');

const BASE = process.env.API_BASE || 'http://127.0.0.1:8787';
const key = JSON.parse(fs.readFileSync('/tmp/e2e/key.json', 'utf8'));
const menu = JSON.parse(fs.readFileSync('/tmp/e2e/menu.json', 'utf8'));
const db = openDb('/tmp/e2e/app.db');

const hex = (b) => Buffer.from(b).toString('hex');
const sha256 = (t) => hex(crypto.createHash('sha256').update(t).digest());

async function api(method, p, body) {
  const text = body ? JSON.stringify(body) : '';
  const ts = String(Math.floor(Date.now() / 1000));
  const nonce = crypto.randomBytes(12).toString('hex');
  const base = [method, p, ts, nonce, sha256(text)].join('\n');
  const sig = crypto.createHmac('sha256', key.secret).update(base).digest('hex');
  const res = await fetch(BASE + p, {
    method,
    headers: { 'x-srcf-key': key.key_id, 'x-srcf-timestamp': ts, 'x-srcf-nonce': nonce, 'x-srcf-signature': sig, 'content-type': 'application/json' },
    body: text || undefined,
  });
  return { status: res.status, body: await res.json() };
}

const a = await api('POST', '/v1/orders', {
  items: [{ item_id: menu.items[0].id, qty: 2 }, { item_id: menu.items[2].id, qty: 1 }, { item_id: menu.items[5].id, qty: 2 }],
  customer: { name: 'منى', phone: '01097860960' },
  fulfilment: { type: 'delivery', address: 'شارع الجيش، دمياط' },
  client_ref: 'shot-1',
});
const b = await api('POST', '/v1/orders', {
  items: [{ item_id: menu.items[1].id, qty: 1 }],
  customer: { name: 'كريم', phone: '01011112222' },
  fulfilment: { type: 'pickup' },
  client_ref: 'shot-2',
});
await online.drainApi(db);
const waiting = online.waiting(db);
console.log(JSON.stringify({ created: [a.status, b.status], waiting: waiting.map((w) => ({ number: w.number, phone: w.phone, total: w.total, minutes_left: w.minutes_left })) }));
