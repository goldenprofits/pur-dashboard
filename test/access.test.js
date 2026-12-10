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
  for (const route of ['/', '/mercadolibre', '/mundo', '/world-map.js', '/world.js', '/world.css', '/world-argentina.json', '/world-maqueta.webp',
    '/app.js', '/ml.js', '/dashboard-layout-state.js', '/dashboard-layout.js', '/dashboard-layout.css',
    '/vendor/sortable.min.js', '/manual-sales.js', '/manual-sales.css']) {
    const response = await fetch(base + route, { redirect: 'manual' });
    assert.equal(response.status, 200, route);
    assert.equal(response.headers.get('location'), null);
  }
  const home = await (await fetch(base + '/')).text();
  assert.match(home, /href="#preguntas"/);
  assert.match(home, /<main\b[^>]*>\s*<section\b[^>]*id="preguntas"/);
  assert.match(home, /src="\/ml-questions\.js\?v=/);
  const response = await fetch(base + '/api/overview?from=2026-11-25&to=2026-11-25');
  assert.equal(response.status, 200);
  const report = await response.json();
  assert.equal(report.account, 'PÜR prueba');
  assert.equal(report.permissions.can_edit_costs, true);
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

test('public editing keeps maintenance and customer CRM protected', async () => {
  for (const route of ['/api/annual-review', '/api/meta-snapshot', '/api/crm/mensaje']) {
    const response = await fetch(base + route, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal(response.status, 403, route);
  }
  const crm = await fetch(base + '/api/crm/alertas');
  assert.equal(crm.status, 403);
  const crossOrigin = await fetch(base + '/api/refresh', { method: 'POST', headers: { Origin: 'https://other.example' } });
  assert.equal(crossOrigin.status, 403);
});

test('the team can list pending Mercado Libre questions without sending buyer profile fields', async () => {
  const normalGet = ml.get;
  const calls = [];
  ml.get = async (url, params) => {
    calls.push({ url, params });
    if (url === '/items') return [{ code: 200, body: {
      id: 'MLA123', title: 'Pasta dental PÜR', permalink: 'https://articulo.mercadolibre.com.ar/MLA-123'
    } }];
    const question = { id: 36, status: 'UNANSWERED', seller_id: 'test-seller', item_id: 'MLA123',
      text: '¿Hay stock?', from: { id: 789, email: 'private@example.test' }, date_created: '2026-12-02T12:00:00-03:00' };
    const older = { ...question, id: 35, text: '¿Cuántas unidades trae?', date_created: '2026-12-02T09:00:00-03:00' };
    return { total: 4, questions: params.offset === 0 ? [older, { ...question, id: 37, status: 'ANSWERED' }]
      : [question, { ...question, id: 38, hold: true }] };
  };
  try {
    const root = base + '/api/mercadolibre/questions';
    assert.equal((await fetch(root)).status, 403);
    assert.equal(calls.length, 0);
    const token = invite(process.env.SESSION_SECRET, 'Vendedor de prueba', 'member');
    const activation = await fetch(base + '/api/team/activate', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ invite: token, next: '/mercadolibre' }) });
    const cookie = activation.headers.get('set-cookie').split(';')[0];
    const response = await fetch(root, { headers: { Cookie: cookie } });
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.deepEqual(calls.map(call => call.url), ['/questions/search', '/questions/search', '/items']);
    assert.equal(calls[0].params.status, 'UNANSWERED');
    assert.equal(calls[0].params.sort_types, 'DESC');
    assert.equal(calls[0].params.seller_id, 'test-seller');
    assert.equal(calls[1].params.offset, 2);
    assert.deepEqual(data.questions.map(row => row.id), ['36', '35']);
    assert.equal(data.questions[0].listing_title, 'Pasta dental PÜR');
    assert.equal(data.questions[0].listing_url, 'https://articulo.mercadolibre.com.ar/MLA-123');
    assert.deepEqual(data.questions.map(row => row.reply_url), [36, 35].map(id =>
      `https://www.mercadolibre.com.ar/preguntas/vendedor/articulo/MLA123?question_id=${id}`));
    assert.equal(Object.hasOwn(data.questions[0], 'from'), false);
    assert.match(response.headers.get('cache-control'), /no-store/);
    assert.equal((await fetch(root, { headers: { Cookie: cookie } })).status, 200);
    assert.equal(calls.length, 3);
  } finally {
    ml.get = normalGet;
  }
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

test('a new browser can update Mercado Libre costs', async () => {
  const access = await fetch(base + '/api/access');
  assert.deepEqual(await access.json(), { can_edit_costs: true, can_view_crm: false, can_manage_team: false });
  const update = await fetch(base + '/api/settings', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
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

test('any browser can register and edit manual sales and totals count only active sales in the selected dates', async () => {
  const date = arDate(new Date().toISOString());
  const previous = arDate(new Date(Date.now() - 86400000).toISOString());
  const route = '/api/manual-sales/entries';
  const todayQuery = `?from=${date}&to=${date}`;
  const json = { 'Content-Type': 'application/json' };
  const draft = {
    id: randomUUID(), date, channel: 'wholesale', customer: 'Comercio <mayorista>',
    items: [{ product: 'Pasta', units: 12, unit_price: 8249.5 }, { product: 'Gummies', units: 6 }],
    revenue: 150000.25, cost: 75000
  };
  const send = (method, url, body, headers = json) =>
    fetch(base + url, { method, headers, ...(body && { body: JSON.stringify(body) }) });
  assert.equal((await send('GET', route + '/' + todayQuery)).status, 200);
  assert.equal((await send('POST', '/login', { password: 'incorrecta' })).status, 410);
  assert.equal((await send('POST', route, draft, { ...json, Origin: 'https://other.example' })).status, 403);
  assert.equal((await send('POST', route, { ...draft, date: '2026-02-30' })).status, 400);
  assert.equal((await send('POST', route, draft)).status, 201);
  assert.equal((await send('POST', route, draft)).status, 200);
  assert.equal((await send('POST', route, { ...draft, revenue: 1 })).status, 409);
  const direct = {
    ...draft, id: randomUUID(), channel: 'direct', customer: 'Venta directa',
    items: [{ product: 'Pasta', units: 2 }], revenue: 30000, cost: null
  };
  assert.equal((await send('POST', route, direct)).status, 201);
  assert.equal((await send('POST', route, { ...draft, id: randomUUID(), date: previous })).status, 201);

  const summary = async () => {
    const res = await fetch(base + '/api/manual-sales/summary' + todayQuery);
    assert.equal(res.status, 200);
    const body = await res.text();
    assert.doesNotMatch(body, /Comercio|mayorista|Pasta|Gummies/);
    assert.ok(!body.includes(draft.id));
    return JSON.parse(body).channels;
  };
  assert.deepEqual(await summary(), {
    wholesale: { revenue: 150000.25, units: 18, orders: 1, profit: 75000.25, missing_costs: 0 },
    direct: { revenue: 30000, units: 2, orders: 1, profit: null, missing_costs: 1 }
  });
  const entries = await (await send('GET', route + todayQuery)).json();
  assert.equal(entries.length, 2);
  assert.equal(entries.find(entry => entry.id === draft.id).customer, draft.customer);
  assert.equal(entries.find(entry => entry.id === draft.id).items[0].unit_price_cents, 824950);
  assert.equal((await send('PUT', route + '/' + draft.id, { ...draft, version: 1, active: false })).status, 200);
  assert.equal((await send('PUT', route + '/' + draft.id, { ...draft, version: 1 })).status, 409);
  assert.equal((await summary()).wholesale.orders, 0);
  assert.equal((await send('PUT', route + '/' + direct.id, { ...direct, version: 1, cost: 0 })).status, 200);
  assert.equal((await summary()).direct.profit, 30000);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dataDir, 'manual-sales.json'))).length, 3);
});

test('any browser can manage movements, investments, cycles and financial preferences', async () => {
  const store = require('../lib/store');
  const { HISTORY_FILE, validateHistory } = require('../lib/finance-history');
  const today = arDate(new Date().toISOString());
  store.write(HISTORY_FILE, { ...validateHistory({
    transactions: [{ date: today, type:'income', category: 'BBVA', amount_ars: 1590, amount_usd: 1, note: 'Nota original' }],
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
  assert.equal((await redeemed.json()).next, '/finanzas');
  const reportUrl = base + '/api/finance-overview?period=all&cycle=all';
  const entryUrl = base + '/api/finance/movements';
  const body = { id: randomUUID(), type: 'expense', date: today, category: 'Envíos', currency: 'usd', amount: 4, note: 'Entrega' };
  async function write(url, method, payload, headers = {}) {
    return fetch(url, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(payload) });
  }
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
  assert.deepEqual(publicReport.permissions, { edit: true, receipt_files: false });
  assert.equal(publicReport.entries.find(row => row.id === id).note, 'Entrega');
  const entry = entryUrl + '/' + encodeURIComponent(id);
  assert.equal((await write(entry, 'PUT', { ...body, amount: 7 })).status, 200);
  assert.equal((await (await fetch(reportUrl)).json()).expense.usd, 7);
  const original = publicReport.entries.find(row => row.type === 'income');
  assert.equal((await write(entryUrl + '/' + encodeURIComponent(original.id), 'PUT', {
    type: original.type, date: today, category: original.category, currency: 'ars', amount: original.ars, note: 'Revisado'
  })).status, 200);
  assert.equal(store.read(HISTORY_FILE).transactions[0].note, 'Nota original');
  assert.equal((await write(entry, 'DELETE')).status, 200);
  assert.equal((await (await fetch(reportUrl)).json()).movements, 1);
  const investment = await write(base + '/api/finance/investments', 'POST', {
    id: randomUUID(), name: 'Inversión de prueba', date: today, amount: 1000, monthly_rate: null, annual_rate: null
  });
  assert.equal(investment.status, 201);
  const cycle = await write(base + '/api/finance/cycles', 'POST', { id: randomUUID(), name: 'Ciclo de prueba', date: today });
  assert.equal(cycle.status, 201);
  assert.equal((await write(base + '/api/finance/settings', 'PUT', { goal: 'Meta compartida' })).status, 200);
  const updated = await (await fetch(reportUrl)).json();
  assert.equal(updated.settings.goal, 'Meta compartida');
  assert.ok(updated.investment_entries.some(row => row.name === 'Inversión de prueba'));
  assert.ok(updated.cycles.some(row => row.nombre === 'Ciclo de prueba'));
});

test('future receipts stay out of actual income until received and only post once', async () => {
  const today = arDate(new Date().toISOString());
  const future = day => arDate(new Date(Date.now() + day * 86400000).toISOString());
  const route = base + '/api/finance/receivables';
  const getReport = async () => (await fetch(base + '/api/finance-overview?view=receivables&period=all&cycle=all')).json();
  const send = (suffix, method, body) => fetch(route + suffix, {
    method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  });
  const before = await getReport();
  const draft = { id: randomUUID(), date: future(30), category: 'Mercado Pago', amount: 3250.75,
    currency: 'ars', payer: 'Comercio de prueba', note: 'Factura de prueba' };
  const path = '/' + draft.id;
  assert.equal((await send('', 'POST', { ...draft, type: 'expense' })).status, 422);
  const created = await send('', 'POST', draft);
  assert.equal(created.status, 201);
  assert.equal((await created.json()).status, 'pending');
  assert.equal((await send('', 'POST', draft)).status, 201);
  assert.equal((await send('', 'POST', { ...draft, amount: 1 })).status, 409);
  assert.equal((await send(path + '/receive', 'PUT', { date: draft.date, version: 1 })).status, 422);
  const pending = await getReport();
  assert.equal(pending.receivables.length, 1);
  assert.equal(pending.receivables[0].date, draft.date);
  assert.deepEqual(pending.income, before.income);
  assert.equal(pending.movements, before.movements);
  const updated = await send(path, 'PUT', { ...draft, date: future(31), version: 1 });
  assert.equal(updated.status, 200);
  assert.equal((await updated.json()).version, 2);
  assert.equal((await send(path + '/receive', 'PUT', { date: today, version: 1 })).status, 409);
  const received = await send(path + '/receive', 'PUT', { date: today, version: 2 });
  assert.equal(received.status, 200);
  const receipt = await received.json();
  assert.equal(receipt.paid_date, today);
  assert.equal((await (await send(path + '/receive', 'PUT', { date: today, version: 2 })).json()).movement_id, receipt.movement_id);
  const after = await getReport();
  assert.equal(after.receivables.length, 0);
  assert.equal(after.income.ars, before.income.ars + draft.amount);
  assert.equal(after.movements, before.movements + 1);
  assert.equal(after.entries.find(row => row.id === receipt.movement_id).payer, draft.payer);

  const cancelled = randomUUID();
  assert.equal((await send('', 'POST', { ...draft, id: cancelled, date: future(-1) })).status, 201);
  assert.equal((await send('/' + cancelled, 'DELETE', { version: 1 })).status, 200);
  const final = await getReport();
  assert.equal(final.receivables.length, 0);
  assert.equal(final.movements, after.movements);
});

test('Marketing goals survive edits from existing task clients', async () => {
  const task = { id: randomUUID(), title: 'Producir anuncios', assignee: 'Adri', status: 'in_progress',
    priority: 'normal', area: 'marketing', ads_target: 8, ads_done: 3 };
  const send = (path, method, body) => fetch(base + '/api/tasks' + path, {
    method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  });
  assert.equal((await send('', 'POST', { ...task, ads_done: 9 })).status, 400);
  const created = await send('', 'POST', task);
  assert.equal(created.status, 201);
  assert.equal((await created.json()).ads_done, 3);
  const update = await send('/' + task.id, 'PUT', { title: task.title, status: 'done', priority: 'normal', version: 1 });
  assert.equal(update.status, 200);
  const done = await update.json();
  assert.equal(done.area, 'marketing');
  assert.equal(done.ads_done, 8);
});

test('manual cash accounts and the meeting agenda have independent versioned records', async () => {
  const root = base + '/api/finance/world';
  const account = { id: randomUUID(), name: 'Banco Francés', type: 'bank', currency: 'ARS', balance: 1234.56 };
  const meeting = { id: randomUUID(), title: 'Reunión de prueba', start_local: '2026-12-02T09:30', duration: 45,
    meet: 'https://meet.google.com/abc-defg-hij' };
  const send = (suffix, method, body) => fetch(root + suffix, {
    method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  });
  assert.equal((await send('/accounts', 'POST', account)).status, 201);
  assert.equal((await send('/accounts', 'POST', account)).status, 201);
  const path = '/accounts/' + account.id;
  assert.equal((await send(path, 'PUT', { ...account, version: 0 })).status, 409);
  assert.equal((await send(path, 'PUT', { ...account, balance: 1400, version: 1 })).status, 200);
  assert.equal((await send('/meetings', 'POST', { ...meeting, meet: 'https://drive.google.com/drive/folders/test' })).status, 422);
  assert.equal((await send('/meetings', 'POST', { ...meeting, meet: 'https://meet.google.com.example.test/abc-defg-hij' })).status, 422);
  assert.equal((await send('/meetings', 'POST', meeting)).status, 201);
  const world = await (await fetch(root)).json();
  assert.equal(world.accounts[0].balance_cents, 140000);
  assert.equal(world.meetings[0].start_at, '2026-12-02T12:30:00.000Z');
  assert.equal(world.meetings[0].end_at, '2026-12-02T13:15:00.000Z');
  assert.equal(world.meetings[0].meet, meeting.meet);
});

test('imports retain the history of logistics stages and reject stale edits', async () => {
  const root = base + '/api/finance/world';
  const entry = { id: randomUUID(), title: 'Pastas dentales', origin: 'China', destination: 'Argentina',
    stage: 'manufacturing', quantity: 500, mode: 'sea', eta: '' };
  const send = (suffix, method, body) => fetch(root + suffix, {
    method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  });
  assert.equal((await send('/imports', 'POST', { ...entry, stage: 'invented' })).status, 422);
  assert.equal((await send('/imports', 'POST', entry)).status, 201);
  const existing = (await (await send('/imports', 'POST', entry)).json());
  assert.equal(existing.timeline.length, 1);
  const path = '/imports/' + entry.id;
  assert.equal((await send(path, 'PUT', { ...entry, stage: 'transit', version: 0 })).status, 409);
  assert.equal((await send(path, 'PUT', { ...entry, eta: '2026-02-31', version: 1 })).status, 422);
  assert.equal((await send(path, 'PUT', { ...entry, stage: 'transit', eta: '2027-01-12', version: 1 })).status, 200);
  assert.equal((await send(path, 'PUT', { eta: '2027-01-13', customs_ref: 'Aduana prueba', cartons: 8,
    gross_kg: 12.5, volume_m3: 0.85, version: 2 })).status, 200);
  const saved = (await (await fetch(root)).json()).imports[0];
  assert.equal(saved.eta, '2027-01-13');
  assert.equal(saved.title, entry.title);
  assert.equal(saved.quantity, 500);
  assert.equal(saved.volume_m3, 0.85);
  assert.equal(saved.customs_ref, 'Aduana prueba');
  assert.deepEqual(saved.timeline.map(event => event.stage), ['manufacturing','transit']);
  assert.equal((await send(path, 'PUT', { arrived_on: '2001-01-01', shipped_on: '2002-01-01', version: 3 })).status, 422);
  const arrived = await send(path, 'PUT', { arrived_on: '2002-01-01', shipped_on: '2001-01-01', version: 3 });
  assert.equal(arrived.status, 200);
  assert.equal((await arrived.json()).arrived_on, '2002-01-01');
  const draft = { ...entry, id: randomUUID(), title: 'Cepillo por pedir', stage: 'draft' };
  assert.equal((await send('/imports', 'POST', draft)).status, 201);
  const provider = { id: randomUUID(), name: 'Despachante de prueba', category: 'broker', note: 'Alcance de prueba' };
  assert.equal((await send('/providers', 'POST', provider)).status, 201);
  assert.equal((await send('/providers', 'POST', { ...provider, id: randomUUID() })).status, 422);
  assert.equal((await send('/providers/' + provider.id, 'PUT', { ...provider, note: 'Actualizado', version: 1 })).status, 200);
});

test('orders keep exact payments, provider budgets, milestones and protected documents together', async () => {
  const root = base + '/api/finance/world';
  const today = arDate(new Date().toISOString());
  const order = { id: randomUUID(), title: 'Pedido con presupuesto', origin: 'China', destination: 'Argentina',
    stage: 'manufacturing', supplier: 'Fábrica A', broker: 'Despachante A', forwarder: 'Forwarder A',
    production_started: today, departure_eta: '2099-02-01', eta: '2099-03-01' };
  const send = (suffix, method, body) => fetch(root + suffix, {
    method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  });
  assert.equal((await send('/imports','POST', { ...order, shipped_on: '2001-03-01' })).status, 422);
  assert.equal((await send('/imports','POST', { ...order, eta: '2099-01-31' })).status, 422);
  assert.equal((await send('/imports','POST',order)).status, 201);
  const path = '/imports/' + order.id;
  const payment = { id: randomUUID(), concept: 'Anticipo proveedor', date: today, amount: '421.123456', currency: 'USDT' };
  const paymentResult = await send(path + '/payments', 'POST', payment);
  assert.equal(paymentResult.status, 201);
  assert.equal((await paymentResult.json()).amount_micros, 421123456);
  assert.equal((await send(path + '/payments', 'POST', payment)).status, 201);
  assert.equal((await send(path + '/payments', 'POST', { ...payment, id: randomUUID(), currency: 'USD' })).status, 422);
  assert.equal((await send(path + '/payments/' + payment.id, 'PUT', { ...payment, amount: '425', version: 0 })).status, 409);
  assert.equal((await send(path + '/payments/' + payment.id, 'PUT', { ...payment, amount: '425.123456', version: 1 })).status, 200);

  const quote = { id: randomUUID(), title: order.title, supplier: 'Fábrica B', date: today,
    currency: 'USD', category: 'factory', basis: 'unit', price: '.123456', quantity: 1200, order_id: order.id };
  const quoteResult = await send('/quotes', 'POST', quote);
  assert.equal(quoteResult.status, 201);
  assert.equal((await quoteResult.json()).price_micros, 123456);
  const freight = { ...quote, id: randomUUID(), supplier: 'Forwarder C', category: 'forwarder', basis: 'flat', quantity: null, price: '2500.50',
    start_eta: '2099-02-01', end_eta: '2099-03-01' };
  assert.equal((await send('/quotes', 'POST', freight)).status, 201);
  assert.equal((await send('/quotes', 'POST', { ...freight, id: randomUUID(), end_eta: '2099-01-31' })).status, 422);
  assert.equal((await send('/quotes', 'POST', { ...freight, id: randomUUID(), order_id: randomUUID() })).status, 422);

  const grant = invite(process.env.SESSION_SECRET, 'Importaciones de prueba', 'finance');
  const activation = await fetch(base + '/api/team/activate', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ invite: grant, next: '/mundo' })
  });
  assert.equal((await activation.json()).next, '/mundo');
  const cookie = activation.headers.get('set-cookie').split(';')[0];
  const document = randomUUID();
  const url = root + path + '/documents/' + document;
  const pdf = '%PDF-1.4\n%%EOF';
  const headers = { 'Content-Type': 'application/pdf', 'X-Document-Kind': 'payment',
    'X-Payment-Id': payment.id, 'X-File-Name': encodeURIComponent('Anticipo PÜR.pdf') };
  const upload = (authenticated, data = pdf) => fetch(url, {
    method: 'PUT', headers: { ...headers, ...(authenticated ? { Cookie: cookie } : {}) }, body: data
  });
  assert.equal((await upload(false)).status, 403);
  assert.equal((await upload(true, 'Not a PDF')).status, 422);
  assert.equal((await upload(true)).status, 201);
  assert.equal((await upload(true)).status, 201);
  const packingUrl = root + path + '/documents/' + randomUUID();
  const excelMime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  const mockArchive = Buffer.concat([Buffer.from([80, 75, 3, 4]), Buffer.from('[Content_Types].xml xl/workbook.xml')]);
  const packingList = await fetch(packingUrl, { method: 'PUT', headers: { Cookie: cookie, 'Content-Type': excelMime,
    'X-Document-Kind': 'packing_list', 'X-File-Name': 'packing.xlsx' }, body: mockArchive });
  assert.equal(packingList.status, 201);
  assert.equal((await packingList.json()).category, 'packing_list');
  assert.equal((await fetch(packingUrl, { headers: { Cookie: cookie } })).headers.get('content-type'), excelMime);
  const publicEdit = await send(path, 'PUT', { ...order, stage: 'transit', shipped_on: today, version: 1 });
  assert.equal(publicEdit.status, 200);
  assert.deepEqual((await publicEdit.json()).documents, []);
  const state = (await (await fetch(root, { headers: { Cookie: cookie } })).json()).imports.find(row => row.id === order.id);
  assert.equal(state.documents.length, 2);
  assert.equal(state.documents[0].payment, payment.id);
  assert.equal(state.documents[0].name, 'Anticipo PÜR.pdf');
  assert.equal(state.payments.length, 1);
  assert.equal(state.payments[0].amount_micros, 425123456);
  assert.equal(state.forwarder, 'Forwarder A');
  assert.equal((await fetch(url)).status, 403);
  const download = await fetch(url, { headers: { Cookie: cookie } });
  assert.equal(await download.text(), pdf);
  assert.match(download.headers.get('content-disposition'), /^attachment/);
  const key = createHmac('sha256', process.env.SESSION_SECRET).update('pur-service-v1:dashboard-backup').digest('hex');
  const backup = await (await fetch(base + '/api/internal/backup', { headers: { Authorization: `Bearer ${key}` } })).json();
  assert.equal(Buffer.from(backup.world_files['world-document-' + order.id + '-' + document + '.json'].data, 'base64').toString(), pdf);
  assert.equal((await fetch(url, { method: 'DELETE', headers: { Cookie: cookie } })).status, 204);
  assert.equal((await fetch(url, { headers: { Cookie: cookie } })).status, 404);
});

test('orders, quotes, providers and payments can be removed and restored without losing links', async () => {
  const root = base + '/api/finance/world';
  const today = arDate(new Date().toISOString());
  const send = (suffix, method, body) => fetch(root + suffix, {
    method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  });
  const order = { id: randomUUID(), title: 'Pedido editable de prueba', origin: 'China', destination: 'Argentina',
    stage: 'ready', quantity: 5000 };
  const path = '/imports/' + order.id;
  const payment = { id: randomUUID(), concept: 'Anticipo editable', amount: '100', currency: 'USDT', date: today };
  const quote = { id: randomUUID(), title: order.title, supplier: 'Proveedor editable', date: today,
    currency: 'USD', category: 'factory', basis: 'unit', price: '1', quantity: order.quantity, order_id: order.id };
  const suggested = { id: randomUUID(), name: quote.supplier, category: 'factory', remove_suggestion: true };
  assert.equal((await send('/imports', 'POST', order)).status, 201);
  assert.equal((await send(path + '/payments', 'POST', payment)).status, 201);
  assert.equal((await send('/quotes', 'POST', quote)).status, 201);
  assert.equal((await send('/providers', 'POST', suggested)).status, 201);
  assert.equal((await send('/providers', 'POST', suggested)).status, 201);
  assert.equal((await send(path, 'DELETE', { version: 0 })).status, 409);
  assert.equal((await send(path + '/payments/' + payment.id, 'DELETE', { version: 1 })).status, 204);
  assert.equal((await send(path, 'DELETE', { version: 1 })).status, 204);
  assert.equal((await send(path, 'DELETE', { version: 1 })).status, 204);
  assert.equal((await send(path, 'PUT', { ...order, quantity: 6000, version: 2 })).status, 409);

  const state = async () => (await fetch(root)).json();
  let world = await state();
  assert.equal(world.imports.some(row => row.id === order.id), false);
  const removed = world.removed.imports.find(row => row.id === order.id);
  assert.ok(removed.removed_at);
  assert.ok(removed.payments[0].removed_at);
  assert.equal(removed.timeline.length, 1);
  assert.equal(world.quotes.find(row => row.id === quote.id).order_id, order.id);
  assert.equal(world.providers.some(row => row.id === suggested.id), false);
  assert.equal(world.removed.providers.find(row => row.id === suggested.id).name, quote.supplier);

  for (const [route, id, version] of [['imports', order.id, 2], ['providers', suggested.id, 1]]) {
    assert.equal((await send('/' + route + '/' + id + '/restore', 'PUT', { version })).status, 204);
  }
  assert.equal((await send(path + '/payments/' + payment.id + '/restore','PUT', { version: 2 })).status, 204);
  assert.equal((await send('/quotes/' + quote.id, 'DELETE', { version: 1 })).status, 204);
  world = await state();
  assert.equal(world.imports.find(row => row.id === order.id).payments[0].removed_at, '');
  assert.equal(world.quotes.some(row => row.id === quote.id), false);
  assert.equal(world.removed.quotes.find(row => row.id === quote.id).order_id, order.id);
  assert.equal((await send('/quotes/' + quote.id + '/restore','PUT', { version: 2 })).status, 204);
  assert.equal((await state()).quotes.find(row => row.id === quote.id).order_id, order.id);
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
  const send = value => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' },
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
  assert.equal((await fetch(file, { method: 'POST', headers: { 'Content-Type': 'application/pdf' }, body: pdf })).status, 403);
  const upload = await fetch(file, { method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/pdf' }, body: pdf });
  assert.equal(upload.status, 201);
  assert.equal((await fetch(file)).status, 403);
  const download = await fetch(file, { headers: { Cookie: cookie } });
  assert.equal(await download.text(), pdf);
  assert.match(download.headers.get('content-disposition'), /^attachment/);
  const path = base + '/api/finance-overview?view=stock&period=all&cycle=all';
  assert.equal((await (await fetch(path, { headers: { Cookie: cookie } })).json()).permissions.receipt_files, true);
  const report = await (await fetch(path)).json();
  assert.equal(report.permissions.receipt_files, false);
  assert.equal(report.logistics.sales[0].pending, 170);
  assert.equal(report.logistics.balances.find(row => row.location === location).units, 3);
  const count = { kind: 'count', product, location: 'origen', expected: 6, units: 15, lot: 'L01' };
  assert.equal((await send({ ...count, expected: 5 })).status, 409);
  await save(count);
  await save({ kind: 'full-count', units: 32, version: 0 });
  assert.equal((await send({ kind: 'full-count', units: 100, version: 0 })).status, 409);
  const counted = (await (await fetch(path)).json()).logistics;
  assert.equal(counted.balances.find(row => row.location === 'origen' && row.lot === 'L01').units, 15);
  assert.equal(counted.balances.find(row => row.location === location).units, 3);
  assert.equal(counted.full_tally.units, 32);
  const place = { kind:'location', type:'store', name:'Sucursal prueba', city:'Concordia', region:'Entre Ríos',
    address:'Dirección de prueba', lat:-31.39, lon:-58.02, client:'Cliente prueba' };
  assert.equal((await send({ ...place, lat: 58.02 })).status, 422);
  const branch = await save(place);
  await save({ kind:'count', product, location:branch, expected:0, units:33, lot:'' });
  await save({ ...place, name:'Sucursal editada', locationId:branch, version:1 });
  assert.equal((await send({ ...place, locationId:branch, version:1 })).status, 409);
  const byLocation = (await (await fetch(path)).json()).logistics;
  assert.equal(byLocation.locations.find(row => row.id === branch).name, 'Sucursal editada');
  assert.equal(byLocation.balances.find(row => row.location === branch).units, 33);
  assert.equal(byLocation.balances.find(row => row.location === 'origen').units, 15);
  const removeLocation = { kind: 'location-archive', locationId: location, version: 1, archive: true };
  assert.equal((await send(removeLocation)).status, 422);
  await save({ kind: 'transfer', from: location, to: 'origen', reason: 'Mudanza', items: [item(0, 3)] });
  await save(removeLocation);
  const archived = (await (await fetch(path)).json()).logistics;
  assert.equal(archived.locations.find(row => row.id === location).archived_at, today);
  assert.ok(archived.movements.some(row => row.from === location));
  assert.equal((await send({ kind: 'count', product, location, expected: 0, units: 1 })).status, 422);
  assert.equal((await send({ ...removeLocation, archive: false })).status, 409);
  await save({ ...removeLocation, archive: false, version: 2 });
  assert.equal((await (await fetch(path)).json()).logistics.locations.find(row => row.id === location).archived_at, '');
  await save({ kind: 'full-count', units: null, version: 1 });
  const manualSale = { id: randomUUID(), channel: 'wholesale', date: today, customer: 'Cliente prueba',
    items: [{ product: 'Pasta prueba', units: 3 }], revenue: 290 };
  const manual = await fetch(base + '/api/manual-sales/entries', { method:'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(manualSale) });
  assert.equal(manual.status, 201);
  const clients = (await (await fetch(base + '/api/manual-sales/wholesale-clients')).json()).clients;
  const client = clients.find(row => row.name === 'Cliente prueba');
  assert.equal(client.orders.length, 1);
  assert.equal(client.units, 3);
  assert.equal(client.revenue_cents, 29000);
  assert.equal(report.logistics.receipts[0].parent, sale);
  assert.equal(report.entries.find(row => row.id === 'local:' + collection).editable, false);
  assert.equal(report.product_sales.find(row => row.channel === 'stock').items[0].cost, 95);
});
