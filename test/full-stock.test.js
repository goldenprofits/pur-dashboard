const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createFullStock } = require('../lib/full-stock');

const full = { logistic_type: 'fulfillment' };
const items = [
  { id: 'MLA1', seller_id: 123, title: 'Pasta dental PÜR', shipping: full, inventory_id: 'PU1' },
  { id: 'MLA2', seller_id: 123, title: 'Otra publicación de pasta dental', shipping: full,
    variations: [{ inventory_id: 'PU1' }, { inventory_id: 'PU2' }] },
  { id: 'MLA3', seller_id: 123, title: 'Melena de león', shipping: full, inventory_id: 'PU3' },
  { id: 'MLA4', seller_id: 123, title: 'Stock local de pasta dental', shipping: { logistic_type: 'self_service' }, available_quantity: 700 }
];

function fixture(secondPasta) {
  const scanned = [];
  const inventoryCalls = [];
  const client = { get: async (path, params) => {
    if (path === '/users/123/items/search') {
      scanned.push(params.scroll_id);
      return { paging: { total: 4 }, scroll_id: 'next', results: params.scroll_id ? ['MLA3', 'MLA4'] : ['MLA1', 'MLA2'] };
    }
    if (path === '/items/bulk') return items.map(body => ({ id: body.id, status_code: 200, body }));
    const id = path.split('/')[2];
    inventoryCalls.push(id);
    const available_quantity = { PU1: 150, PU2: secondPasta, PU3: 37 }[id];
    return { available_quantity, not_available_quantity: id === 'PU1' ? 22 : 0 };
  }};
  return { getStock: createFullStock(client, () => 123), scanned, inventoryCalls };
}

test('Full sums each warehouse inventory once, excludes Flex and alerts at 200 pastas', async () => {
  const { getStock, scanned, inventoryCalls } = fixture(50);
  const data = await getStock();
  assert.equal(data.available, 237);
  assert.equal(data.pasta, 200);
  assert.equal(data.products[0].unavailable, 22);
  assert.equal(data.alert, true);
  assert.deepEqual(scanned, [undefined, 'next']);
  assert.deepEqual(inventoryCalls, ['PU1', 'PU2', 'PU3']);
  assert.equal(await getStock(), data);
  assert.equal((await fixture(51).getStock()).alert, false);
});

test('an unknown quantity is pending and cannot trigger an inaccurate restocking alert', async () => {
  const data = await fixture(undefined).getStock();
  assert.equal(data.available, null);
  assert.equal(data.pasta, null);
  assert.equal(data.pending, 1);
  assert.equal(data.alert, false);
});
