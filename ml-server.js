require('dotenv').config();
const express = require('express');
const crypto = require('node:crypto');
const path = require('node:path');
const store = require('./lib/store');
const ml = require('./lib/mercadolibre');
const { ledger, arDate } = require('./lib/ledger');
const { performance } = require('./lib/performance');
const { validateReview } = require('./lib/annual-review');
const { validateSnapshot } = require('./lib/meta-recovery');
const { isSaleId, validDate, validateSale, summarizeSales } = require('./lib/manual-sales');
const { equal, serviceAuthorized } = require('./lib/access-credentials');
const { getDevice, mountTeamRoutes } = require('./lib/team-access');
const legacyApp = require('./server');
const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(express.json({ limit: '32kb' }));
app.use(express.urlencoded({ extended: false, limit: '2kb' }));
const password = process.env.DASHBOARD_PASSWORD;
const secret = process.env.SESSION_SECRET;
const teamOnly = process.env.PUR_PRIVATE_ACCESS === '1';
if (!secret || (!teamOnly && !password)) throw new Error('Faltan las variables de acceso del dashboard.');
const attempts = new Map();
function sign(s) { return crypto.createHmac('sha256', secret).update(s).digest('hex'); }
function authenticated(req) {
  if (teamOnly) return req.teamDevice?.role === 'owner';
  const token = (req.headers.cookie || '').split('; ').find(c => c.startsWith('pur_session='))?.slice(12);
  if (!token) return false;
  const [expires, signature] = token.split('.');
  return Number(expires) > Date.now() && equal(signature || '', sign(expires));
}
app.use((req,res,next) => {
  res.set({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY' });
  const origin = req.headers.origin;
  const loginFromEmbeddedBrowser = req.path === '/login' && origin === 'null';
  if (['POST','PUT','DELETE'].includes(req.method) && origin && origin !== `${req.protocol}://${req.get('host')}` && !loginFromEmbeddedBrowser) return res.sendStatus(403);
  next();
});
app.get('/api/health', (req,res) => res.json({ ok: true }));
function accessScreen(file) {
  return (req, res) => {
    res.set('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'none'");
    res.sendFile(path.join(__dirname, 'private-ui', file));
  };
}
mountTeamRoutes(app, { secret, enabled: teamOnly, accessPage: accessScreen('access.html'), teamPage: accessScreen('team.html') });
app.get(['/login', '/ml-login.html'], (req,res) => res.redirect(teamOnly ? '/acceso' : '/'));
app.post('/login', (req,res) => {
  if (teamOnly) return res.status(410).json({ error: 'Abrí tu enlace de acceso para autorizar este navegador.' });
  const json = req.is('application/json');
  const now = Date.now(), ip = req.ip;
  const entry = attempts.get(ip);
  if (entry && now - entry.at < 600000 && entry.count >= 10) return res.status(429).send('Esperá unos minutos para reintentar.');
  if (!equal(String(req.body.password || ''), password)) {
    attempts.set(ip, { at: entry && now - entry.at < 600000 ? entry.at : now, count: entry && now - entry.at < 600000 ? entry.count + 1 : 1 });
    if (json) return res.status(401).json({ error: 'La contraseña de administración es incorrecta.' });
    return res.redirect('/login?error=1');
  }
  attempts.delete(ip);
  const expires = String(now + 30 * 86400000);
  res.cookie('pur_session', `${expires}.${sign(expires)}`, { httpOnly: true, secure: req.secure, sameSite: 'lax', maxAge: 30 * 86400000 });
  if (json) return res.json({ ok: true });
  res.redirect('/');
});
app.use((req,res,next) => {
  // Dashboard viewing is public. Writes and customer CRM data still require
  // the existing maintenance session; refreshing only invalidates read caches.
  const read = req.method === 'GET' || req.method === 'HEAD';
  const crm = /^\/(?:api\/)?crm(?:[/.]|$)/i.test(req.path);
  const salesEntries = /^\/api\/manual-sales\/entries(?:\/|$)/i.test(req.path);
  if (teamOnly) {
    if (read && ['/styles.css', '/team-access.js', '/team-access.css', '/favicon.ico', '/pur-isotipo.png', '/pur-logo.png'].includes(req.path)) return next();
    if (read && req.path === '/api/internal/backup') return next();
    if (read && req.path === '/api/overview' && serviceAuthorized(req, secret, 'jarvis-read')) return next();
    req.teamDevice = getDevice(req, secret);
    if (req.teamDevice?.role === 'owner') return next();
    if (req.teamDevice && ((read && !crm && !['/equipo','/api/internal/backup'].includes(req.path)) ||
      (req.method === 'POST' && (salesEntries || req.path === '/api/refresh' || req.path === '/logout')) ||
      (req.method === 'PUT' && salesEntries))) return next();
    if (req.path.startsWith('/api/')) {
      return res.status(req.teamDevice ? 403 : 401).json({ error: 'Necesitás un navegador autorizado para abrir PÜR.' });
    }
    if (req.teamDevice) return res.sendStatus(403);
    const destination = ['/finanzas', '/mercadolibre'].includes(req.path) ? `?next=${encodeURIComponent(req.path)}` : '';
    return res.redirect('/acceso' + destination);
  }
  if ((read && !crm && !salesEntries) || (req.method === 'POST' && req.path === '/api/refresh')) return next();
  if (authenticated(req)) return next();
  if (req.path.startsWith('/api/')) return res.status(403).json({ error: 'El dashboard permite consultar los datos. Esta acción requiere acceso de administración.' });
  return res.redirect('/');
});
app.get('/api/access', (req,res) => res.json({ can_edit_costs: authenticated(req), can_view_crm: authenticated(req), can_manage_team: teamOnly && authenticated(req) }));
app.post('/logout', (req,res) => {
  res.clearCookie(teamOnly ? 'pur_team' : 'pur_session');
  res.redirect(teamOnly ? '/acceso' : '/');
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

const salesFile = 'manual-sales.json';
app.get('/api/internal/backup', (req, res) => {
  if (!serviceAuthorized(req, secret, 'dashboard-backup')) return res.sendStatus(403);
  res.json({
    version: 1,
    captured_at: new Date().toISOString(),
    commit: process.env.RAILWAY_GIT_COMMIT_SHA || null,
    data: {
      'manual-sales.json': store.read(salesFile, []),
      'settings.json': settings,
      'annual-review.json': store.read('annual-review.json', null),
      'meta-snapshot.json': store.read('meta-snapshot.json', null)
    }
  });
});
app.get('/api/manual-sales/summary', (req, res) => {
  let range;
  try { range = dates(req.query); }
  catch (error) { return res.status(400).json({ error: error.message }); }
  const entries = store.read(salesFile, []);
  res.json({ ...range, channels: summarizeSales(entries, range.from, range.to) });
});

app.get('/api/manual-sales/entries', (req, res) => {
  let range;
  try { range = dates(req.query); }
  catch (error) { return res.status(400).json({ error: error.message }); }
  const entries = store.read(salesFile, [])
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
  const entries = store.read(salesFile, []);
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
  store.write(salesFile, entries);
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
      permissions: { can_edit_costs: authenticated(req) },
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
app.get(['/finanzas', '/finanzas.html'], (req, res) => {
  res.set('Content-Security-Policy', [
    "default-src 'none'",
    "style-src 'self'",
    "img-src 'self'",
    'frame-src https://pur-control-production.up.railway.app',
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "form-action 'none'"
  ].join('; '));
  res.sendFile(path.join(__dirname, 'public/finanzas.html'));
});
for (const name of ['ml.css','ml.js','ml-metrics.js','ml-metrics.css','pur-logo.png','dashboard-layout-state.js','dashboard-layout.js','dashboard-layout.css','vendor/sortable.min.js']) app.get(`/${name}`, (req,res) => res.sendFile(path.join(__dirname,'public',name)));
app.use(legacyApp);
app.use((req,res) => res.sendStatus(404));
if (require.main === module) app.listen(process.env.PORT || 3000, '0.0.0.0', () => console.log('PÜR Mercado Libre dashboard ready'));
module.exports = app;
