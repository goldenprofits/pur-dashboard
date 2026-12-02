const store = require('./store');
const { REGISTER_FILE, readRegister, requiredText } = require('./finance-register');
const { isSaleId, validDate } = require('./manual-sales');
const { arDate } = require('./ledger');

const error = (message, status = 422) => Object.assign(new Error(message), { status });
const officeWithDefaults = world => ({ accounts: [], meetings: [], imports: [], quotes: [], providers: [], ...world });
const currencyScale = { USDT: 6, USD: 2, CNY: 2, ARS: 2 };
const milestones = ['production_started', 'production_finished', 'shipped_on', 'arrived_on', 'received_on'];
const providerTypes = ['factory', 'broker', 'forwarder'];
const removable = ['imports', 'quotes', 'providers'];
const importReferences = {
  order_ref: 'Referencia del pedido', incoterm: 'Incoterm', transport_ref: 'BL, AWB o guía',
  customs_ref: 'Referencia de aduana', hs_code: 'Posición arancelaria', loading_port: 'Puerto o aeropuerto de salida',
  arrival_port: 'Puerto o aeropuerto de llegada'
};

function readOffice(canReadDocuments) {
  const world = officeWithDefaults(readRegister().world);
  const visible = row => visibleOfficeRecord(row, canReadDocuments);
  const removed = {};
  for (const kind of removable) {
    const rows = kind === 'providers' ? world[kind] : world[kind].map(visible);
    world[kind] = rows.filter(row => !row.removed_at);
    removed[kind] = rows.filter(row => row.removed_at);
  }
  return { ...world, removed, permissions: { documents: Boolean(canReadDocuments) } };
}

function visibleOfficeRecord(row, canReadDocuments) {
  return { ...row, documents: canReadDocuments ? row.documents || [] : [] };
}

function calendarDate(value, message, { required = false, actual = false } = {}) {
  if (value == null || value === '') {
    if (required) throw error(message);
    return '';
  }
  if (!validDate(value) || (actual && value > arDate(new Date().toISOString()))) throw error(message);
  return value;
}

function unitCount(quantity, required = false) {
  if (quantity === null && !required) return null;
  if (!Number.isSafeInteger(quantity) || quantity <= 0 || quantity > 1e8) {
    throw error('Ingresá una cantidad entera mayor a cero.');
  }
  return quantity;
}

function currencyCode(code) {
  if (typeof code !== 'string' || !Object.hasOwn(currencyScale, code)) throw error('Elegí una moneda válida.');
  return code;
}

function parseMicros(amount, decimals) {
  const decimal = typeof amount === 'string' ? amount.trim().replace(',', '.').replace(/^\./, '0.') : '';
  const [whole, fraction = ''] = /^\d{1,9}(?:\.\d{1,6})?$/.test(decimal) ? decimal.split('.') : [];
  const micros = whole === undefined ? 0 : Number(whole) * 1e6 + Number(fraction.padEnd(6, '0'));
  if (!micros || micros > 1e14 || fraction.length > decimals) throw error('Ingresá un importe positivo con hasta ' + decimals + ' decimales.');
  return micros;
}

function account(input) {
  const name = requiredText(input.name, 120, 'Ingresá el nombre de la caja o cuenta.');
  if (!['cash', 'bank', 'wallet'].includes(input.type) || !['ARS', 'USD'].includes(input.currency)) {
    throw error('Elegí el tipo de cuenta y la moneda.');
  }
  const cents = Math.round(input.balance * 100);
  if (!Number.isFinite(input.balance) || Math.abs(cents) > 1e12 || Math.abs(cents - input.balance * 100) > 0.0001) {
    throw error('Ingresá un saldo con hasta dos decimales.');
  }
  return { name, type: input.type, currency: input.currency, balance_cents: cents };
}

function meeting(input) {
  const title = requiredText(input.title, 120, 'Ingresá el nombre de la reunión.');
  const start = input.start_local;
  if (typeof start !== 'string' || !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d$/.test(start) ||
      !validDate(start.slice(0, 10))) throw error('Elegí la fecha y hora de la reunión.');
  const { duration } = input;
  if (!Number.isSafeInteger(duration) || duration < 5 || duration > 720) throw error('Ingresá entre 5 y 720 minutos.');
  const meet = requiredText(input.meet ?? input.drive, 1200, 'Revisá el enlace de Google Meet.', true);
  if (meet) {
    let url;
    try { url = new URL(meet); } catch { throw error('Pegá un enlace válido de Google Meet.'); }
    if (url.origin !== 'https://meet.google.com' || url.username || url.password || url.pathname === '/') {
      throw error('Pegá un enlace de una reunión de Google Meet.');
    }
  }
  const starts = Date.parse(start + ':00-03:00');
  return { title, start_local: start, start_at: new Date(starts).toISOString(), duration,
    end_at: new Date(starts + duration * 60000).toISOString(), meet };
}

function importedOrder(input, _world, previous) {
  const title = requiredText(input.title, 120, 'Ingresá el nombre del pedido.');
  const origin = requiredText(input.origin, 100, 'Ingresá el origen del pedido.');
  const destination = requiredText(input.destination, 100, 'Ingresá el destino del pedido.');
  const supplier = requiredText(input.supplier, 120, 'Revisá el nombre del proveedor.', true);
  const broker = requiredText(input.broker ?? previous?.broker, 120, 'Revisá el nombre del despachante.', true);
  const forwarder = requiredText(input.forwarder ?? previous?.forwarder, 120, 'Revisá el nombre del forwarder.', true);
  const tracking = requiredText(input.tracking, 140, 'Revisá la referencia de seguimiento.', true);
  const note = requiredText(input.note, 600, 'La nota admite hasta 600 caracteres.', true);
  const { stage, quantity = null, mode = '' } = input;
  if (!['draft', 'ordered', 'manufacturing', 'made', 'ready', 'transit', 'customs', 'received'].includes(stage)) {
    throw error('Elegí un estado válido para el pedido.');
  }
  const eta = calendarDate(input.eta, 'Elegí una fecha estimada válida.');
  const departure_eta = calendarDate(input.departure_eta ?? previous?.departure_eta, 'Elegí una fecha de salida estimada válida.');
  if (departure_eta && eta && eta < departure_eta) {
    throw error('La llegada estimada debe ser igual o posterior a la salida estimada.');
  }
  const dates = Object.fromEntries(milestones.map(field => [field, calendarDate(
    Object.hasOwn(input, field) ? input[field] : previous?.[field], 'Las fechas reales deben ser válidas y hasta hoy.', { actual: true }
  )]));
  const knownDates = Object.values(dates).filter(Boolean);
  if (knownDates.some((date, index) => index > 0 && date < knownDates[index - 1])) {
    throw error('Revisá el orden de las fechas de producción, envío y recepción.');
  }
  if (!['', 'sea', 'air', 'courier', 'road'].includes(mode)) throw error('Elegí un medio de envío válido.');
  const refs = Object.fromEntries(Object.entries(importReferences).map(([key, label]) =>
    [key, requiredText(input[key], 140, 'Revisá ' + label + '.', true)]));
  const logistics_note = requiredText(input.logistics_note, 600, 'La nota de logística admite hasta 600 caracteres.', true);
  const cartons = unitCount(input.cartons ?? null);
  const measurements = Object.fromEntries(['gross_kg', 'volume_m3'].map(key => {
    const amount = input[key] ?? null;
    if (amount !== null && (!Number.isFinite(amount) || amount <= 0 || amount > 1e8)) {
      throw error('Ingresá un peso o volumen mayor a cero.');
    }
    return [key, amount];
  }));
  return { title, origin, destination, supplier, broker, forwarder, tracking, note, stage, quantity: unitCount(quantity),
    departure_eta, eta, mode, ...dates, ...refs, cartons, logistics_note, ...measurements };
}

function provider(input, world, previous) {
  const name = requiredText(input.name, 120, 'Ingresá el nombre del proveedor.');
  const { category } = input;
  if (!providerTypes.includes(category)) throw error('Elegí un tipo de proveedor.');
  const normalizedName = value => value.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('es-AR');
  if (world.providers.some(row => row.id !== previous?.id && row.category === category &&
      normalizedName(row.name) === normalizedName(name))) {
    throw error('Ese proveedor ya existe.');
  }
  const note = requiredText(input.note, 600, 'La nota admite hasta 600 caracteres.', true);
  return { name, category, note };
}

function factoryQuote(input, world) {
  const title = requiredText(input.title, 120, 'Ingresá el producto de la cotización.');
  const supplier = requiredText(input.supplier, 120, 'Ingresá quién envió el presupuesto.');
  const note = requiredText(input.note, 600, 'La nota admite hasta 600 caracteres.', true);
  const date = calendarDate(input.date, 'Elegí una fecha válida para la cotización.', { required: true, actual: true });
  const currency = currencyCode(input.currency);
  const { category, basis } = input;
  if (!providerTypes.includes(category) || !['unit', 'flat'].includes(basis)) {
    throw error('Elegí el tipo de proveedor y cómo está cotizado el precio.');
  }
  const quantity = unitCount(input.quantity ?? null, basis === 'unit');
  const price_micros = parseMicros(input.price, 6);
  if (basis === 'unit' && !Number.isSafeInteger(price_micros * quantity)) throw error('El total de la cotización es demasiado grande.');
  const start_eta = calendarDate(input.start_eta, 'Revisá la primera fecha estimada del presupuesto.');
  const end_eta = calendarDate(input.end_eta, 'Revisá la segunda fecha estimada del presupuesto.');
  if (start_eta && end_eta && end_eta < start_eta) throw error('Revisá el orden de las fechas estimadas del presupuesto.');
  const order_id = input.order_id ?? '';
  if (order_id !== '' && !world.imports.some(row => row.id === order_id)) throw error('Elegí un pedido existente.');
  return { title, supplier, note, date, currency, category, basis, quantity, price_micros, start_eta, end_eta, order_id };
}

function savePayment(orderId, id, input, editing) {
  if (!isSaleId(id)) throw error('Identificador inválido.');
  return changeRecord('imports', orderId, (row) => {
    const payments = row.payments || [];
    const previous = payments.find(payment => payment.id === id);
    if (previous?.removed_at) throw error('Restaurá el pago para volver a editarlo.', 409);
    const currency = currencyCode(input.currency);
    const amount_micros = parseMicros(input.amount, currencyScale[currency]);
    const date = calendarDate(input.date, 'Elegí la fecha del pago, hasta hoy.', { required: true, actual: true });
    const concept = requiredText(input.concept, 120, 'Ingresá el concepto del pago.');
    const fields = { currency, amount_micros, date, concept };
    if (editing && !previous) throw error('No encontramos ese pago.', 404);
    if (previous && !editing && Object.entries(fields).every(([key, value]) => previous[key] === value)) return previous;
    if (previous && (!editing || previous.version !== input.version)) {
      throw error('El pago cambió. Volvé a abrirlo y revisá los datos.', 409);
    }
    if (!previous && payments.filter(payment => !payment.removed_at).length >= 40) {
      throw error('Este pedido ya tiene 40 pagos activos.');
    }
    const payment = { id, ...fields, version: (previous?.version ?? 0) + 1 };
    row.payments = editing ? payments.map(item => item.id === id ? payment : item) : [...payments, payment];
    return payment;
  });
}

const validators = { accounts: account, meetings: meeting, imports: importedOrder, quotes: factoryQuote, providers: provider };

function changeRecord(kind, id, change) {
  return accessRecord(kind, id, (row, register) => {
    if (row.removed_at) throw error('Restaurá el registro para modificarlo.', 409);
    const result = change(row);
    store.write(REGISTER_FILE, register);
    return result;
  });
}

function accessRecord(kind, id, handler) {
  if (!['imports', 'quotes'].includes(kind) || !isSaleId(id)) throw error('Identificador inválido.');
  const register = readRegister();
  const row = register.world?.[kind]?.find(item => item.id === id);
  if (!row) throw error('No encontramos ese registro.', 404);
  return handler(row, register);
}

function saveOffice(kind, id, input, editing) {
  if (!isSaleId(id)) throw error('Identificador inválido.');
  const register = readRegister();
  const world = officeWithDefaults(register.world);
  const list = world[kind];
  const previous = list.find(row => row.id === id);
  const removeSuggestion = kind === 'providers' && !editing && input.remove_suggestion === true;
  if (editing && !previous) throw error('No encontramos ese registro.', 404);
  if (previous?.removed_at && !removeSuggestion) throw error('Restaurá el registro para volver a editarlo.', 409);
  const fields = validators[kind](kind === 'imports' && editing ? { ...previous, ...input } : input, world, previous);
  if (previous && !editing) {
    if (Boolean(previous.removed_at) === removeSuggestion &&
        Object.entries(fields).every(([name, value]) => (previous[name] ?? (value === null ? null : '')) === value)) return previous;
    throw error('El registro ya existe. Abrilo desde Mundo PÜR para editarlo.', 409);
  }
  if (editing && previous.version !== input.version) throw error('Alguien editó este registro. Actualizá Mundo PÜR e intentá otra vez.', 409);
  const row = { ...previous, id, ...fields, version: (previous?.version ?? 0) + 1, updated_at: new Date().toISOString() };
  if (removeSuggestion) row.removed_at = row.updated_at;
  if (kind === 'imports') {
    row.timeline = previous?.timeline || [];
    if (previous?.stage !== row.stage) row.timeline = [...row.timeline, { stage: row.stage, at: row.updated_at }];
  }
  world[kind] = editing ? list.map(item => item.id === id ? row : item) : [...list, row];
  store.write(REGISTER_FILE, { ...register, world });
  return row;
}

function toggleRemoved(row, version, remove) {
  if (!row) throw error('No encontramos ese registro.', 404);
  if (Boolean(row.removed_at) === remove) return;
  if (row.version !== version) throw error('El registro cambió. Actualizá Mundo PÜR y volvé a intentarlo.', 409);
  row.version += 1;
  row.removed_at = remove ? new Date().toISOString() : '';
}

function removeOfficeRecord(kind, id, version, remove) {
  if (!removable.includes(kind) || !isSaleId(id)) throw error('Identificador inválido.');
  const register = readRegister();
  const row = register.world?.[kind]?.find(item => item.id === id);
  toggleRemoved(row, version, remove);
  store.write(REGISTER_FILE, register);
}

function removePayment(orderId, id, version, remove) {
  if (!isSaleId(id)) throw error('Identificador inválido.');
  changeRecord('imports', orderId, row => {
    const payment = row.payments?.find(item => item.id === id);
    toggleRemoved(payment, version, remove);
  });
}

module.exports = { readOffice, visibleOfficeRecord, saveOffice, savePayment, accessRecord, changeRecord,
  removeOfficeRecord, removePayment };
