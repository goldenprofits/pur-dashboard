const { test } = require('node:test');
const assert = require('node:assert/strict');
const { rollup } = require('../lib/finance-overview');

test('finance totals respect month and cycle and keep active capital separate', () => {
  const data = {
    updated_at: '2026-11-30T23:00:00.000Z',
    cycles: [
      { id: 'previous', nombre: 'Ciclo anterior', fecha_inicio: '2026-10-01' },
      { id: 'current', nombre: 'Ciclo vigente', fecha_inicio: '2026-11-15' }
    ],
    transactions: [
      { date: '2026-11-13', type: 'income', amount_ars: 100, amount_usd: 1, note: 'Detalle privado' },
      { date: '2026-11-14', type: 'expense', amount_ars: 20, amount_usd: 0.2 },
      { date: '2026-11-15', type: 'income', amount_ars: '300', amount_usd: '3', categories: { name: 'Ventas' } },
      { date: '2026-11-20', type: 'expense', amount_ars: 120, amount_usd: 1.2, categories: { name: 'Publicidad' } },
      { date: '2026-12-01', type: 'income', amount_ars: 999, amount_usd: 9.99 }
    ],
    investments: [{ monto_invertido: 1000 }]
  };
  const report = rollup(data, 'month', 'current', '2026-11-30');
  assert.deepEqual(report.income, { ars: 300, usd: 3 });
  assert.deepEqual(report.expense, { ars: 120, usd: 1.2 });
  assert.deepEqual(report.result, { ars: 180, usd: 1.8 });
  assert.equal(report.margin, 60);
  assert.equal(report.investment, 1000);
  assert.equal(report.movements, 2);
  assert.equal(rollup(data, 'month', 'previous', '2026-11-30').result.ars, 80);
  assert.doesNotMatch(JSON.stringify(rollup(data, 'all', null, '2026-11-30')), /Detalle privado|transactions|amount_ars/);
});
