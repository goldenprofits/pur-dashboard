(() => {
  const el = id => document.getElementById(id);
  const main = document.querySelector('.control-main');
  const views = [...document.querySelectorAll('[data-view]')];
  const panels = [...document.querySelectorAll('[data-panel]')];
  const periodButtons = [...document.querySelectorAll('[data-period]')];
  const filters = el('financeFilters');
  const sheet = el('financeSheet');
  const chart = window.PurFinanceCharts;
  const captions = { day: 'Hoy', week: 'Últimos 7 días', month: 'Este mes', quarter: 'Este trimestre',
    year: 'Este año', all: 'Todo el historial' };
  const ars = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 });
  const exactArs = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS' });
  const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
  const number = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2 });
  const dateFormat = new Intl.DateTimeFormat('es-AR', { dateStyle: 'medium', timeZone: 'UTC' });
  const time = new Intl.DateTimeFormat('es-AR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Argentina/Cordoba' });
  const date = value => dateFormat.format(new Date((value.length === 7 ? value + '-01' : value) + 'T00:00:00Z'));
  const typeLabel = type => ({ income: 'Ingreso', expense: 'Gasto', exchange: 'Cambio de moneda' })[type];
  const iconPaths = {
    home: 'M3 10 12 3l9 7v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1zm6 11v-8h6v8',
    chart: 'M3 3v18h18M8 16v-5m5 5V7m5 9v-3',
    list: 'M9 6h12M9 12h12M9 18h12M3 6h1m-1 6h1m-1 6h1',
    trend: 'M3 17l6-6 4 4 7-8m-5 0h5v5',
    down: 'm3 7 6 6 4-4 7 8m-5 0h5v-5',
    wallet: 'M20 9V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-2m-4-7h5v7h-5a3.5 3.5 0 0 1 0-7zm0 3.5h.01',
    box: 'm12 3 9 5v8l-9 5-9-5V8zm0 9 9-4m-9 4L3 8m9 4v9M7.5 5.5l9 5',
    settings: 'm10 3-1 3-3 1-2 3 2 2v2l-2 2 2 3 3-1 2 3 3-1 1-2 3-1 2-3-2-2V9l1-2-2-3-3 1-2-2zm4 9a2 2 0 1 1-4 0 2 2 0 0 1 4 0z',
    sun: 'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19m0-14-1.4 1.4M6.4 17.6 5 19m11-7a4 4 0 1 1-8 0 4 4 0 0 1 8 0z',
    moon: 'M21 13a9 9 0 0 1-10-10 9 9 0 1 0 10 10z',
    plus: 'M12 5v14M5 12h14',
    refresh: 'M20 7v5h-5M4 17v-5h5M5 8a8 8 0 0 1 14-1l1 5M4 12l1 5a8 8 0 0 0 14-1',
    close: 'm6 6 12 12M18 6 6 18',
    back: 'm12 5-7 7 7 7M5 12h14',
    download: 'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',
    edit: 'm13 6 5 5M4 20l5-1L21 7l-4-4L5 15z',
    trash: 'M4 6h16M9 6V3h6v3m3 0-1 14H7L6 6m4 4v6m4-6v6',
    archive: 'M5 8v12h14V8M3 4h18v4H3zm6 9h6',
    percent: 'M4 20 20 4M9 7a2 2 0 1 1-4 0 2 2 0 0 1 4 0zm10 10a2 2 0 1 1-4 0 2 2 0 0 1 4 0z',
    calendar: 'M3 6h18v15H3zm5-4v6m8-6v6M3 11h18',
    dollar: 'M12 2v20m5-16H9a3 3 0 0 0 0 6h6a3 3 0 0 1 0 6H6'
  };
  const viewForHash = { '#dashboard': 'dashboard', '#movimientos': 'movements', '#rentabilidad': 'margin',
    '#inversiones': 'investments', '#stock': 'stock', '#ajustes': 'settings', '#mayorista': 'wholesale', '#por-cobrar': 'receivables' };
  const selectedPeriods = { home: 'month', dashboard: 'month', margin: 'all', wholesale: 'all' };
  let activeView = viewForHash[location.hash] || 'home';
  let selectedCycle = 'all', data, settings, movementList, controller, draft, investmentEdit, receiving;
  let setTab = 'account', investTab = 'active', toastTimer, visibleMovements = [];

  function element(tag, text = '', className) {
    const node = document.createElement(tag);
    node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function icon(name) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    const path = document.createElementNS(ns, 'path');
    for (const [key, value] of Object.entries({ width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none',
      stroke: 'currentColor', 'stroke-width': '1.7', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) {
      svg.setAttribute(key, value);
    }
    path.setAttribute('d', iconPaths[name]);
    svg.append(path);
    return svg;
  }

  function button(text, action, className = 'control-button') {
    const node = element('button', text, className);
    node.type = 'button';
    node.addEventListener('click', action);
    return node;
  }

  function iconButton(label, glyph, action, extra = '') {
    const node = button('', action, 'control-icon-button ' + extra);
    node.setAttribute('aria-label', label);
    node.title = label;
    node.append(icon(glyph));
    return node;
  }

  function recorded(value, format, missing = 0) {
    if (value == null || (missing && value === 0)) return '—';
    return format.format(value) + (missing ? ' *' : '');
  }

  function metric(label, value, detail, tone, glyph, smallNote, plain = false) {
    const box = element(plain ? 'div' : 'article', '', (plain ? '' : 'control-card control-kpi ') + 'tone-' + tone);
    box.append(element('p', label, 'control-label'), element('p', value, 'control-value'));
    if (detail) box.append(element('p', detail, 'control-note'));
    if (smallNote) box.append(element('p', smallNote, 'control-note control-small-note'));
    if (!plain && glyph) box.append(icon(glyph));
    return box;
  }

  function flowMetrics(periodTotals, missing, plain = false) {
    return ['income', 'expense'].map(type => metric(type === 'income' ? 'Ingresos' : 'Gastos',
      recorded(periodTotals[type].ars, ars, missing[type].ars), recorded(periodTotals[type].usd, usd, missing[type].usd),
      type, type === 'income' ? 'trend' : 'down', '', plain));
  }

  function knownMargin(report) {
    const partial = ['ars','usd'].map(key => [key, report.currency_missing.income[key] + report.currency_missing.expense[key]]);
    const result = Object.fromEntries(partial.map(([key,count]) =>
      [key, { total: report.result[key] ?? report.income[key] - report.expense[key], count }]));
    const percent = report.margin ?? (report.income.ars > 0 ? result.ars.total / report.income.ars * 100 : null);
    return { ...result, percent };
  }

  function marginMetrics(report, plain = false) {
    const margin = knownMargin(report);
    const percent = margin.percent === null ? (report.movements ? '—' : '0,0%') :
      number.format(margin.percent) + '%' + (margin.ars.count ? ' *' : '');
    return [metric('Margen neto', recorded(margin.ars.total, ars, margin.ars.count), recorded(margin.usd.total, usd, margin.usd.count),
      margin.ars.total < 0 ? 'expense' : 'income', 'dollar', plain ? '' : 'Ingresos − gastos', plain),
    metric('% Margen', percent, '', margin.percent < 0 ? 'expense' : 'accent', 'percent', '', plain)];
  }

  function table(target, headers, rows, empty = 'Sin registros en este período.') {
    if (!rows.length) {
      target.replaceChildren(element('p', empty, 'control-empty'));
      return;
    }
    const wrap = element('div', '', 'control-scroll');
    const grid = element('table');
    const line = grid.createTHead().insertRow();
    for (const [label, numeric] of headers) {
      const cell = element('th', label, numeric ? 'amount' : '');
      cell.scope = 'col';
      line.append(cell);
    }
    const body = grid.createTBody();
    rows.forEach(row => {
      const line = body.insertRow();
      row.forEach((value, i) => {
        const cell = line.insertCell();
        cell.append(value);
        if (headers[i][1]) cell.className = 'amount';
      });
    });
    wrap.append(grid);
    target.replaceChildren(wrap);
  }

  function toast(message) {
    const node = el('financeToast');
    node.textContent = message;
    node.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { node.hidden = true; }, 3500);
  }

  async function request(path, options) {
    const response = await fetch(path, options);
    const json = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(json.error || 'No se pudo completar la operación.');
    return json;
  }

  function editApi(kind, method, value, id, action = '') {
    return request('/api/finance/' + kind + (id ? '/' + encodeURIComponent(id) : '') + (action ? '/' + action : ''), {
      method,
      ...(value ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value) } : {})
    });
  }

  function confirm(title, description, action) {
    const dialog = el('financeConfirm');
    el('financeConfirmTitle').textContent = title;
    el('financeConfirmMessage').textContent = description;
    dialog.returnValue = 'cancel';
    dialog.addEventListener('close', async () => {
      if (dialog.returnValue !== 'confirm') return;
      try { await action(); } catch (error) { toast(error.message); }
    }, { once: true });
    dialog.showModal();
  }

  function renderHome() {
    const dailyMissing = { income: data.daily.income.missing, expense: data.daily.expense.missing };
    el('financeToday').replaceChildren(...flowMetrics(data.daily, dailyMissing));
    el('financeSummary').replaceChildren(...flowMetrics(data, data.currency_missing, true), ...marginMetrics(data, true));
    el('financePeriodTitle').textContent = captions[data.period];
    if (settings) el('financeGoal').textContent = settings.goal;
  }

  function renderDashboard() {
    const rows = data.chart_days;
    const days = rows.filter(row => row.date.length === 10);
    const monthly = rows.some(row => row.date.length === 7);
    const cards = [...flowMetrics(data, data.currency_missing), ...marginMetrics(data),
      metric('Capital invertido', ars.format(data.investment), '', 'accent', 'wallet')];
    const best = days.filter(row => !row.missing.income.ars).reduce((top, row) => !top || row.income > top.income ? row : top, null);
    const worst = days.filter(row => !row.missing.income.ars && !row.missing.expense.ars).reduce((bottom, row) =>
      !bottom || row.income - row.expense < bottom.income - bottom.expense ? row : bottom, null);
    if (best?.income > 0) cards.push(metric('Mejor día', ars.format(best.income), usd.format(best.income_usd), 'accent', 'calendar', date(best.date)));
    if (worst && worst.income - worst.expense < 0) cards.push(metric('Peor margen', ars.format(worst.income - worst.expense), '',
      'expense', 'calendar', date(worst.date)));
    el('financeDashboardMetrics').replaceChildren(...cards);
    el('financeFlowsChart').previousElementSibling.textContent = monthly ? 'Ingresos vs Gastos mensuales' : 'Ingresos vs Gastos diarios';
    chart.timeSeries(el('financeFlowsChart'), rows, 'flows', monthly ? 'Ingresos y gastos mensuales en pesos' : 'Ingresos y gastos diarios en pesos');
    chart.timeSeries(el('financeNetChart'), rows, 'net', 'Evolución del margen diario en pesos');
    chart.donut(el('financeExpensesChart'), data.categories.filter(row => row.type === 'expense'));
    chart.channels(el('financeChannelsChart'), data.categories.filter(row => row.type === 'income'));
  }

  function pickMovementCategories(rows) {
    const select = el('financeCategory');
    const current = select.value;
    const type = el('financeMovementType').value;
    const categories = [...new Set(rows.filter(row => !type || row.type === type).map(row => row.category))]
      .sort((a, b) => a.localeCompare(b, 'es'));
    select.replaceChildren(new Option('Todas las categorías', ''), ...categories.map(name => new Option(name, name)));
    select.value = categories.includes(current) ? current : '';
  }

  function renderMovements() {
    const target = el('financeEntries');
    const count = el('financeMovementCount');
    el('financeCsv').disabled = true;
    if (!movementList) {
      count.textContent = '';
      target.replaceChildren(element('p', 'Cargando movimientos…', 'control-empty'));
      return;
    }
    if (!movementList.entries) {
      visibleMovements = [];
      count.textContent = '';
      const note = element('p', 'Activá la edición de Finanzas en este navegador para consultar y registrar movimientos.', 'control-empty');
      target.replaceChildren(note);
      return;
    }
    const rows = movementList.entries;
    pickMovementCategories(rows);
    const type = el('financeMovementType').value;
    const category = el('financeCategory').value;
    const search = el('financeMovementSearch').value.trim().toLocaleLowerCase('es');
    const from = el('financeFrom').value, to = el('financeTo').value;
    visibleMovements = rows.filter(row => (!type || row.type === type) && (!category || row.category === category) &&
      (!from || row.date >= from) && (!to || row.date <= to) &&
      (!search || [row.category, row.payer, row.note].join(' ').toLocaleLowerCase('es').includes(search)));
    count.textContent = number.format(visibleMovements.length) + (visibleMovements.length === 1 ? ' movimiento' : ' movimientos');
    el('financeCsv').disabled = !visibleMovements.length;
    if (!visibleMovements.length) {
      target.replaceChildren(element('p', 'Sin movimientos para estos filtros.', 'control-empty'));
      return;
    }
    target.replaceChildren(...visibleMovements.map(row => {
      const exchange = row.type === 'exchange';
      const line = element('article', '', 'control-movement tone-' + (exchange ? 'accent' : row.type));
      const glyph = exchange ? '⇄' : settings?.categories.find(ref => ref.type === row.type && ref.name === row.category)?.icon || '📌';
      const mark = element('span', glyph, 'control-movement-icon');
      mark.setAttribute('aria-hidden', 'true');
      const copy = element('div', '', 'control-movement-copy');
      const title = element('p', row.category, 'control-movement-name');
      title.append(element('span', typeLabel(row.type), 'control-badge'));
      const rate = exchange ? exactArs.format(row.exchange_rate) + ' por USD' : '';
      copy.append(title, element('p', [date(row.date), row.payer, rate, row.note].filter(Boolean).join(' · '), 'control-note'));
      const money = element('div', '', 'control-movement-money');
      const sign = row.type === 'expense' ? '−' : '+';
      money.append(element('strong', row.ars == null ? sign + usd.format(row.usd) + ' USD' : sign + exactArs.format(row.ars)));
      if (row.ars != null && row.usd != null) {
        const dollars = exchange ? '−USD ' + number.format(row.usd) : usd.format(row.usd) + ' USD';
        money.append(element('p', dollars, 'control-note'));
      }
      const actions = element('div', '', 'control-row-actions');
      if (row.id && row.editable && settings) actions.append(
        iconButton('Editar ' + row.category, 'edit', () => openMovement(row.type, row)),
        iconButton('Eliminar ' + row.category, 'trash', () => confirm('Eliminar movimiento', 'Se quitará del historial de movimientos.', async () => {
          await editApi('movements', 'DELETE', null, row.id);
          toast('Movimiento eliminado.');
          await load();
        }), 'control-delete'));
      line.append(mark, copy, money, actions);
      return line;
    }));
  }

  function scheduledAmount(row) {
    return (row.currency === 'ars' ? exactArs : usd).format(row.amount) + ' ' + row.currency.toUpperCase();
  }

  function openReceipt(row) {
    receiving = row;
    const dialog = el('financeReceive');
    const input = el('financeReceiveForm').elements.date;
    input.max = data.today;
    input.value = data.today;
    el('financeReceiveSummary').textContent = [row.payer || row.category, scheduledAmount(row)].join(' · ');
    el('financeReceiveError').hidden = true;
    dialog.showModal();
  }

  function renderReceivables() {
    const target = el('financeReceivableEntries');
    const count = el('financeReceivableCount');
    if (!data?.receivables) {
      count.textContent = '';
      target.replaceChildren(element('p', 'Cargando cobros agendados…', 'control-empty'));
      return;
    }
    const selected = el('financeReceivableDate').value;
    const rows = data.receivables.filter(row => !selected || row.date === selected);
    const totals = { ars: 0, usd: 0 };
    for (const row of rows) totals[row.currency] += row.amount;
    count.textContent = rows.length ? [
      number.format(rows.length) + (rows.length === 1 ? ' cobro pendiente' : ' cobros pendientes'),
      totals.ars ? scheduledAmount({ currency: 'ars', amount: totals.ars }) : '',
      totals.usd ? scheduledAmount({ currency: 'usd', amount: totals.usd }) : ''
    ].filter(Boolean).join(' · ') : '';
    if (!rows.length) {
      target.replaceChildren(element('p', selected ? 'No hay cobros pendientes para esta fecha.' :
        'Todavía no hay cobros pendientes. Podés agendar el próximo ingreso.', 'control-empty'));
      return;
    }
    const list = element('div', '', 'control-receivable-list');
    for (const row of rows) {
      const line = element('article', '', 'control-movement tone-' + (row.date < data.today ? 'expense' : 'income'));
      const copy = element('div', '', 'control-movement-copy');
      const title = element('p', row.payer || row.category, 'control-movement-name');
      const dateStatus = row.date < data.today ? 'Vencido' : row.date === data.today ? 'Vence hoy' : 'Agendado';
      title.append(element('span', dateStatus, 'control-badge'));
      copy.append(title, element('p', [date(row.date), row.payer && row.category, row.note].filter(Boolean).join(' · '), 'control-note'));
      const amount = element('div', '', 'control-movement-money');
      amount.append(element('strong', scheduledAmount(row)));
      const actions = element('div', '', 'control-row-actions');
      actions.append(button('Marcar cobrado', () => openReceipt(row)),
        iconButton('Editar cobro', 'edit', () => openMovement('income', row, { scheduled: true })),
        iconButton('Cancelar cobro', 'trash', () => confirm('Cancelar cobro', 'Se quitará de la lista de cobros pendientes.', async () => {
          await editApi('receivables', 'DELETE', { version: row.version }, row.id);
          toast('Cobro cancelado.');
          await load();
        }), 'control-delete'));
      line.append(copy, amount, actions);
      list.append(line);
    }
    target.replaceChildren(list);
  }

  function exportCsv() {
    const safeText = value => /^[\s]*[=+\-@]/.test(value) ? "'" + value : value;
    const csvCell = value => '"' + String(value ?? '').replaceAll('"','""') + '"';
    const rows = [['Fecha', 'Tipo', 'Categoría', 'ARS', 'USD', 'Nota', 'Cotización ARS por USD'], ...visibleMovements.map(row =>
      [row.date, typeLabel(row.type), safeText(row.category), row.ars, row.type === 'exchange' ? -row.usd : row.usd,
        safeText(row.note), row.exchange_rate])];
    const blob = new Blob(['\ufeff' + rows.map(row => row.map(csvCell).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const link = element('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'pur-movimientos.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  function toMonday(day) {
    const monday = new Date(day + 'T00:00:00Z');
    monday.setUTCDate(monday.getUTCDate() - (monday.getUTCDay() + 6) % 7);
    return monday.toISOString().slice(0, 10);
  }

  function renderMargin() {
    const margin = knownMargin(data);
    const result = margin.percent;
    const hero = el('financeMargin');
    hero.className = 'control-card control-highlight tone-' + (result < 0 ? 'expense' : 'income');
    hero.replaceChildren(element('p', 'De cada $100 que vendés', 'control-note'),
      element('p', result === null ? 'Margen sin calcular' : 'te quedan $' + number.format(result) + (margin.ars.count ? ' *' : ''), 'control-value'),
      element('p', 'Vendiste ' + ars.format(data.income.ars) + ' · Gastaste ' + ars.format(data.expense.ars) +
        ' · Margen ' + recorded(margin.ars.total, ars, margin.ars.count), 'control-note'));
    const weekly = new Map();
    for (const day of data.chart_days) {
      const monday = day.date.length === 7 ? day.date : toMonday(day.date);
      const week = weekly.get(monday) || { date: monday, income: 0, expense: 0, missing: { income: { ars: 0 }, expense: { ars: 0 } } };
      week.income += day.income;
      week.expense += day.expense;
      week.missing.income.ars += day.missing.income.ars;
      week.missing.expense.ars += day.missing.expense.ars;
      weekly.set(monday, week);
    }
    const monthly = data.chart_days.some(row => row.date.length === 7);
    const heading = el('financeWeeklyChart').parentElement.querySelector('h2');
    heading.textContent = monthly ? 'Mes a mes' : 'Semana a semana';
    heading.nextElementSibling.textContent = monthly ? 'Ingresos, gastos y margen mensual.' : 'Ingresos, gastos y margen semanal.';
    chart.timeSeries(el('financeWeeklyChart'), [...weekly.values()], 'weekly', monthly ? 'Ingresos, gastos y margen mensual en pesos' : 'Ingresos, gastos y margen semanal en pesos');
    const expenses = data.categories.filter(row => row.type === 'expense' && row.amount > 0);
    const list = element('div', '', 'control-category-bars');
    for (const row of expenses) {
      const item = element('div');
      const line = element('p', '', 'control-category-label');
      line.append(element('span', row.name), element('span',
        (data.income.ars > 0 ? '$' + number.format(row.amount / data.income.ars * 100) + ' · ' : '') + ars.format(row.amount)));
      const bar = element('progress');
      bar.max = expenses[0].amount;
      bar.value = row.amount;
      bar.setAttribute('aria-label', row.name + ' · ' + ars.format(row.amount));
      item.append(line, bar);
      list.append(item);
    }
    el('financeCategories').replaceChildren(expenses.length ? list : element('p', 'Sin gastos para este período.', 'control-empty'));
    renderProductMargin();
  }

  function renderProductMargin() {
    const target = el('financeProductMargin');
    const sales = data.product_sales || [];
    const names = { product: 'Todos los productos', channel: 'Todos los canales', customer: 'Todos los clientes', seller: 'Todos los vendedores' };
    const channelLabels = { stock: 'Stock y Logística', wholesale: 'Mayorista', 'mercado-libre': 'Mercado Libre', 'tienda-nube': 'Tienda Nube' };
    const picks = {};
    el('financeMarginFilters').hidden = !sales.length;
    for (const input of document.querySelectorAll('[data-margin-filter]')) {
      const key = input.dataset.marginFilter;
      const seen = [...new Set(key === 'product' ? sales.flatMap(sale => sale.items.map(item => item.product))
        : sales.map(sale => sale[key]).filter(Boolean))].sort((a,b) => a.localeCompare(b,'es'));
      const previous = input.value;
      input.replaceChildren(new Option(names[key],''), ...seen.map(value => new Option(key === 'channel' ? channelLabels[value] || value : value,value)));
      if (seen.includes(previous)) input.value = previous;
      picks[key] = input.value;
    }
    const products = new Map();
    for (const sale of sales) {
      if (['channel','customer','seller'].some(key => picks[key] && sale[key] !== picks[key])) continue;
      for (const item of sale.items) {
        if (picks.product && item.product !== picks.product) continue;
        const row = products.get(item.product) || { units: 0, revenue: 0, cost: 0, missingRevenue: false, missingCost: false };
        row.units += item.units;
        if (item.price !== null) row.revenue += item.price * item.units;
        else if (sale.items.length === 1) row.revenue += sale.revenue;
        else row.missingRevenue = true;
        if (item.cost != null) row.cost += item.cost;
        else if (sale.cost !== null && sale.items.length === 1) row.cost += sale.cost;
        else row.missingCost = true;
        products.set(item.product, row);
      }
    }
    table(target, [['Producto'], ['Unidades', true], ['Ventas ARS', true], ['Costo ARS', true], ['Margen ARS', true]],
      [...products].map(([name, row]) => [name, number.format(row.units), recorded(row.revenue, ars, row.missingRevenue),
        recorded(row.cost, ars, row.missingCost), row.missingCost || row.missingRevenue ? '—' : ars.format(row.revenue - row.cost)]),
      'Sin ventas de productos en este período.');
  }

  function renderWholesale() {
    const payload = data.wholesale;
    el('financeWholesaleSummary').replaceChildren(
      metric('Ventas mayoristas', exactArs.format(payload.revenue), number.format(payload.orders) + ' ventas · ' + number.format(payload.units) + ' unidades', 'accent', 'wallet'),
      metric('Ventas sin ingreso identificado', exactArs.format(payload.pending_amount), number.format(payload.pending) + ' pendientes de conciliar', 'expense', 'list'));
    el('financeWholesaleDetail').hidden = !payload.entries;
    if (!payload.entries) return;
    table(el('financeWholesaleEntries'), [['Fecha del remito'], ['Cliente'], ['Productos'], ['Total ARS', true], ['Ingreso de caja']],
      payload.entries.map(sale => [date(sale.date), sale.customer, sale.items.map(item =>
        item.units + ' × ' + item.product + (item.unit_price_cents == null ? '' : ' a ' + exactArs.format(item.unit_price_cents / 100))).join(' · '),
      exactArs.format(sale.revenue), sale.income_date ? 'Coincide por importe · ' + date(sale.income_date) : 'Sin ingreso identificado']));
  }

  function renderInvestments() {
    const rows = data.investment_entries || [];
    const active = rows.filter(row => row.active !== false);
    el('financeInvestment').replaceChildren(
      metric('Total invertido', ars.format(data.investment), '', 'accent', 'wallet'),
      metric('Retorno mensual estimado', ars.format(data.investment_return.month), '', 'income', 'trend'),
      metric('Retorno anual estimado', ars.format(data.investment_return.year), '', 'income', 'calendar'));
    el('financeInvestmentFormCard').hidden = !settings;
    const form = el('financeInvestmentForm');
    if (!form.elements.date.value) form.elements.date.value = data.today;
    form.elements.date.max = data.today;
    for (const node of document.querySelectorAll('[data-investment]')) {
      const tab = node.dataset.investment;
      node.setAttribute('aria-pressed', String(tab === investTab));
      node.textContent = tab === 'active' ? 'Activas (' + data.active_investments + ')' : 'Archivadas' + (settings ? ' (' + (rows.length - active.length) + ')' : '');
    }
    const rate = value => value == null ? '—' : number.format(value) + '%';
    table(el('financeInvestmentEntries'), [['Nombre'], ['Capital ARS', true], ['Fecha de inicio'], ['% mensual', true],
      ['% anual', true], ['Retorno mensual', true], ['Retorno anual', true], ['Acciones', true]],
    rows.filter(row => (row.active === false) === (investTab === 'archived')).map(row => {
      const actions = element('div', '', 'control-row-actions');
      actions.append(iconButton('Editar ' + row.name, 'edit', () => editInvestment(row)),
        iconButton((row.active === false ? 'Reactivar ' : 'Archivar ') + row.name, 'archive', async () => {
          try {
            await editApi('investments', 'PUT', { ...row, active: row.active === false }, row.id);
            toast(row.active === false ? 'Inversión reactivada.' : 'Inversión archivada.');
            await load();
          } catch (error) { toast(error.message); }
        }),
        iconButton('Eliminar ' + row.name, 'trash', () => confirm('Eliminar inversión', 'Se quitará del historial de Railway.', async () => {
          await editApi('investments', 'DELETE', null, row.id);
          toast('Inversión eliminada.');
          await load();
        }), 'control-delete'));
      return [row.name, exactArs.format(row.amount), date(row.date), rate(row.monthly_rate), rate(row.annual_rate),
        ars.format(row.amount * (row.monthly_rate || 0) / 100), ars.format(row.amount * (row.annual_rate || 0) / 100), actions];
    }), 'Sin inversiones en esta vista.');
    if (!active.length) return chart.empty(el('financeProjection'), 'Sin inversiones activas para proyectar.');
    const projection = Array.from({ length: 13 }, (_, month) => ({ label: month ? month + ' m' : 'Hoy',
      balance: active.reduce((sum, row) => {
        const factor = row.monthly_rate != null ? 1 + row.monthly_rate / 100 : (1 + (row.annual_rate || 0) / 100) ** (1 / 12);
        return sum + row.amount * factor ** month;
      },0) }));
    chart.timeSeries(el('financeProjection'), projection, 'projection', 'Proyección del capital a 12 meses');
  }

  function editInvestment(row) {
    investmentEdit = row;
    const form = el('financeInvestmentForm');
    form.reset();
    for (const field of ['name','amount','monthly_rate','annual_rate','note']) form.elements[field].value = row?.[field] ?? '';
    form.elements.date.value = row?.date || data.today;
    el('financeInvestmentTitle').textContent = row ? 'Editar inversión' : 'Nueva inversión';
    el('financeInvestmentSave').textContent = row ? 'Guardar cambios' : 'Agregar inversión';
    el('financeInvestmentCancel').hidden = !row;
    el('financeInvestmentError').hidden = true;
    delete form.dataset.requestId;
    if (row) form.elements.name.focus();
  }

  function renderSettings() {
    el('financeAccount').textContent = 'Podés editar Finanzas desde cualquier navegador.';
    for (const tab of document.querySelectorAll('[data-setting]')) {
      tab.disabled = !settings && tab.dataset.setting !== 'account';
      tab.setAttribute('aria-pressed', String(tab.dataset.setting === setTab));
    }
    for (const panel of document.querySelectorAll('[data-setting-panel]')) panel.hidden = panel.dataset.settingPanel !== setTab;
    el('financeGoalForm').hidden = !settings;
    if (!settings) return;
    el('financeGoalForm').elements.goal.value = settings.goal;
    el('financeExchangeForm').elements.exchange.value = settings.exchange_rate;
    const categories = el('financeSettingsCategories');
    categories.replaceChildren(...['expense','income'].map(type => {
      const group = element('article', '', 'control-card');
      group.append(element('h2', type === 'expense' ? 'Gastos' : 'Ingresos'));
      settings.categories.forEach((row, index) => {
        if (type !== row.type) return;
        const field = element('label', '', 'control-setting-row');
        const toggle = element('input');
        toggle.type = 'checkbox';
        toggle.checked = row.active;
        toggle.addEventListener('change', () => {
          const update = settings.categories.map((item,i) => i === index ? { ...item, active: toggle.checked } : item);
          saveSettings({ categories: update }).catch(() => { toggle.checked = row.active; });
        });
        field.append(element('span', row.icon + ' ' + row.name), toggle);
        group.append(field);
      });
      return group;
    }));
    const cycleForm = el('financeCycleForm');
    cycleForm.elements.date.max = data.today;
    cycleForm.elements.date.value ||= data.today;
    cycleForm.elements.name.value ||= 'Ciclo ' + (data.cycles.length + 1);
    const cycleList = el('financeCycleList');
    cycleList.replaceChildren(...[...data.cycles].reverse().map(cycle => {
      const row = element('div', '', 'control-setting-row');
      row.append(element('strong', cycle.nombre), element('span', date(cycle.fecha_inicio), 'control-note'));
      row.append(iconButton('Eliminar ' + cycle.nombre, 'trash', () => confirm('Eliminar ciclo', 'Se quitará el filtro de este ciclo. Sus movimientos seguirán en Todo el historial.', async () => {
        await editApi('cycles','DELETE',null,cycle.id);
        if (selectedCycle === cycle.id) selectedCycle = 'all';
        await load();
      }), 'control-delete'));
      return row;
    }));
    cycleList.hidden = !data.cycles.length;
  }

  async function saveSettings(changes) {
    const error = el('financeSettingsError');
    error.hidden = true;
    try {
      settings = await editApi('settings','PUT',changes);
      toast('Ajustes guardados.');
      renderSettings();
      if (data) renderHome();
    } catch (failure) {
      error.textContent = failure.message;
      error.hidden = false;
      throw failure;
    }
  }

  function view() {
    activeView = viewForHash[location.hash] || 'home';
    main.dataset.current = activeView;
    for (const link of views) {
      if (link.dataset.view === activeView) link.setAttribute('aria-current','page');
      else link.removeAttribute('aria-current');
    }
    for (const panel of panels) panel.hidden = panel.dataset.panel !== activeView;
    const slot = document.querySelector('[data-panel="' + activeView + '"] .control-filter-slot');
    filters.hidden = !slot;
    if (slot) slot.append(filters);
    el('financeFab').hidden = ['home','stock','receivables'].includes(activeView);
    el('financeCurrencyNote').hidden = !['home','dashboard','margin'].includes(activeView) || !el('financeCurrencyNote').textContent;
    for (const node of periodButtons) {
      node.hidden = activeView === 'margin' || (activeView === 'dashboard' && ['year','quarter'].includes(node.dataset.period));
      node.setAttribute('aria-pressed', String(selectedPeriods[activeView] === node.dataset.period));
    }
    filters.querySelector('.control-periods').hidden = activeView === 'margin';
  }

  function render(report) {
    data = report;
    settings = report.settings || null;
    const cycle = el('financeCycle');
    cycle.replaceChildren(new Option('Todo el historial','all'), ...[...report.cycles].reverse().map(row => new Option(row.nombre,row.id)));
    cycle.value = report.cycle || 'all';
    selectedCycle = cycle.value;
    el('financeAccess').textContent = settings ? 'Edición habilitada' : '';
    const currencyNote = el('financeCurrencyNote');
    const missing = ['ars','usd'].map(currency => [currency, report.currency_missing.income[currency] + report.currency_missing.expense[currency]]);
    currencyNote.textContent = missing.filter(([, count]) => count).map(([currency, count]) =>
      count + ' ' + (count === 1 ? 'movimiento sin importe' : 'movimientos sin importe') + ' en ' + currency.toUpperCase()).join(' · ');
    if (currencyNote.textContent) currencyNote.textContent = '* Totales parciales · ' + currencyNote.textContent;
    const status = el('financeStatus');
    status.textContent = (report.stale ? 'Última lectura del historial importado · ' : 'Actualizado · ') + time.format(new Date(report.updated_at));
    status.dataset.warning = 'false';
    if (activeView === 'home') renderHome();
    if (activeView === 'dashboard') renderDashboard();
    if (activeView === 'movements') { movementList = report; renderMovements(); }
    if (activeView === 'receivables') renderReceivables();
    if (activeView === 'margin') renderMargin();
    if (activeView === 'investments') renderInvestments();
    if (activeView === 'stock') window.PurFinanceStock.render(report);
    if (activeView === 'wholesale') renderWholesale();
    if (activeView === 'settings') renderSettings();
    view();
  }

  async function load(refresh = false) {
    controller?.abort();
    const current = new AbortController();
    controller = current;
    const status = el('financeStatus');
    const period = selectedPeriods[activeView] || 'all';
    const allCycles = ['movements', 'receivables'].includes(activeView);
    const cycle = allCycles ? 'all' : selectedCycle;
    const canRememberCycle = allCycles ? selectedCycle : null;
    const query = new URLSearchParams({ period, cycle, view: activeView, ...(refresh ? { reload: '1' } : {}) });
    el('financeRefresh').disabled = true;
    status.textContent = 'Cargando Finanzas…';
    status.dataset.warning = 'false';
    try {
      const report = await request('/api/finance-overview?' + query, { signal: current.signal });
      if (controller === current) {
        render(report);
        if (canRememberCycle) selectedCycle = canRememberCycle;
      }
    } catch (error) {
      if (current.signal.aborted) return;
      status.textContent = error.message;
      status.dataset.warning = 'true';
    } finally {
      if (controller === current) el('financeRefresh').disabled = false;
    }
  }

  function openMovement(type, row, { scheduled = false, date: expectedDate } = {}) {
    const wasOpen = sheet.open;
    if (!settings) {
      el('financeSheetTitle').textContent = 'Finanzas todavía no está disponible';
      el('financeSheetStep').textContent = '';
      el('financeBack').hidden = true;
      el('financeSheetError').hidden = true;
      el('financeSheetBody').replaceChildren(element('p',
        'Esperá a que termine de cargar el panel o volvé a intentar si hubo un error.', 'control-note'));
      if (!wasOpen) sheet.showModal();
      return;
    }
    if (type === 'exchange') {
      openExchange(row);
      return;
    }
    draft = row ? { ...row, scheduled, value: String(scheduled ? row.amount : row[row.currency]).replace('.', ','), step: 2, editId: row.id }
      : { id: crypto.randomUUID(), type, scheduled, currency: 'ars', value: '', date: expectedDate || data.today,
          note: '', payer: '', step: type ? 2 : 1 };
    renderSheet();
    if (!wasOpen) sheet.showModal();
    focusSheet();
  }

  function openExchange(row) {
    const form = el('financeExchangeForm').content.firstElementChild.cloneNode(true);
    const { amount, exchange_rate: rate, date, note } = form.elements;
    const output = form.querySelector('output');
    const submit = form.querySelector('button');
    const error = el('financeSheetError');
    const requestId = row ? undefined : crypto.randomUUID();
    amount.value = row?.usd ?? '';
    rate.value = row?.exchange_rate ?? '';
    date.value = row?.date || data.today;
    date.max = data.today;
    note.value = row?.note || '';
    const update = () => {
      const received = amount.valueAsNumber * rate.valueAsNumber;
      output.value = Number.isFinite(received) ? exactArs.format(received) : '—';
    };
    form.addEventListener('input', update);
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (submit.disabled) return;
      submit.disabled = true;
      sheet.dataset.saving = 'true';
      error.hidden = true;
      try {
        await editApi('movements', row ? 'PUT' : 'POST', { id: requestId, type: 'exchange',
          amount: amount.valueAsNumber, exchange_rate: rate.valueAsNumber, date: date.value, note: note.value }, row?.id);
        sheet.close();
        toast('Cambio de moneda guardado.');
        if (activeView === 'movements') await load();
        else location.hash = '#movimientos';
      } catch (failure) {
        error.textContent = failure.message;
        error.hidden = false;
      } finally {
        submit.disabled = false;
        sheet.dataset.saving = '';
      }
    });
    draft = null;
    error.hidden = true;
    el('financeBack').hidden = true;
    el('financeSheetStep').textContent = '';
    el('financeSheetTitle').textContent = row ? 'Editar cambio de moneda' : 'Registrar cambio de moneda';
    el('financeSheetBody').replaceChildren(form);
    update();
    if (!sheet.open) sheet.showModal();
    amount.focus();
  }

  function parseAmount(value) {
    const text = value.trim().replace(/\s/g, '');
    if (!/^\d[\d.,]*$/.test(text)) return NaN;
    if (text.includes(',')) {
      if (!/^(?:\d+|\d{1,3}(?:\.\d{3})+),\d{1,2}$/.test(text)) return NaN;
      return Number(text.replaceAll('.','').replace(',','.'));
    }
    if (/^\d{1,3}(?:\.\d{3})+$/.test(text)) return Number(text.replaceAll('.',''));
    return /^\d+(?:\.\d{1,2})?$/.test(text) ? Number(text) : NaN;
  }

  function focusSheet() {
    if (draft?.step === 3) el('financeSheetBody').querySelector('input')?.focus();
    if (draft?.step === 4) el('financeSheetBody').querySelector('input')?.focus();
  }

  function sheetStep(next) {
    draft.step = next;
    renderSheet();
    sheet.scrollTop = 0;
    focusSheet();
  }

  function choice(text, glyph, action) {
    const node = button('', action, 'control-sheet-choice');
    const mark = element('span', glyph);
    mark.setAttribute('aria-hidden','true');
    node.append(mark, text);
    return node;
  }

  function renderSheet() {
    const body = el('financeSheetBody');
    const step = draft.step;
    el('financeBack').hidden = step === 1 || (step === 2 && draft.scheduled);
    el('financeSheetStep').textContent = step + '/4';
    el('financeSheetError').hidden = true;
    const title = ['','Registrar movimiento',draft.type === 'income' ? 'Canal de ingreso' : 'Categoría de gasto','Monto','Fecha y nota'];
    el('financeSheetTitle').textContent = draft.scheduled && step === 4 ? 'Fecha prevista de cobro' : title[step];
    if (step <= 2) {
      const choices = element('div', '', 'control-sheet-options');
      if (step === 1) {
        choices.append(choice('Ingreso', '↗', () => { draft.type = 'income'; sheetStep(2); }),
          choice('Gasto', '↘', () => { draft.type = 'expense'; sheetStep(2); }),
          choice('Cambio de moneda', '⇄', () => openExchange()));
      } else {
        const categories = settings.categories.filter(row => row.type === draft.type && row.active);
        if (draft.editId && !categories.some(row => row.name === draft.category)) categories.unshift({ name: draft.category, icon: '📌' });
        choices.append(...categories.map(row => choice(row.name,row.icon,() => { draft.category = row.name; sheetStep(3); })));
        if (!categories.length) choices.append(element('p', 'Activá una categoría en Ajustes para continuar.', 'control-note'));
      }
      body.replaceChildren(choices);
      return;
    }
    const form = element('form', '', 'control-sheet-form');
    const submit = element('button', step === 3 ? 'Siguiente' : draft.editId ? 'Guardar cambios' : 'Confirmar y guardar', 'control-primary');
    submit.type = 'submit';
    if (step === 3) {
      const label = element('label', 'Monto');
      const input = element('input','','control-sheet-amount');
      input.inputMode = 'decimal';
      input.placeholder = '0';
      input.maxLength = 24;
      input.value = draft.value;
      const currencyLabel = element('label', 'Moneda');
      const currency = element('select');
      currency.append(new Option('ARS · Pesos argentinos','ars'), new Option('USD · Dólares estadounidenses','usd'));
      currency.value = draft.currency;
      currencyLabel.append(currency);
      const conversion = element('p','','control-note');
      function update() {
        draft.value = input.value;
        draft.currency = currency.value;
        const amount = parseAmount(draft.value);
        submit.disabled = !Number.isFinite(amount) || amount <= 0 || amount > 1e9;
        const shown = submit.disabled ? 0 : amount;
        conversion.textContent = draft.currency === 'ars' ? 'Equivalente USD · ' + usd.format(shown / settings.exchange_rate)
          : 'Equivalente ARS · ' + exactArs.format(shown * settings.exchange_rate);
      }
      label.append(input);
      form.append(label, currencyLabel, conversion, submit);
      input.addEventListener('input',update);
      currency.addEventListener('change',update);
      form.addEventListener('submit', event => { event.preventDefault(); if (!submit.disabled) sheetStep(4); });
      update();
    } else {
      const dateLabel = element('label','Fecha');
      const dateInput = element('input');
      dateInput.type = 'date';
      dateInput.value = draft.date;
      const maySchedule = draft.scheduled || (draft.type === 'income' && !draft.editId);
      if (!maySchedule) dateInput.max = data.today;
      dateInput.required = true;
      dateLabel.append(dateInput);
      const payerLabel = element('label','Quién paga (opcional)');
      const payer = element('input');
      payer.type = 'text';
      payer.maxLength = 120;
      payer.value = draft.payer || '';
      payer.addEventListener('input', () => { draft.payer = payer.value; });
      payerLabel.append(payer);
      const scheduleNote = element('p', 'Quedará en Por cobrar hasta que confirmes el ingreso.', 'control-note');
      const isScheduled = () => draft.scheduled || (maySchedule && dateInput.value > data.today);
      function updateDate() {
        draft.date = dateInput.value;
        const scheduled = isScheduled();
        payerLabel.hidden = scheduleNote.hidden = !scheduled;
        dateLabel.firstChild.textContent = scheduled ? 'Fecha prevista de cobro' : 'Fecha';
        submit.textContent = draft.editId ? 'Guardar cambios' : scheduled ? 'Agendar ingreso' : 'Confirmar y guardar';
      }
      dateInput.addEventListener('input', updateDate);
      const noteLabel = element('label','Nota (opcional)');
      const note = element('textarea');
      note.rows = 2;
      note.placeholder = 'Detalle…';
      note.maxLength = 500;
      note.value = draft.note;
      note.addEventListener('input', () => { draft.note = note.value; });
      noteLabel.append(note);
      const summary = element('p', draft.category + ' · ' + (draft.currency === 'ars' ? exactArs : usd).format(parseAmount(draft.value)) +
        ' ' + draft.currency.toUpperCase(), 'control-note');
      form.append(dateLabel,payerLabel,noteLabel,scheduleNote,summary,submit);
      updateDate();
      form.addEventListener('submit', async event => {
        event.preventDefault();
        submit.disabled = true;
        const saving = draft;
        const scheduled = isScheduled();
        sheet.dataset.saving = 'true';
        const error = el('financeSheetError');
        error.hidden = true;
        try {
          await editApi(scheduled ? 'receivables' : 'movements', saving.editId ? 'PUT' : 'POST', {
            id: saving.id, type: saving.type, category: saving.category, amount: parseAmount(saving.value),
            currency: saving.currency, note: note.value, date: dateInput.value,
            ...(scheduled ? { payer: payer.value, version: saving.version } : {})
          }, saving.editId);
          if (draft === saving) sheet.close();
          toast(scheduled ? (saving.editId ? 'Cobro actualizado.' : 'Ingreso agendado.') :
            saving.editId ? 'Movimiento actualizado.' : typeLabel(saving.type) + ' guardado.');
          if (scheduled && activeView !== 'receivables') {
            el('financeReceivableDate').value = dateInput.value;
            location.hash = '#por-cobrar';
          } else {
            if (scheduled && el('financeReceivableDate').value) el('financeReceivableDate').value = dateInput.value;
            await load();
          }
        } catch (failure) {
          error.textContent = failure.message;
          error.hidden = false;
        } finally {
          submit.disabled = false;
          if (draft === saving) sheet.dataset.saving = '';
        }
      });
    }
    body.replaceChildren(form);
  }

  function theme(light) {
    document.body.dataset.theme = light ? 'light' : 'dark';
    el('financeTheme').replaceChildren(icon(light ? 'moon' : 'sun'), light ? 'Modo oscuro' : 'Modo claro');
  }

  for (const item of document.querySelectorAll('[data-icon]')) item.prepend(icon(item.dataset.icon));
  theme(localStorage.getItem('pur-finance-theme') === 'light');
  el('financeTheme').addEventListener('click', () => {
    const light = document.body.dataset.theme !== 'light';
    theme(light);
    localStorage.setItem('pur-finance-theme',light ? 'light' : 'dark');
  });
  for (const node of document.querySelectorAll('[data-register]')) node.addEventListener('click', () => openMovement(node.dataset.register));
  el('financeSchedule').addEventListener('click', () => {
    const tomorrow = data && new Date(Date.parse(data.today + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10);
    openMovement('income', null, { scheduled: true, date: el('financeReceivableDate').value || tomorrow });
  });
  el('financeReceivableDate').addEventListener('change', renderReceivables);
  el('financeReceivableClear').addEventListener('click', () => {
    el('financeReceivableDate').value = '';
    renderReceivables();
  });
  el('financeReceiveCancel').addEventListener('click', () => el('financeReceive').close());
  el('financeReceive').addEventListener('cancel', event => {
    if (el('financeReceiveForm').querySelector('[type=submit]').disabled) event.preventDefault();
  });
  el('financeReceiveForm').addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const submit = form.querySelector('[type=submit]');
    if (submit.disabled || !receiving) return;
    const cancel = el('financeReceiveCancel');
    const error = el('financeReceiveError');
    submit.disabled = cancel.disabled = true;
    error.hidden = true;
    try {
      await editApi('receivables', 'PUT', { date: form.elements.date.value, version: receiving.version }, receiving.id, 'receive');
      el('financeReceive').close();
      toast('Cobro registrado en Movimientos.');
      await load();
    } catch (failure) {
      error.textContent = failure.message;
      error.hidden = false;
    } finally {
      submit.disabled = cancel.disabled = false;
    }
  });
  el('financeBack').addEventListener('click', () => {
    if (sheet.dataset.saving) return;
    if (draft.step > 2 || !(draft.editId || draft.scheduled)) sheetStep(draft.step - 1);
    else sheet.close();
  });
  el('financeClose').addEventListener('click', () => { if (!sheet.dataset.saving) sheet.close(); });
  sheet.addEventListener('cancel', event => { if (sheet.dataset.saving) event.preventDefault(); });
  sheet.addEventListener('close', () => { draft = null; sheet.dataset.saving = ''; });
  el('financeRefresh').addEventListener('click', () => load(true));
  window.addEventListener('hashchange', () => { view(); load(); window.scrollTo(0,0); });
  for (const node of periodButtons) node.addEventListener('click', () => {
    if (selectedPeriods[activeView] === node.dataset.period) return;
    selectedPeriods[activeView] = node.dataset.period;
    view();
    load();
  });
  el('financeCycle').addEventListener('change', event => { selectedCycle = event.target.value; load(); });
  for (const id of ['financeMovementSearch','financeMovementType','financeCategory','financeFrom','financeTo']) {
    el(id).addEventListener(id === 'financeMovementSearch' ? 'input' : 'change', renderMovements);
  }
  for (const node of document.querySelectorAll('[data-margin-filter]')) node.addEventListener('change', renderProductMargin);
  el('financeCsv').addEventListener('click', exportCsv);
  for (const node of document.querySelectorAll('[data-investment]')) node.addEventListener('click', () => {
    investTab = node.dataset.investment;
    if (data && activeView === 'investments') renderInvestments();
  });
  el('financeInvestmentCancel').addEventListener('click', () => editInvestment(null));
  el('financeInvestmentForm').addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const error = el('financeInvestmentError');
    const save = el('financeInvestmentSave');
    save.disabled = true;
    error.hidden = true;
    try {
      form.dataset.requestId ||= crypto.randomUUID();
      await editApi('investments', investmentEdit ? 'PUT' : 'POST', {
        id: form.dataset.requestId, name: fields.get('name'), amount: Number(fields.get('amount')),
        date: fields.get('date'), monthly_rate: fields.get('monthly_rate') === '' ? null : Number(fields.get('monthly_rate')),
        annual_rate: fields.get('annual_rate') === '' ? null : Number(fields.get('annual_rate')),
        note: fields.get('note'), active: investmentEdit?.active
      }, investmentEdit?.id);
      toast('Inversión guardada.');
      editInvestment(null);
      await load();
    } catch (failure) {
      error.textContent = failure.message;
      error.hidden = false;
    } finally { save.disabled = false; }
  });
  for (const node of document.querySelectorAll('[data-setting]')) node.addEventListener('click', () => {
    setTab = node.dataset.setting;
    el('financeSettingsError').hidden = true;
    if (data) renderSettings();
  });
  el('financeGoal').addEventListener('click', () => {
    setTab = 'account';
    location.hash = '#ajustes';
  });
  el('financeGoalForm').addEventListener('submit', event => {
    event.preventDefault();
    saveSettings({ goal: event.currentTarget.elements.goal.value }).catch(() => {});
  });
  el('financeExchangeForm').addEventListener('submit', event => {
    event.preventDefault();
    saveSettings({ exchange_rate: event.currentTarget.elements.exchange.valueAsNumber }).catch(() => {});
  });
  el('financeCategoryForm').addEventListener('submit', event => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    saveSettings({ categories: [...settings.categories, { ...Object.fromEntries(values), active: true }] })
      .then(() => form.reset()).catch(() => {});
  });
  el('financeCycleForm').addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const submit = form.querySelector('button[type=submit]');
    const error = el('financeSettingsError');
    error.hidden = true;
    submit.disabled = true;
    try {
      form.dataset.requestId ||= crypto.randomUUID();
      await editApi('cycles','POST',{ ...Object.fromEntries(new FormData(form)), id: form.dataset.requestId });
      delete form.dataset.requestId;
      form.reset();
      toast('Ciclo guardado.');
      await load();
    } catch (failure) {
      error.textContent = failure.message;
      error.hidden = false;
    } finally { submit.disabled = false; }
  });
  window.PurFinanceStock.mount({ el, element, metric, table, button, toast, editApi, load, ars, exactArs, number, date, chart });
  view();
  load();
})();
