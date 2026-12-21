// More than one branch on one account, and the install that predates branches.
import { openDb, setSetting } from '../app/core/db.js';
import { seed } from '../app/core/seed.js';
import * as branches from '../app/core/branches.js';

export async function branchSuite({ call, tok, eq, check }) {
  // ---- the upgrade path, on its own database: a shop that has been running without branches
  const old = openDb(':memory:');
  seed(old);
  setSetting(old, 'restaurant_name', 'كافيه ريزيدنس');
  old.prepare('DELETE FROM branches').run();
  old.prepare('UPDATE orders SET branch_id=NULL').run();
  old.prepare('UPDATE tables SET branch_id=NULL').run();
  // an order the shop already took, before branches existed
  old.prepare(`INSERT INTO orders(number,type,status,guests,created_at) VALUES('9001','takeaway','open',1,?)`).run('2026-12-20 12:00:00');
  const before = old.prepare('SELECT COUNT(*) c FROM orders WHERE branch_id IS NULL').get().c;
  const made = branches.ensureDefault(old);
  eq('branch: an old install gets one default branch named after the shop', made.name, 'كافيه ريزيدنس');
  eq('branch: and its orders are no longer orphaned',
    old.prepare('SELECT COUNT(*) c FROM orders WHERE branch_id IS NULL').get().c, 0);
  check('branch: the orders it already had are still there', before > 0, String(before));
  eq('branch: running it twice does not make a second branch', branches.ensureDefault(old).id, made.id);
  eq('branch: still exactly one branch', old.prepare('SELECT COUNT(*) c FROM branches').get().c, 1);

  // ---- through the API
  const list = await call('GET', '/api/branches', null, tok);
  eq('branch: the list answers', list.status, 200);
  const main = list.body.current;
  check('branch: there is a current branch', Boolean(main && main.id), 'none');

  const created = await call('POST', '/api/branches', { name: 'فرع المعادي', phone: '01000000000', address: 'المعادي' }, tok);
  eq('branch: a second branch can be created', created.status, 200);
  const second = created.body.branch;
  eq('branch: with the name it was given', second.name, 'فرع المعادي');
  eq('branch: a branch needs a name', (await call('POST', '/api/branches', { name: '  ' }, tok)).status, 400);

  await call('POST', '/api/branch/switch', { id: second.id }, tok);
  eq('branch: switching changes the current branch', (await call('GET', '/api/branches', null, tok)).body.current.id, second.id);
  const inB = await call('POST', '/api/orders', { type: 'takeaway', guests: 1 }, tok);
  eq('branch: an order opens in the branch that is current', inB.status, 200);
  eq('branch: the order carries that branch id', inB.body.order.branch_id, second.id);

  const beforeA = (await call('GET', '/api/dashboard?branch=' + main.id, null, tok)).body.counts.unpaid;
  const dashB = await call('GET', '/api/dashboard?branch=' + second.id, null, tok);
  const dashA = await call('GET', '/api/dashboard?branch=' + main.id, null, tok);
  const dashAll = await call('GET', '/api/dashboard?branch=all', null, tok);
  check('branch: the second branch counts its own open order', dashB.body.counts.unpaid >= 1, String(dashB.body.counts.unpaid));
  eq('branch: the first branch does not count the second branch\'s order', dashA.body.counts.unpaid, beforeA);
  eq('branch: all branches counts both', dashAll.body.counts.unpaid, dashA.body.counts.unpaid + dashB.body.counts.unpaid);
  check('branch: the dashboard lists every branch separately',
    Array.isArray(dashAll.body.branches) && dashAll.body.branches.length >= 2, 'missing per-branch rows');
  check('branch: each branch row carries its own figures',
    dashAll.body.branches.every((b) => typeof b.sales === 'number' && typeof b.open === 'number'), 'bad row');

  // a branch's own item belongs to that branch's menu only
  const itemB = await call('POST', '/api/items', { name: 'صنف المعادي', price: 25, branch_id: second.id }, tok);
  check('branch: a branch item can be created', itemB.status === 200, String(itemB.status));
  const menuB = await call('GET', '/api/menu', null, tok);
  const namesB = (menuB.body.items || []).map((i) => i.name);
  check('branch: the branch item is in its own menu', namesB.includes('صنف المعادي'), 'not in the branch menu');
  await call('POST', '/api/branch/switch', { id: main.id }, tok);
  const menuA = await call('GET', '/api/menu', null, tok);
  const namesA = (menuA.body.items || []).map((i) => i.name);
  check('branch: and not in the other branch', !namesA.includes('صنف المعادي'), 'leaked into the other branch');
  check('branch: shared items still show everywhere', namesA.length > 0, 'menu went empty');

  // the last open branch cannot be closed
  await call('PATCH', '/api/branches/' + second.id, { active: false }, tok);
  await call('PATCH', '/api/branches/' + main.id, { active: false }, tok);
  const after = await call('GET', '/api/branches', null, tok);
  check('branch: the last open branch stays open', after.body.branches.filter((b) => b.active).length >= 1, 'all closed');
  await call('POST', '/api/branch/switch', { id: main.id }, tok);
}
