'use strict';
// Order maths lives here so the cashier, the edit dialog and the audit trail all use the
// same numbers: one place that turns lines into a total, and one that turns payments into
// a paid/open state.
const { r2, nowLocal } = require('./db');

function recalc(db, orderId) {
  const o = db.prepare('SELECT * FROM orders WHERE id=?').get(orderId);
  if (!o) return null;
  const items = db.prepare("SELECT * FROM order_items WHERE order_id=? AND status<>'void'").all(orderId);
  const subtotal = r2(items.reduce((s, i) => s + Number(i.line_total || 0), 0));
  const discount = r2(o.discount_pct ? subtotal * o.discount_pct / 100 : o.discount);
  const base = Math.max(0, r2(subtotal - discount));
  // service is charged on a sit-down order; takeaway, pickup and delivery pay for their own extras
  const serviceRate = o.type === 'dine_in' ? (o.service_rate || 0) : 0;
  const service_total = r2(base * serviceRate / 100);
  const tax_total = r2((base + service_total) * (o.tax_rate || 0) / 100);
  const total = r2(base + service_total + tax_total + Number(o.delivery_fee || 0));
  db.prepare('UPDATE orders SET subtotal=?, discount=?, service_total=?, tax_total=?, total=? WHERE id=?')
    .run(subtotal, discount, service_total, tax_total, total, orderId);
  return db.prepare('SELECT * FROM orders WHERE id=?').get(orderId);
}

// After a payment is corrected or removed: the bill is paid again only if what is left
// covers the total, otherwise it goes back to open so the cashier can collect the rest.
function recalcPayments(db, orderId) {
  const o = recalc(db, orderId);
  if (!o) return null;
  const paid = r2(db.prepare('SELECT COALESCE(SUM(amount),0) s FROM payments WHERE order_id=?').get(orderId).s);
  const total = Number(o.total || 0);
  const done = total > 0 && paid + 0.009 >= total;
  const status = o.status === 'void' ? 'void' : (done ? 'paid' : 'open');
  db.prepare('UPDATE orders SET paid=?, status=?, closed_at=? WHERE id=?')
    .run(paid, status, done ? (o.closed_at || nowLocal()) : null, orderId);
  return db.prepare('SELECT * FROM orders WHERE id=?').get(orderId);
}

module.exports = { recalc, recalcPayments };
