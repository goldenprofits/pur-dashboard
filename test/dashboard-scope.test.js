const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function dashboard(data) {
  const nodes = new Map();
  function node(key) {
    if (!nodes.has(key)) nodes.set(key, {
      textContent: '', style: {}, className: '',
      classList: { toggle() {} },
      closest: () => node(`${key}:card`),
      querySelector: selector => node(`${key}:${selector}`)
    });
    return nodes.get(key);
  }
  const context = vm.createContext({
    window: { DashboardLayout: { tnVisible: () => false } },
    document: { addEventListener() {}, getElementById: node, querySelector: node },
    input: data
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8'), context);
  vm.runInContext('mlData=input;renderRentabilidad();', context);
  return { node, context };
}

test('Tienda Nube off shows the server ML result without waiting for other channels', () => {
  const { node, context } = dashboard({
    performance: { revenue: 100000, units: 5, advertising: { spend: 10000 }, profit: 21000, margin: 21, roas_total: 10, costs: 79000, ad_spend_per_order: 2500, profit_per_unit: 4200 },
    summary: { profit: 21000, comisiones_ml: 12000, shipping_cost: 0, cogs_calculado: 57000 }
  });
  assert.match(node('profGain').textContent, /21\.000/);
  assert.equal(node('profMargin').textContent, '21%');
  assert.equal(node('profRoas').textContent, '10x');
  assert.match(node('profShipping').textContent, /0/);
  assert.match(node('#profitSection .profit-title').textContent, /Mercado Libre/);
  vm.runInContext("displayCurrency='USD';exchangeRate=1000;renderRentabilidad();", context);
  assert.equal(node('profGain').textContent, '$21.00');
});

test('missing server costs keep ML profit pending, without substituting sales minus ads', () => {
  const { node } = dashboard({
    performance: { revenue: 100000, advertising: { spend: 10000 }, profit: null, margin: null },
    summary: { profit: null, missing: ['Falta costo de mercadería'] }
  });
  assert.equal(node('profGain').textContent, 'Pendiente');
  assert.equal(node('profMargin').textContent, 'Pendiente');
  assert.equal(node('profGainNote').textContent, 'Falta costo de mercadería');
});

test('ML zero and negative results remain visible as server values', () => {
  const { node, context } = dashboard({performance: {profit: 0, margin: 0}, summary: {profit: 0}});
  assert.notEqual(node('profGain').textContent, 'Pendiente');
  assert.equal(node('profMargin').textContent, '0%');
  context.input = {performance: {profit: -5000, margin: -5}, summary: {profit: -5000}};
  vm.runInContext('mlData=input;renderRentabilidad();', context);
  assert.match(node('profGain').textContent, /-.*5\.000/);
  assert.equal(node('profMargin').textContent, '-5%');
});
