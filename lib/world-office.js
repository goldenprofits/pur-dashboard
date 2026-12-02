const store = require('./store');
const { REGISTER_FILE, readRegister, requiredText } = require('./finance-register');
const { isSaleId, validDate } = require('./manual-sales');

const error = (message, status = 422) => Object.assign(new Error(message), { status });
const officeWithDefaults = world => ({ accounts: [], meetings: [], imports: [], ...world });
const readOffice = () => officeWithDefaults(readRegister().world);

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

function importedOrder(input) {
  const title = requiredText(input.title, 120, 'Ingresá el nombre del pedido.');
  const origin = requiredText(input.origin, 100, 'Ingresá el origen del pedido.');
  const destination = requiredText(input.destination, 100, 'Ingresá el destino del pedido.');
  const supplier = requiredText(input.supplier, 120, 'Revisá el nombre del proveedor.', true);
  const tracking = requiredText(input.tracking, 140, 'Revisá la referencia de seguimiento.', true);
  const note = requiredText(input.note, 600, 'La nota admite hasta 600 caracteres.', true);
  const { stage, quantity = null, mode = '' } = input;
  const eta = input.eta ?? '';
  if (!['ordered', 'manufacturing', 'made', 'ready', 'transit', 'customs', 'received'].includes(stage)) {
    throw error('Elegí un estado válido para el pedido.');
  }
  if (quantity !== null && (!Number.isSafeInteger(quantity) || quantity <= 0 || quantity > 1e8)) {
    throw error('Ingresá una cantidad entera mayor a cero.');
  }
  if (eta && !validDate(eta)) throw error('Elegí una fecha estimada válida.');
  if (!['', 'sea', 'air', 'courier', 'road'].includes(mode)) throw error('Elegí un medio de envío válido.');
  return { title, origin, destination, supplier, tracking, note, stage, quantity, eta, mode };
}

const validators = { accounts: account, meetings: meeting, imports: importedOrder };

function saveOffice(kind, id, input, editing) {
  if (!isSaleId(id)) throw error('Identificador inválido.');
  const register = readRegister();
  const world = officeWithDefaults(register.world);
  const list = world[kind];
  const previous = list.find(row => row.id === id);
  if (editing && !previous) throw error('No encontramos ese registro.', 404);
  const fields = validators[kind](input);
  if (previous && !editing) {
    if (Object.entries(fields).every(([name, value]) => previous[name] === value)) return previous;
    throw error('El registro ya existe. Abrilo desde Mundo PÜR para editarlo.', 409);
  }
  if (editing && previous.version !== input.version) throw error('Alguien editó este registro. Actualizá Mundo PÜR e intentá otra vez.', 409);
  const row = { id, ...fields, version: (previous?.version ?? 0) + 1, updated_at: new Date().toISOString() };
  if (kind === 'imports') {
    row.timeline = previous?.timeline || [];
    if (previous?.stage !== row.stage) row.timeline = [...row.timeline, { stage: row.stage, at: row.updated_at }];
  }
  world[kind] = editing ? list.map(item => item.id === id ? row : item) : [...list, row];
  store.write(REGISTER_FILE, { ...register, world });
  return row;
}

module.exports = { readOffice, saveOffice };
