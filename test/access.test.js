const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { createHmac } = require('node:crypto');
const { arDate } = require('../lib/ledger');

// Isolate storage and stub the provider: never refresh production ML tokens.
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pur-access-'));
process.env.DATA_DIR = dataDir;
process.env.SESSION_SECRET = 'local-session-test';
process.env.ML_USER_ID = 'test-seller';
process.env.PASTA_UNIT_COST = '3000';
process.env.GUMMY_UNIT_COST = '6500';
const ml = require('../lib/mercadolibre');
const { invite } = require('../lib/team-access');
const axios = require('axios');
axios.get = async url => {
  if (!String(url).endsWith('/orders')) throw Error('Unexpected provider request');
  return { data: [{
    id: 123, number: 456, customer: { id: 789, name: 'Comprador original', email: 'private@example.test' },
    total: '12500.00', payment_status: 'paid', status: 'closed', created_at: new Date().toISOString(), products: []
  }] };
};
ml.get = async () => ({ id: 'test-seller', nickname: 'PÜR prueba' });
ml.orders = async () => [];
ml.ads = async () => ({ available: true, cost: 0, campaigns: [] });
ml.visits = async () => ({ available: true, visits: 100 });
ml.shipping = async () => ({});
const app = require('../ml-server');
let server, base;
before(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  await new Promise((resolve, reject) => server.close(err => err ? reject(err) : resolve()));
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('anonymous visitors can open both dashboards and load metrics without login', async () => {
  for (const route of ['/', '/mercadolibre', '/app.js', '/ml.js', '/dashboard-layout-state.js', '/dashboard-layout.js', '/dashboard-layout.css', '/vendor/sortable.min.js', '/manual-sales.js', '/manual-sales.css']) {
    const response = await fetch(base + route, { redirect: 'manual' });
    assert.equal(response.status, 200, route);
    assert.equal(response.headers.get('location'), null);
  }
  const response = await fetch(base + '/api/overview?from=2026-11-25&to=2026-11-25');
  assert.equal(response.status, 200);
  const report = await response.json();
  assert.equal(report.account, 'PÜR prueba');
  assert.equal(report.permissions.can_edit_costs, false);
  assert.equal(report.traffic.visits, 100);
  assert.equal(report.performance.visit_conversion, 0);
  const refresh = await fetch(base + '/api/refresh', { method: 'POST', headers: { Origin: base } });
  assert.equal(refresh.status, 200);
  for (const route of ['/login', '/ml-login.html']) {
    const oldLogin = await fetch(base + route, { redirect: 'manual' });
    assert.equal(oldLogin.status, 302);
    assert.equal(oldLogin.headers.get('location'), '/');
  }
});

test('public access cannot change costs, import financial data or expose customer CRM', async () => {
  for (const route of ['/api/settings', '/api/annual-review', '/api/meta-snapshot', '/api/crm/mensaje']) {
    const response = await fetch(base + route, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal(response.status, 403, route);
  }
  const crm = await fetch(base + '/api/crm/alertas');
  assert.equal(crm.status, 403);
  const crossOrigin = await fetch(base + '/api/refresh', { method: 'POST', headers: { Origin: 'https://other.example' } });
  assert.equal(crossOrigin.status, 403);
  assert.equal(fs.existsSync(path.join(dataDir, 'settings.json')), false);
});

test('the dashboard backup requires a scoped service key and excludes provider credentials', async () => {
  const url = base + '/api/internal/backup';
  assert.equal((await fetch(url)).status, 403);
  const key = createHmac('sha256', process.env.SESSION_SECRET).update('pur-service-v1:dashboard-backup').digest('hex');
  const response = await fetch(url, { headers: { Authorization: `Bearer ${key}` } });
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.deepEqual(Object.keys(data.data).sort(), ['annual-review.json', 'finance-history.json', 'finance-register.json', 'manual-sales.json', 'meta-snapshot.json', 'settings.json', 'tasks.json']);
  assert.deepEqual(data.data['manual-sales.json'], []);
  assert.deepEqual(data.data['tasks.json'], []);
});

test('the finance tab opens the native panel and keeps financial imports restricted', async () => {
  const dashboard = await (await fetch(base + '/')).text();
  assert.match(dashboard, /href="\/finanzas"[^>]*>Control financiero<\/a>/);
  for (const route of ['/finanzas', '/finanzas.html']) {
    const finance = await fetch(base + route + '?next=https://other.example', { redirect: 'manual' });
    assert.equal(finance.status, 200);
    assert.equal(finance.headers.get('location'), null);
  }
  const summary = await fetch(base + '/finanzas-resumen', { redirect: 'manual' });
  assert.equal(summary.status, 200);
  assert.match(summary.headers.get('content-security-policy'), /frame-src 'none';/);
  const page = await summary.text();
  assert.doesNotMatch(page, /<iframe|type="password"|lovable\.app/);
  assert.match(page, /Control financiero/);
  assert.match(page, /data-period="month" aria-pressed="true"/);
  assert.match(page, /id="financeToday"/);
  assert.match(page, /data-register="income"/);
  assert.match(page, /data-register="expense"/);
  assert.match(page, /Ingresos vs Gastos diarios/);
  assert.match(page, /Distribución de gastos/);
  assert.match(page, /<a href="\/"[^>]*>Ventas<\/a>/);
  const report = await fetch(base + '/api/finance-overview', { redirect: 'manual' });
  assert.equal(report.status, 503);
  assert.equal(report.headers.get('location'), null);
  assert.equal((await fetch(base + '/api/finance-overview', { method: 'POST' })).status, 403);
  const imported = base + '/api/internal/finance-history';
  assert.equal((await fetch(imported, { method: 'PUT' })).status, 403);
  const token = purpose => createHmac('sha256', process.env.SESSION_SECRET)
    .update('pur-service-v1:' + purpose).digest('hex');
  const request = purpose => fetch(imported + '?dry_run=1', {
    method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token(purpose) },
    body: '{}'
  });
  assert.equal((await request('dashboard-backup')).status, 403);
  assert.equal((await request('finance-history')).status, 422);
});

test('existing maintenance sessions still support authorized cost updates', async () => {
  const expiry = String(Date.now() + 60000);
  const signature = createHmac('sha256', process.env.SESSION_SECRET).update(expiry).digest('hex');
  const cookie = `pur_session=${expiry}.${signature}`;
  const access = await fetch(base + '/api/access', { headers: { Cookie: cookie } });
  assert.equal((await access.json()).can_edit_costs, true);
  const update = await fetch(base + '/api/settings', {
    method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ products: [{ id: 'MLA123', unit_cost: 3000 }] })
  });
  assert.equal(update.status, 200);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dataDir, 'settings.json'))).products.MLA123.unit_cost, 3000);
});

test('public Tienda Nube data omits customer details even when the report was cached by an owner', async () => {
  const expiry = String(Date.now() + 60000);
  const signature = createHmac('sha256', process.env.SESSION_SECRET).update(expiry).digest('hex');
  const url = base + '/api/dashboard?period=day';
  const owner = await (await fetch(url, { headers: { Cookie: `pur_session=${expiry}.${signature}` } })).json();
  assert.equal(owner.recent_orders[0].customer, 'Comprador original');
  const visitor = await (await fetch(url)).json();
  assert.equal(visitor.fromCache, true);
  assert.equal(visitor.recent_orders[0].customer, 'Comprador');
  assert.ok(!Object.hasOwn(visitor.recent_orders[0], 'email'));
  assert.equal(visitor.summary.revenue, 12500);
});

test('manual sales keep customers private and consolidate only active sales in the selected dates', async () => {
  const date = arDate(new Date().toISOString());
  const previous = arDate(new Date(Date.now() - 86400000).toISOString());
  const route = '/api/manual-sales/entries';
  const todayQuery = `?from=${date}&to=${date}`;
  const json = { 'Content-Type': 'application/json' };
  const draft = {
    id: randomUUID(), date, channel: 'wholesale', customer: 'Comercio <privado>',
    items: [{ product: 'Pasta', units: 12, unit_price: 8249.5 }, { product: 'Gummies', units: 6 }],
    revenue: 150000.25, cost: 75000
  };
  const send = (method, url, body, headers = json) =>
    fetch(base + url, { method, headers, ...(body && { body: JSON.stringify(body) }) });
  assert.equal((await send('GET', route + '/' + todayQuery)).status, 403);
  assert.equal((await send('POST', route, draft)).status, 403);
  assert.equal((await send('POST', '/login', { password: 'incorrecta' })).status, 410);
  const login = await send('POST', '/api/team/activate', {
    invite: invite(process.env.SESSION_SECRET, 'Administración de prueba', 'owner')
  });
  assert.equal(login.status, 200);
  const admin = { ...json, Cookie: login.headers.get('set-cookie').split(';')[0] };
  assert.equal((await send('POST', route, draft, { ...admin, Origin: 'https://other.example' })).status, 403);
  assert.equal((await send('POST', route, { ...draft, date: '2026-02-30' }, admin)).status, 400);
  assert.equal((await send('POST', route, draft, admin)).status, 201);
  assert.equal((await send('POST', route, draft, admin)).status, 200);
  assert.equal((await send('POST', route, { ...draft, revenue: 1 }, admin)).status, 409);
  const direct = {
    ...draft, id: randomUUID(), channel: 'direct', customer: 'Venta directa',
    items: [{ product: 'Pasta', units: 2 }], revenue: 30000, cost: null
  };
  assert.equal((await send('POST', route, direct, admin)).status, 201);
  assert.equal((await send('POST', route, { ...draft, id: randomUUID(), date: previous }, admin)).status, 201);

  const summary = async () => {
    const res = await fetch(base + '/api/manual-sales/summary' + todayQuery);
    assert.equal(res.status, 200);
    const body = await res.text();
    assert.doesNotMatch(body, /Comercio|privado|Pasta|Gummies/);
    assert.ok(!body.includes(draft.id));
    return JSON.parse(body).channels;
  };
  assert.deepEqual(await summary(), {
    wholesale: { revenue: 150000.25, units: 18, orders: 1, profit: 75000.25, missing_costs: 0 },
    direct: { revenue: 30000, units: 2, orders: 1, profit: null, missing_costs: 1 }
  });
  const entries = await (await send('GET', route + todayQuery, null, admin)).json();
  assert.equal(entries.length, 2);
  assert.equal(entries.find(entry => entry.id === draft.id).customer, draft.customer);
  assert.equal(entries.find(entry => entry.id === draft.id).items[0].unit_price_cents, 824950);
  assert.equal((await send('PUT', route + '/' + draft.id, { ...draft, version: 1, active: false }, admin)).status, 200);
  assert.equal((await send('PUT', route + '/' + draft.id, { ...draft, version: 1 }, admin)).status, 409);
  assert.equal((await summary()).wholesale.orders, 0);
  assert.equal((await send('PUT', route + '/' + direct.id, { ...direct, version: 1, cost: 0 }, admin)).status, 200);
  assert.equal((await summary()).direct.profit, 30000);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dataDir, 'manual-sales.json'))).length, 3);
});

test('a finance-only browser can record, edit and remove movements without gaining access to the CRM or cost settings', async () => {
  const store = require('../lib/store');
  const { HISTORY_FILE, validateHistory } = require('../lib/finance-history');
  const today = arDate(new Date().toISOString());
  store.write(HISTORY_FILE, { ...validateHistory({
    transactions: [{ date: today, type:'income', category: 'BBVA', amount_ars: 1590, amount_usd: 1, note: 'Nota privada' }],
    investments: [], cycles: []
  }, today), saved_at: new Date().toISOString() });

  const authRoute = base + '/api/internal/finance-access';
  assert.equal((await fetch(authRoute, { method: 'POST' })).status, 403);
  const key = createHmac('sha256', process.env.SESSION_SECRET).update('pur-service-v1:finance-access').digest('hex');
  const response = await fetch(authRoute, { method: 'POST', headers: { Authorization: 'Bearer ' + key } });
  assert.equal(response.status, 200);
  const accessUrl = new URL((await response.json()).path, base);
  const redeemed = await fetch(base + '/api/team/activate', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ invite: accessUrl.hash.slice(1), next: '/finanzas' })
  });
  assert.equal(redeemed.status, 200);
  const cookie = redeemed.headers.get('set-cookie').split(';')[0];
  const reportUrl = base + '/api/finance-overview?period=all&cycle=all';
  const entryUrl = base + '/api/finance/movements';
  const body = { id: randomUUID(), type: 'expense', date: today, category: 'Envíos', currency: 'usd', amount: 4, note: 'Entrega' };
  async function write(url, method, payload, headers = {}) {
    return fetch(url, { method, headers: { Cookie: cookie, 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(payload) });
  }
  assert.equal((await fetch(entryUrl, { method:'POST' })).status, 403);
  assert.equal((await fetch(base + '/api/crm/alertas', { headers: { Cookie: cookie } })).status, 403);
  assert.equal((await fetch(base + '/api/manual-sales/entries', { headers: { Cookie: cookie } })).status, 403);
  assert.equal((await write(base + '/api/settings', 'POST', {})).status, 403);
  assert.equal((await write(entryUrl, 'POST', body, { Origin: 'https://other.example' })).status, 403);
  assert.equal((await write(entryUrl, 'POST', { ...body, amount: -1 })).status, 422);
  const saved = await write(entryUrl,'POST',body);
  assert.equal(saved.status, 201);
  const { id } = await saved.json();
  assert.equal((await write(entryUrl,'POST',body)).status, 201);
  const publicReport = await (await fetch(reportUrl)).json();
  assert.equal(publicReport.movements, 2);
  assert.equal(publicReport.expense.ars, 6360);
  assert.equal(publicReport.chart_days[0].expense, 6360);
  assert.equal(publicReport.permissions.edit, false);
  assert.equal(publicReport.entries, undefined);
  const detail = await (await fetch(reportUrl, { headers: { Cookie: cookie } })).json();
  assert.equal(detail.entries.find(row => row.id === id).note, 'Entrega');
  const entry = entryUrl + '/' + encodeURIComponent(id);
  assert.equal((await write(entry, 'PUT', { ...body, amount: 7 })).status, 200);
  assert.equal((await (await fetch(reportUrl)).json()).expense.usd, 7);
  const original = detail.entries.find(row => row.type === 'income');
  assert.equal((await write(entryUrl + '/' + encodeURIComponent(original.id), 'PUT', {
    type: original.type, date: today, category: original.category, currency: 'ars', amount: original.ars, note: 'Revisado'
  })).status, 200);
  assert.equal(store.read(HISTORY_FILE).transactions[0].note, 'Nota privada');
  assert.equal((await write(entry, 'DELETE')).status, 200);
  assert.equal((await (await fetch(reportUrl)).json()).movements, 1);
});

test('stock transfers, sales and collections keep inventory and financial movements consistent', async () => {
  const store = require('../lib/store');
  const { HISTORY_FILE, validateHistory } = require('../lib/finance-history');
  const today = arDate(new Date().toISOString());
  store.write(HISTORY_FILE, { ...validateHistory({
    transactions: [{ date: today, type:'income', category: 'BBVA', amount_ars: 1590, amount_usd: 1, note: '' }],
    investments: [], cycles: []
  }, today), saved_at: new Date().toISOString() });
  const grant = invite(process.env.SESSION_SECRET, 'Finanzas de prueba', 'finance');
  const activation = await fetch(base + '/api/team/activate', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ invite: grant, next: '/finanzas' })
  });
  const cookie = activation.headers.get('set-cookie').split(';')[0];
  const url = base + '/api/finance/stock';
  const send = value => fetch(url, { method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: randomUUID(), date: today, ...value }) });
  async function save(value) {
    const response = await send(value);
    assert.equal(response.status, 201);
    return (await response.json()).id;
  }
  const product = await save({ kind: 'product', name: 'Pasta prueba', pack: 6, cost: 30, price: 100, minimum: 2 });
  const customer = await save({ kind: 'contact', name: 'Cliente prueba', role: 'cliente' });
  const location = await save({ kind: 'location', name: 'Depósito prueba' });
  const item = (boxes, loose, price) => ({ product, lot: 'L01', boxes, loose, price });
  await save({ kind: 'in', to: 'origen', reason: 'Compra', items: [item(2, 0)] });
  await save({ kind: 'transfer', from: 'origen', to: location, reason: 'Transferencia', items: [item(1, 0)] });
  assert.equal((await send({ kind: 'out', from: location, reason: 'Ajuste negativo', items: [item(1, 1)] })).status, 422);
  const sale = await save({ kind: 'sale', from: location, customer, due: today, currency: 'ars',
    discount: 10, commission: 5, commercial: 0, items: [item(0, 3, 100)] });
  const collection = await save({ kind: 'collection', sale, amount: 120, category: 'BBVA', method: 'Efectivo' });
  assert.equal((await send({ kind: 'collection', sale, amount: 171, method: 'Efectivo' })).status, 422);
  const receipt = await save({ kind: 'receipt', parent: sale, sender: 'PÜR', recipient: 'Cliente prueba' });
  const file = url + '/receipts/' + receipt + '/signature';
  const pdf = '%PDF-1.4\n%%EOF';
  const upload = await fetch(file, { method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/pdf' }, body: pdf });
  assert.equal(upload.status, 201);
  assert.equal((await fetch(file)).status, 403);
  const download = await fetch(file, { headers: { Cookie: cookie } });
  assert.equal(await download.text(), pdf);
  assert.match(download.headers.get('content-disposition'), /^attachment/);
  const path = base + '/api/finance-overview?view=stock&period=all&cycle=all';
  assert.equal((await (await fetch(path)).json()).logistics, undefined);
  const report = await (await fetch(path, { headers: { Cookie: cookie } })).json();
  assert.equal(report.logistics.sales[0].pending, 170);
  assert.equal(report.logistics.balances.find(row => row.location === location).units, 3);
  assert.equal(report.logistics.receipts[0].parent, sale);
  assert.equal(report.entries.find(row => row.id === 'local:' + collection).editable, false);
  assert.equal(report.product_sales.find(row => row.channel === 'stock').items[0].cost, 95);
});
