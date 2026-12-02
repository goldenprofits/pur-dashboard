const { isSaleId, validDate } = require('./manual-sales');
const { checkDate, movementFields, requiredText, validateMovement } = require('./finance-register');

const problem = (message, status = 422) => Object.assign(new Error(message), { status });
const pendingReceivables = register => Object.values(register.receivables || {})
  .filter(row => row.status === 'pending').sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
const movementRef = row => row && { type: 'income', categories: { name: row.category } };

function scheduledFields(input, settings, current) {
  if (input?.type && input.type !== 'income') throw problem('Solo se pueden agendar ingresos.');
  const fields = movementFields({ ...input, type: 'income' }, settings, movementRef(current));
  if (!validDate(input.date)) throw problem('Elegí una fecha válida para el cobro.');
  return { ...fields, date: input.date, payer: requiredText(input.payer, 120, 'El nombre admite hasta 120 caracteres.', true) };
}

function applyReceivable(register, action, id, input, today) {
  if (!isSaleId(id)) throw problem('Identificador de cobro inválido.');
  register.receivables ??= {};
  const current = register.receivables[id];
  if (action === 'create') {
    const fields = scheduledFields(input, register.settings, current);
    if (current) {
      if (current.status === 'pending' && Object.entries(fields).every(([key, value]) => current[key] === value)) return current;
      throw problem('El cobro ya fue guardado. Abrilo desde Por cobrar para hacer cambios.', 409);
    }
    return register.receivables[id] = { ...fields, id, status: 'pending', version: 1 };
  }

  if (!current) throw problem('No encontramos ese cobro.', 404);
  if ((action === 'receive' && current.status === 'received') ||
      (action === 'cancel' && current.status === 'cancelled')) return current;
  if (current.status !== 'pending' || current.version !== input?.version) {
    throw problem('El cobro cambió. Actualizá la lista antes de volver a editarlo.', 409);
  }
  const version = current.version + 1;
  if (action === 'edit') {
    return register.receivables[id] = { ...current, ...scheduledFields(input, register.settings, current), version };
  }
  if (action === 'cancel') {
    return register.receivables[id] = { ...current, status: 'cancelled', version };
  }

  const paidDate = checkDate(input.date, today);
  const movementId = 'receivable:' + id;
  const movement = validateMovement({ ...current, date: paidDate },
    today, register.settings, movementRef(current));
  register.movements[movementId] = { ...movement, payer: current.payer };
  return register.receivables[id] = { ...current, status: 'received', paid_date: paidDate, movement_id: movementId, version };
}

module.exports = { pendingReceivables, applyReceivable };
