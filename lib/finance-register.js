const { createHash } = require('node:crypto');
const store = require('./store');
const { validDate } = require('./manual-sales');

const REGISTER_FILE = 'finance-register.json';
const category = (type, name, icon) => ({ type, name, icon, active: true });
const MERCADO_PAGO = category('income', 'Mercado Pago', '💳');
const DEFAULT_CATEGORIES = [
  ...[
    ['BBVA', '🏦'], ['Ventas Particulares', '💬'], ['Mercado Libre', '🛒'],
    ['Tienda Nube', '🏪'], ['Venta Mayorista', '🤝']
  ].map(([name, icon]) => category('income', name, icon)),
  MERCADO_PAGO,
  ...[
    ['Devoluciones Stock', '↩'], ['Envíos', '📦'], ['ADS (Publicidad)', '📣'], ['Wigy', '📱'],
    ['Mercado Libre', '🛒'], ['Tienda Nube', '🏪'], ['Apps y Verificaciones', '📱'],
    ['Devoluciones y Reclamos ML', '📌'], ['Papeles China', '📄'], ['Bolsas y Material Dev', '🛍️'],
    ['Reinversión', '🔁'], ['Alerti', '💬'], ['Dominio', '📌'], ['UGC', '👱🏻'], ['VEP', '🏛️'],
    ['Contador', '🧮'], ['Diseñador', '🎨'], ['Retiro de capital o ganancia', '💸']
  ].map(([name, icon]) => category('expense', name, icon))
];

function readRegister() {
  const register = store.read(REGISTER_FILE, {
    movements: {}, investments: {}, settings: { exchange_rate: 1590, goal: '100.000 dólares', categories: DEFAULT_CATEGORIES },
    cycles: {}
  });
  const categories = register.settings.categories;
  if (!categories.some(row => row.type === 'income' && row.name.toLocaleLowerCase('es-AR') === 'mercado pago')) {
    register.settings = { ...register.settings, categories: [...categories, MERCADO_PAGO] };
  }
  return register;
}

function overlay(rows, changes, namespace, fingerprint) {
  const counts = new Map();
  const indexed = new Map();
  for (const row of rows) {
    const key = row.source_ref || row.live_id || row.id || createHash('sha256').update(JSON.stringify(fingerprint(row))).digest('hex');
    const occurrence = counts.get(key) || 0;
    counts.set(key, occurrence + 1);
    indexed.set(namespace + ':' + key + ':' + occurrence, row);
  }
  for (const [id, row] of Object.entries(changes)) {
    if (row === null) indexed.delete(id);
    else indexed.set(id, row);
  }
  return Array.from(indexed, ([id, row]) => ({ ...row, register_id: id }));
}

function applyRegister(data, register) {
  return {
    ...data,
    transactions: overlay(data.transactions, register.movements, 'history', row =>
      [row.date, row.type, row.categories?.name, row.amount_ars, row.amount_usd, row.note]),
    investments: overlay(data.investments, register.investments, 'capital', row =>
      [row.fecha_inicio, row.nombre, row.monto_invertido, row.retorno_mensual_pct, row.retorno_anual_pct]),
    cycles: data.cycles.filter(row => !Object.hasOwn(register.cycles, row.id))
      .concat(Object.values(register.cycles).filter(Boolean))
      .sort((a, b) => a.fecha_inicio.localeCompare(b.fecha_inicio) || a.id.localeCompare(b.id))
  };
}

function requiredText(value, limit, label, optional = false) {
  const normalized = typeof value === 'string' ? value.trim().normalize('NFC') : '';
  if ((!optional && !normalized) || normalized.length > limit) throw new Error(label);
  return normalized;
}

function checkDate(value, today) {
  if (!validDate(value) || value > today) throw new Error('Elegí una fecha válida, hasta hoy.');
  return value;
}

function positiveAmount(value) {
  if (!Number.isFinite(value) || value <= 0 || value > 1_000_000_000 ||
    Math.abs(value * 100 - Math.round(value * 100)) > .0001) throw new Error('Ingresá un importe positivo con hasta dos decimales.');
  return value;
}

function movementFields(input, settings, existing) {
  const { type, currency } = input || {};
  if (!['income', 'expense'].includes(type) || !['ars', 'usd'].includes(currency)) throw new Error('Elegí el tipo y la moneda.');
  const name = requiredText(input.category, 120, 'Elegí una categoría.');
  if (!settings.categories.some(row => row.type === type && row.name === name && row.active) &&
    !(existing?.type === type && existing.categories?.name === name)) throw new Error('Elegí una categoría activa.');
  return { type, currency, category: name, amount: positiveAmount(input.amount),
    note: requiredText(input.note, 500, 'La nota admite hasta 500 caracteres.', true) };
}

function validateMovement(input, today, settings, existing) {
  if (existing && (existing.type === 'exchange') !== (input?.type === 'exchange')) {
    throw new Error('No se puede cambiar el tipo de este movimiento.');
  }
  if (input?.type === 'exchange') {
    const usd = positiveAmount(input.amount);
    const rate = positiveAmount(input.exchange_rate);
    return {
      type: 'exchange', date: checkDate(input.date, today), categories: { name: 'Venta de dólares en efectivo' },
      currency: 'usd', exchange_rate: rate, amount_usd: usd,
      amount_ars: positiveAmount(Math.round(usd * rate * 100) / 100),
      note: requiredText(input.note, 500, 'La nota admite hasta 500 caracteres.', true)
    };
  }
  const { type, currency, category, amount, note } = movementFields(input, settings, existing);
  const exchangeRate = settings.exchange_rate;
  const sameAmount = existing && Number(existing['amount_' + currency]) === amount;
  const rounded = value => Math.round(value * 100) / 100;
  return {
    type, date: checkDate(input.date, today), categories: { name: category }, note,
    ...(existing?.payer ? { payer: existing.payer } : {}),
    currency, exchange_rate: sameAmount ? existing.exchange_rate ?? null : exchangeRate,
    amount_ars: sameAmount ? existing.amount_ars : currency === 'ars' ? amount : rounded(amount * exchangeRate),
    amount_usd: sameAmount ? existing.amount_usd : currency === 'usd' ? amount : rounded(amount / exchangeRate)
  };
}

function validateInvestment(input, today) {
  const rate = value => {
    if (value === null) return null;
    if (!Number.isFinite(value) || value <= -100 || value > 10000) throw new Error('Ingresá una tasa válida.');
    return value;
  };
  return {
    nombre: requiredText(input?.name, 120, 'Ingresá el nombre de la inversión.'),
    fecha_inicio: checkDate(input.date, today), monto_invertido: positiveAmount(input.amount),
    activa: input.active !== false, nota: requiredText(input.note, 500, 'La nota admite hasta 500 caracteres.', true),
    retorno_mensual_pct: rate(input.monthly_rate),
    retorno_anual_pct: rate(input.annual_rate)
  };
}

function validateSettings(input) {
  const exchange_rate = input?.exchange_rate;
  if (!Number.isFinite(exchange_rate) || exchange_rate < 0.01 || exchange_rate > 1_000_000) throw new Error('Ingresá un tipo de cambio válido.');
  if (!Array.isArray(input.categories) || input.categories.length < 1 || input.categories.length > 200) throw new Error('Ingresá categorías válidas.');
  const categories = input.categories.map(row => {
    if (!['income', 'expense'].includes(row?.type)) throw new Error('Elegí el tipo de categoría.');
    return {
      type: row.type, name: requiredText(row.name, 120, 'Ingresá el nombre de la categoría.'),
      icon: requiredText(row.icon, 12, 'Ingresá un ícono de hasta 12 caracteres.', true) || '📌',
      active: row.active !== false
    };
  });
  const keys = categories.map(row => row.type + ':' + row.name.toLocaleLowerCase('es-AR'));
  if (new Set(keys).size !== keys.length) throw new Error('Ya existe una categoría con ese nombre.');
  return { exchange_rate, categories, goal: requiredText(input.goal, 80, 'Ingresá una meta de hasta 80 caracteres.') };
}

module.exports = { REGISTER_FILE, readRegister, applyRegister, movementFields, validateMovement, validateInvestment,
  validateSettings, checkDate, requiredText };
