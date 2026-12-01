const { validDate } = require('./manual-sales');

const HISTORY_FILE = 'finance-history.json';

function text(value, limit, required = false) {
  if (typeof value !== 'string' || value.length > limit || (required && !value.trim())) {
    throw new Error('El historial contiene texto inválido.');
  }
  return value.trim().normalize('NFC');
}

function date(value, today) {
  if (!validDate(value) || value > today) throw new Error('El historial contiene una fecha inválida.');
  return value;
}

function amount(value) {
  if (!Number.isFinite(value) || value < 0 || value > 1_000_000_000 ||
    Math.abs(value * 100 - Math.round(value * 100)) > 0.0001) {
    throw new Error('El historial contiene un importe inválido.');
  }
  return value;
}

function rate(value) {
  if (value === null || (Number.isFinite(value) && value >= -100 && value <= 10000)) return value;
  throw new Error('El historial contiene una tasa inválida.');
}

function validateHistory(input, today) {
  if (!Array.isArray(input?.transactions) || !input.transactions.length || input.transactions.length > 2000 ||
      !Array.isArray(input.investments) || input.investments.length > 500 ||
      !Array.isArray(input.cycles) || input.cycles.length > 100) {
    throw new Error('El historial requiere movimientos, inversiones y ciclos válidos.');
  }
  const transactions = input.transactions.map(item => {
    if (!item || !['income', 'expense'].includes(item.type)) throw new Error('Tipo de movimiento inválido.');
    const category = text(item.category, 120);
    return {
      date: date(item.date, today), type: item.type,
      amount_ars: amount(item.amount_ars), amount_usd: amount(item.amount_usd),
      categories: category ? { name: category } : null, note: text(item.note, 500)
    };
  });
  const investments = input.investments.map(item => {
    if (!item || typeof item.active !== 'boolean') throw new Error('Estado de inversión inválido.');
    return {
      nombre: text(item.name, 120, true), fecha_inicio: date(item.date, today), monto_invertido: amount(item.amount),
      retorno_mensual_pct: rate(item.monthly_rate), retorno_anual_pct: rate(item.annual_rate), activa: item.active
    };
  });
  const cycles = input.cycles.map(item => {
    if (!item) throw new Error('Ciclo histórico inválido.');
    const start = date(item.date, today);
    return { id: 'historico-' + start, nombre: text(item.name, 120, true), fecha_inicio: start };
  });
  if (new Set(cycles.map(cycle => cycle.id)).size !== cycles.length) throw new Error('Hay ciclos repetidos.');
  const dates = transactions.map(item => item.date).sort();
  return { transactions, investments, cycles, from: dates[0], to: dates.at(-1) };
}

const categoryName = row => (row.categories?.name || '').trim().normalize('NFC');
const cents = value => Math.round(Number(value) * 100);
const movementKey = row => JSON.stringify([
  row.date, row.type, categoryName(row), cents(row.amount_ars), cents(row.amount_usd)
]);
const investmentKey = row => JSON.stringify([
  row.fecha_inicio, row.nombre.trim().normalize('NFC'), cents(row.monto_invertido)
]);
const investmentTerms = row => JSON.stringify([
  row.fecha_inicio, row.nombre.trim().normalize('NFC'),
  row.retorno_mensual_pct == null ? null : Number(row.retorno_mensual_pct),
  row.retorno_anual_pct == null ? null : Number(row.retorno_anual_pct)
]);

function matchRows(history, current, key, combine, fallbackKey) {
  const byId = new Map(current.filter(row => row.id).map(row => [row.id, row]));
  const linkedIds = new Set(history.map(row => row.live_id).filter(Boolean));
  const byKey = new Map();
  for (const row of current) {
    if (linkedIds.has(row.id)) continue;
    const id = key(row);
    const group = byKey.get(id) || [];
    group.push(row);
    byKey.set(id, group);
  }
  const pairs = new Map();
  const used = new Set();
  // A row may appear more than once with the same values.
  const matchesByIndex = history.map(row => {
    const match = byId.get(row.live_id) || byKey.get(key(row))?.pop();
    if (match) used.add(match);
    return match;
  });
  if (fallbackKey) {
    const unpaired = new Map();
    for (const [index, row] of history.entries()) {
      if (matchesByIndex[index]) continue;
      const id = fallbackKey(row);
      unpaired.set(id, unpaired.has(id) ? null : index);
    }
    for (const row of current) {
      if (used.has(row)) continue;
      const index = unpaired.get(fallbackKey(row));
      if (index == null) continue;
      pairs.set(index, pairs.has(index) ? null : row);
    }
    for (const [index, match] of pairs) {
      if (!match) continue;
      matchesByIndex[index] = match;
      used.add(match);
    }
  }
  const matches = [];
  const missing = [];
  const linked = [];
  for (const [index, row] of history.entries()) {
    const match = matchesByIndex[index];
    if (match) {
      matches.push(combine(row, match));
      linked.push(match.id ? { ...row, live_id: match.id } : row);
    } else {
      missing.push(row);
      linked.push(row);
    }
  }
  return { matches, missing, linked, additional: current.filter(row => !used.has(row)) };
}

function reconcileHistory(live, history) {
  const transactions = matchRows(history.transactions, live.transactions, movementKey, (original, match) => {
    // The original CSV replaces line breaks and commas in notes.
    const note = match.note?.replace(/[\n,]/g, ' ').trim().normalize('NFC');
    return movementKey(original) !== movementKey(match) || note === original.note
      ? { ...match, note: match.note } : original;
  });
  const investments = matchRows(history.investments, live.investments, investmentKey,
    original => original, investmentTerms);
  const cycleDates = new Set(live.cycles.map(cycle => cycle.fecha_inicio));
  const cycles = live.cycles.concat(history.cycles.filter(cycle => !cycleDates.has(cycle.fecha_inicio)))
    .sort((a, b) => a.fecha_inicio.localeCompare(b.fecha_inicio) || a.id.localeCompare(b.id));
  return {
    snapshot: { ...history, transactions: transactions.linked, investments: investments.linked },
    data: {
      ...live, cycles,
      transactions: transactions.matches.concat(transactions.missing, transactions.additional)
        .sort((a, b) => b.date.localeCompare(a.date)),
      investments: investments.matches.concat(investments.missing, investments.additional)
        .sort((a, b) => b.fecha_inicio.localeCompare(a.fecha_inicio))
    },
    audit: {
      movements: {
        original: history.transactions.length,
        matched: transactions.matches.length,
        original_only: transactions.missing.length,
        current_only_through_cutoff: transactions.additional.filter(item => item.date <= history.to).length,
        current_only_after_cutoff: transactions.additional.filter(item => item.date > history.to).length
      },
      investments: {
        original: history.investments.length,
        matched: investments.matches.length,
        original_only: investments.missing.length,
        current_only: investments.additional.length
      }
    }
  };
}

module.exports = { HISTORY_FILE, validateHistory, reconcileHistory };
