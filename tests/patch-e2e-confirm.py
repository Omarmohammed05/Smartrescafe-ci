import io
p = '/downloads/smartrescafe/tests/api-e2e.mjs'
s = io.open(p, encoding='utf-8').read()
old = """const afterAck = await api('GET', '/v1/orders/' + orderId);
check('the partner sees it confirmed', afterAck.body && afterAck.body.state === 'confirmed', afterAck.body && afterAck.body.state);"""
new = """// Since the confirmation step, the app holds the order until the shop accepts it: the
// partner must still read pending_confirmation before that and confirmed after it.
const beforeConfirm = await api('GET', '/v1/orders/' + orderId);
check('the partner reads pending_confirmation until the shop answers', beforeConfirm.body && beforeConfirm.body.state === 'pending_confirmation', beforeConfirm.body && beforeConfirm.body.state);
const decided = await online.decideApiOrder(db, saved.id, true);
check('the shop confirms the order', !!(decided && decided.ok), JSON.stringify(decided));

const afterAck = await api('GET', '/v1/orders/' + orderId);
check('the partner sees it confirmed', afterAck.body && afterAck.body.state === 'confirmed', afterAck.body && afterAck.body.state);"""
assert old in s, 'block not found'
s = s.replace(old, new, 1)
io.open(p, 'w', encoding='utf-8').write(s)
print('e2e updated for the confirmation step')
