const { createHash } = require('node:crypto');
const store = require('./store');
const { arDate } = require('./ledger');

const SESSION_FILE = 'finance-read-session.json';
const CACHE_MS = 120000;
const REQUEST_LIMIT = 1000;
const PERIODS = new Set(['day', 'month', 'year', 'all']);

function amount(value) {
  if (value === null || value === undefined || value === '' || !Number.isFinite(Number(value))) {
    throw new Error('Importe sin informar.');
  }
  return Number(value);
}

function rollup(data, period, cycleId, today) {
  const start = { day: today, month: today.slice(0, 7) + '-01', year: today.slice(0, 4) + '-01', all: '' }[period];
  const cycleIndex = data.cycles.findIndex(cycle => cycle.id === cycleId);
  const cycleStart = data.cycles[cycleIndex]?.fecha_inicio;
  const cycleEnd = cycleIndex < 0 ? null : data.cycles[cycleIndex + 1]?.fecha_inicio;
  const sums = { income: { ars: 0, usd: 0 }, expense: { ars: 0, usd: 0 } };
  const byCategory = new Map();
  const byDate = new Map();
  let movements = 0;
  for (const row of data.transactions) {
    if (row.date < start || row.date > today || (cycleStart && row.date < cycleStart) ||
      (cycleEnd && row.date >= cycleEnd)) continue;
    if (!['income', 'expense'].includes(row.type)) continue;
    const ars = amount(row.amount_ars);
    sums[row.type].ars += ars;
    sums[row.type].usd += amount(row.amount_usd);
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
    income: sums.income, expense: sums.expense, result,
    margin: sums.income.ars > 0 ? result.ars / sums.income.ars * 100 : null,
    investment: data.investments.reduce((sum, row) => sum + amount(row.monto_invertido), 0),
    active_investments: data.investments.length, movements,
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
    const source = createHash('sha256').update(initial).digest('hex');
    if (!session) {
      const saved = store.read(SESSION_FILE, null);
      session = saved?.source === source ? saved : { source, refresh_token: initial };
    }
    if (session.access_token && session.expires_at > Date.now() + 60000) return session.access_token;
    refreshPending ??= (async () => {
      const auth = await api('/auth/v1/token?grant_type=refresh_token', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: session.refresh_token })
      });
      if (!auth.access_token || !auth.refresh_token || !Number.isFinite(auth.expires_in)) {
        throw new Error('PÜR Control no devolvió una sesión válida.');
      }
      const renewed = { source, access_token: auth.access_token, refresh_token: auth.refresh_token,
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
    if (!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(project || '') || !apiKey || !initial) {
      throw new Error('Falta conectar el origen de PÜR Control.');
    }
    const token = await accessToken();
    const [transactions, investments, cycles] = await Promise.all([
      rows('transactions', { select: 'date,type,amount_ars,amount_usd,categories(name)', order: 'date.desc,id.asc' }, token),
      rows('inversiones', { select: 'monto_invertido', activa: 'eq.true', order: 'id.asc' }, token),
      rows('ciclos', { select: 'id,nombre,fecha_inicio', order: 'fecha_inicio.asc,id.asc' }, token)
    ]);
    return { transactions, investments, cycles, updated_at: new Date().toISOString() };
  }

  return async function overview(query = {}) {
    const period = PERIODS.has(query.period) ? query.period : 'month';
    const cycle = typeof query.cycle === 'string' && query.cycle.length <= 36 ? query.cycle : null;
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
    return { ...rollup(data, period, cycle, arDate(new Date().toISOString())), stale: Boolean(failedAt) };
  };
}

module.exports = { createFinanceOverview, rollup };
