(() => {
  'use strict';
  const el = id => document.getElementById(id);
  const period = el('financePeriod');
  const cycle = el('financeCycle');
  const refresh = el('financeRefresh');
  const money = currency => new Intl.NumberFormat('es-AR', { style: 'currency', currency, maximumFractionDigits: 0 });
  const pesos = money('ARS');
  const dollars = money('USD');
  const time = new Intl.DateTimeFormat('es-AR', {
    dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Argentina/Cordoba'
  });
  let controller;

  function table(target, columns, rows) {
    if (!rows.length) {
      const message = document.createElement('p');
      message.textContent = 'Sin movimientos en este período.';
      target.replaceChildren(message);
      return;
    }
    const content = document.createElement('table');
    const header = content.createTHead().insertRow();
    for (const [name, numeric] of columns) {
      const cell = document.createElement('th');
      cell.scope = 'col';
      cell.textContent = name;
      if (numeric) cell.className = 'amount';
      header.append(cell);
    }
    const body = content.createTBody();
    for (const row of rows) {
      const line = body.insertRow();
      row.forEach((value, index) => {
        const cell = line.insertCell();
        cell.textContent = value;
        if (columns[index][1]) cell.className = 'amount';
      });
    }
    target.replaceChildren(content);
  }

  function render(data) {
    cycle.replaceChildren(new Option('Todos', ''), ...data.cycles.map(item => new Option(item.nombre, item.id)));
    cycle.value = data.cycle || '';
    el('financeIncome').textContent = pesos.format(data.income.ars);
    el('financeIncomeUsd').textContent = dollars.format(data.income.usd);
    el('financeExpense').textContent = pesos.format(data.expense.ars);
    el('financeExpenseUsd').textContent = dollars.format(data.expense.usd);
    el('financeResult').textContent = pesos.format(data.result.ars);
    const margin = data.margin === null ? '' : ` · Margen ${data.margin.toLocaleString('es-AR', { maximumFractionDigits: 1 })}%`;
    el('financeMargin').textContent = dollars.format(data.result.usd) + margin;
    el('financeInvestment').textContent = pesos.format(data.investment);
    el('financeInvestmentCount').textContent = data.active_investments === 1
      ? '1 inversión activa' : `${data.active_investments} inversiones activas`;
    table(el('financeTrend'), [['Fecha'], ['Ingresos', true], ['Gastos', true]],
      [...data.trend].reverse().map(row => [row.date.split('-').reverse().join('/'), pesos.format(row.income), pesos.format(row.expense)]));
    table(el('financeCategories'), [['Categoría'], ['Tipo'], ['Importe', true]], data.categories.map(row =>
      [row.name, row.type === 'income' ? 'Ingreso' : 'Gasto', pesos.format(row.amount)]));
    el('financeStatus').textContent = `${data.stale ? 'Última lectura' : 'Actualizado'} ${time.format(new Date(data.updated_at))} · ${data.movements} movimientos`;
    el('financeStatus').dataset.error = 'false';
    el('financeKpis').hidden = false;
    el('financeDetails').hidden = false;
  }

  async function load() {
    controller?.abort();
    const current = new AbortController();
    controller = current;
    refresh.disabled = true;
    el('financeStatus').textContent = 'Consultando datos de PÜR Control…';
    try {
      const query = new URLSearchParams({ period: period.value, cycle: cycle.value });
      const response = await fetch('/api/finance-overview?' + query, { signal: current.signal });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      if (controller === current) render(data);
    } catch (error) {
      if (current.signal.aborted) return;
      el('financeStatus').textContent = error.message || 'No se pudo consultar PÜR Control.';
      el('financeStatus').dataset.error = 'true';
      el('financeKpis').hidden = true;
      el('financeDetails').hidden = true;
    } finally {
      if (controller === current) refresh.disabled = false;
    }
  }

  for (const filter of [period, cycle]) filter.addEventListener('change', load);
  refresh.addEventListener('click', load);
  load();
})();
