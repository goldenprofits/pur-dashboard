const { arDate } = require('./ledger');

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
    return { product, units };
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

module.exports = { isSaleId, validDate, validateSale, summarizeSales };
