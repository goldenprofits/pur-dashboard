const { arDate } = require('./ledger');

const SALES_FILE = 'manual-sales.json';
const channels = ['wholesale', 'direct'];
const isSaleId = value => typeof value === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value);

function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

function requiredText(value, max, message) {
  if (typeof value !== 'string' || !value.trim() || value.length > max) throw new Error(message);
  return value.trim();
}

function cents(value, message) {
  const rounded = Math.round(value * 100);
  if (!Number.isFinite(value) || value < 0 || value > 1_000_000_000 ||
      Math.abs(value * 100 - rounded) > 0.0001) throw new Error(message);
  return rounded;
}

function validateSale(input) {
  if (!input || !channels.includes(input.channel)) throw new Error('Elegí un canal de venta.');
  if (!validDate(input.date) || input.date > arDate(new Date().toISOString())) {
    throw new Error('Elegí una fecha válida que no sea futura.');
  }
  const customer = requiredText(input.customer, 120, 'Ingresá el nombre del cliente o comercio.');
  if (!Array.isArray(input.items) || input.items.length < 1 || input.items.length > 30) {
    throw new Error('Agregá entre 1 y 30 productos.');
  }
  const items = input.items.map(item => {
    const product = requiredText(item?.product, 120, 'Ingresá el nombre de cada producto.');
    const units = item.units;
    if (!Number.isInteger(units) || units < 1 || units > 100_000) {
      throw new Error('Ingresá una cantidad entera de unidades entre 1 y 100.000.');
    }
    if (item.unit_price == null) return { product, units };
    return { product, units, unit_price_cents: cents(item.unit_price, 'Ingresá un precio unitario válido en pesos.') };
  });
  const revenue_cents = cents(input.revenue, 'Ingresá un importe total válido en pesos.');
  if (revenue_cents === 0) throw new Error('El total de la venta debe ser mayor a cero.');
  const cost_cents = input.cost == null ? null : cents(input.cost, 'Ingresá un costo total válido en pesos.');
  return { date: input.date, channel: input.channel, customer, items, revenue_cents, cost_cents, active: input.active !== false };
}

function summarizeSales(entries, from, to) {
  return Object.fromEntries(channels.map(channel => {
    let revenue = 0, costs = 0, units = 0, orders = 0, missing_costs = 0;
    for (const sale of entries) {
      if (!sale.active || sale.channel !== channel || sale.date < from || sale.date > to) continue;
      orders++;
      units += sale.items.reduce((sum, item) => sum + item.units, 0);
      revenue += sale.revenue_cents;
      if (sale.cost_cents === null) missing_costs++;
      else costs += sale.cost_cents;
    }
    return [channel, { revenue: revenue / 100, units, orders, profit: missing_costs ? null : (revenue - costs) / 100, missing_costs }];
  }));
}

function wholesaleFinance(entries, transactions, today, inScope, includeDetails) {
  const sales = entries.filter(sale => sale.active && sale.channel === 'wholesale' && sale.date <= today);
  const countByAmount = new Map();
  for (const sale of sales) {
    countByAmount.set(sale.revenue_cents, (countByAmount.get(sale.revenue_cents) || 0) + 1);
  }
  const incomeDates = new Map();
  for (const row of transactions) {
    if (row.type !== 'income' || row.date > today ||
        row.categories?.name?.trim().toLowerCase() !== 'venta mayorista') continue;
    const total = Math.round(Number(row.amount_ars) * 100);
    const dates = incomeDates.get(total) || [];
    dates.push(row.date);
    incomeDates.set(total, dates);
  }
  const selected = sales.filter(sale => inScope(sale.date)).sort((a, b) => b.date.localeCompare(a.date));
  const summary = summarizeSales(selected, '', today).wholesale;
  let matched = 0;
  let pendingCents = 0;
  const details = selected.map(sale => {
    const dates = (incomeDates.get(sale.revenue_cents) || []).filter(date => date >= sale.date);
    const incomeDate = countByAmount.get(sale.revenue_cents) === 1 && dates.length === 1 ? dates[0] : null;
    if (incomeDate) matched++;
    else pendingCents += sale.revenue_cents;
    return { date: sale.date, customer: sale.customer, items: sale.items,
      revenue: sale.revenue_cents / 100, income_date: incomeDate };
  });
  return { ...summary, matched, pending: summary.orders - matched, pending_amount: pendingCents / 100,
    ...(includeDetails ? { entries: details } : {}) };
}

function wholesaleClients(entries, logistics) {
  const keyFor = name => name.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('es-AR')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const clients = new Map();
  const aliases = new Map();
  const products = new Map(logistics.products.map(product => [product.id, product.name]));
  const logged = new Map();
  function addClient(name) {
    const key = keyFor(name) || name;
    if (!clients.has(key)) clients.set(key, { key, name, orders: [], revenue_cents: 0, units: 0 });
    return clients.get(key);
  }
  function addOrder(client, order) {
    client.orders.push(order);
    client.revenue_cents += order.revenue_cents;
    client.units += order.items.reduce((units, item) => units + item.units, 0);
  }
  function signature(client, order) {
    const items = order.items.map(item => [keyFor(item.product), item.units]).sort((a, b) =>
      a[0].localeCompare(b[0]) || a[1] - b[1]);
    return JSON.stringify([client.key, order.date, order.revenue_cents, items]);
  }
  for (const contact of logistics.contacts) {
    if (contact.role === 'vendedor') continue;
    aliases.set(contact.id, addClient(contact.name));
  }
  for (const sale of entries) {
    if (sale.active === false || sale.channel !== 'wholesale' || !sale.customer) continue;
    const client = addClient(sale.customer);
    const order = { id: sale.id, date: sale.date, items: sale.items, revenue_cents: sale.revenue_cents, source: 'manual' };
    addOrder(client, order);
    const key = signature(client, order);
    logged.set(key, (logged.get(key) || 0) + 1);
  }
  for (const sale of logistics.sales) {
    const client = aliases.get(sale.customer);
    if (!client) continue;
    const order = { id: sale.id, date: sale.date, revenue_cents: Math.round(sale.total * 100), source: 'stock',
      items: sale.items.map(item => ({ product: products.get(item.product) || 'Producto sin nombre', units: item.units })) };
    const key = signature(client, order);
    const duplicates = logged.get(key) || 0;
    if (duplicates) logged.set(key, duplicates - 1);
    else addOrder(client, order);
  }
  return [...clients.values()].sort((a, b) => a.name.localeCompare(b.name, 'es-AR')).map(client => ({
    ...client, orders: client.orders.sort((a, b) => b.date.localeCompare(a.date))
  }));
}

module.exports = { SALES_FILE, isSaleId, validDate, validateSale, summarizeSales, wholesaleFinance, wholesaleClients };
