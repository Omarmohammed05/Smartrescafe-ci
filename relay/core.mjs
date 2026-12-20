'use strict';
// Shared licence-relay logic: the payload a device receives, the canonical form that gets
// signed, and the decision table (pending / active / expired / revoked). The Worker and the
// local test harness both import this file, so what the tests prove is what gets deployed.

export const PRODUCT = 'smartrescafe';
export const RENEW_WITHIN_DAYS = 30;

export function canonical(payload) {
  const keys = Object.keys(payload).sort();
  return JSON.stringify(payload, keys);
}

export function today(now = new Date()) {
  return new Date(now.getTime() + 2 * 3600e3).toISOString().slice(0, 10); // Cairo, no DST since 2023
}

export function addDays(dateStr, days) {
  const d = new Date(dateStr + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + Number(days || 0));
  return d.toISOString().slice(0, 10);
}

// What the device is allowed to see. `days` is how long one approval lasts; a device that
// keeps checking in silently gets the same window rolled forward.
export function buildPayload(row, now = new Date()) {
  const issued = today(now);
  const lifetime = Number(row.lifetime) === 1;
  return {
    product: PRODUCT,
    v: 1,
    customer: row.shop || row.customer || '',
    plan: row.plan || 'pro',
    issued,
    expires: lifetime ? null : (row.expires || addDays(issued, row.days || 365)),
    lifetime,
    device: row.device,
    devices: [],
    source: 'relay',
  };
}

// The single place that decides what a device gets back.
export function decide(row, now = new Date()) {
  if (!row) return { status: 'pending' };
  if (row.status === 'revoked') return { status: 'revoked' };
  if (row.status !== 'active') return { status: 'pending' };
  if (Number(row.lifetime) === 1) return { status: 'active', renew: false };
  const exp = row.expires || '';
  if (exp && exp < today(now)) return { status: 'expired' };
  const soon = addDays(today(now), RENEW_WITHIN_DAYS);
  return { status: 'active', renew: !exp || exp <= soon };
}

// A check-in keeps the licence alive: inside the last 30 days of a window the expiry rolls
// forward by the approved length, so a working shop never has to think about it.
export function renewIfNeeded(row, now = new Date()) {
  const d = decide(row, now);
  if (!d.renew) return row;
  return { ...row, expires: addDays(today(now), row.days || 365) };
}

export function cleanRequest(body) {
  const product = String(body.product || PRODUCT);
  const device = String(body.device || '').trim().toUpperCase();
  if (!/^SRCF(-[A-Z2-9]{4}){4}$/.test(device)) return { error: 'كود الجهاز مش صحيح' };
  if (product !== PRODUCT) return { error: 'المنتج مش معروف' };
  return { product, device, shop: String(body.shop || '').slice(0, 120), phone: String(body.phone || '').slice(0, 40) };
}
