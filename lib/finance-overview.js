const { createHash } = require('node:crypto');
const store = require('./store');
const { arDate } = require('./ledger');

const SESSION_FILE = 'finance-read-session.json';
const CACHE_MS = 120000;
const REQUEST_LIMIT = 1000;
const PERIODS = new Set(['day', 'week', 'month', 'quarter', 'year', 'all']);

function amount(value) {
  if (value === null || value === undefined || value === '' || !Number.isFinite(Number(value))) {
    throw new Error('Importe sin informar.');
  }
  return Number(value);
}

function rollup(data, period, cycleId, today) {
  const year = today.slice(0, 4);
  const week = new Date(Date.parse(today + 'T00:00:00Z') - 6 * 86400000).toISOString().slice(0, 10);
  const quarterMonth = 1 + Math.floor((Number(today.slice(5, 7)) - 1) / 3) * 3;
  const start = { day: today, week, month: today.slice(0, 7) + '-01',
    quarter: `${year}-${String(quarterMonth).padStart(2, '0')}-01`, year: year + '-01-01', all: '' }[period];
  const cycleIndex = data.cycles.findIndex(cycle => cycle.id === cycleId);
  const cycleStart = data.cycles[cycleIndex]?.fecha_inicio;
  const cycleEnd = cycleIndex < 0 ? null : data.cycles[cycleIndex + 1]?.fecha_inicio;
  const sums = { income: { ars: 0, usd: 0 }, expense: { ars: 0, usd: 0 } };
  const daily = { income: { ars: 0, usd: 0 }, expense: { ars: 0, usd: 0 } };
  const byCategory = new Map();
  const byDate = new Map();
  let movements = 0;
  for (const row of data.transactions) {
    if (row.date < start || row.date > today || (cycleStart && row.date < cycleStart) ||
      (cycleEnd && row.date >= cycleEnd)) continue;
    if (!['income', 'expense'].includes(row.type)) continue;
    const ars = amount(row.amount_ars);
    const usd = amount(row.amount_usd);
    sums[row.type].ars += ars;
    sums[row.type].usd += usd;
    if (row.date === today) {
      daily[row.type].ars += ars;
      daily[row.type].usd += usd;
    }
    const category = row.categories?.name || 'Sin categoría';
    const key = row.type + ':' + category;
    const detail = byCategory.get(key) || { name: category, type: row.type, amount: 0 };
    detail.amount += ars;
    byCategory.set(key, detail);
    const day = period === 'year' || period === 'all' ? row.date.slice(0, 7) : row.date;
    const total = byDate.get(day) || { date: day, income: 0, expense: 0 };
    total[row.type] += ars;
    byDate.set(day, total);
    movements++;
  }
  const result = { ars: sums.income.ars - sums.expense.ars, usd: sums.income.usd - sums.expense.usd };
  return {
    updated_at: data.updated_at,
    period, today, cycle: data.cycles[cycleIndex]?.id || null,
    cycles: data.cycles,
    income: sums.income, expense: sums.expense, result, daily,
    margin: sums.income.ars > 0 ? result.ars / sums.income.ars * 100 : null,
    investment: data.investments.reduce((sum, row) => sum + amount(row.monto_invertido), 0),
    active_investments: data.investments.length, stock: data.stock ?? null, movements,
    categories: [...byCategory.values()].sort((a, b) => b.amount - a.amount),
    trend: [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date))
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
      rows('transactions', { select: 'date,type,amount_ars,amount_usd,categories(name)', order: 'date.desc,id.asc' }, token),
      rows('inversiones', { select: 'monto_invertido', activa: 'eq.true', order: 'id.asc' }, token),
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

  return async function overview(query = {}) {
    const period = PERIODS.has(query.period) ? query.period : 'month';
    if (!data || Date.now() - Date.parse(data.updated_at) >= CACHE_MS) {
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
    const requested = query.cycle;
    const cycle = requested === 'all' ? null
      : data.cycles.find(item => item.id === requested)?.id ?? data.cycles.at(-1)?.id ?? null;
    return { ...rollup(data, period, cycle, arDate(new Date().toISOString())), stale: Boolean(failedAt) };
  };
}

module.exports = { createFinanceOverview, rollup };
