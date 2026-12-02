(() => {
  'use strict';
  const byId = id => document.getElementById(id);
  const content = byId('panelBody');
  const panel = byId('worldPanel');
  const title = byId('panelTitle');
  const editor = byId('worldEditor');
  const editorForm = byId('worldEditorForm');
  const tasksPath = '/api/tasks';
  const stockPath = '/api/finance-overview?period=month&cycle=all&view=stock';
  const clientsPath = '/api/manual-sales/wholesale-clients';
  const drive = 'https://drive.google.com/drive/folders/1em7-6DXB1tjCWfI6Mg6J2wIvKyWvkUfa';
  const members = {
    adri: { name: 'Adri', symbol: 'A', aliases: ['adri', 'adriana', 'adrian'] },
    matias: { name: 'Matías', symbol: 'M', aliases: ['matias', 'mati'] },
    giuliano: { name: 'Giuliano', symbol: 'G', aliases: ['giuliano', 'giuli', 'juliano'] }
  };
  const zones = {
    oficina: { name: 'La oficina', category: 'Equipo PÜR', symbol: '⌂', links: [['Abrir Tareas', '/tareas']] },
    ...Object.fromEntries(Object.entries(members).map(([key, person]) => [key, {
      ...person, category: 'Oficina', links: [['Abrir Tareas', '/tareas']]
    }])),
    deposito: { name: 'Depósito', category: 'Inventario', symbol: '▦', links: [['Abrir Stock y Logística', '/finanzas#stock']] },
    fabrica: { name: 'Fábrica', category: 'Pasta dental PÜR', symbol: '⚙', links: [['Abrir Stock y Logística', '/finanzas#stock']] },
    tiendas: { name: 'Tiendas', category: 'Ventas', symbol: '▤', links: [['Ver ventas', '/'], ['Ver mayoristas', '/finanzas#mayorista']] },
    marketing: { name: 'Marketing', category: 'Producción de contenido', symbol: '▶', links: [['Biblioteca de PÜR en Drive', drive], ['Abrir Tareas', '/tareas']] },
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

  function list(parent = content) {
    const node = element('ul', null, 'world-list');
    parent.append(node);
    return node;
  }

  function row(target, label, value, { note, href, open, mark, action } = {}) {
    const item = element('li');
    const interactive = open || action;
    const line = element(href ? 'a' : interactive ? 'button' : 'div', null, href || interactive ? '' : 'world-row');
    const main = element('span', null, mark ? 'world-person' : '');
    const text = element('span', label);
    if (mark) main.append(element('em', mark));
    if (note) text.append(element('small', note));
    main.append(text);
    if (href) line.href = href;
    if (interactive) line.type = 'button';
    if (open) {
      line.dataset.open = open;
      line.setAttribute('aria-controls', 'worldPanel');
    }
    if (action) {
      line.setAttribute('aria-haspopup', 'dialog');
      line.addEventListener('click', action);
    }
    line.append(main);
    if (value) line.append(element('strong', value, href ? 'world-arrow' : 'world-value'));
    item.append(line);
    target.append(item);
  }

  function paragraph(message) { content.append(element('p', message)); }
  function subtitle(message) { content.append(element('h3', message)); }

  function metrics(entries, parent = content) {
    const group = element('div', null, 'world-metrics');
    for (const [name, value] of entries) {
      const metric = element('div', null, 'world-metric');
      metric.append(element('span', name), element('strong', value));
      group.append(metric);
    }
    parent.append(group);
  }

  const unavailable = (state, label) => state.pending ? 'Consultando ' + label + '…' : 'No se pudo consultar ' + label + '.';
  const taskState = { pending: 'Pendiente', in_progress: 'En curso', done: 'Realizada' };

  function actionButton(label, handler, primary = false) {
    const button = element('button', label, 'world-action' + (primary ? ' world-primary' : ''));
    button.type = 'button';
    button.addEventListener('click', handler);
    return button;
  }

  function actions(...buttons) {
    const bar = element('div', null, 'world-panel-actions');
    bar.append(...buttons);
    content.append(bar);
  }

  function field(label, name, type, choices = [], attrs = {}) {
    const wrapper = element('label', label);
    const control = element(['select', 'textarea'].includes(type) ? type : 'input');
    if (control.tagName === 'INPUT') control.type = type;
    if (type === 'select') control.append(...choices.map(([value, name]) => new Option(name, value)));
    Object.assign(control, { name, ...attrs });
    wrapper.append(control);
    return { wrapper, control };
  }

  async function write(path, method, payload) {
    const response = await fetch(path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || 'No se pudo guardar. Volvé a intentar.');
    return result;
  }

  function editDialog(name, fields, save, { resetLabel } = {}) {
    byId('worldEditorTitle').textContent = name;
    const error = element('p', null, 'world-dialog-error');
    error.setAttribute('role', 'alert');
    error.hidden = true;
    const bar = element('div', null, 'world-panel-actions');
    const accept = element('button', 'Guardar', 'world-action world-primary');
    accept.type = 'submit';
    bar.append(accept);
    if (resetLabel) {
      const reset = element('button', resetLabel, 'world-action');
      reset.type = 'submit';
      reset.value = 'reset';
      reset.formNoValidate = true;
      bar.append(reset);
    }
    editorForm.replaceChildren(...fields, error, bar);
    editorForm.onsubmit = async event => {
      event.preventDefault();
      if (editor.dataset.saving) return;
      editor.dataset.saving = 'true';
      error.hidden = true;
      const buttons = [...editor.querySelectorAll('button')];
      buttons.forEach(button => { button.disabled = true; });
      try {
        const message = await save(event.submitter?.value === 'reset');
        editor.close();
        const feedback = byId('worldFeedback');
        feedback.textContent = message;
        feedback.hidden = false;
        render();
      } catch (failure) {
        error.textContent = failure.message;
        error.hidden = false;
      } finally {
        delete editor.dataset.saving;
        buttons.forEach(button => { button.disabled = false; });
      }
    };
    editor.showModal();
    editorForm.querySelector('input,textarea,select')?.focus();
  }

  function taskEditor(assignee = '', task = null, marketing = false) {
    const marketingArea = marketing || task?.area === 'marketing';
    const name = field('Tarea', 'title', 'text', [], { required: true, maxLength: 120, value: task?.title || '' });
    const notes = field('Descripción', 'description', 'textarea', [], { rows: 3, maxLength: 3000, value: task?.description || '' });
    const who = field('Responsable', 'assignee', 'text', [], { maxLength: 80, value: task?.assignee || assignee });
    const people = element('datalist');
    people.id = 'worldTaskPeople';
    people.append(...Object.values(members).map(person => new Option(person.name)));
    who.control.setAttribute('list', people.id);
    const due = field('Fecha límite', 'due', 'date', [], { value: task?.due || '' });
    const stage = field('Estado', 'status', 'select', Object.entries(taskState), { value: task?.status || 'pending' });
    const priorityField = field('Prioridad', 'priority', 'select',
      [['normal','Normal'], ['high','Alta'], ['low','Baja']], { value: task?.priority || 'normal' });
    const group = element('div', null, 'world-dialog-fields');
    group.append(who.wrapper, due.wrapper, stage.wrapper, priorityField.wrapper);
    const adsTarget = field('Anuncios planificados', 'ads_target', 'number', [], { min: 0, max: 10000, step: 1, required: true, value: task?.ads_target ?? 0 });
    const adsDone = field('Anuncios listos', 'ads_done', 'number', [], { min: 0, max: 10000, step: 1, required: true, value: task?.ads_done ?? 0 });
    if (marketingArea) group.append(adsTarget.wrapper, adsDone.wrapper);
    const id = task?.id || crypto.randomUUID();
    editDialog(task ? 'Editar tarea' : marketingArea ? 'Nueva tarea de Marketing' : 'Nueva tarea',
      [name.wrapper, notes.wrapper, group, people], async () => {
        const data = Object.fromEntries(new FormData(editorForm));
        if (marketingArea) Object.assign(data, { area: 'marketing', ads_target: adsTarget.control.valueAsNumber, ads_done: adsDone.control.valueAsNumber });
        await write(tasksPath + (task ? '/' + encodeURIComponent(id) : ''), task ? 'PUT' : 'POST',
          { ...data, id, version: task?.version });
        sources.delete(tasksPath);
        return 'Tarea guardada.';
      });
  }

  function taskList(tasks) {
    const queue = list();
    const ordered = [...tasks].sort((a, b) => priority[a.priority] - priority[b.priority] ||
      (a.due || '9999').localeCompare(b.due || '9999') || a.title.localeCompare(b.title, 'es-AR'));
    for (const task of ordered) {
      const note = [taskState[task.status], task.due ? 'Vence ' + dateText(task.due) : '',
        task.priority === 'high' ? 'Prioridad alta' : '',
        task.ads_target ? task.ads_done + '/' + task.ads_target + ' anuncios' : ''
      ].filter(Boolean).join(' · ');
      row(queue, task.title, 'Editar', { note, action: () => taskEditor('', task) });
    }
  }

  function office() {
    if (members[current]) actions(actionButton('Nueva tarea', () => taskEditor(members[current].name), true));
    const state = fetchData(tasksPath);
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
    const pending = tasks.filter(task => forPerson(task, members[current]));
    if (!pending.length) return paragraph('No tiene tareas abiertas.');
    subtitle(plural(pending.length, 'tarea abierta', 'tareas abiertas'));
    taskList(pending);
  }

  const stockUnits = (stock, product, location, lot = '') => stock.balances.find(balance =>
    balance.product === product && balance.location === location && balance.lot === lot)?.units ?? 0;

  function stockEditor(stock, today, selected) {
    const product = field('Producto', 'product', 'select', [...stock.products.map(row => [row.id, row.name]), ['', 'Nuevo producto']],
      { value: selected?.id || stock.products.find(row => /pasta|pür nano/i.test(row.name))?.id || stock.products[0]?.id || '' });
    const name = field('Nombre del producto', 'name', 'text', [], { maxLength: 120, value: !stock.products.length ? 'Pasta dental PÜR' : '' });
    const location = field('Ubicación', 'location', 'select', stock.locations.map(row => [row.id, row.name]), { value: 'origen' });
    const lot = field('Lote', 'lot', 'select');
    const units = field('Unidades contadas', 'units', 'number', [], { min: 0, max: 10000000, step: 1, required: true });
    const group = element('div', null, 'world-dialog-fields');
    group.append(location.wrapper, lot.wrapper);
    const note = element('p', 'Se guarda un conteo en Stock y Logística con la cantidad de esa ubicación y lote.', 'world-dialog-note');
    function updateUnits() {
      units.control.value = stockUnits(stock, product.control.value, location.control.value, lot.control.value);
    }
    function updateProduct() {
      name.wrapper.hidden = Boolean(product.control.value);
      name.control.required = !name.wrapper.hidden;
      const lots = [...new Set(stock.balances.filter(row => row.product === product.control.value && row.location === location.control.value)
        .map(row => row.lot).filter(Boolean))];
      lot.control.replaceChildren(new Option('Sin lote', ''), ...lots.map(value => new Option(value, value)));
      if (lots.length === 1 && !stockUnits(stock, product.control.value, location.control.value)) lot.control.value = lots[0];
      updateUnits();
    }
    product.control.addEventListener('change', updateProduct);
    location.control.addEventListener('change', updateProduct);
    lot.control.addEventListener('change', updateUnits);
    updateProduct();
    const id = crypto.randomUUID();
    editDialog('Editar inventario físico', [product.wrapper, name.wrapper, group, units.wrapper, note], async () => {
      const data = Object.fromEntries(new FormData(editorForm));
      await write('/api/finance/stock', 'POST', { ...data, id, date: today, kind: 'count',
        units: units.control.valueAsNumber, expected: stockUnits(stock, data.product, data.location, data.lot) });
      sources.delete(stockPath);
      return 'Inventario del depósito actualizado.';
    });
  }

  function fullEditor(tally, official) {
    const manual = Number.isFinite(tally?.units);
    const units = field('Pastas contadas en Full', 'units', 'number', [], {
      min: 0, max: 10000000, step: 1, required: true, value: manual ? tally.units : Number.isFinite(official) ? official : ''
    });
    const note = element('p', 'Este conteo se guarda en Mundo PÜR. El dato de Mercado Libre se muestra por separado.', 'world-dialog-note');
    const id = crypto.randomUUID();
    editDialog('Conteo de Mercado Libre Full', [units.wrapper, note], async reset => {
      await write('/api/finance/stock', 'POST',
        { id, kind: 'full-count', units: reset ? null : units.control.valueAsNumber, version: tally?.version ?? 0 });
      sources.delete(stockPath);
      return reset ? 'Ahora se muestra el dato automático de Full.' : 'Conteo manual de Full guardado.';
    }, { resetLabel: manual ? 'Usar dato automático' : '' });
  }

  function depot() {
    const local = fetchData(stockPath);
    const full = fetchData('/api/full-stock');
    const stock = local.value?.logistics;
    const products = new Map();
    for (const balance of stock?.balances || []) {
      if (balance.location === 'origen') products.set(balance.product, (products.get(balance.product) || 0) + balance.units);
    }
    const total = stock && (stock.source_available || stock.balances.length || stock.history.length)
      ? [...products.values()].reduce((sum, count) => sum + count, 0) : null;
    const pasta = total === null ? null : stock.products.reduce((sum, product) =>
      /pasta|dent[ií]frico|pür nano/i.test(product.name) ? sum + (products.get(product.id) ?? 0) : sum, 0);
    const tally = stock?.full_tally;
    const manual = Number.isFinite(tally?.units);
    const official = full.value?.pasta;
    if (stock) actions(actionButton('Editar depósito', () => stockEditor(stock, local.value.today), true),
      actionButton('Editar conteo Full', () => fullEditor(tally, official)));
    metrics([['Pastas en depósito PÜR', quantity(pasta)], ['Pastas en Full' + (manual ? ' · manual' : ''),
      quantity(manual ? tally.units : official)], ['Unidades en el depósito', quantity(total)],
      ['Unidades en Full · Mercado Libre', quantity(full.value?.available)]]);
    if (!stock) paragraph(unavailable(local, 'stock y logística'));
    else {
      if (local.value.stale) paragraph('Stock según el último registro disponible.');
      const available = [...stock.products].sort((a, b) => (products.get(b.id) ?? 0) - (products.get(a.id) ?? 0));
      if (available.length) {
        subtitle('Productos en depósito');
        const productList = list();
        for (const product of available) row(productList, product.name, quantity(products.get(product.id) ?? 0),
          { action: () => stockEditor(stock, local.value.today, product) });
      } else paragraph(total === null
        ? 'El depósito todavía no tiene existencias informadas.'
        : 'Sin productos con stock disponible en el depósito.');
    }
    if (full.pending || !full.value || full.value.error) paragraph(unavailable(full, 'Mercado Libre Full'));
    else if (manual) paragraph('Mercado Libre informa ' + quantity(official) + ' pastas en Full. Conteo manual del ' + dateText(tally.date) + '.');
    else if (full.value.alert) paragraph('Full necesita reposición de pasta dental.');
    else if (full.value.pending) paragraph('Full tiene productos pendientes de confirmar.');
  }

  function clientDetails(client) {
    const dialog = byId('worldClient');
    const body = byId('worldClientBody');
    byId('worldClientTitle').textContent = client.name;
    body.replaceChildren();
    metrics([['Ventas registradas', quantity(client.orders.length)], ['Unidades vendidas', quantity(client.units)],
      ['Total de ventas', money(client.revenue_cents / 100)]], body);
    if (!client.orders.length) body.append(element('p', 'Todavía no hay ventas registradas para este cliente.', 'world-dialog-note'));
    else {
      body.append(element('h3', 'Historial de ventas'));
      const sales = list(body);
      for (const order of client.orders) {
        const detail = order.items.map(item => quantity(item.units) + ' × ' + item.product).join(' · ');
        row(sales, dateText(order.date) + '/' + order.date.slice(0, 4), money(order.revenue_cents / 100), { note: detail });
      }
    }
    dialog.showModal();
  }

  function shop() {
    const today = iso.format(new Date());
    const from = today.slice(0, 8) + '01';
    const custom = 'date_from=' + from + '&date_to=' + today;
    const ml = fetchData('/api/mercadolibre?' + custom);
    const shop = fetchData('/api/dashboard?' + custom);
    const manual = fetchData('/api/manual-sales/summary?from=' + from + '&to=' + today);
    const history = fetchData(clientsPath);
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
    subtitle('Clientes mayoristas');
    const clients = history.value?.clients;
    if (!Array.isArray(clients)) return paragraph(unavailable(history, 'historial mayorista'));
    if (!clients.length) return paragraph('Todavía no hay clientes mayoristas registrados.');
    const stores = list();
    for (const client of clients) {
      row(stores, client.name, plural(client.orders.length, 'venta', 'ventas'), {
        note: client.orders.length ? money(client.revenue_cents / 100) + ' · ' + plural(client.units, 'unidad', 'unidades') : '',
        action: () => clientDetails(client)
      });
    }
  }

  function marketing() {
    actions(actionButton('Nueva tarea de Marketing', () => taskEditor('', null, true), true));
    const state = fetchData(tasksPath);
    if (!Array.isArray(state.value?.tasks)) return paragraph(unavailable(state, 'tareas de Marketing'));
    const tasks = state.value.tasks.filter(task => task.area === 'marketing');
    const total = tasks.reduce((sum, task) => sum + task.ads_target, 0);
    const done = tasks.reduce((sum, task) => sum + task.ads_done, 0);
    metrics([['Anuncios por hacer', quantity(total - done)], ['Anuncios listos', quantity(done)]]);
    if (!tasks.length) return paragraph('Creá una tarea para planificar los anuncios que faltan.');
    subtitle('Tareas de Marketing');
    taskList(tasks);
  }

  function factory() {
    const local = fetchData(stockPath);
    const stock = local.value?.logistics;
    const pasta = stock && stock.products.filter(product => /pasta|dent[ií]frico|pür nano/i.test(product.name));
    if (!pasta) paragraph(unavailable(local, 'inventario de fábrica'));
    else if (pasta.length) {
      const products = list();
      for (const item of pasta) {
        const units = stock.balances.reduce((sum, row) => row.product === item.id && row.location === 'origen' ? sum + row.units : sum, 0);
        row(products, item.name, quantity(units), { note: 'Unidades en depósito', action: () => stockEditor(stock, local.value.today, item) });
      }
    } else paragraph('Cargá el inventario de pasta dental para ver stock en la fábrica.');
    const button = actionButton('Ir al depósito', () => choose('deposito', true), true);
    actions(button);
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
    else if (current === 'marketing') marketing();
    else if (current === 'fabrica') factory();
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
    byId('worldFeedback').hidden = true;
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
      if (url === drive) { link.target = '_blank'; link.rel = 'noopener noreferrer'; }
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
    const close = event.target.closest('button[data-close]');
    if (close) byId(close.dataset.close).close();
    const button = event.target.closest('button[data-open]');
    if (button) choose(button.dataset.open, true);
  });
  editor.addEventListener('cancel', event => { if (editor.dataset.saving) event.preventDefault(); });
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
