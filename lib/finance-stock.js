const { createHash } = require('node:crypto');
const { checkDate, requiredText, validateMovement } = require('./finance-register');
const { validDate } = require('./manual-sales');

const SOURCE = 'origen';
const depot = { id: SOURCE, name: 'Depósito PÜR', status: 'available' };
const empty = () => ({ products: [], locations: [depot], contacts: [], actions: [], updates: [] });
const round = value => Math.round(value * 100) / 100;
const stockId = row => 'source-' + createHash('sha256').update(JSON.stringify([row.name,row.variant || ''])).digest('hex').slice(0,20);
const find = (rows, id, error) => {
  const row = rows.find(item => item.id === id);
  if (!row) throw new Error(error);
  return row;
};
const text = (value, message) => requiredText(value, 120, message);
const note = value => requiredText(value, 600, 'Ingresá hasta 600 caracteres.', true);
const money = (value, max = 1e9) => {
  if (!Number.isFinite(value) || value < 0 || value > max || Math.abs(value * 100 - Math.round(value * 100)) > .0001) throw new Error('Ingresá un monto válido.');
  return value;
};
const count = value => {
  if (!Number.isSafeInteger(value) || value < 0 || value > 1e7) throw new Error('Ingresá una cantidad entera válida.');
  return value;
};
const stockChanged = () => Object.assign(new Error('El inventario cambió. Actualizá el depósito y volvé a editar.'), { status: 409 });

function stockReport(source, stored = empty()) {
  const imported = (source || stored.source || []).map(row => ({ id: stockId(row), name: [row.name,row.variant].filter(Boolean).join(' · '),
    pack: null, opening: row.units, cost: null, price: null, minimum: 0 }));
  const products = imported.map(row => ({ ...row, ...stored.products.find(product => product.id === row.id) }))
    .concat(stored.products.filter(row => !row.id.startsWith('source-')));
  const balances = new Map();
  const sales = new Map();
  const movements = [];
  const receipts = [];
  const balance = (product, location, lot, delta = 0) => {
    const key = JSON.stringify([product,location,lot]);
    const row = balances.get(key) || { product, location, lot, units: 0 };
    row.units += delta;
    balances.set(key,row);
    return row.units;
  };
  for (const row of imported) if (row.opening) balance(row.id,SOURCE,'',row.opening);
  for (const action of stored.actions) {
    if (['in','out','transfer','sale'].includes(action.kind)) {
      for (const item of action.items) {
        if (action.from) balance(item.product, action.from, item.lot, -item.units);
        if (action.to) balance(item.product, action.to, item.lot, item.units);
      }
      if (action.kind === 'sale') sales.set(action.id, { ...action, paid: 0 });
      else movements.push(action);
    }
    if (action.kind === 'count') {
      const [item] = action.items;
      const previous = balance(item.product, action.to, item.lot);
      balance(item.product, action.to, item.lot, item.units - previous);
      movements.push(action);
    }
    if (action.kind === 'collection') {
      const sale = sales.get(action.sale);
      sale.paid = round(sale.paid + action.amount);
    }
    if (action.kind === 'receipt') receipts.push(action);
  }
  return { source_available: Array.isArray(source), products, locations: stored.locations, contacts: stored.contacts, balances: [...balances.values()].filter(row => row.units),
    sales: [...sales.values()].map(row => ({ ...row, pending: round(row.total - row.paid) })),
    movements, receipts, history: stored.actions, full_tally: stored.full_tally || null };
}

function applyStockAction(register, source, action, today) {
  const stored = register.stock || empty();
  const { id, kind } = action || {};
  if (typeof id !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)) throw new Error('Identificador inválido.');
  if ((stored.updates || []).includes(id) ||
    [...stored.actions,...stored.products,...stored.locations,...stored.contacts].some(row => row.id === id)) return { id };
  const current = stockReport(source, stored);
  const activeLocations = current.locations.filter(location => !location.archived_at);
  if (Array.isArray(source)) stored.source = source;
  if (kind === 'product') {
    const name = text(action.name,'Ingresá el nombre del producto.');
    const product = action.productId ? find(current.products,action.productId,'El producto no existe.') : null;
    if (current.products.some(row => row.id !== product?.id && row.name.toLocaleLowerCase('es') === name.toLocaleLowerCase('es'))) {
      throw new Error('Ya existe un producto con ese nombre.');
    }
    const pack = count(action.pack);
    if (pack === 0) throw new Error('Ingresá las unidades por caja.');
    const saved = { id: product?.id || id, name, pack, cost: action.cost === null ? null : money(action.cost),
      price: action.price === null ? null : money(action.price), minimum: count(action.minimum) };
    stored.products = stored.products.filter(item => item.id !== saved.id).concat(saved);
    if (product) (stored.updates ||= []).push(id);
  } else if (kind === 'location') {
    const name = text(action.name,'Ingresá el nombre de la ubicación.');
    const previous = action.locationId ? find(stored.locations, action.locationId, 'No encontramos esa ubicación.') : null;
    if (previous && action.version !== (previous.version ?? 0)) throw stockChanged();
    const type = previous?.type || action.type || 'depot';
    if (!['depot', 'store'].includes(type)) throw new Error('Elegí un tipo de ubicación.');
    const city = requiredText(action.city ?? previous?.city, 100, 'Revisá la localidad.', true);
    const region = requiredText(action.region ?? previous?.region, 100, 'Revisá la provincia o región.', true);
    const country = requiredText(action.country ?? previous?.country, 70, 'Revisá el país.', true);
    const address = requiredText(action.address ?? previous?.address, 180, 'Revisá la dirección.', true);
    const client = requiredText(action.client ?? previous?.client, 120, 'Revisá el cliente mayorista.', true);
    const lat = Object.hasOwn(action, 'lat') ? action.lat : previous?.lat ?? null;
    const lon = Object.hasOwn(action, 'lon') ? action.lon : previous?.lon ?? null;
    if (type === 'store' && !(lat === null && lon === null) &&
        (!Number.isFinite(lat) || !Number.isFinite(lon) || lat > -21 || lat < -56.5 || lon < -74.5 || lon > -52)) {
      throw new Error('Ingresá latitud y longitud válidas dentro del mapa de Argentina.');
    }
    if (stored.locations.some(row => row.id !== previous?.id &&
        row.name.toLocaleLowerCase('es') === name.toLocaleLowerCase('es') &&
        ((row.type || 'depot') !== 'store' || type !== 'store' || (row.address === address && row.city === city)))) {
      throw new Error('Ya existe esa ubicación.');
    }
    const status = action.status || previous?.status || (type === 'store' ? 'consigned' : 'available');
    if (!['available','consigned','reserved','transit'].includes(status)) throw new Error('Elegí el estado de la ubicación.');
    const location = { id: previous?.id || id, name, status, type, city, region, country, address,
      ...(type === 'store' ? { client, lat, lon } : {}), archived_at: previous?.archived_at,
      version: (previous?.version ?? 0) + 1 };
    if (previous) {
      stored.locations = stored.locations.map(row => row.id === previous.id ? location : row);
      (stored.updates ||= []).push(id);
    } else stored.locations.push(location);
  } else if (kind === 'location-archive') {
    const location = find(stored.locations, action.locationId, 'No encontramos ese depósito.');
    if (location.id === SOURCE || location.type === 'store') throw new Error('Elegí un depósito propio para retirar.');
    if (action.version !== (location.version ?? 0)) throw stockChanged();
    if (typeof action.archive !== 'boolean') throw new Error('Elegí si querés retirar o reactivar el depósito.');
    if (action.archive && current.balances.some(balance => balance.location === location.id)) {
      throw new Error('El depósito tiene stock. Trasladá o corregí sus existencias antes de retirarlo.');
    }
    location.archived_at = action.archive ? today : '';
    location.version = (location.version ?? 0) + 1;
    (stored.updates ||= []).push(id);
  } else if (kind === 'contact') {
    const name = text(action.name,'Ingresá el nombre del contacto.');
    if (!['cliente','vendedor','distribuidor'].includes(action.role)) throw new Error('Elegí el tipo de contacto.');
    stored.contacts.push({ id, name, role: action.role, info: note(action.info) });
  } else if (kind === 'full-count') {
    if (action.version !== (stored.full_tally?.version ?? 0)) throw stockChanged();
    const units = action.units === null ? null : count(action.units);
    stored.full_tally = { units, date: today, version: action.version + 1 };
    (stored.updates ||= []).push(id);
  } else {
    const date = checkDate(action.date,today);
    const entry = { id, kind, date, note: note(action.note) };
    if (kind === 'count') {
      entry.to = find(activeLocations, action.location, 'Elegí una ubicación activa para el conteo.').id;
      const lot = requiredText(action.lot, 80, 'Ingresá un lote de hasta 80 caracteres.', true);
      const units = count(action.units);
      const product = action.product ? find(current.products, action.product, 'Elegí un producto.') : null;
      const previous = current.balances.find(row => row.product === product?.id && row.location === entry.to && row.lot === lot)?.units ?? 0;
      if (action.expected !== previous) throw stockChanged();
      if (!product) {
        const name = text(action.name, 'Ingresá el nombre del producto.');
        if (current.products.some(row => row.name.toLocaleLowerCase('es') === name.toLocaleLowerCase('es'))) {
          throw new Error('Ese producto ya existe. Elegilo de la lista.');
        }
        stored.products.push({ id, name, pack: 1, cost: null, price: null, minimum: 0 });
      }
      entry.reason = 'Conteo de inventario';
      entry.items = [{ product: product?.id || id, lot, units }];
    } else if (['in','out','transfer','sale'].includes(kind)) {
      if (!Array.isArray(action.items) || !action.items.length || action.items.length > 50) throw new Error('Ingresá al menos un producto.');
      entry.from = kind === 'in' ? '' : find(activeLocations,action.from,'Elegí una ubicación de origen activa.').id;
      entry.to = ['out','sale'].includes(kind) ? '' : find(activeLocations,action.to,'Elegí una ubicación de destino activa.').id;
      if (entry.to && entry.to === entry.from) throw new Error('Elegí una ubicación de destino distinta.');
      entry.reason = kind === 'sale' ? 'Venta' : text(action.reason,'Elegí el motivo.');
      const remaining = new Map();
      entry.items = action.items.map(item => {
        const product = find(current.products,item.product,'Elegí un producto.');
        const lot = requiredText(item.lot,80,'Ingresá un lote de hasta 80 caracteres.',true);
        const boxes = count(item.boxes);
        if (boxes && !product.pack) throw new Error('Configurá las unidades por caja de ' + product.name + ' en Productos.');
        const units = count(boxes * (product.pack || 0) + count(item.loose));
        if (!units) throw new Error('Ingresá cajas o unidades.');
        if (entry.from) {
          const key = JSON.stringify([product.id,lot]);
          const available = remaining.get(key) ?? current.balances.find(row =>
            row.product === product.id && row.location === entry.from && row.lot === lot)?.units ?? 0;
          if (available < units) throw new Error('No hay stock suficiente de ' + product.name + ' en esa ubicación y lote.');
          if (!current.source_available && entry.from === SOURCE && product.id.startsWith('source-')) throw new Error('Actualizá el stock de origen antes de retirar ese producto.');
          remaining.set(key,available - units);
        }
        return { product: product.id, units, lot, ...(kind === 'sale' ? { price: money(item.price), cost: product.cost } : {}) };
      });
      if (kind === 'sale') {
        entry.customer = find(current.contacts.filter(item => item.role !== 'vendedor'),action.customer,'Elegí un cliente.').id;
        entry.seller = action.seller ? find(current.contacts.filter(item => item.role !== 'cliente'),action.seller,'Elegí un vendedor.').id : '';
        if (!['ars','usd'].includes(action.currency)) throw new Error('Elegí la moneda de la venta.');
        entry.currency = action.currency;
        if (action.currency === 'usd') {
          entry.exchange_rate = register.settings.exchange_rate;
          for (const item of entry.items) {
            item.price_usd = item.price;
            item.price = round(item.price * entry.exchange_rate);
          }
        }
        if (!validDate(action.due) || action.due < date) throw new Error('Ingresá un vencimiento igual o posterior a la venta.');
        entry.due = action.due;
        entry.discount = money(action.discount);
        entry.commission = money(action.commission);
        entry.commercial = money(action.commercial);
        entry.total = round(entry.items.reduce((sum,item) => sum + item.units * item.price,0) - entry.discount);
        if (!money(entry.total)) throw new Error('El total de la venta debe ser positivo.');
      }
    } else if (kind === 'collection') {
      const sale = find(current.sales,action.sale,'Elegí una venta pendiente.');
      if (date < sale.date) throw new Error('La cobranza tiene que ser posterior a la venta.');
      entry.amount = money(action.amount);
      if (!entry.amount || entry.amount > sale.pending) throw new Error('El importe supera el saldo pendiente o es cero.');
      entry.sale = sale.id;
      entry.method = text(action.method,'Elegí el medio de pago.');
      entry.account = requiredText(action.account,120,'Ingresá hasta 120 caracteres.',true);
      if (action.category) {
        const movement = validateMovement({ type: 'income', currency: 'ars', category: action.category,
          amount: entry.amount, date, note: ('Cobranza · ' + (current.contacts.find(row => row.id === sale.customer)?.name || '') +
            (entry.note ? ' · ' + entry.note : '')).slice(0,500) }, today, register.settings);
        register.movements['local:' + id] = { ...movement, stock_collection: true };
      }
    } else if (kind === 'receipt') {
      const parent = find([...current.movements,...current.sales],action.parent,'Elegí un movimiento o una venta.');
      if (date < parent.date) throw new Error('El remito no puede ser anterior al movimiento.');
      entry.parent = parent.id;
      entry.sender = text(action.sender,'Ingresá el remitente.');
      entry.recipient = text(action.recipient,'Ingresá el destinatario.');
      entry.receivedBy = requiredText(action.receivedBy,120,'Ingresá hasta 120 caracteres.',true);
      entry.receivedDate = action.receivedDate ? checkDate(action.receivedDate,today) : '';
      if (entry.receivedDate && entry.receivedDate < date) throw new Error('La recepción no puede ser anterior al remito.');
    } else {
      throw new Error('Elegí una operación válida.');
    }
    stored.actions.push(entry);
  }
  register.stock = stored;
  return { id };
}

module.exports = { stockReport, applyStockAction };
