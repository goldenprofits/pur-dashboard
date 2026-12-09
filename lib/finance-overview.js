const { createHash } = require('node:crypto');
const store = require('./store');
const { arDate } = require('./ledger');
const { HISTORY_FILE, validateHistory, reconcileHistory, appendExpenses } = require('./finance-history');
const { SALES_FILE, wholesaleFinance } = require('./manual-sales');

const { REGISTER_FILE, readRegister, applyRegister, validateMovement, validateInvestment, validateSettings,
  checkDate, requiredText } = require('./finance-register');

const { stockReport, applyStockAction } = require('./finance-stock');
const { pendingReceivables, applyReceivable } = require('./finance-receivables');

const SESSION_FILE = 'finance-read-session.json';
const CACHE_MS = 120000;
const REQUEST_LIMIT = 1000;
const PERIODS = new Set(['day', 'week', 'month', 'quarter', 'year', 'previous-year', 'all']);

function amount(value) {
  if (value === null || value === undefined || value === '' || !Number.isFinite(Number(value))) {
    throw new Error('Importe sin informar.');
  }
  return Number(value);
}

const currencyTotals = () => ({ ars: 0, usd: 0, missing: { ars: 0, usd: 0 } });
const knownTotals = ({ ars, usd }) => ({ ars, usd });

function addAmounts(totals, amounts) {
  for (const currency of ['ars', 'usd']) {
    if (amounts[currency] === null) totals.missing[currency]++;
    else totals[currency] += amounts[currency];
  }
}

function rollup(data, period, cycleId, today, includeDetails = false) {
  const year = today.slice(0, 4);
  const previousYear = Number(year) - 1;
  const week = new Date(Date.parse(today + 'T00:00:00Z') - 6 * 86400000).toISOString().slice(0, 10);
  const quarterMonth = 1 + Math.floor((Number(today.slice(5, 7)) - 1) / 3) * 3;
  const start = { day: today, week, month: today.slice(0, 7) + '-01',
    quarter: `${year}-${String(quarterMonth).padStart(2, '0')}-01`, year: year + '-01-01',
    'previous-year': previousYear + '-01-01', all: '' }[period];
  const end = period === 'previous-year' ? previousYear + '-12-31' : today;
  const monthly = ['year', 'previous-year', 'all'].includes(period);
  const cycleIndex = data.cycles.findIndex(cycle => cycle.id === cycleId);
  const cycleStart = data.cycles[cycleIndex]?.fecha_inicio;
  const cycleEnd = cycleIndex < 0 ? null : data.cycles[cycleIndex + 1]?.fecha_inicio;
  const inScope = date => date >= start && date <= end && (!cycleStart || date >= cycleStart) && (!cycleEnd || date < cycleEnd);
  const sums = { income: currencyTotals(), expense: currencyTotals() };
  const daily = { income: currencyTotals(), expense: currencyTotals() };
  const byCategory = new Map();
  const byDate = new Map();
  const byDay = new Map();
  const todayInCycle = (!cycleStart || today >= cycleStart) && (!cycleEnd || today < cycleEnd);
  const entries = [];
  let first = null, last = null;
  let movements = 0;
  for (const row of data.transactions) {
    if (row.type === 'exchange') {
      if (!inScope(row.date)) continue;
      if (includeDetails) entries.push({ id: row.register_id, type: row.type, date: row.date,
        category: row.categories.name, ars: row.amount_ars, usd: row.amount_usd, exchange_rate: row.exchange_rate,
        note: row.note, editable: true });
      movements++;
      continue;
    }
    if (!['income', 'expense'].includes(row.type)) continue;
    if (!inScope(row.date) && !(row.date === today && todayInCycle)) continue;
    const ars = row.amount_ars === null ? null : amount(row.amount_ars);
    const usd = row.amount_usd === null ? null : amount(row.amount_usd);
    const amounts = { ars, usd };
    if (row.date === today && todayInCycle) addAmounts(daily[row.type], amounts);
    if (!inScope(row.date)) continue;
    addAmounts(sums[row.type], amounts);
    const category = row.categories?.name || 'Sin categoría';
    const key = row.type + ':' + category;
    const detail = byCategory.get(key) || { name: category, type: row.type, ...currencyTotals() };
    addAmounts(detail, amounts);
    byCategory.set(key, detail);
    const day = monthly ? row.date.slice(0, 7) : row.date;
    const total = byDate.get(day) || { date: day, income: currencyTotals(), expense: currencyTotals() };
    addAmounts(total[row.type], amounts);
    byDate.set(day, total);
    const dayTotal = byDay.get(row.date) || { date: row.date, income: currencyTotals(), expense: currencyTotals() };
    addAmounts(dayTotal[row.type], amounts);
    byDay.set(row.date, dayTotal);
    if (first === null || row.date < first) first = row.date;
    if (last === null || row.date > last) last = row.date;
    if (includeDetails) entries.push({ id: row.register_id, date: row.date, type: row.type, category, ars, usd,
      currency: row.currency || (ars === null ? 'usd' : 'ars'), note: row.note || '', editable: !row.stock_collection,
      ...(row.payer ? { payer: row.payer } : {}) });
    movements++;
  }
  const sales = (data.manualSales || []).filter(row => row.active !== false && inScope(row.date));
  const activeInvestments = data.investments.filter(item => item.activa !== false);
  const missing = { income: sums.income.missing, expense: sums.expense.missing };
  const net = currency => missing.income[currency] || missing.expense[currency]
    ? null : sums.income[currency] - sums.expense[currency];
  const result = { ars: net('ars'), usd: net('usd') };
  const series = buckets => [...buckets.values()].sort((a, b) => a.date.localeCompare(b.date)).map(row => ({
    date: row.date, income: row.income.ars, expense: row.expense.ars,
    income_usd: row.income.usd, expense_usd: row.expense.usd,
    missing: { income: row.income.missing, expense: row.expense.missing }
  }));
  return {
    updated_at: data.updated_at,
    period, today, cycle: data.cycles[cycleIndex]?.id || null,
    cycles: data.cycles,
    income: knownTotals(sums.income), expense: knownTotals(sums.expense), result, daily, currency_missing: missing,
    margin: result.ars !== null && sums.income.ars > 0 ? result.ars / sums.income.ars * 100 : null,
    investment: activeInvestments.reduce((sum, row) => sum + amount(row.monto_invertido), 0),
    active_investments: activeInvestments.length,
    investment_return: {
      month: activeInvestments.reduce((sum, row) => sum + Number(row.monto_invertido) * Number(row.retorno_mensual_pct || 0) / 100, 0),
      year: activeInvestments.reduce((sum, row) => sum + Number(row.monto_invertido) * Number(row.retorno_anual_pct || 0) / 100, 0)
    },
    stock: data.stock ?? null, movements,
    coverage: { from: first, to: last },
    wholesale: wholesaleFinance(data.manualSales || [], data.transactions, today, inScope, includeDetails),
    categories: [...byCategory.values()].sort((a, b) => b.ars - a.ars || b.usd - a.usd)
      .map(row => ({ name: row.name, type: row.type, amount: row.ars, amount_usd: row.usd, missing: row.missing })),
    trend: series(byDate), chart_days: series(includeDetails ? byDay : byDate),
    ...(includeDetails ? {
      entries: entries.sort((a, b) => b.date.localeCompare(a.date)),
      product_sales: sales.filter(row => Array.isArray(row.items) && row.items.length).map(row => ({
        channel: row.channel, customer: row.customer, seller: '', revenue: row.revenue_cents / 100,
        cost: row.cost_cents == null ? null : row.cost_cents / 100,
        items: row.items.map(item => ({ product: item.product, units: item.units, price: item.unit_price_cents == null ? null : item.unit_price_cents / 100 }))
      })).concat((data.logistics?.sales || []).filter(row => inScope(row.date)).map(row => {
        const name = id => data.logistics.contacts.find(item => item.id === id)?.name || '';
        const gross = row.items.reduce((sum, item) => sum + item.price * item.units, 0);
        return { channel: 'stock', customer: name(row.customer), seller: name(row.seller), revenue: row.total, cost: null,
          items: row.items.map(item => ({
            product: data.logistics.products.find(product => product.id === item.product)?.name || 'Producto sin nombre',
            units: item.units,
            price: item.price * row.total / gross,
            cost: item.cost === null ? null : item.cost * item.units + item.price * item.units / gross * (row.commission + row.commercial)
          })) };
      })),
      investment_entries: data.investments.map(row => ({
        id: row.register_id, name: row.nombre, date: row.fecha_inicio, amount: amount(row.monto_invertido),
        active: row.activa, note: row.nota || '', monthly_rate: row.retorno_mensual_pct, annual_rate: row.retorno_anual_pct
      }))
    } : {})
  };
}

function createFinanceOverview(env, fetcher = fetch) {
  let session, refreshPending, data, loadPending, failedAt;
  const project = env.PUR_FINANCE_URL;
  const apiKey = env.PUR_FINANCE_API_KEY;
  const initial = env.PUR_FINANCE_REFRESH_TOKEN;

  async function api(path, options = {}) {
    const response = await fetcher(project + path, {
      ...options,
      headers: { apikey: apiKey, ...options.headers },
      redirect: 'error',
      signal: AbortSignal.timeout(18000)
    });
    if (!response.ok) throw new Error(`PÜR Control respondió HTTP ${response.status}.`);
    return response.json();
  }

  async function accessToken() {
    if (!session) {
      const source = initial ? createHash('sha256').update(initial).digest('hex') : null;
      const saved = store.read(SESSION_FILE, null);
      session = saved?.source && saved.refresh_token && (!source || saved.source === source)
        ? saved : { source, refresh_token: initial };
    }
    if (!session.refresh_token) throw new Error('Falta la sesión de lectura de PÜR Control.');
    if (session.access_token && session.expires_at > Date.now() + 60000) return session.access_token;
    refreshPending ??= (async () => {
      const auth = await api('/auth/v1/token?grant_type=refresh_token', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: session.refresh_token })
      });
      if (!auth.access_token || !auth.refresh_token || !Number.isFinite(auth.expires_in)) {
        throw new Error('PÜR Control no devolvió una sesión válida.');
      }
      const renewed = { source: session.source, access_token: auth.access_token, refresh_token: auth.refresh_token,
        expires_at: Date.now() + auth.expires_in * 1000 };
      store.write(SESSION_FILE, renewed);
      session = renewed;
      return session.access_token;
    })().finally(() => { refreshPending = null; });
    return refreshPending;
  }

  async function rows(table, query, token) {
    const all = [];
    for (let offset = 0; ; offset += REQUEST_LIMIT) {
      const params = new URLSearchParams({ ...query, limit: REQUEST_LIMIT, offset });
      const batch = await api(`/rest/v1/${table}?${params}`, { headers: { Authorization: `Bearer ${token}` } });
      if (!Array.isArray(batch)) throw new Error('PÜR Control no devolvió una lista válida.');
      all.push(...batch);
      if (batch.length < REQUEST_LIMIT) return all;
    }
  }

  async function load() {
    if (!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(project || '') || !apiKey) {
      throw new Error('Falta conectar el origen de PÜR Control.');
    }
    const token = await accessToken();
    const [transactions, investments, cycles, stock] = await Promise.all([
      rows('transactions', { select: 'id,date,type,amount_ars,amount_usd,note,categories(name)', order: 'date.desc,id.asc' }, token),
      rows('inversiones', {
        select: 'id,nombre,fecha_inicio,monto_invertido,activa,retorno_mensual_pct,retorno_anual_pct',
        order: 'fecha_inicio.desc,id.asc'
      }, token),
      rows('ciclos', { select: 'id,nombre,fecha_inicio', order: 'fecha_inicio.asc,id.asc' }, token),
      stockTotals(token).catch(() => null)
    ]);
    return { transactions, investments, cycles, stock, updated_at: new Date().toISOString() };
  }

  async function stockTotals(token) {
    const [products, balances] = await Promise.all([
      rows('stock_products', { select: 'id,name,variant', active: 'eq.true', order: 'name.asc,variant.asc,id.asc' }, token),
      rows('stock_balances', { select: 'product_id,quantity', order: 'id.asc' }, token)
    ]);
    const byProduct = new Map();
    for (const row of balances) {
      byProduct.set(row.product_id, (byProduct.get(row.product_id) || 0) + amount(row.quantity));
    }
    return products.map(row => ({ name: row.name, variant: row.variant, units: byProduct.get(row.id) || 0 }));
  }

  async function currentData(force = false) {
    if (force || !data || Date.now() - Date.parse(data.updated_at) >= CACHE_MS) {
      if (failedAt && Date.now() - failedAt < 30000) {
        if (!data) throw new Error('PÜR Control no está disponible.');
      } else {
        loadPending ??= load().then(result => { data = result; failedAt = null; }).catch(error => {
          failedAt = Date.now();
          if (!data) throw error;
        }).finally(() => { loadPending = null; });
        await loadPending;
      }
    }
    return data;
  }

  const today = () => arDate(new Date().toISOString());

  async function baseReport(force = false) {
    const history = store.read(HISTORY_FILE, null);
    try {
      const current = await currentData(force);
      return { data: history ? reconcileHistory(current, history).data : current, stale: Boolean(failedAt) };
    } catch (error) {
      if (!history) throw error;
      return { data: { ...history, updated_at: history.saved_at }, stale: true };
    }
  }

  async function overview(query = {}, includeDetails = false) {
    const period = PERIODS.has(query.period) ? query.period : 'month';
    const base = await baseReport(query.reload === '1' && includeDetails);
    const register = readRegister();
    const current = applyRegister(base.data, register);
    const requested = query.cycle;
    const cycle = requested === 'all' ? null
      : requested === undefined ? current.cycles.at(-1)?.id ?? null
        : current.cycles.find(item => item.id === requested)?.id ?? null;
    const logistics = includeDetails && ['margin','stock'].includes(query.view) ? stockReport(current.stock, register.stock) : null;
    return {
      ...rollup({ ...current, logistics, manualSales: store.read(SALES_FILE, []) }, period, cycle, today(), includeDetails),
      stale: base.stale,
      permissions: { edit: includeDetails },
      ...(includeDetails ? {
        settings: register.settings,
        ...(query.view === 'receivables' ? { receivables: pendingReceivables(register) } : {}),
        ...(query.view === 'stock' ? { logistics } : {})
      } : {})
    };
  }

  overview.writeStock = async input => {
    const base = ['full-count', 'location', 'location-archive'].includes(input?.kind) ? null : await baseReport();
    const register = readRegister();
    const result = applyStockAction(register, base?.data.stock, input, today());
    store.write(REGISTER_FILE, register);
    return result;
  };

  overview.saveSettings = input => {
    const register = readRegister();
    register.settings = validateSettings({ ...register.settings, ...input });
    store.write(REGISTER_FILE, register);
    return register.settings;
  };

  overview.writeReceivable = (action, id, input) => {
    const register = readRegister();
    const result = applyReceivable(register, action, id, input, today());
    store.write(REGISTER_FILE, register);
    return result;
  };

  overview.writeEntry = async (kind, method, id, input) => {
    const base = await baseReport();
    const register = readRegister();
    const current = applyRegister(base.data, register);
    const rows = { movements: current.transactions, investments: current.investments, cycles: current.cycles }[kind];
    const existing = rows.find(row => (row.register_id || row.id) === id);
    if (method !== 'POST' && !existing) throw Object.assign(new Error('No se encontró el registro.'), { status: 404 });
    if (existing?.stock_collection) throw new Error('Este ingreso está asociado a una cobranza de Stock y Logística.');
    if (method === 'POST') {
      if (typeof input?.id !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(input.id)) {
        throw new Error('El registro necesita un identificador válido.');
      }
      id = 'local:' + input.id;
      if (Object.hasOwn(register[kind], id)) return { id };
    }
    let row = null;
    if (method !== 'DELETE') {
      if (kind === 'movements') row = validateMovement(input, today(), register.settings, existing);
      if (kind === 'investments') row = validateInvestment(input, today());
      if (kind === 'cycles') {
        row = { id, nombre: requiredText(input?.name, 80, 'Ingresá el nombre del ciclo.'),
          fecha_inicio: checkDate(input.date, today()) };
        if (rows.some(item => item.id !== id && item.fecha_inicio === row.fecha_inicio)) {
          throw new Error('Ya hay un ciclo que empieza en esa fecha.');
        }
      }
    }
    register[kind][id] = row;
    store.write(REGISTER_FILE, register);
    return { id };
  };

  overview.importHistory = async (input, dryRun) => {
    const snapshot = validateHistory(input, arDate(new Date().toISOString()));
    const current = await currentData();
    if (failedAt) throw new Error('La base actual no está disponible para conciliar.');
    const result = reconcileHistory(current, snapshot);
    const { movements } = result.audit;
    if (!dryRun) {
      if (movements.original_only && movements.current_only_through_cutoff) {
        throw new Error('Hay movimientos superpuestos que requieren conciliación.');
      }
      if (!movements.matched) throw new Error('El historial no coincide con la cuenta actual.');
      const previous = store.read(HISTORY_FILE, null);
      const incomingRefs = new Set(result.snapshot.transactions.map(row => row.source_ref));
      const retained = (previous?.transactions || []).filter(row => row.source_ref && !incomingRefs.has(row.source_ref));
      const transactions = result.snapshot.transactions.concat(retained);
      const dates = transactions.map(row => row.date).sort();
      store.write(HISTORY_FILE, { ...result.snapshot, transactions, cycles: result.data.cycles,
        from: dates[0], to: dates.at(-1), saved_at: new Date().toISOString() });
    }
    return { ...result.audit, from: snapshot.from, to: snapshot.to, saved: !dryRun };
  };

  overview.importExpenses = async (input, dryRun) => {
    const live = await currentData();
    if (failedAt) throw new Error('La base actual no está disponible para conciliar.');
    const history = store.read(HISTORY_FILE, null);
    if (!history) throw new Error('Falta el historial financiero original.');
    const result = appendExpenses(history, live, input?.transactions, arDate(new Date().toISOString()));
    if (!dryRun && result.audit.new_entries) {
      store.write(HISTORY_FILE, { ...result.snapshot, saved_at: new Date().toISOString() });
    }
    return { ...result.audit, saved: !dryRun };
  };

  return overview;
}

module.exports = { createFinanceOverview, rollup };
