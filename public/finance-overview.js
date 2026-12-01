(() => {
  'use strict';
  const el = id => document.getElementById(id);
  const cycle = el('financeCycle');
  const refresh = el('financeRefresh');
  const views = [...document.querySelectorAll('[data-view]')];
  const panels = [...document.querySelectorAll('[data-panel]')];
  const periods = [...document.querySelectorAll('[data-period]')];
  const captions = {
    day: 'Hoy', week: 'Últimos 7 días', month: 'Este mes', quarter: 'Este trimestre',
    year: 'Este año', 'previous-year': 'Año anterior', all: 'Acumulado de todo el historial'
  };
  const pesos = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 });
  const exactPesos = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS' });
  const dollars = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'USD', currencyDisplay: 'code' });
  const number = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2 });
  const time = new Intl.DateTimeFormat('es-AR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Argentina/Cordoba' });
  let period = 'all';
  let activeView = location.hash === '#mayorista' ? 'wholesale' : 'home';
  let selectedCycle = 'all';
  let controller, loaded, entries;
  let trend = [];
  let showCurrencyDetails = false;

  function element(tag, text = '', className) {
    const node = document.createElement(tag);
    node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function card(label, value, detail, tone) {
    const item = element('article', '', 'control-card');
    item.append(element('p', label, 'control-label'), element('p', value, ['control-value', tone].filter(Boolean).join(' ')));
    if (detail) item.append(element('p', detail, 'control-note'));
    return item;
  }

  function recorded(value, formatter, missing = 0) {
    if (value === null || (missing && value === 0)) return '—';
    return formatter.format(value) + (missing ? ' parcial' : '');
  }

  function flows(data) {
    const { expense, income } = data.currency_missing;
    return [
      card('Gastos registrados', recorded(data.expense.ars, exactPesos, expense.ars),
        recorded(data.expense.usd, dollars, expense.usd), 'control-expense'),
      card('Ingresos registrados', recorded(data.income.ars, exactPesos, income.ars),
        recorded(data.income.usd, dollars, income.usd), 'control-income')
    ];
  }

  function margin(data) {
    return [
      card('Margen neto', recorded(data.result.ars, pesos), recorded(data.result.usd, dollars),
        data.result.ars < 0 ? 'control-expense' : 'control-income'),
      card('% Margen', data.margin === null ? '—' : number.format(data.margin) + '%', '',
        data.margin < 0 ? 'control-expense' : 'control-accent')
    ];
  }

  function table(target, columns, rows, empty = 'Sin movimientos en este período.') {
    if (!rows.length) {
      target.replaceChildren(element('p', empty, 'control-empty'));
      return;
    }
    const content = element('table');
    const header = content.createTHead().insertRow();
    for (const [name, numeric] of columns) {
      const cell = element('th', name, numeric ? 'amount' : '');
      cell.scope = 'col';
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

  const formatDate = date => date.split('-').reverse().join('/');
  const typeLabel = type => type === 'income' ? 'Ingreso' : 'Gasto';
  const formatRate = rate => rate == null ? '—' : number.format(rate) + '%';

  function renderEntries() {
    el('financeMovementDetail').hidden = !entries;
    el('financeMovementSearchLabel').hidden = !entries;
    el('financeDetailAccess').hidden = Boolean(entries);
    if (!entries) {
      el('financeEntries').replaceChildren();
      return;
    }
    const type = el('financeMovementType').value;
    const search = el('financeMovementSearch').value.trim().toLocaleLowerCase('es-AR');
    const rows = entries.filter(row => (!type || row.type === type) &&
      (!search || (row.category + ' ' + row.note).toLocaleLowerCase('es-AR').includes(search)));
    el('financeMovementCount').textContent = number.format(rows.length) + ' de ' + number.format(entries.length) + ' movimientos';
    table(el('financeEntries'), [['Fecha'], ['Tipo'], ['Categoría'], ['ARS', true], ['USD', true], ['Nota']],
      rows.map(row => [formatDate(row.date), typeLabel(row.type), row.category,
        recorded(row.ars, exactPesos), recorded(row.usd, dollars), row.note]));
  }

  function renderTrend() {
    const type = el('financeMovementType').value;
    const keys = type ? [type] : ['income', 'expense'];
    const labels = { income: 'Ingresos', expense: 'Gastos' };
    el('financeTrendTitle').textContent = type ? labels[type] + ' por fecha' : 'Totales por fecha';
    const rows = trend.filter(row => !type || row[type] !== 0 || row[type + '_usd'] !== 0);
    const columns = keys.flatMap(key => showCurrencyDetails
      ? [[labels[key] + ' ARS', true], [labels[key] + ' USD', true]] : [[labels[key], true]]);
    table(el('financeTrend'), [['Fecha'], ...columns],
      rows.map(row => [formatDate(row.date), ...keys.flatMap(key => {
        const ars = recorded(row[key], exactPesos, row.missing[key].ars);
        return showCurrencyDetails ? [ars, recorded(row[key + '_usd'], dollars, row.missing[key].usd)] : [ars];
      })]),
      type ? 'Sin ' + labels[type].toLowerCase() + ' registrados en este período.' : undefined);
  }

  function renderWholesale(wholesale) {
    el('financeWholesaleSummary').replaceChildren(
      card('Ventas mayoristas', exactPesos.format(wholesale.revenue),
        number.format(wholesale.orders) + ' ventas · ' + number.format(wholesale.units) + ' unidades', 'control-accent'),
      card('Ventas sin ingreso identificado', exactPesos.format(wholesale.pending_amount),
        number.format(wholesale.pending) + ' pendientes de conciliar', 'control-expense')
    );
    el('financeWholesaleDetail').hidden = !wholesale.entries;
    if (!wholesale.entries) return;
    const rows = wholesale.entries.map(sale => {
      const items = sale.items.map(item => {
        const price = item.unit_price_cents == null ? '' : ' a ' + exactPesos.format(item.unit_price_cents / 100) + ' c/u';
        return number.format(item.units) + ' × ' + item.product + price;
      }).join(' · ');
      const income = sale.income_date ? 'Coincide por importe · ' + formatDate(sale.income_date) : 'Sin ingreso identificado';
      return [formatDate(sale.date), sale.customer, items, exactPesos.format(sale.revenue), income];
    });
    table(el('financeWholesaleEntries'), [['Fecha del remito'], ['Cliente'], ['Productos'],
      ['Total ARS', true], ['Ingreso de caja']], rows, 'Sin ventas mayoristas en este período.');
  }

  function chart(rows) {
    const target = el('financeChart');
    if (!rows.length) {
      target.replaceChildren(element('p', 'Sin movimientos en este período.', 'control-empty'));
      return;
    }
    const max = rows.reduce((highest, row) => Math.max(highest, row.income, row.expense), 1);
    target.replaceChildren(...rows.map(row => {
      const date = formatDate(row.date);
      const item = element('div', '', 'control-chart-row');
      const bars = element('div', '', 'control-bars');
      for (const [key, label, color] of [
        ['income', 'Ingresos', 'control-income'], ['expense', 'Gastos', 'control-expense']
      ]) {
        const value = row[key];
        const shown = recorded(value, pesos, row.missing[key].ars);
        const bar = element('div', '', 'control-bar ' + color);
        const progress = element('progress');
        progress.max = max;
        progress.value = Math.max(0, value);
        progress.setAttribute('aria-label', label + ' · ' + date + ' · ' + shown);
        bar.append(progress, element('span', shown));
        bars.append(bar);
      }
      item.append(element('span', date), bars);
      return item;
    }));
  }

  function showView() {
    for (const button of views) button.setAttribute('aria-pressed', String(button.dataset.view === activeView));
    for (const panel of panels) panel.hidden = panel.dataset.panel !== activeView;
    const current = views.find(button => button.dataset.view === activeView);
    el('financeHeading').textContent = activeView === 'home' ? 'Control financiero' : current.textContent;
    el('financeFilters').hidden = !loaded || ['investments', 'stock'].includes(activeView);
    el('financeCoverage').hidden = el('financeFilters').hidden || activeView === 'wholesale';
    el('financeCurrencyNote').hidden = el('financeCoverage').hidden || !showCurrencyDetails;
  }

  function render(data) {
    cycle.replaceChildren(...[...data.cycles].reverse().map(item => new Option(item.nombre, item.id)),
      new Option('Todos los ciclos', 'all'));
    cycle.value = data.cycle || 'all';
    for (const button of periods) button.setAttribute('aria-pressed', String(button.dataset.period === data.period));
    el('financePeriodTitle').textContent = captions[data.period];
    const { from, to } = data.coverage;
    const dateRange = from === to ? formatDate(from || '') : formatDate(from) + ' al ' + formatDate(to);
    el('financeCoverage').textContent = data.movements
      ? number.format(data.movements) + ' movimientos · ' + dateRange
      : 'Sin movimientos registrados en este período.';
    const missing = data.currency_missing;
    const counts = ['ars', 'usd'].map(currency => [currency, missing.income[currency] + missing.expense[currency]]);
    showCurrencyDetails = counts.some(([, count]) => count > 0);
    el('financeCurrencyNote').textContent = counts.filter(([, count]) => count > 0).map(([currency, count]) =>
      number.format(count) + (count === 1 ? ' movimiento sin importe en ' : ' movimientos sin importe en ') +
      currency.toUpperCase()).join(' · ');
    el('financeSummary').replaceChildren(...flows(data), ...margin(data));
    renderWholesale(data.wholesale);
    el('financeMargin').replaceChildren(...margin(data));
    el('financeInvestment').replaceChildren(
      card('Capital invertido activo', pesos.format(data.investment), '', 'control-accent'),
      card('Inversiones activas', number.format(data.active_investments))
    );
    el('financeInvestmentDetail').hidden = !data.investment_entries;
    table(el('financeInvestmentEntries'),
      [['Inversión'], ['Fecha de inicio'], ['Estado'], ['Capital ARS', true], ['Tasa mensual', true], ['Tasa anual', true]],
      (data.investment_entries || []).map(row =>
        [row.name, formatDate(row.date), row.active ? 'Activa' : 'Archivada', exactPesos.format(row.amount),
          formatRate(row.monthly_rate), formatRate(row.annual_rate)]),
      'Sin inversiones registradas.');
    entries = data.entries;
    renderEntries();
    trend = [...data.trend].reverse();
    chart(trend);
    renderTrend();
    table(el('financeCategories'), [['Categoría'], ['Tipo'], ['ARS', true], ...(showCurrencyDetails ? [['USD', true]] : [])],
      data.categories.map(row => [row.name, typeLabel(row.type), recorded(row.amount, exactPesos, row.missing.ars),
        ...(showCurrencyDetails ? [recorded(row.amount_usd, dollars, row.missing.usd)] : [])]));
    table(el('financeStock'), [['Producto'], ['Unidades', true]], (data.stock || []).map(row =>
      [[row.name, row.variant].filter(Boolean).join(' · '), number.format(row.units)]),
      data.stock ? 'Sin productos activos.' : 'Stock pendiente de actualización.');
    const status = el('financeStatus');
    status.textContent = (data.stale ? 'Última lectura' : 'Actualizado') + ' ' + time.format(new Date(data.updated_at));
    status.dataset.warning = String(data.stale);
    loaded = true;
    el('financePanels').hidden = false;
    showView();
  }

  async function load() {
    controller?.abort();
    const current = new AbortController();
    controller = current;
    const query = new URLSearchParams({ period, cycle: selectedCycle });
    refresh.disabled = true;
    const status = el('financeStatus');
    status.dataset.warning = 'false';
    status.textContent = 'Consultando PÜR Control…';
    el('financePanels').hidden = true;
    el('financeCoverage').hidden = true;
    el('financeCurrencyNote').hidden = true;
    try {
      const response = await fetch('/api/finance-overview?' + query, { signal: current.signal });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      if (controller === current) render(data);
    } catch (error) {
      if (current.signal.aborted) return;
      status.textContent = error.message || 'No se pudo consultar PÜR Control.';
      status.dataset.warning = 'true';
    } finally {
      if (controller === current) refresh.disabled = false;
    }
  }

  for (const button of views) button.addEventListener('click', () => {
    activeView = button.dataset.view;
    showView();
  });
  for (const button of periods) button.addEventListener('click', () => {
    period = button.dataset.period;
    load();
  });
  cycle.addEventListener('change', () => { selectedCycle = cycle.value; load(); });
  el('financeMovementSearch').addEventListener('input', renderEntries);
  el('financeMovementType').addEventListener('change', () => {
    renderEntries();
    renderTrend();
  });
  el('financeOpenExpenses').addEventListener('click', () => {
    const needsFullHistory = period !== 'all' || selectedCycle !== 'all';
    period = 'all';
    selectedCycle = 'all';
    el('financeMovementType').value = 'expense';
    el('financeMovementSearch').value = '';
    activeView = 'movements';
    showView();
    el('financeHeading').focus();
    if (needsFullHistory) load();
    else {
      renderEntries();
      renderTrend();
    }
  });
  refresh.addEventListener('click', load);
  load();
})();
