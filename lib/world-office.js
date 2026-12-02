const store = require('./store');
const { REGISTER_FILE, readRegister, requiredText } = require('./finance-register');
const { isSaleId, validDate } = require('./manual-sales');

const error = (message, status = 422) => Object.assign(new Error(message), { status });
const readOffice = () => readRegister().world || { accounts: [], meetings: [] };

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
  const drive = requiredText(input.drive, 1200, 'Revisá el enlace de Google Drive.', true);
  if (drive) {
    let url;
    try { url = new URL(drive); } catch { throw error('Pegá un enlace válido de Google Drive.'); }
    if (url.protocol !== 'https:' || url.username || url.password || url.port ||
        !['drive.google.com', 'docs.google.com'].includes(url.hostname)) throw error('Pegá un enlace válido de Google Drive.');
  }
  const starts = Date.parse(start + ':00-03:00');
  return { title, start_local: start, start_at: new Date(starts).toISOString(), duration,
    end_at: new Date(starts + duration * 60000).toISOString(), drive };
}

function saveOffice(kind, id, input, editing) {
  if (!isSaleId(id)) throw error('Identificador inválido.');
  const register = readRegister();
  const world = register.world || { accounts: [], meetings: [] };
  const list = world[kind];
  const previous = list.find(row => row.id === id);
  if (editing && !previous) throw error('No encontramos ese registro.', 404);
  const fields = (kind === 'accounts' ? account : meeting)(input);
  if (previous && !editing) {
    if (Object.entries(fields).every(([name, value]) => previous[name] === value)) return previous;
    throw error('El registro ya existe. Abrilo desde Mundo PÜR para editarlo.', 409);
  }
  if (editing && previous.version !== input.version) throw error('Alguien editó este registro. Actualizá Mundo PÜR e intentá otra vez.', 409);
  const row = { id, ...fields, version: (previous?.version ?? 0) + 1, updated_at: new Date().toISOString() };
  world[kind] = editing ? list.map(item => item.id === id ? row : item) : [...list, row];
  store.write(REGISTER_FILE, { ...register, world });
  return row;
}

module.exports = { readOffice, saveOffice };
