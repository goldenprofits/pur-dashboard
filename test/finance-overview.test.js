const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pur-finance-'));
process.env.DATA_DIR = dir;
const store = require('../lib/store');
const { createFinanceOverview, rollup } = require('../lib/finance-overview');
const { validateMovement } = require('../lib/finance-register');
const { HISTORY_FILE, reconcileHistory, validateHistory, appendExpenses } = require('../lib/finance-history');
after(() => fs.rmSync(dir, { recursive: true, force: true }));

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
  assert.equal(rollup(data, 'week', 'current', '2026-11-30').movements, 0);
  assert.equal(rollup(data, 'quarter', null, '2026-11-30').movements, 4);
  assert.equal(rollup(data, 'month', 'current', '2026-11-20').daily.expense.ars, 120);
  assert.doesNotMatch(JSON.stringify(rollup(data, 'all', null, '2026-11-30')), /Detalle privado|transactions|amount_ars/);
});

test('cash currency exchanges appear in movements without affecting operating totals', () => {
  const date = '2026-12-09';
  const input = { type: 'exchange', date, amount: 700, exchange_rate: 1655 };
  const settings = { exchange_rate: 1590, categories: [] };
  const exchange = validateMovement(input, date, settings);
  assert.equal(exchange.amount_ars, 1158500);
  assert.equal(exchange.amount_usd, 700);
  assert.equal(exchange.exchange_rate, 1655);
  assert.throws(() => validateMovement({ ...input, exchange_rate: 0 }, date, settings));
  assert.throws(() => validateMovement({ ...input, date: '2026-12-10' }, date, settings));
  const data = { cycles: [], investments: [], transactions: [
    { date, type: 'income', amount_ars: 3000, amount_usd: 2 },
    { date, type: 'expense', amount_ars: 1200, amount_usd: 1 }
  ] };
  const before = rollup(data, 'month', null, date, true);
  data.transactions.push(exchange);
  const after = rollup(data, 'month', null, date, true);
  assert.equal(after.movements, before.movements + 1);
  assert.equal(after.entries.find(row => row.type === 'exchange').ars, 1158500);
  for (const field of ['income', 'expense', 'result', 'daily', 'margin', 'categories', 'chart_days']) {
    assert.deepEqual(after[field], before[field]);
  }
  assert.equal(rollup(data, 'previous-year', null, date, true).entries.length, 0);
});

test('finance reuses its server session, rotates once, and sends selected read-only totals', async () => {
  store.write('finance-read-session.json', {
    source: 'previous-bootstrap-hash', refresh_token: 'previous-refresh', expires_at: 0
  });
  const calls = [];
  const overview = createFinanceOverview({
    PUR_FINANCE_URL: 'https://test.supabase.co', PUR_FINANCE_API_KEY: 'test-public-key'
  }, async (url, options) => {
    const { pathname, searchParams } = new URL(url);
    calls.push(pathname);
    if (pathname === '/auth/v1/token') {
      assert.equal(options.method, 'POST');
      assert.equal(JSON.parse(options.body).refresh_token, 'previous-refresh');
      return Response.json({ access_token: 'test-access', refresh_token: 'next-refresh', expires_in: 3600 });
    }
    assert.equal(options.method, undefined);
    assert.equal(options.headers.Authorization, 'Bearer test-access');
    if (pathname.endsWith('/stock_products')) return Response.json([{ id: 'item-id', name: 'Pasta', variant: '' }]);
    if (pathname.endsWith('/stock_balances')) return Response.json([
      { product_id: 'item-id', quantity: 5, lot: 'private-lot' },
      { product_id: 'item-id', quantity: 4 }
    ]);
    assert.doesNotMatch(searchParams.get('select'), /\*|user_id/);
    return Response.json([]);
  });
  const [month, quarter] = await Promise.all([overview(), overview({ period: 'quarter' })]);
  assert.equal(calls.filter(pathname => pathname === '/auth/v1/token').length, 1);
  assert.equal(store.read('finance-read-session.json').refresh_token, 'next-refresh');
  assert.equal(month.period, 'month');
  assert.equal(quarter.period, 'quarter');
  assert.deepEqual(month.stock, [{ name: 'Pasta', variant: '', units: 9 }]);
  assert.doesNotMatch(JSON.stringify(month), /test-access|next-refresh|private-lot|item-id/);
});

test('finance reconciles historical entries by multiplicity, preserves later rows and protects details', () => {
  const original = {
    date: '2025-11-21', type: 'expense', category: 'Envíos', amount_ars: 150.25, amount_usd: 1.25, note: 'Nota privada'
  };
  const investment = { name: 'Capital A', date: '2025-10-01', amount: 1000, monthly_rate: null, annual_rate: 23, active: false };
  const history = validateHistory({
    transactions: [original, original], investments: [investment],
    cycles: [{ name: 'Ciclo anterior', date: '2025-10-01' }]
  }, '2026-12-01');
  const originalRow = history.transactions[0];
  const live = {
    transactions: [{ ...originalRow, id: 'existing-one' }, { ...originalRow, id: 'later', date: '2026-11-03' }],
    investments: [{ ...history.investments[0], id: 'investment-one', monto_invertido: 1200, activa: true }],
    cycles: []
  };
  const { data, audit, snapshot } = reconcileHistory(live, history);
  assert.deepEqual(audit.movements, {
    original: 2, matched: 1, original_only: 1, current_only_through_cutoff: 0, current_only_after_cutoff: 1
  });
  assert.equal(rollup(data, 'all', null, '2026-12-01').movements, 3);
  const publicReport = rollup(data, 'previous-year', null, '2026-12-01');
  assert.deepEqual(publicReport.coverage, { from: original.date, to: original.date });
  assert.equal(publicReport.expense.ars, 300.5);
  assert.equal(publicReport.active_investments, 0);
  assert.doesNotMatch(JSON.stringify(publicReport), /Nota privada|investment-one|existing-one|Capital A/);
  const ownerReport = rollup(data, 'previous-year', null, '2026-12-01', true);
  assert.equal(ownerReport.entries.length, 2);
  assert.equal(ownerReport.entries[0].note, 'Nota privada');
  assert.equal(ownerReport.investment_entries.length, 1);
  assert.equal(ownerReport.investment_entries[0].amount, 1000);
  assert.equal(ownerReport.investment_entries[0].active, false);

  live.transactions[0].amount_ars = 200;
  const refreshed = reconcileHistory(live, snapshot).data;
  assert.equal(rollup(refreshed, 'previous-year', null, '2026-12-01').expense.ars, 350.25);
});

test('finance reads its saved history when the live provider is unavailable', async () => {
  const history = validateHistory({
    transactions: [{ date: '2025-02-10', type: 'income', amount_ars: 100, amount_usd: 1, category: '', note: '' }],
    investments: [], cycles: []
  }, '2026-12-01');
  store.write(HISTORY_FILE, { ...history, saved_at: '2026-12-01T12:00:00.000Z' });
  const overview = createFinanceOverview({}, async () => { throw new Error('Unexpected request'); });
  const report = await overview({ period: 'all', cycle: 'all' });
  assert.equal(report.movements, 1);
  assert.equal(report.stale, true);
});

test('finance shows wholesale remittances and links a unique later cash amount without adding revenue again', () => {
  const cash = { date: '2026-11-21', type: 'income', amount_ars: 500, amount_usd: 5, categories: { name: 'Venta Mayorista' } };
  const sale = {
    date: '2026-10-19', channel: 'wholesale', customer: 'Cliente de prueba', revenue_cents: 50000,
    active: true, cost_cents: null, items: [{ product: 'Pasta', units: 2, unit_price_cents: 25000 }]
  };
  const data = {
    transactions: [cash], cycles: [], investments: [],
    manualSales: [sale, { ...sale, date: '2026-10-21', revenue_cents: 60000 }]
  };
  const publicReport = rollup(data, 'all', null, '2026-12-01');
  assert.equal(publicReport.income.ars, 500);
  assert.equal(publicReport.wholesale.revenue, 1100);
  assert.equal(publicReport.wholesale.matched, 1);
  assert.equal(publicReport.wholesale.pending_amount, 600);
  assert.ok(!Object.hasOwn(publicReport.wholesale, 'entries'));
  const owner = rollup(data, 'all', null, '2026-12-01', true);
  assert.equal(owner.wholesale.entries[0].income_date, null);
  assert.equal(owner.wholesale.entries[1].income_date, cash.date);
  assert.equal(owner.wholesale.entries[1].items[0].unit_price_cents, 25000);
  data.manualSales.push({ ...sale, date: '2026-10-22' });
  assert.equal(rollup(data, 'all', null, '2026-12-01').wholesale.matched, 0);
  assert.equal(rollup(data, 'month', null, '2026-12-01').wholesale.orders, 0);
});

test('historical expenses retain original currencies and reimports cannot duplicate their references', () => {
  const date = '2025-12-03';
  const today = '2026-12-01';
  const history = validateHistory({ transactions: [{
    date: '2026-02-15', type: 'income', category: 'Ventas', amount_ars: 120, amount_usd: 1, note: ''
  }], investments: [], cycles: [] }, today);
  const live = { transactions: [], investments: [], cycles: [] };
  const meta = { date, type: 'expense', category: 'Publicidad', source_ref: 'meta-ads:1-2',
    amount_ars: null, amount_usd: 15.04, note: 'Cargo de publicidad' };
  const market = { date, type: 'expense', category: 'Comisiones', source_ref: 'mercadolibre:123:comision',
    amount_ars: 300.5, amount_usd: null, note: 'Comisión real' };

  const written = appendExpenses(history, live, [meta, market], today);
  assert.equal(written.audit.new_entries, 2);
  assert.equal(written.snapshot.from, date);
  assert.equal(written.snapshot.to, history.to);
  const report = rollup(written.snapshot, 'previous-year', null, today, true);
  assert.deepEqual(report.expense, { ars: 300.5, usd: 15.04 });
  assert.deepEqual(report.currency_missing.expense, { ars: 1, usd: 1 });
  assert.deepEqual(report.result, { ars: null, usd: null });
  assert.equal(report.trend[0].expense_usd, 15.04);
  assert.equal(report.entries.find(row => row.category === 'Publicidad').ars, null);
  const repeated = appendExpenses(written.snapshot, live, [meta, market], today);
  assert.equal(repeated.audit.existing_entries, 2);
  assert.equal(repeated.audit.new_entries, 0);
  assert.throws(() => appendExpenses(written.snapshot, live, [{ ...meta, amount_usd: 14 }], today), /otros valores/);
  assert.throws(() => appendExpenses(history, live, [meta, meta], today), /repetidas/);
  assert.throws(() => appendExpenses(history, { ...live,
    transactions: [written.snapshot.transactions.find(row => row.source_ref === meta.source_ref)] }, [meta], today), /coincidencias/);
});
