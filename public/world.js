(() => {
  'use strict';
  const byId = id => document.getElementById(id);
  const content = byId('panelBody');
  const panel = byId('worldPanel');
  const title = byId('panelTitle');
  const members = {
    adri: { name: 'Adri', symbol: 'A', aliases: ['adri', 'adriana', 'adrian'] },
    matias: { name: 'Matías', symbol: 'M', aliases: ['matias', 'mati'] },
    giuliano: { name: 'Giuliano', symbol: 'G', aliases: ['giuliano', 'giuli', 'juliano'] }
  };
  const zones = {
    oficina: { name: 'La oficina', category: 'Equipo PÜR', symbol: '⌂', links: [['Abrir Tareas', '/tareas']] },
    ...Object.fromEntries(Object.entries(members).map(([key, person]) => [key, {
      ...person, category: 'Oficina', links: [['Nueva tarea', '/tareas?nueva=' + encodeURIComponent(person.name)]]
    }])),
    deposito: { name: 'Depósito', category: 'Inventario', symbol: '▦', links: [['Abrir Stock y Logística', '/finanzas#stock']] },
    tiendas: { name: 'Tiendas', category: 'Ventas', symbol: '▤', links: [['Ver ventas', '/'], ['Ver mayoristas', '/finanzas#mayorista']] },
    caja: { name: 'Caja', category: 'Finanzas', symbol: '$', links: [['Abrir Control financiero', '/finanzas#movimientos']] }
  };
  const timeZone = 'America/Argentina/Cordoba';
  const dayLabel = new Intl.DateTimeFormat('es-AR', { weekday: 'short', day: 'numeric', month: 'short', timeZone });
  const iso = new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short', timeZone });
  const number = new Intl.NumberFormat('es-AR');
  const ars = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 2 });
  const usd = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 });
  const quantity = value => Number.isFinite(value) ? number.format(value) : '—';
  const money = (value, currency = 'ARS') => Number.isFinite(value)
    ? (currency === 'USD' ? usd : ars).format(value) : '—';
  const sources = new Map();
  const priority = { high: 0, normal: 1, low: 2 };
  let current = '';

  function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function fetchData(path) {
    if (!sources.has(path)) {
      const state = { pending: true, value: null };
      sources.set(path, state);
      fetch(path, { signal: AbortSignal.timeout(16000) }).then(response => {
        if (!response.ok) throw new Error('Sin datos');
        return response.json();
      }).then(value => { state.value = value; }).catch(() => {}).finally(() => {
        state.pending = false;
        if (sources.get(path) === state) render();
      });
    }
    return sources.get(path);
  }

  const normalized = value => String(value || '').normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('es-AR');
  const forPerson = (task, member) => normalized(task.assignee).split(/[^\p{L}]+/u).some(word => member.aliases.includes(word));
  const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);
  const dateText = date => date.split('-').slice(1).reverse().join('/');

  function list() {
    const node = element('ul', null, 'world-list');
    content.append(node);
    return node;
  }

  function row(target, label, value, { note, href, open, mark } = {}) {
    const item = element('li');
    const line = element(href ? 'a' : open ? 'button' : 'div', null, href || open ? '' : 'world-row');
    const main = element('span', null, mark ? 'world-person' : '');
    const text = element('span', label);
    if (mark) main.append(element('em', mark));
    if (note) text.append(element('small', note));
    main.append(text);
    if (href) line.href = href;
    if (open) {
      line.type = 'button';
      line.dataset.open = open;
      line.setAttribute('aria-controls', 'worldPanel');
    }
    line.append(main);
    if (value) line.append(element('strong', value, href ? 'world-arrow' : 'world-value'));
    item.append(line);
    target.append(item);
  }

  function paragraph(message) { content.append(element('p', message)); }
  function subtitle(message) { content.append(element('h3', message)); }

  function metrics(entries) {
    const group = element('div', null, 'world-metrics');
    for (const [name, value] of entries) {
      const metric = element('div', null, 'world-metric');
      metric.append(element('span', name), element('strong', value));
      group.append(metric);
    }
    content.append(group);
  }

  const unavailable = (state, label) => state.pending ? 'Consultando ' + label + '…' : 'No se pudo consultar ' + label + '.';

  function office() {
    const state = fetchData('/api/tasks');
    if (!Array.isArray(state.value?.tasks)) return paragraph(unavailable(state, 'tareas'));
    const tasks = state.value.tasks.filter(task => task.status !== 'done');
    const people = Object.entries(members);
    const counts = Object.fromEntries(people.map(([id, person]) => [id, tasks.filter(task => forPerson(task, person)).length]));
    window.PurWorldMap?.setWorkloads(counts);
    if (current === 'oficina') {
      metrics([['Tareas abiertas', number.format(tasks.length)],
        ['En curso', number.format(tasks.filter(task => task.status === 'in_progress').length)]]);
      subtitle('Equipo');
      const team = list();
      for (const [id, person] of people) {
        row(team, person.name, plural(counts[id], 'tarea', 'tareas'), { open: id, mark: person.symbol });
      }
      const unassigned = tasks.filter(task => !task.assignee?.trim()).length;
      if (unassigned) {
        const queue = list();
        row(queue, plural(unassigned, 'tarea sin asignar', 'tareas sin asignar'), '↗', { href: '/tareas' });
      }
      return;
    }
    const pending = tasks.filter(task => forPerson(task, members[current])).sort((a, b) =>
      priority[a.priority] - priority[b.priority] ||
      (a.due || '9999').localeCompare(b.due || '9999') || a.title.localeCompare(b.title, 'es-AR'));
    if (!pending.length) return paragraph('No tiene tareas abiertas.');
    subtitle(plural(pending.length, 'tarea abierta', 'tareas abiertas'));
    const queue = list();
    for (const task of pending) {
      const note = [task.status === 'in_progress' ? 'En curso' : 'Pendiente',
        task.due ? 'Vence ' + dateText(task.due) : '', task.priority === 'high' ? 'Prioridad alta' : ''].filter(Boolean).join(' · ');
      row(queue, task.title, '↗', { note, href: '/tareas?tarea=' + encodeURIComponent(task.id) });
    }
  }

  function depot() {
    const local = fetchData('/api/finance-overview?period=month&cycle=all&view=stock');
    const full = fetchData('/api/full-stock');
    const stock = local.value?.logistics;
    const locations = new Set(stock?.locations.filter(location => location.status === 'available').map(location => location.id));
    const products = new Map();
    for (const balance of stock?.balances || []) {
      if (locations.has(balance.location)) products.set(balance.product, (products.get(balance.product) || 0) + balance.units);
    }
    const total = stock && (stock.source_available || stock.balances.length || stock.history.length)
      ? [...products.values()].reduce((sum, count) => sum + count, 0) : null;
    metrics([['Unidades disponibles en PÜR', quantity(total)], ['Unidades en Full', quantity(full.value?.available)]]);
    if (!stock) paragraph(unavailable(local, 'stock y logística'));
    else {
      if (local.value.stale) paragraph('Stock según el último registro disponible.');
      const available = stock.products.filter(product => products.has(product.id))
        .sort((a, b) => products.get(b.id) - products.get(a.id));
      if (available.length) {
        subtitle('Productos en depósito');
        const productList = list();
        for (const product of available.slice(0, 7)) row(productList, product.name, quantity(products.get(product.id)));
      } else paragraph(total === null
        ? 'El depósito todavía no tiene existencias informadas.'
        : 'Sin productos con stock disponible en el depósito.');
    }
    if (full.pending || !full.value || full.value.error) paragraph(unavailable(full, 'Mercado Libre Full'));
    else if (full.value.alert) paragraph('Full necesita reposición de pasta dental.');
    else if (full.value.pending) paragraph('Full tiene productos pendientes de confirmar.');
  }

  function shop() {
    const today = iso.format(new Date());
    const from = today.slice(0, 8) + '01';
    const custom = 'date_from=' + from + '&date_to=' + today;
    const ml = fetchData('/api/mercadolibre?' + custom);
    const shop = fetchData('/api/dashboard?' + custom);
    const manual = fetchData('/api/manual-sales/summary?from=' + from + '&to=' + today);
    const since = iso.format(new Date(Date.now() - 365 * 86400000));
    const history = fetchData('/api/manual-sales/entries?from=' + since + '&to=' + today);
    subtitle('Ventas del mes');
    const channels = list();
    const data = [
      ['Mercado Libre', ml, ml.value?.summary, '/mercadolibre', 'ARS'],
      ['Tienda Nube', shop, shop.value?.summary, '/', shop.value?.currency],
      ['Venta directa', manual, manual.value?.channels?.direct, '/', 'ARS'],
      ['Mayoristas', manual, manual.value?.channels?.wholesale, '/finanzas#mayorista', 'ARS']
    ];
    for (const [name, state, summary, href, currency] of data) {
      const note = summary ? plural(summary.paid_sales?.orders ?? summary.orders, 'venta', 'ventas')
        : state.pending ? 'Consultando…' : 'Sin datos disponibles';
      row(channels, name, money(summary?.revenue, currency), { note, href });
    }
    subtitle('Clientes mayoristas · último año');
    if (!Array.isArray(history.value)) return paragraph(unavailable(history, 'historial mayorista'));
    const clients = new Map();
    for (const sale of history.value) {
      if (sale.channel !== 'wholesale' || !sale.active || !sale.customer) continue;
      const key = normalized(sale.customer).trim();
      const known = clients.get(key);
      if (!known || sale.date > known.date) clients.set(key, sale);
    }
    if (!clients.size) return paragraph('Todavía no hay ventas mayoristas en este período.');
    const stores = list();
    for (const sale of [...clients.values()].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 8)) {
      row(stores, sale.customer, dateText(sale.date), { note: 'Última venta registrada' });
    }
  }

  function treasury() {
    const state = fetchData('/api/finance-overview?period=month&cycle=all');
    const report = state.value;
    if (!report) return paragraph(unavailable(state, 'finanzas'));
    subtitle('Movimientos del mes');
    metrics([['Ingresos registrados', money(report.income.ars)], ['Gastos registrados', money(report.expense.ars)],
      ['Resultado registrado en ARS', money(report.result.ars)],
      ['Resultado registrado en USD', money(report.result.usd)]]);
    if (report.stale) paragraph('Fuente: último historial financiero guardado.');
    if (report.currency_missing.income.ars || report.currency_missing.expense.ars ||
        report.currency_missing.income.usd || report.currency_missing.expense.usd) {
      paragraph('Hay movimientos con un importe pendiente de informar.');
    }
    const channels = report.categories.filter(row => row.type === 'income');
    subtitle('Ingresos por cuenta o canal');
    if (!channels.length) return paragraph('Sin ingresos registrados este mes.');
    const ledger = list();
    for (const channel of channels.slice(0, 8)) row(ledger, channel.name, money(channel.amount));
  }

  function render() {
    if (!current) return;
    const focused = content.contains(document.activeElement) && document.activeElement;
    const focusHref = focused?.getAttribute?.('href');
    const focusZone = focused?.dataset?.open;
    content.replaceChildren();
    if (current === 'deposito') depot();
    else if (current === 'tiendas') shop();
    else if (current === 'caja') treasury();
    else office();
    if (focusHref || focusZone) {
      [...content.querySelectorAll('a, button')].find(node => focusHref
        ? node.getAttribute('href') === focusHref : node.dataset.open === focusZone)?.focus({ preventScroll: true });
    }
  }

  function choose(id, interaction = false) {
    if (!Object.hasOwn(zones, id)) id = 'oficina';
    current = id;
    const zone = zones[id];
    panel.dataset.zone = id;
    byId('panelSymbol').textContent = zone.symbol;
    byId('panelCategory').textContent = zone.category;
    byId('mapSelection').textContent = id === 'oficina' ? 'Oficina' : zone.name;
    title.textContent = zone.name;
    for (const pin of document.querySelectorAll('.world-map [data-open]')) {
      pin.setAttribute('aria-pressed', String(pin.dataset.open === id));
    }
    byId('panelFooter').replaceChildren(...zone.links.map(([label, url]) => {
      const link = element('a', label);
      link.href = url;
      const arrow = element('span', '↗');
      arrow.setAttribute('aria-hidden', 'true');
      link.append(arrow);
      return link;
    }));
    window.PurWorldMap?.choose(id);
    render();
    if (interaction) {
      history.replaceState(null, '', id === 'oficina' ? '/mundo' : '#'+id);
      title.focus({ preventScroll: true });
      if (matchMedia('(max-width: 840px)').matches) panel.scrollIntoView({ block: 'nearest' });
    }
  }

  document.addEventListener('click', event => {
    const button = event.target.closest('button[data-open]');
    if (button) choose(button.dataset.open, true);
  });
  byId('worldCanvas').addEventListener('world:open', event => choose(event.detail, true));
  byId('worldRefresh').addEventListener('click', () => { sources.clear(); render(); });
  window.addEventListener('pageshow', event => {
    if (event.persisted) { sources.clear(); render(); }
  });
  window.addEventListener('hashchange', () => choose(location.hash.slice(1)));
  const today = new Date();
  byId('worldDate').dateTime = iso.format(today);
  byId('worldDate').textContent = dayLabel.format(today);
  choose(location.hash.slice(1));
})();
