require('dotenv').config();
const express = require('express');
const crypto = require('node:crypto');
const path = require('node:path');
const store = require('./lib/store');
const ml = require('./lib/mercadolibre');
const { createPendingQuestions } = require('./lib/ml-questions');
const { ledger, arDate } = require('./lib/ledger');
const { performance } = require('./lib/performance');
const { validateReview } = require('./lib/annual-review');
const { validateSnapshot } = require('./lib/meta-recovery');
const { SALES_FILE, isSaleId, validDate, validateSale, summarizeSales, wholesaleClients } = require('./lib/manual-sales');
const { equal, serviceAuthorized } = require('./lib/access-credentials');
const { getDevice, invite, mountTeamRoutes, LEGAL_COOKIE } = require('./lib/team-access');
const { mountLegalDrive } = require('./lib/legal-drive');
const tasks = require('./lib/tasks');
const { createFullStock } = require('./lib/full-stock');
const { createFinanceOverview } = require('./lib/finance-overview');
const { HISTORY_FILE } = require('./lib/finance-history');
const { REGISTER_FILE, readRegister } = require('./lib/finance-register');
const { stockReport } = require('./lib/finance-stock');
const { readOffice, visibleOfficeRecord, saveOffice, savePayment, removeOfficeRecord, removePayment } = require('./lib/world-office');
const { TYPES: DOCUMENT_TYPES, saveDocument, readDocument, removeDocument, listDocuments } = require('./lib/world-documents');
const { TYPES: RECEIPT_TYPES, saveReceiptFile, readReceiptFile, listReceiptFiles } = require('./lib/finance-receipts');
const legacyApp = require('./server');
const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
const secret = process.env.SESSION_SECRET;
if (!secret) throw new Error('Falta configurar SESSION_SECRET.');
function sign(s) { return crypto.createHmac('sha256', secret).update(s).digest('hex'); }
function authenticated(req) {
  if (req.teamDevice?.role === 'owner') return true;
  const token = (req.headers.cookie || '').split('; ').find(c => c.startsWith('pur_session='))?.slice(12);
  if (!token) return false;
  const [expires, signature] = token.split('.');
  return Number(expires) > Date.now() && equal(signature || '', sign(expires));
}
app.use((req,res,next) => {
  res.set({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY' });
  const origin = req.headers.origin;
  if (['POST','PUT','DELETE'].includes(req.method) && origin && origin !== `${req.protocol}://${req.get('host')}`) return res.sendStatus(403);
  next();
});
app.get('/api/health', (req,res) => res.json({ ok: true }));
const financeOverview = createFinanceOverview(process.env);
app.post('/api/internal/finance-access', (req, res) => {
  if (!serviceAuthorized(req, secret, 'finance-access')) return res.sendStatus(403);
  res.json({ path: '/acceso?next=/finanzas#' + invite(secret, 'Finanzas', 'finance') });
});
app.put('/api/internal/finance-history', (req, res, next) => {
  if (!serviceAuthorized(req, secret, 'finance-history')) return res.sendStatus(403);
  next();
}, express.json({ limit: '512kb' }), async (req, res) => {
  try {
    const importHistory = req.query.mode === 'append-expenses' ? financeOverview.importExpenses : financeOverview.importHistory;
    res.json(await importHistory(req.body, req.query.dry_run === '1'));
  } catch (error) {
    res.status(422).json({ error: error.message });
  }
});
mountLegalDrive(app, {
  secret,
  relayKey: process.env.PUR_LEGAL_RELAY_KEY,
  folderId: process.env.PUR_LEGAL_DRIVE_ID,
  openAccess: process.env.PUR_LEGAL_OPEN_ACCESS === '1',
  archiveId: process.env.PUR_LEGAL_ARCHIVE_ID
});
app.use(express.json({ limit: '32kb' }));
app.use(express.urlencoded({ extended: false, limit: '2kb' }));
function accessScreen(file) {
  return (req, res) => {
    res.set('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'none'");
    res.sendFile(path.join(__dirname, 'private-ui', file));
  };
}
mountTeamRoutes(app, { secret, accessPage: accessScreen('access.html'), teamPage: accessScreen('team.html') });
app.get(['/login', '/ml-login.html'], (req,res) => res.redirect('/'));
app.post('/login', (req,res) => {
  res.status(410).json({ error: 'El dashboard abre directamente. Podés volver al inicio.' });
});
app.use((req,res,next) => {
  req.teamDevice = getDevice(req, secret);
  req.canViewCustomerNames = authenticated(req);
  req.canAccessReceiptFiles = req.canViewCustomerNames || req.teamDevice?.role === 'finance';
  const read = req.method === 'GET' || req.method === 'HEAD';
  const crm = /^\/(?:api\/)?crm(?:[/.]|$)/i.test(req.path);
  const salesEntries = /^\/api\/manual-sales\/entries(?:\/|$)/i.test(req.path);
  const tasksRoute = /^\/api\/tasks(?:\/|$)/i.test(req.path);
  const finance = /^\/api\/finance(?:\/|$)/i.test(req.path);
  if (read && !crm) return next();
  if (req.canViewCustomerNames) return next();
  if (finance && ['POST', 'PUT', 'DELETE'].includes(req.method)) return next();
  if ((salesEntries || tasksRoute) && ['POST', 'PUT'].includes(req.method)) return next();
  if (req.method === 'POST' && ['/api/refresh', '/api/settings'].includes(req.path)) return next();
  if (req.method === 'POST' && req.path === '/logout') return next();
  if (req.path.startsWith('/api/')) return res.status(403).json({ error: 'El dashboard permite consultar los datos. Esta acción requiere acceso de administración.' });
  return res.redirect('/');
});
app.use('/api/tasks', tasks.router());
app.get(['/tareas', '/tareas.html'], accessScreen('tasks.html'));
app.get('/mundo', accessScreen('world.html'));
const worldRoute = '/api/finance/world';
const worldHandler = handler => (req, res) => {
  try { handler(req, res); }
  catch (error) { res.status(error.status || 422).json({ error: error.code ? 'No se pudo guardar el cambio.' : error.message }); }
};
app.get(worldRoute, (req, res) => res.json(readOffice(req.canAccessReceiptFiles)));
for (const kind of ['accounts', 'meetings', 'imports', 'quotes', 'providers']) {
  const route = worldRoute + '/' + kind;
  const save = worldHandler((req, res) => {
    const editing = req.method === 'PUT';
    const row = saveOffice(kind, req.params.id || req.body?.id, req.body || {}, editing);
    res.status(editing ? 200 : 201).json(['imports', 'quotes'].includes(kind)
      ? visibleOfficeRecord(row, req.canAccessReceiptFiles) : row);
  });
  app.post(route, save);
  app.put(route + '/:id', save);
  if (['imports', 'quotes', 'providers'].includes(kind)) {
    app.delete(route + '/:id', worldHandler((req, res) => {
      removeOfficeRecord(kind, req.params.id, req.body?.version, true);
      res.sendStatus(204);
    }));
    app.put(route + '/:id/restore', worldHandler((req, res) => {
      removeOfficeRecord(kind, req.params.id, req.body?.version, false);
      res.sendStatus(204);
    }));
  }
}
const paymentRoute = worldRoute + '/imports/:order/payments';
const paymentHandler = worldHandler((req, res) => {
  const editing = req.method === 'PUT';
  res.status(editing ? 200 : 201).json(savePayment(req.params.order, req.params.id || req.body?.id, req.body || {}, editing));
});
app.post(paymentRoute, paymentHandler);
app.put(paymentRoute + '/:id', paymentHandler);
app.delete(paymentRoute + '/:id', worldHandler((req, res) => {
  removePayment(req.params.order, req.params.id, req.body?.version, true);
  res.sendStatus(204);
}));
app.put(paymentRoute + '/:id/restore', worldHandler((req, res) => {
  removePayment(req.params.order, req.params.id, req.body?.version, false);
  res.sendStatus(204);
}));

const documentRoute = worldRoute + '/:kind(imports|quotes)/:record/documents/:id';
const teamDocuments = (req, res, next) => {
  if (!req.canAccessReceiptFiles) return res.status(403).json({ error: 'Abrí el dashboard con tu acceso del equipo para gestionar los archivos.' });
  next();
};
const documentParser = express.raw({ type: Object.keys(DOCUMENT_TYPES), limit: '8mb' });
app.route(documentRoute)
  .get(teamDocuments, worldHandler((req, res) => {
    const { kind, record, id } = req.params;
    const file = readDocument(kind, record, id);
    if (req.query.preview !== '1' || !['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) res.attachment(file.name);
    res.type(file.type).send(file.bytes);
  }))
  .put(teamDocuments, (req, res, next) => documentParser(req, res, error => {
    if (error) return res.status(error.status || 400).json({ error: error.status === 413
      ? 'El archivo supera los 8 MB.' : 'No se pudo leer el archivo.' });
    next();
  }), worldHandler((req, res) => {
    const { kind, record, id } = req.params;
    res.status(201).json(saveDocument(kind, record, id, { type: req.get('content-type')?.split(';')[0],
      bytes: req.body, category: req.get('x-document-kind'), payment: req.get('x-payment-id') || '',
      filename: req.get('x-file-name') }));
  }))
  .delete(teamDocuments, worldHandler((req, res) => {
    const { kind, record, id } = req.params;
    removeDocument(kind, record, id);
    res.sendStatus(204);
  }));
const fullStock = createFullStock(ml, () => process.env.ML_USER_ID);
app.get('/api/full-stock', async (req, res) => res.json(await fullStock()));
const pendingQuestions = createPendingQuestions(ml, () => process.env.ML_USER_ID);
app.get('/api/mercadolibre/questions', async (req, res) => {
  if (!req.canViewCustomerNames && !req.teamDevice) {
    return res.status(403).json({ error: 'Abrí el dashboard con un acceso del equipo para ver las preguntas.' });
  }
  try {
    res.json(await pendingQuestions({ fresh: req.query.fresh === '1' }));
  } catch (error) {
    console.warn('Mercado Libre · preguntas:', error.message);
    res.status(503).json({ error: [401, 403].includes(error.status)
      ? 'La conexión de Mercado Libre necesita permiso para leer preguntas.'
      : 'No se pudieron consultar las preguntas de Mercado Libre.' });
  }
});
app.get('/api/finance-overview', async (req, res) => {
  try {
    const report = await financeOverview(req.query, true);
    report.permissions.receipt_files = req.canAccessReceiptFiles;
    res.json(report);
  } catch (error) {
    console.warn('Finanzas:', error.message);
    res.status(503).json({ error: 'No se pudo actualizar PÜR Control. Volvé a intentar.' });
  }
});
app.all('/api/finance-overview', (req, res) => res.sendStatus(405));
app.put('/api/finance/settings', (req, res) => {
  try {
    res.json(financeOverview.saveSettings(req.body));
  } catch (error) {
    res.status(422).json({ error: error.message });
  }
});
app.post('/api/finance/stock', async (req, res) => {
  try {
    res.status(201).json(await financeOverview.writeStock(req.body));
  } catch (error) {
    res.status(error.status || 422).json({ error: error.message });
  }
});
const receiptFileRoute = '/api/finance/stock/receipts/:id/:slot';
app.get(receiptFileRoute, (req, res) => {
  if (!req.canAccessReceiptFiles) return res.sendStatus(403);
  const file = readReceiptFile(req.params.id, req.params.slot);
  if (!file) return res.sendStatus(404);
  res.attachment(file.name).type(file.type).send(Buffer.from(file.data, 'base64'));
});
app.post(receiptFileRoute, (req, res, next) => {
  if (!req.canAccessReceiptFiles) return res.sendStatus(403);
  next();
}, express.raw({ type: Object.keys(RECEIPT_TYPES), limit: '3mb' }), (req, res) => {
  try {
    const file = saveReceiptFile(req.params.id, req.params.slot, req.get('content-type')?.split(';')[0], req.body);
    if (!file) return res.sendStatus(404);
    res.status(201).json(file);
  } catch (error) {
    res.status(422).json({ error: error.message });
  }
});
const financeWrite = (kind) => async (req, res) => {
  try {
    res.status(req.method === 'POST' ? 201 : 200)
      .json(await financeOverview.writeEntry(kind, req.method, req.params.id, req.body));
  } catch (error) {
    res.status(error.status || 422).json({ error: error.message });
  }
};
for (const kind of ['movements', 'investments', 'cycles']) {
  app.post('/api/finance/' + kind, financeWrite(kind));
  app.route('/api/finance/' + kind + '/:id').put(financeWrite(kind)).delete(financeWrite(kind));
}
const financeReceivable = action => (req, res) => {
  try {
    const row = financeOverview.writeReceivable(action, req.params.id || req.body?.id, req.body);
    res.status(action === 'create' ? 201 : 200).json(row);
  } catch (error) {
    res.status(error.status || 422).json({ error: error.message });
  }
};
app.post('/api/finance/receivables', financeReceivable('create'));
app.route('/api/finance/receivables/:id').put(financeReceivable('edit')).delete(financeReceivable('cancel'));
app.put('/api/finance/receivables/:id/receive', financeReceivable('receive'));
app.get('/api/access', (req,res) => res.json({
  can_edit_costs: true, can_view_crm: req.canViewCustomerNames, can_manage_team: req.teamDevice?.role === 'owner'
}));
app.post('/logout', (req,res) => {
  res.clearCookie('pur_team');
  res.clearCookie(LEGAL_COOKIE);
  res.clearCookie('pur_session');
  res.redirect('/');
});
const envCost = name => process.env[name] !== undefined && Number.isFinite(Number(process.env[name])) ? Number(process.env[name]) : undefined;
let settings = store.read('settings.json', { products: {}, period_expenses: {}, defaults: { pasta: envCost('PASTA_UNIT_COST'), gummy: envCost('GUMMY_UNIT_COST') } });
let cache = new Map(), pending = new Map();
function dates(query) {
  const today = arDate(new Date().toISOString());
  const to = query.to || today;
  const from = query.from || arDate(new Date(Date.parse(`${today}T03:00:00Z`) - 29 * 86400000).toISOString());
  if (!validDate(from) || !validDate(to) || to < from || to > today || Date.parse(to) - Date.parse(from) > 365 * 86400000) throw new Error('Elegí un período válido de hasta un año, sin fechas futuras.');
  return { from, to };
}

app.get('/api/internal/backup', (req, res) => {
  if (!serviceAuthorized(req, secret, 'dashboard-backup')) return res.sendStatus(403);
  res.json({
    version: 1,
    captured_at: new Date().toISOString(),
    commit: process.env.RAILWAY_GIT_COMMIT_SHA || null,
    data: {
      [SALES_FILE]: store.read(SALES_FILE, []),
      'tasks.json': tasks.readTasks(),
      'settings.json': settings,
      'annual-review.json': store.read('annual-review.json', null),
      'meta-snapshot.json': store.read('meta-snapshot.json', null),
      [HISTORY_FILE]: store.read(HISTORY_FILE, null),
      [REGISTER_FILE]: store.read(REGISTER_FILE, null)
    },
    receipt_files: listReceiptFiles(),
    world_files: listDocuments()
  });
});
app.get('/api/manual-sales/summary', (req, res) => {
  let range;
  try { range = dates(req.query); }
  catch (error) { return res.status(400).json({ error: error.message }); }
  const entries = store.read(SALES_FILE, []);
  res.json({ ...range, channels: summarizeSales(entries, range.from, range.to) });
});

app.get('/api/manual-sales/wholesale-clients', (req, res) => {
  res.json({ clients: wholesaleClients(store.read(SALES_FILE, []), stockReport(undefined, readRegister().stock)) });
});

app.get('/api/manual-sales/entries', (req, res) => {
  let range;
  try { range = dates(req.query); }
  catch (error) { return res.status(400).json({ error: error.message }); }
  const entries = store.read(SALES_FILE, [])
    .filter(sale => sale.date >= range.from && sale.date <= range.to)
    .sort((a, b) => b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at));
  res.json(entries);
});

function saveManualSale(req, res) {
  const id = req.params.id || req.body.id;
  if (!isSaleId(id)) return res.status(400).json({ error: 'Identificador de venta inválido.' });
  let sale;
  try { sale = validateSale(req.body); }
  catch (error) { return res.status(400).json({ error: error.message }); }
  const entries = store.read(SALES_FILE, []);
  const index = entries.findIndex(entry => entry.id === id);
  const existing = entries[index];
  if (req.method === 'POST' && existing) {
    if (!Object.entries(sale).every(([key, value]) => JSON.stringify(existing[key]) === JSON.stringify(value))) {
      return res.status(409).json({ error: 'Esta venta ya fue guardada. Si querés corregirla, abrila desde el historial.' });
    }
    return res.json({ id, version: existing.version });
  }
  if (req.method === 'PUT') {
    if (!existing) return res.status(404).json({ error: 'No encontramos esa venta.' });
    if (req.body.version !== existing.version) {
      return res.status(409).json({ error: 'La venta cambió. Actualizá el historial antes de editarla.' });
    }
  }
  const now = new Date().toISOString();
  const entry = { ...sale, id, version: (existing?.version || 0) + 1, created_at: existing?.created_at || now };
  if (existing) entries[index] = entry;
  else entries.push(entry);
  store.write(SALES_FILE, entries);
  res.status(existing ? 200 : 201).json({ id, version: entry.version });
}
app.post('/api/manual-sales/entries', saveManualSale);
app.put('/api/manual-sales/entries/:id', saveManualSale);

app.get('/api/overview', async (req,res) => {
  try {
    const { from,to } = dates(req.query), key = `${from}:${to}`;
    let entry = cache.get(key);
    if (!entry || Date.now() - entry.at > 5 * 60000) {
      if (!pending.has(key)) pending.set(key, (async () => {
        const [account, orders, ads, traffic] = await Promise.all([ml.get('/users/me'), ml.orders(from,to), ml.ads(from,to), ml.visits(from,to)]);
        if (String(account.id) !== String(process.env.ML_USER_ID)) throw new Error('La cuenta conectada no coincide con PÜR.');
        const shipping = await ml.shipping(orders);
        const value = { at: Date.now(), account: account.nickname, orders, ads, shipping, traffic };
        cache.set(key,value); return value;
      })().finally(() => pending.delete(key)));
      entry = await pending.get(key);
    }
    const report = ledger(entry.orders, entry.shipping, entry.ads, settings, from,to);
    res.json({ ...report, ads: entry.ads, traffic: entry.traffic, performance: performance(report, entry.traffic, entry.ads), from,to, account: entry.account, fetched_at: new Date(entry.at).toISOString(),
      expense: settings.period_expenses?.[key] || 0, default_costs: settings.defaults, includes_today: to === arDate(new Date().toISOString()),
      permissions: { can_edit_costs: true },
      note: 'Resultado operativo de órdenes pagadas, por fecha de creación. Antes de impuestos, cargos de Full y gastos fijos que no hayas cargado. Las ventas atribuidas a Ads ya están dentro de las ventas totales.' });
  } catch (e) { console.error('ML dashboard:', e.message); res.status(502).json({ error: e.message }); }
});
app.post('/api/settings', (req,res) => {
  const { products, expense } = req.body;
    const next = { ...settings, products: { ...settings.products }, period_expenses: { ...settings.period_expenses } };
  if (products) {
    if (!Array.isArray(products) || products.length > 100) return res.sendStatus(400);
    for (const p of products) {
      if (!/^ML[A-Z]\d+$/.test(p.id) || !Number.isFinite(p.unit_cost) || p.unit_cost < 0 || p.unit_cost > 100000000) return res.sendStatus(400);
      next.products[p.id] = { unit_cost: p.unit_cost, confirmed: true, updated_at: new Date().toISOString() };
    }
  }
  if (expense) {
    let d; try { d = dates(expense); } catch { return res.sendStatus(400); }
    if (!Number.isFinite(expense.amount) || expense.amount < 0 || expense.amount > 1000000000) return res.sendStatus(400);
    next.period_expenses[`${d.from}:${d.to}`] = expense.amount;
  }
  store.write('settings.json', next); settings = next;
  res.json({ ok: true });
});
app.post('/api/refresh', (req,res) => { cache.clear(); legacyApp.clearCache(); res.json({ ok: true }); });
app.get('/api/mercadolibre', async (req,res) => {
  try {
    const days = req.query.period === 'day' ? 1 : req.query.period === 'month' ? 30 : 7;
    const to = req.query.date_to || arDate(new Date().toISOString());
    const from = req.query.date_from || arDate(new Date(Date.parse(`${to}T03:00:00Z`) - (days-1)*86400000).toISOString());
    const response = await fetch(`http://127.0.0.1:${process.env.PORT || 3000}/api/overview?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`, { headers:{cookie:req.headers.cookie || ''}, signal:AbortSignal.timeout(180000) });
    const d = await response.json();
    if (!response.ok) return res.status(response.status).json(d);
    const s = d.summary, a = d.ads;
    res.json({ period:'custom', date_from:from, date_to:to, fetched_at:d.fetched_at,
      summary:{ revenue:s.revenue, orders:s.orders, avg_ticket:s.orders ? s.revenue/s.orders : null, units_sold:s.units, cogs_calculado:s.cogs, shipping_cost:s.shipping, comisiones_ml:s.fees, cancelled_orders:s.cancelled, total_orders:s.total_orders, profit:s.profit, missing:s.missing, extra:s.extra },
      advertising:{...a,spend:a.cost,revenue:a.total_amount,impressions:a.prints,sales:a.advertising_items_quantity,roas:d.performance.advertising.roas},
      traffic:d.traffic, performance:d.performance, includes_today:d.includes_today,
      sales_chart:{labels:d.daily.map(x=>x.date),revenue:d.daily.map(x=>x.revenue),orders:d.daily.map(x=>x.orders)},
      top_products:d.products.map(p=>({name:p.name,quantity:p.quantity,revenue:p.revenue})),
      recent_orders:d.recent.map(o=>({...o,buyer:'Comprador',units:o.products.reduce((n,p)=>n+p.quantity,0)})) });
  } catch(e) { res.status(502).json({error:e.message}); }
});
app.get('/api/annual-review', (req,res) => {
  const review = store.read('annual-review.json', null);
  if (!review) return res.status(404).json({ error: 'Todavía no hay una revisión anual guardada.' });
  res.json(review);
});
app.post('/api/annual-review', (req,res) => {
  try {
    const review = validateReview(req.body, process.env.ML_USER_ID);
    store.write('annual-review.json', review);
    res.json({ ok: true, totals: review.totals });
  } catch (e) { res.status(400).json({ error: e.message }); }
});
app.post('/api/meta-snapshot', (req,res) => {
  try {
    const snapshot = validateSnapshot(req.body, process.env.META_AD_ACCOUNT);
    store.write('meta-snapshot.json', snapshot);
    legacyApp.clearCache();
    res.json({ok:true,from:snapshot.from,to:snapshot.to,months:snapshot.months});
  } catch(e) { res.status(400).json({error:e.message}); }
});
app.get('/mercadolibre', (req,res) => res.sendFile(path.join(__dirname, 'public/ml.html')));
app.get(['/finanzas', '/finanzas.html', '/finanzas-resumen'], (req, res) => {
  res.set('Content-Security-Policy', [
    "default-src 'none'",
    "script-src 'self'",
    "connect-src 'self'",
    "style-src 'self'",
    "img-src 'self'",
    "font-src 'self'",
    "frame-src 'none'",
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "form-action 'none'"
  ].join('; '));
  res.sendFile(path.join(__dirname, 'public/finanzas.html'));
});
for (const name of ['ml.css','ml.js','ml-metrics.js','ml-metrics.css','ml-questions.js','ml-questions.css','pur-logo.png','dashboard-layout-state.js','dashboard-layout.js','dashboard-layout.css','vendor/sortable.min.js']) app.get(`/${name}`, (req,res) => res.sendFile(path.join(__dirname,'public',name)));
app.use(legacyApp);
app.use((req,res) => res.sendStatus(404));
if (require.main === module) app.listen(process.env.PORT || 3000, '0.0.0.0', () => console.log('PÜR Mercado Libre dashboard ready'));
module.exports = app;
