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
  const officePath = '/api/finance/world';
  const drive = 'https://drive.google.com/drive/folders/1em7-6DXB1tjCWfI6Mg6J2wIvKyWvkUfa';
  const members = {
    adri: { name: 'Adri', symbol: 'A', aliases: ['adri', 'adriana', 'adrian'] },
    matias: { name: 'Matías', symbol: 'M', aliases: ['matias', 'mati'] },
    giuliano: { name: 'Giuliano', symbol: 'G', aliases: ['giuliano', 'giuli', 'juliano'] }
  };
  const zones = {
    oficina: { name: 'El turno de hoy', category: 'Equipo PÜR', symbol: '⌂', links: [['Abrir Tareas', '/tareas']] },
    ...Object.fromEntries(Object.entries(members).map(([key, person]) => [key, {
      ...person, category: 'Oficina', links: [['Abrir Tareas', '/tareas']]
    }])),
    deposito: { name: 'Depósito', category: 'Inventario', symbol: '▦', links: [['Abrir Stock y Logística', '/finanzas#stock']] },
    fabrica: { name: 'Fábrica', category: 'Pasta dental PÜR', symbol: '⚙', links: [['Abrir Stock y Logística', '/finanzas#stock']] },
    tiendas: { name: 'Tiendas', category: 'Ventas', symbol: '▤', links: [['Ver ventas', '/'], ['Ver mayoristas', '/finanzas#mayorista']] },
    marketing: { name: 'Marketing', category: 'Producción de contenido', symbol: '▶', links: [['Biblioteca de PÜR en Drive', drive], ['Abrir Tareas', '/tareas']] },
    caja: { name: 'Caja', category: 'Finanzas', symbol: '$', links: [['Abrir Control financiero', '/finanzas#movimientos']] },
    reuniones: { name: 'Sala de reuniones', category: 'Agenda del equipo', symbol: '◷', links: [] },
    importaciones: { name: 'Importaciones', category: 'China → Argentina', symbol: '▥', links: [] }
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
  const meetingDate = new Intl.DateTimeFormat('es-AR', { dateStyle: 'medium', timeStyle: 'short', timeZone });
  let current = '', selectedLocation = 'origen', meetingActive = '', lastOffice, importFilter = 'active';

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
      }).then(value => {
        state.value = value;
        if (path === officePath && sources.get(path) === state) lastOffice = value;
      }).catch(() => {}).finally(() => {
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

  function row(target, label, value, { note, href, open, mark, action, extra } = {}) {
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
    if (extra) {
      item.classList.add('world-row-with-action');
      item.append(extra);
    }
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

  function editDialog(name, fields, save, { resetLabel, onSaved, saveLabel = 'Guardar' } = {}) {
    byId('worldEditorTitle').textContent = name;
    const error = element('p', null, 'world-dialog-error');
    error.setAttribute('role', 'alert');
    error.hidden = true;
    const bar = element('div', null, 'world-panel-actions');
    const accept = element('button', saveLabel, 'world-action world-primary');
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
        showFeedback(message);
        render();
        onSaved?.();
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

  function showFeedback(message) {
    const feedback = byId('worldFeedback');
    feedback.textContent = message;
    feedback.hidden = false;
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

  function taskList(tasks, parent = content) {
    const queue = list(parent);
    const ordered = [...tasks].sort((a, b) => priority[a.priority] - priority[b.priority] ||
      (a.due || '9999').localeCompare(b.due || '9999') || a.title.localeCompare(b.title, 'es-AR'));
    for (const task of ordered) {
      const note = [taskState[task.status], task.due ? 'Vence ' + dateText(task.due) : '',
        task.priority === 'high' ? 'Prioridad alta' : '',
        task.ads_target ? task.ads_done + '/' + task.ads_target + ' anuncios' : ''
      ].filter(Boolean).join(' · ');
      const done = task.status === 'done';
      const toggle = actionButton(done ? 'Reabrir' : '✓ Completar', async () => {
        toggle.disabled = true;
        try {
          await write(tasksPath + '/' + encodeURIComponent(task.id), 'PUT', { ...task, status: done ? 'pending' : 'done' });
          showFeedback(done ? 'Tarea reabierta.' : 'Tarea completada.');
        } catch (error) {
          showFeedback(error.message);
        } finally {
          sources.delete(tasksPath);
          render();
        }
      });
      toggle.setAttribute('aria-label', (done ? 'Reabrir ' : 'Completar ') + task.title);
      row(queue, task.title, 'Editar', { note, action: () => taskEditor('', task), extra: toggle });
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
      todayAlerts(tasks);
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
    if (pending.length) {
      subtitle(plural(pending.length, 'tarea abierta', 'tareas abiertas'));
      taskList(pending);
    } else paragraph('No tiene tareas abiertas.');
    const finished = state.value.tasks.filter(task => task.status === 'done' && forPerson(task, members[current]));
    if (finished.length) {
      const details = element('details', '', 'world-completed');
      details.append(element('summary', 'Completadas (' + finished.length + ')'));
      taskList(finished, details);
      content.append(details);
    }
  }

  const stockUnits = (stock, product, location, lot = '') => stock.balances.find(balance =>
    balance.product === product && balance.location === location && balance.lot === lot)?.units ?? 0;
  const locationTotal = (stock, site) => stock.balances.reduce((sum, item) => item.location === site ? sum + item.units : sum, 0);
  const inventoryKnown = (stock, site) => (site === 'origen' && stock.source_available) ||
    stock.balances.some(row => row.location === site) || stock.history.some(row => row.from === site || row.to === site);
  const fullAddress = site => [site.address, site.city, site.region, site.country].filter(Boolean).join(' · ');

  function locationEditor(type, site = {}, clients = []) {
    const isStore = type === 'store';
    const name = field('Nombre', 'name', 'text', [], { required: true, maxLength: 120, value: site.name || '',
      placeholder: isStore ? 'Ej. Maycon · sucursal' : 'Ej. Depósito Adri' });
    const address = field('Dirección', 'address', 'text', [], { maxLength: 180, value: site.address || '' });
    const city = field('Localidad', 'city', 'text', [], { maxLength: 100, value: site.city || '' });
    const region = field('Provincia o región', 'region', 'text', [], { maxLength: 100, value: site.region || '' });
    const country = field('País', 'country', 'text', [], { maxLength: 70, value: site.country || 'Argentina' });
    const location = element('div', null, 'world-dialog-fields');
    location.append(city.wrapper, region.wrapper);
    const fields = [name.wrapper, address.wrapper, location];
    const requestId = crypto.randomUUID();
    const lat = field('Latitud', 'lat', 'text', [], { inputMode: 'decimal', maxLength: 20, value: site.lat ?? '', placeholder: '-34.56' });
    const lon = field('Longitud', 'lon', 'text', [], { inputMode: 'decimal', maxLength: 20, value: site.lon ?? '', placeholder: '-58.45' });
    if (isStore) {
      const coordinates = element('div', null, 'world-dialog-fields');
      coordinates.append(lat.wrapper, lon.wrapper);
      const names = [...new Set([...clients.map(client => client.name), site.client].filter(Boolean))].sort((a,b) => a.localeCompare(b,'es'));
      const client = field('Cliente mayorista', 'client', 'select',
        [['', 'Sin asociar'], ...names.map(name => [name, name])], { value: site.client || '' });
      fields.push(client.wrapper, coordinates, element('p', 'Con las dos coordenadas, la tienda aparece en el mapa.', 'world-dialog-note'));
    } else fields.push(country.wrapper);
    function coordinate(input) {
      const value = input.value.trim().replace(',', '.');
      if (!value) return null;
      const result = Number(value);
      if (!Number.isFinite(result)) throw new Error('Revisá la latitud y longitud.');
      return result;
    }
    editDialog(site.id ? 'Editar ubicación' : isStore ? 'Nuevo punto de venta' : 'Nuevo depósito', fields, async () => {
      const data = Object.fromEntries(new FormData(editorForm));
      if (isStore) Object.assign(data, { country: 'Argentina', lat: coordinate(lat.control), lon: coordinate(lon.control) });
      await write('/api/finance/stock', 'POST', { ...data, id: requestId, kind: 'location', type,
        locationId: site.id, version: site.version ?? 0 });
      if (!isStore) selectedLocation = site.id || requestId;
      sources.delete(stockPath);
      return isStore ? 'Punto de venta guardado.' : 'Depósito guardado.';
    });
  }

  function stockEditor(stock, today, selected, site = selectedLocation) {
    const product = field('Producto', 'product', 'select', [...stock.products.map(row => [row.id, row.name]), ['', 'Nuevo producto']],
      { value: selected?.id || stock.products.find(row => /pasta|pür nano/i.test(row.name))?.id || stock.products[0]?.id || '' });
    const name = field('Nombre del producto', 'name', 'text', [], { maxLength: 120, value: !stock.products.length ? 'Pasta dental PÜR' : '' });
    const location = field('Ubicación', 'location', 'select',
      stock.locations.filter(row => !row.archived_at).map(row => [row.id, row.name]), { value: site });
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
      return 'Inventario de la ubicación actualizado.';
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

  function archiveDepot(site, archive) {
    const note = element('p', archive
      ? 'El depósito sale de las ubicaciones activas. Su historial se conserva y podés reactivarlo desde acá.'
      : 'El depósito vuelve a estar disponible para conteos y movimientos.', 'world-dialog-note');
    const id = crypto.randomUUID();
    editDialog((archive ? 'Retirar ' : 'Reactivar ') + site.name, [note], async () => {
      await write('/api/finance/stock', 'POST',
        { id, kind: 'location-archive', locationId: site.id, version: site.version ?? 0, archive });
      if (!archive) selectedLocation = site.id;
      sources.delete(stockPath);
      return archive ? 'Depósito retirado.' : 'Depósito reactivado.';
    }, { saveLabel: archive ? 'Retirar depósito' : 'Reactivar depósito' });
  }

  function depot() {
    const local = fetchData(stockPath);
    const full = fetchData('/api/full-stock');
    const stock = local.value?.logistics;
    const sites = (stock?.locations || []).filter(row => !row.archived_at);
    const site = sites.find(row => row.id === selectedLocation) || sites[0];
    if (site) selectedLocation = site.id;
    const products = new Map();
    for (const balance of stock?.balances || []) {
      if (balance.location === selectedLocation) products.set(balance.product, (products.get(balance.product) || 0) + balance.units);
    }
    const total = site && inventoryKnown(stock, site.id)
      ? [...products.values()].reduce((sum, count) => sum + count, 0) : null;
    const pasta = total === null ? null : stock.products.reduce((sum, product) =>
      /pasta|dent[ií]frico|pür nano/i.test(product.name) ? sum + (products.get(product.id) ?? 0) : sum, 0);
    const tally = stock?.full_tally;
    const manual = Number.isFinite(tally?.units);
    const official = full.value?.pasta;
    actions(actionButton('Nuevo depósito', () => locationEditor('depot'), true));
    if (site) {
      const picker = field('Inventario por ubicación', 'stock_site', 'select',
        sites.map(row => [row.id, row.name + (row.city ? ' · ' + row.city : '')]), { value: site.id });
      picker.wrapper.className = 'world-control-field';
      picker.control.addEventListener('change', () => { selectedLocation = picker.control.value; render(); });
      content.append(picker.wrapper);
      if (fullAddress(site)) paragraph(fullAddress(site));
      actions(actionButton('Registrar conteo', () => stockEditor(stock, local.value.today, null, site.id), true),
        actionButton('✎ Editar ubicación', () => locationEditor(site.type || 'depot', site,
          fetchData(clientsPath).value?.clients || [])),
        actionButton('Editar conteo Full', () => fullEditor(tally, official)));
      if (site.id !== 'origen' && site.type !== 'store') {
        if (stock.balances.some(row => row.location === site.id)) {
          paragraph('Para retirar este depósito, primero trasladá o corregí sus existencias en Stock y Logística.');
        } else actions(actionButton('Retirar depósito', () => archiveDepot(site, true)));
      }
    }
    metrics([['Pastas en esta ubicación', quantity(pasta)], ['Pastas en Full' + (manual ? ' · manual' : ''),
      quantity(manual ? tally.units : official)], ['Unidades en esta ubicación', quantity(total)],
      ['Unidades en Full · Mercado Libre', quantity(full.value?.available)]]);
    if (!stock) paragraph(unavailable(local, 'stock y logística'));
    else {
      if (local.value.stale) paragraph('Stock según el último registro disponible.');
      const available = [...stock.products].sort((a, b) => (products.get(b.id) ?? 0) - (products.get(a.id) ?? 0));
      if (site && available.length) {
        subtitle('Productos en esta ubicación');
        const productList = list();
        for (const product of available) row(productList, product.name, quantity(products.get(product.id) ?? 0),
          { action: () => stockEditor(stock, local.value.today, product, site.id) });
      } else paragraph(total === null
        ? 'El depósito todavía no tiene existencias informadas.'
        : 'Sin productos con stock disponible en el depósito.');
    }
    if (full.pending || !full.value || full.value.error) paragraph(unavailable(full, 'Mercado Libre Full'));
    else if (manual) paragraph('Mercado Libre informa ' + quantity(official) + ' pastas en Full. Conteo manual del ' + dateText(tally.date) + '.');
    else if (full.value.alert) paragraph('Full necesita reposición de pasta dental.');
    else if (full.value.pending) paragraph('Full tiene productos pendientes de confirmar.');
    const archived = (stock?.locations || []).filter(row => row.archived_at);
    if (archived.length) {
      subtitle('Depósitos retirados');
      const retired = list();
      for (const item of archived) row(retired, item.name, 'Reactivar', { action: () => archiveDepot(item, false) });
    }
  }

  function storeDetails(stores, stock, today, clients) {
    const dialog = byId('worldClient');
    const body = byId('worldClientBody');
    byId('worldClientTitle').textContent = stores.length === 1 ? stores[0].name : 'Locales cercanos';
    body.replaceChildren();
    for (const site of stores) {
      const card = element('section', '', 'world-store-card');
      if (stores.length > 1) card.append(element('h3', site.name));
      card.append(element('p', fullAddress(site) || 'Dirección pendiente.', 'world-dialog-note'));
      metrics([['Unidades en la tienda', inventoryKnown(stock, site.id) ? quantity(locationTotal(stock, site.id)) : 'Sin conteo']], card);
      const bar = element('div', '', 'world-panel-actions');
      bar.append(actionButton('✎ Editar dirección o coordenadas', () => {
        dialog.close(); locationEditor('store', site, clients);
      }), actionButton('Editar inventario', () => {
        dialog.close(); stockEditor(stock, today, null, site.id);
      }, true));
      if (site.lat != null && site.lon != null) {
        const mapLink = element('a', 'Cómo llegar', 'world-action');
        mapLink.href = 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(site.lat + ',' + site.lon);
        mapLink.target = '_blank';
        mapLink.rel = 'noopener noreferrer';
        bar.append(mapLink);
      }
      card.append(bar);
      body.append(card);
    }
    dialog.showModal();
  }

  function clientDetails(client, clients) {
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
    body.append(actionButton('Agregar punto de venta', () => {
      dialog.close(); locationEditor('store', { name: client.name, client: client.name }, clients);
    }, true));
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
    const local = fetchData(stockPath);
    const shapes = fetchData('/world-argentina.json');
    const clients = history.value?.clients || [];
    const stock = local.value?.logistics;
    const stores = stock?.locations.filter(row => row.type === 'store') || [];
    subtitle('Mapa de puntos de venta');
    actions(actionButton('Agregar tienda', () => locationEditor('store', {}, clients), true));
    if (Array.isArray(shapes.value)) {
      window.PurArgentinaMap.mount(content, shapes.value, stores, group => storeDetails(group, stock, local.value.today, clients));
    } else paragraph(unavailable(shapes, 'mapa de Argentina'));
    if (stock) {
      const points = stores.filter(site => site.lat != null && site.lon != null).length;
      paragraph(stores.length ? plural(points, 'punto marcado', 'puntos marcados') +
        (points < stores.length ? ' · ' + plural(stores.length - points, 'ubicación sin coordenadas', 'ubicaciones sin coordenadas') : '') :
        'Agregá una tienda con su dirección y coordenadas.');
      if (stores.length) {
        const places = list();
        for (const site of stores) row(places, site.name, 'Ver ficha', { note: fullAddress(site),
          action: () => storeDetails([site], stock, local.value.today, clients) });
      }
    }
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
    if (!Array.isArray(history.value?.clients)) return paragraph(unavailable(history, 'historial mayorista'));
    if (!clients.length) return paragraph('Todavía no hay clientes mayoristas registrados.');
    const wholesalers = list();
    for (const client of clients) {
      row(wholesalers, client.name, plural(client.orders.length, 'venta', 'ventas'), {
        note: client.orders.length ? money(client.revenue_cents / 100) + ' · ' + plural(client.units, 'unidad', 'unidades') : '',
        action: () => clientDetails(client, clients)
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
    const office = fetchData(officePath);
    const workspace = office.value || lastOffice;
    if (workspace) {
      const producing = workspace.imports.filter(order => ['ordered', 'manufacturing', 'made'].includes(order.stage));
      subtitle('Pedidos de fábrica');
      if (producing.length) {
        const queue = list();
        for (const order of producing) importListRow(queue, order, iso.format(new Date()));
      } else paragraph('No hay pedidos pendientes de fabricación o embarque.');
      quoteBoard(workspace, ['factory'], 'Presupuestos de fábrica');
    } else paragraph(unavailable(office, 'pedidos y presupuestos'));
    subtitle('Existencias');
    if (!pasta) paragraph(unavailable(local, 'inventario de fábrica'));
    else if (pasta.length) {
      const products = list();
      for (const item of pasta) {
        const units = stock.balances.reduce((sum, row) => row.product === item.id && row.location === 'origen' ? sum + row.units : sum, 0);
        row(products, item.name, quantity(units), { note: 'Unidades en depósito', action: () => stockEditor(stock, local.value.today, item) });
      }
    } else paragraph('Cargá el inventario de pasta dental para ver stock en la fábrica.');
    actions(actionButton('Ir al depósito', () => choose('deposito', true), true),
      actionButton('Ver pedidos de China', () => choose('importaciones', true)));
  }

  const accountTypes = { cash: 'Efectivo', bank: 'Banco', wallet: 'Billetera virtual' };
  async function saveWorkspace(section, record, values, id) {
    await write(officePath + '/' + section + (record.id ? '/' + encodeURIComponent(record.id) : ''),
      record.id ? 'PUT' : 'POST', { ...values, id, version: record.version });
    sources.delete(officePath);
  }

  async function reopenWorkspaceRecord(section, id) {
    try {
      const response = await fetch(officePath, { signal: AbortSignal.timeout(12000) });
      if (!response.ok) throw new Error();
      lastOffice = await response.json();
      sources.set(officePath, { pending: false, value: lastOffice });
      const record = lastOffice[section].find(row => row.id === id);
      if (!record) throw new Error();
      render();
      if (section === 'imports') importDetails(record);
      else quoteDetails(record);
    } catch {
      showFeedback('El cambio quedó guardado. Actualizá Mundo PÜR para volver a abrir el registro.');
    }
  }

  const importStage = {
    ordered: 'Pedido realizado', manufacturing: 'En fabricación', made: 'Fabricación terminada',
    ready: 'Listo para embarcar', transit: 'En tránsito', customs: 'En aduana', received: 'Recibido'
  };
  const freightMode = { sea: 'Marítimo', air: 'Aéreo', courier: 'Courier', road: 'Terrestre' };
  const calendarLabel = date => date ? dateText(date) + '/' + date.slice(0, 4) : '—';
  const etaLabel = date => date ? calendarLabel(date) : 'Sin fecha estimada';
  const currencies = ['USDT', 'USD', 'CNY', 'ARS'];
  const suppliers = { factory: 'Fábrica', broker: 'Despachante', forwarder: 'Forwarder' };
  const dateFields = [
    ['Inicio de producción', 'production_started'], ['Fin de producción', 'production_finished'],
    ['Salida estimada', 'departure_eta'], ['Salida real', 'shipped_on'],
    ['Llegada estimada', 'eta'], ['Recepción real', 'received_on']
  ];
  const costNumber = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 6 });
  const cost = (micros, currency) => costNumber.format(micros / 1e6) + ' ' + currency;
  const editableCost = micros => micros ? String(micros / 1e6) : '';
  const quoteTotal = quote => quote.basis === 'unit' ? quote.price_micros * quote.quantity : quote.price_micros;
  const quoteUnit = quote => quote.basis === 'unit' ? quote.price_micros
    : quote.quantity ? quote.price_micros / quote.quantity : null;
  const positiveNumber = { min: 0.000001, max: 100000000, step: 'any', required: true };
  const quoteDates = category => category === 'factory'
    ? ['Inicio estimado de producción', 'Fin estimado de producción'] : ['Salida estimada', 'Llegada estimada'];

  function formSection(label, ...fields) {
    const section = element('fieldset', null, 'world-form-section');
    const group = element('div', null, 'world-dialog-fields');
    group.append(...fields.map(item => item.wrapper));
    section.append(element('legend', label), group);
    return section;
  }

  function todayAlerts(tasks) {
    const today = iso.format(new Date());
    const overdue = tasks.filter(task => task.due && task.due < today).length;
    const ads = tasks.filter(task => task.area === 'marketing')
      .reduce((sum, task) => sum + (task.ads_target ?? 0) - (task.ads_done ?? 0), 0);
    const orders = (lastOffice?.imports || []).filter(item => item.stage !== 'received');
    const meeting = (lastOffice?.meetings || []).filter(item => Date.parse(item.end_at) > Date.now())
      .sort((a, b) => a.start_at.localeCompare(b.start_at))[0];
    subtitle('Por atender');
    const alerts = list();
    if (overdue) row(alerts, plural(overdue, 'tarea vencida', 'tareas vencidas'), 'Ver', { href: '/tareas' });
    if (ads) row(alerts, plural(ads, 'anuncio por hacer', 'anuncios por hacer'), 'Ver', { open: 'marketing' });
    if (orders.length) {
      const delayed = orders.filter(item => item.eta && item.eta < today).length;
      const transit = orders.filter(item => ['transit','customs'].includes(item.stage)).length;
      row(alerts, plural(orders.length, 'importación abierta', 'importaciones abiertas'), 'Ver', {
        open: 'importaciones', note: [transit ? transit + ' en viaje o aduana' : '',
          delayed ? delayed + ' con fecha estimada vencida' : ''].filter(Boolean).join(' · ')
      });
    }
    if (meeting) row(alerts, meeting.title, 'Ver', { open: 'reuniones', note:
      meeting.id === meetingActive ? 'Reunión en curso' : meetingDate.format(new Date(meeting.start_at)) });
    if (!alerts.children.length) {
      alerts.remove();
      paragraph('No hay vencimientos, importaciones abiertas ni reuniones próximas.');
    }
  }

  function importEditor(order = {}) {
    const titleField = field('Pedido o producto', 'title', 'text', [], { required: true, maxLength: 120, value: order.title || '' });
    const origin = field('Origen', 'origin', 'text', [], { required: true, maxLength: 100, value: order.origin || 'China' });
    const destination = field('Destino', 'destination', 'text', [], { required: true, maxLength: 100, value: order.destination || 'Argentina' });
    const supplier = field('Proveedor de fábrica', 'supplier', 'text', [], { maxLength: 120, value: order.supplier || '' });
    const broker = field('Despachante', 'broker', 'text', [], { maxLength: 120, value: order.broker || '' });
    const forwarder = field('Forwarder', 'forwarder', 'text', [], { maxLength: 120, value: order.forwarder || '' });
    const providers = lastOffice?.quotes || [];
    const suggestions = [[supplier.control, 'factory'], [broker.control, 'broker'], [forwarder.control, 'forwarder']].map(([control, type]) => {
      const options = element('datalist');
      options.id = 'worldProvider-' + type;
      control.setAttribute('list', options.id);
      const names = [...new Set(providers.filter(row => row.category === type).map(row => row.supplier))].sort((a,b) => a.localeCompare(b, 'es'));
      options.append(...names.map(name => new Option(name)));
      return options;
    });
    const amount = field('Unidades', 'quantity', 'number', [], { min: 1, max: 100000000, step: 1, value: order.quantity ?? '' });
    const stage = field('Estado', 'stage', 'select', Object.entries(importStage), { value: order.stage || 'ordered' });
    const mode = field('Medio de envío', 'mode', 'select', [['', 'Por definir'], ...Object.entries(freightMode)], { value: order.mode || '' });
    const tracking = field('Referencia de envío', 'tracking', 'text', [], { maxLength: 140, value: order.tracking || '' });
    const note = field('Próximo paso o nota', 'note', 'textarea', [], { rows: 3, maxLength: 600, value: order.note || '' });
    const dates = dateFields.map(([label, key]) => field(label, key, 'date', [], {
      value: order[key] || '', ...(['departure_eta', 'eta'].includes(key) ? {} : { max: iso.format(new Date()) })
    }));
    const id = order.id || crypto.randomUUID();
    editDialog(order.id ? 'Actualizar pedido' : 'Registrar pedido', [titleField.wrapper,
      formSection('Pedido y recorrido', stage, amount, origin, destination, mode, tracking),
      formSection('Proveedores', supplier, broker, forwarder), ...suggestions,
      formSection('Fechas de producción y envío', ...dates), note.wrapper], async () => {
      const values = Object.fromEntries(new FormData(editorForm));
      await saveWorkspace('imports', order, { ...values, quantity: amount.control.value === '' ? null : amount.control.valueAsNumber }, id);
      return 'Seguimiento del pedido guardado.';
    }, { onSaved: () => reopenWorkspaceRecord('imports', id) });
  }

  function paymentEditor(order, payment = {}) {
    const concept = field('Concepto', 'concept', 'text', [], { value: payment.concept || '', required: true,
      maxLength: 120, placeholder: 'Ej. Anticipo de producción' });
    const date = field('Fecha del pago', 'date', 'date', [], { required: true,
      value: payment.date || iso.format(new Date()), max: iso.format(new Date()) });
    const currency = field('Moneda', 'currency', 'select', currencies.map(code => [code, code]), { value: payment.currency || 'USDT' });
    const amount = field('Importe pagado', 'amount', 'number', [], { ...positiveNumber, value: editableCost(payment.amount_micros) });
    const id = payment.id || crypto.randomUUID();
    editDialog(payment.id ? 'Editar pago' : 'Registrar pago', [concept.wrapper, formSection('Pago realizado', date, currency, amount)], async () => {
      const data = Object.fromEntries(new FormData(editorForm));
      await saveWorkspace('imports/' + order.id + '/payments', payment, data, id);
      return 'Pago guardado.';
    }, { onSaved: () => reopenWorkspaceRecord('imports', order.id) });
  }

  function quoteEditor(quote = {}, order = null, category = 'factory') {
    const knownOrders = lastOffice?.imports || [];
    const product = field('Producto', 'title', 'text', [], { required: true, maxLength: 120, value: quote.title || order?.title || '',
      placeholder: 'Ej. Pastas dentales PÜR' });
    const products = element('datalist');
    products.id = 'worldQuoteProducts';
    const names = [...new Set([...knownOrders, ...(lastOffice?.quotes || [])].map(row => row.title))];
    products.append(...names.sort((a,b) => a.localeCompare(b, 'es')).map(name => new Option(name)));
    product.control.setAttribute('list', products.id);
    const provider = field('Tipo de proveedor', 'category', 'select', Object.entries(suppliers), { value: quote.category || category });
    const supplier = field('Nombre del proveedor', 'supplier', 'text', [], { required: true, maxLength: 120, value: quote.supplier || '' });
    const date = field('Fecha del presupuesto', 'date', 'date', [], { required: true, max: iso.format(new Date()),
      value: quote.date || iso.format(new Date()) });
    const quantityField = field('Unidades cotizadas', 'quantity', 'number', [], { min: 1, max: 100000000, step: 1, value: quote.quantity ?? '' });
    const currency = field('Moneda', 'currency', 'select', currencies.map(code => [code, code]), { value: quote.currency || 'USD' });
    const basis = field('Tipo de precio', 'basis', 'select', [['unit', 'Por unidad'], ['flat', 'Por el total']],
      { value: quote.basis || (category === 'factory' ? 'unit' : 'flat') });
    const price = field('Precio cotizado', 'price', 'number', [], { ...positiveNumber, value: editableCost(quote.price_micros) });
    const linked = field('Pedido vinculado', 'order_id', 'select', [['', 'Sin vincular'], ...knownOrders.map(row => [row.id, row.title])],
      { value: quote.order_id || order?.id || '' });
    const note = field('Condiciones o detalles', 'note', 'textarea', [], { rows: 3, maxLength: 600, value: quote.note || '',
      placeholder: 'Ej. Plazo, flete incluido, impuestos o vigencia' });
    const start = field('', 'start_eta', 'date', [], { value: quote.start_eta || '' });
    const end = field('', 'end_eta', 'date', [], { value: quote.end_eta || '' });
    const total = element('p', '', 'world-calc');
    function updateDateLabels() {
      const [first, second] = quoteDates(provider.control.value);
      start.wrapper.replaceChildren(first, start.control);
      end.wrapper.replaceChildren(second, end.control);
    }
    function updateQuote() {
      const unit = basis.control.value === 'unit';
      quantityField.control.required = unit;
      const amount = price.control.valueAsNumber * (unit ? quantityField.control.valueAsNumber : 1);
      total.textContent = Number.isFinite(amount) ? 'Total cotizado · ' + cost(amount * 1e6, currency.control.value) : '';
      total.hidden = !Number.isFinite(amount);
    }
    for (const input of [basis.control, currency.control, price.control, quantityField.control]) input.addEventListener('input', updateQuote);
    provider.control.addEventListener('change', () => {
      updateDateLabels();
      if (!quote.id && !price.control.value) {
        basis.control.value = provider.control.value === 'factory' ? 'unit' : 'flat';
        updateQuote();
      }
    });
    linked.control.addEventListener('change', () => {
      if (!product.control.value) product.control.value = knownOrders.find(row => row.id === linked.control.value)?.title || '';
    });
    updateDateLabels();
    updateQuote();
    const id = quote.id || crypto.randomUUID();
    editDialog(quote.id ? 'Editar presupuesto' : 'Nuevo presupuesto', [product.wrapper, products, linked.wrapper,
      formSection('Proveedor', provider, supplier, date), formSection('Importes', currency, basis, quantityField, price), total,
      formSection('Fechas que propone el proveedor', start, end), note.wrapper],
    async () => {
      const data = Object.fromEntries(new FormData(editorForm));
      await saveWorkspace('quotes', quote, { ...data, quantity: quantityField.control.valueAsNumber || null }, id);
      return 'Presupuesto guardado.';
    }, { onSaved: () => reopenWorkspaceRecord('quotes', id) });
  }

  function quoteRow(queue, quote, showProduct = true) {
    const perUnit = quoteUnit(quote);
    const schedule = [quote.start_eta, quote.end_eta].filter(Boolean).map(calendarLabel).join(' → ');
    row(queue, showProduct ? quote.title + ' · ' + quote.supplier : quote.supplier, cost(quoteTotal(quote), quote.currency), {
      note: [suppliers[quote.category], quote.quantity ? quantity(quote.quantity) + ' u.' : '',
        perUnit === null ? '' : cost(perUnit, quote.currency) + '/u.', schedule || calendarLabel(quote.date)].filter(Boolean).join(' · '),
      action: () => quoteDetails(quote)
    });
  }

  const quoteSelection = {};
  function quoteBoard(workspace, categories, heading) {
    subtitle(heading);
    actions(actionButton('Agregar presupuesto', () => quoteEditor({}, null, categories[0]), true));
    const quotes = (workspace.quotes || []).filter(quote => categories.includes(quote.category));
    if (!quotes.length) return paragraph('Todavía no hay presupuestos para comparar.');
    const id = categories[0];
    const productNames = [...new Map(quotes.map(quote => [normalized(quote.title), quote.title]))]
      .sort((a,b) => a[1].localeCompare(b[1], 'es'));
    const selected = quoteSelection[id] || {};
    const product = field('Comparar por producto', 'product_filter', 'select', [['', 'Todos los productos'], ...productNames],
      { value: productNames.some(([key]) => key === selected.product) ? selected.product : '' });
    const category = field('Tipo de proveedor', 'supplier_filter', 'select',
      [['', 'Todos'], ...categories.map(key => [key, suppliers[key]])], { value: selected.category || '' });
    const filters = element('div', '', 'world-quote-filters');
    filters.append(product.wrapper);
    if (categories.length > 1) filters.append(category.wrapper);
    content.append(filters);
    const matches = element('div');
    content.append(matches);
    function filter() {
      quoteSelection[id] = { product: product.control.value, category: category.control.value };
      matches.replaceChildren();
      const filtered = quotes.filter(quote =>
        (!product.control.value || normalized(quote.title) === product.control.value) &&
        (!category.control.value || quote.category === category.control.value));
      if (!filtered.length) return matches.append(element('p', 'No hay presupuestos con esos filtros.'));
      const queue = list(matches);
      for (const quote of filtered.sort((a,b) => a.title.localeCompare(b.title, 'es') || b.date.localeCompare(a.date))) {
        quoteRow(queue, quote, !product.control.value);
      }
    }
    product.control.addEventListener('change', filter);
    category.control.addEventListener('change', filter);
    filter();
  }

  const documentLabels = { invoice: 'Invoice', payment: 'Comprobante de pago', photo: 'Foto', quote: 'Presupuesto', other: 'Otro' };
  const documentFormats = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png',
    webp: 'image/webp', heic: 'image/heic', heif: 'image/heif' };
  const documentPath = (section, record, id) => officePath + '/' + section + '/' + record.id + '/documents/' + id;

  function documentEditor(section, record) {
    const categories = section === 'imports' ? ['invoice', 'payment', 'photo', 'other'] : ['quote', 'photo', 'other'];
    const category = field('Tipo de archivo', 'category', 'select', categories.map(key => [key, documentLabels[key]]));
    const payments = record.payments || [];
    const payment = field('Pago asociado', 'payment', 'select', [['', 'Sin asociar'], ...payments
      .map(row => [row.id, row.concept + ' · ' + calendarLabel(row.date) + ' · ' + cost(row.amount_micros, row.currency)])]);
    const updatePayment = () => { payment.wrapper.hidden = category.control.value !== 'payment' || !payments.length; };
    category.control.addEventListener('change', updatePayment);
    updatePayment();
    const upload = field('Archivo', 'upload', 'file', [], { required: true, accept: '.pdf,.jpg,.jpeg,.png,.webp,.heic,.heif' });
    const id = crypto.randomUUID();
    editDialog('Adjuntar archivo', [category.wrapper, payment.wrapper, upload.wrapper,
      element('p', 'PDF, JPG, PNG, WebP o HEIC. Hasta 8 MB por archivo.', 'world-dialog-note')], async () => {
      const file = upload.control.files[0];
      const type = Object.values(documentFormats).includes(file?.type)
        ? file.type : documentFormats[file?.name.split('.').at(-1).toLowerCase()];
      if (!file || !type) throw new Error('Elegí un PDF o una foto admitida.');
      if (file.size > 8 * 1024 * 1024) throw new Error('El archivo supera los 8 MB.');
      const response = await fetch(documentPath(section, record, id), {
        method: 'PUT', body: file, headers: { 'Content-Type': type, 'X-Document-Kind': category.control.value,
          'X-Payment-Id': payment.wrapper.hidden ? '' : payment.control.value, 'X-File-Name': encodeURIComponent(file.name) }
      });
      if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error || 'No se pudo adjuntar el archivo.');
      return 'Archivo adjuntado.';
    }, { onSaved: () => reopenWorkspaceRecord(section, record.id) });
  }

  function documentsSection(body, section, record, dialog) {
    const heading = element('h3', section === 'imports' ? 'Invoices, comprobantes y fotos' : 'Archivos del presupuesto');
    heading.id = 'worldOrderDocuments';
    body.append(heading);
    if (!lastOffice?.permissions?.documents) {
      return body.append(element('p', 'Abrí el dashboard con tu acceso de Finanzas para adjuntar o descargar archivos.', 'world-dialog-note'));
    }
    const bar = element('div', '', 'world-panel-actions');
    bar.append(actionButton('Adjuntar archivo', () => { dialog.close(); documentEditor(section, record); }));
    body.append(bar);
    if (!record.documents?.length) return;
    const files = list(body);
    for (const file of record.documents) {
      const linked = record.payments?.find(row => row.id === file.payment);
      const href = documentPath(section, record, file.id);
      const remove = actionButton('Quitar', () => {
        dialog.close();
        editDialog('Quitar archivo', [element('p', 'Se va a eliminar ' + file.name + ' de este registro.', 'world-dialog-note')], async () => {
          await write(href, 'DELETE');
          return 'Archivo quitado.';
        }, { saveLabel: 'Quitar archivo', onSaved: () => reopenWorkspaceRecord(section, record.id) });
      });
      row(files, file.name, 'Descargar', { href, note: [documentLabels[file.category], linked?.concept].filter(Boolean).join(' · '), extra: remove });
      const anchor = files.lastElementChild.querySelector('a');
      anchor.download = file.name;
      if (['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
        const picture = element('img', '', 'world-file-preview');
        Object.assign(picture, { src: href + '?preview=1', alt: '', loading: 'lazy', width: 44, height: 38 });
        anchor.prepend(picture);
        anchor.classList.add('world-file-link');
      }
    }
  }

  function quoteDetails(quote) {
    const dialog = byId('worldClient');
    const body = byId('worldClientBody');
    byId('worldClientTitle').textContent = quote.title;
    body.replaceChildren(element('p', suppliers[quote.category] + ' · ' + quote.supplier, 'world-dialog-note'));
    const perUnit = quoteUnit(quote);
    const [start, end] = quoteDates(quote.category);
    metrics([['Total cotizado', cost(quoteTotal(quote), quote.currency)],
      ['Precio por unidad', perUnit === null ? '—' : cost(perUnit, quote.currency)], ['Unidades', quantity(quote.quantity)],
      ['Fecha del presupuesto', calendarLabel(quote.date)],
      ...(quote.start_eta || quote.end_eta ? [[start, calendarLabel(quote.start_eta)], [end, calendarLabel(quote.end_eta)]] : [])], body);
    if (quote.note) body.append(element('p', quote.note, 'world-dialog-note world-import-note'));
    const bar = element('div', '', 'world-panel-actions');
    bar.append(actionButton('✎ Editar presupuesto', () => { dialog.close(); quoteEditor(quote); }, true));
    const order = lastOffice?.imports.find(row => row.id === quote.order_id);
    if (order) bar.append(actionButton('Ver pedido vinculado', () => { dialog.close(); importDetails(order); }));
    body.append(bar);
    documentsSection(body, 'quotes', quote, dialog);
    if (!dialog.open) dialog.showModal();
  }

  function paymentsSection(body, order, dialog) {
    const heading = element('h3', 'Pagos realizados');
    heading.id = 'worldOrderPayments';
    body.append(heading);
    const payments = order.payments || [];
    if (payments.length) {
      const totals = new Map();
      for (const payment of payments) totals.set(payment.currency, (totals.get(payment.currency) || 0) + payment.amount_micros);
      metrics(currencies.filter(code => totals.has(code)).map(code => ['Total pagado · ' + code, cost(totals.get(code), code)]), body);
      const queue = list(body);
      for (const payment of [...payments].sort((a,b) => b.date.localeCompare(a.date))) {
        row(queue, payment.concept, cost(payment.amount_micros, payment.currency), { note: calendarLabel(payment.date) + ' · Editar',
          action: () => { dialog.close(); paymentEditor(order, payment); } });
      }
    } else body.append(element('p', 'Todavía no hay pagos registrados.', 'world-dialog-note'));
    const bar = element('div', '', 'world-panel-actions');
    bar.append(actionButton('Registrar pago', () => { dialog.close(); paymentEditor(order); }));
    body.append(bar);
  }

  function importDetails(order) {
    const dialog = byId('worldClient');
    const body = byId('worldClientBody');
    byId('worldClientTitle').textContent = order.title;
    const route = element('div', '', 'world-route');
    route.append(element('strong', order.origin), element('span', '→', 'world-route-arrow'), element('strong', order.destination));
    body.replaceChildren(route);
    metrics([['Estado', importStage[order.stage]], ['Unidades', quantity(order.quantity)],
      ['Medio de envío', freightMode[order.mode] || 'Por definir'], ['Referencia de envío', order.tracking || '—']], body);
    const bar = element('div', '', 'world-panel-actions');
    bar.append(actionButton('✎ Actualizar pedido', () => { dialog.close(); importEditor(order); }, true));
    for (const [label, target] of [['Pagos', 'worldOrderPayments'], ['Archivos', 'worldOrderDocuments'], ['Presupuestos', 'worldOrderQuotes']]) {
      bar.append(actionButton(label, () => byId(target).scrollIntoView({ block: 'start' })));
    }
    body.append(bar, element('h3', 'Fechas de producción y envío'));
    metrics(dateFields.map(([label, key]) => [label, calendarLabel(order[key])]), body);
    body.append(element('h3', 'Proveedores del pedido'));
    metrics([['Fábrica', order.supplier || '—'], ['Despachante', order.broker || '—'], ['Forwarder', order.forwarder || '—']], body);
    if (order.note) body.append(element('p', 'Próximo paso · ' + order.note, 'world-dialog-note world-import-note'));
    paymentsSection(body, order, dialog);
    documentsSection(body, 'imports', order, dialog);

    const quoteHeading = element('h3', 'Presupuestos de este producto');
    quoteHeading.id = 'worldOrderQuotes';
    body.append(quoteHeading);
    const quotes = (lastOffice?.quotes || []).filter(quote => quote.order_id === order.id ||
      (normalized(quote.title) === normalized(order.title) && !quote.order_id));
    if (quotes.length) {
      const queue = list(body);
      for (const quote of quotes) quoteRow(queue, quote, false);
    }
    const quoteBar = element('div', '', 'world-panel-actions');
    quoteBar.append(actionButton('Agregar presupuesto', () => { dialog.close(); quoteEditor({}, order, 'broker'); }));
    body.append(quoteBar);

    if (order.timeline.length) {
      const detail = element('details', '', 'world-history');
      detail.append(element('summary', 'Historial de estados'));
      const history = list(detail);
      for (const event of [...order.timeline].reverse()) row(history, importStage[event.stage], '', {
        note: 'Registrado el ' + meetingDate.format(new Date(event.at))
      });
      body.append(detail);
    }
    dialog.scrollTop = 0;
    if (!dialog.open) dialog.showModal();
  }

  function importListRow(queue, order, today) {
    const delayed = order.stage !== 'received' && order.eta && order.eta < today;
    const nextDate = order.received_on ? 'Recibido ' + calendarLabel(order.received_on)
      : order.eta ? (delayed ? 'Llegada estimada vencida ' : 'Llegada estimada ') + etaLabel(order.eta)
      : order.departure_eta ? 'Salida estimada ' + calendarLabel(order.departure_eta) : 'Sin fecha estimada';
    row(queue, order.title, 'Ver', { note: importStage[order.stage] + ' · ' + nextDate, action: () => importDetails(order) });
  }

  function imports() {
    const state = fetchData(officePath);
    actions(actionButton('Registrar pedido', () => importEditor(), true));
    const orders = (state.value || lastOffice)?.imports;
    if (!orders) return paragraph(unavailable(state, 'pedidos de importación'));
    const opened = orders.filter(item => item.stage !== 'received');
    const today = iso.format(new Date());
    metrics([['En fabricación', quantity(opened.filter(item => item.stage === 'manufacturing').length)],
      ['En tránsito', quantity(opened.filter(item => item.stage === 'transit').length)]]);
    const filter = field('Mostrar pedidos', 'imports_filter', 'select',
      [['active', 'Abiertos'], ['received', 'Recibidos'], ['all', 'Todos']], { value: importFilter });
    filter.wrapper.className = 'world-control-field';
    filter.control.addEventListener('change', () => { importFilter = filter.control.value; render(); });
    content.append(filter.wrapper);
    const visible = (importFilter === 'active' ? opened : importFilter === 'received'
      ? orders.filter(item => item.stage === 'received') : orders).sort((a,b) => (a.eta || '9999').localeCompare(b.eta || '9999') ||
        b.updated_at.localeCompare(a.updated_at));
    if (visible.length) {
      const queue = list();
      for (const order of visible) importListRow(queue, order, today);
    } else {
      paragraph('No hay pedidos en esta vista.');
    }
    quoteBoard(state.value || lastOffice, ['broker', 'forwarder'], 'Presupuestos de logística');
  }

  function accountEditor(account = {}) {
    const label = field('Nombre de caja o cuenta', 'name', 'text', [], {
      required: true, maxLength: 120, value: account.name || '', placeholder: 'Caja, Banco Francés, Mercado Pago…'
    });
    const type = field('Tipo', 'type', 'select', Object.entries(accountTypes), { value: account.type || 'cash' });
    const currency = field('Moneda', 'currency', 'select', [['ARS','ARS · pesos'],['USD','USD · dólares']], { value: account.currency || 'ARS' });
    const balance = field('Saldo actual', 'balance', 'number', [], { required: true, step: .01, min: -1e10, max: 1e10,
      value: account.balance_cents == null ? '' : account.balance_cents / 100 });
    const choices = element('div', '', 'world-dialog-fields');
    choices.append(type.wrapper, currency.wrapper);
    const id = account.id || crypto.randomUUID();
    editDialog(account.id ? 'Editar caja o cuenta' : 'Nueva caja o cuenta', [label.wrapper, choices, balance.wrapper], async () => {
      await saveWorkspace('accounts', account, {
        name: label.control.value, type: type.control.value, currency: currency.control.value, balance: balance.control.valueAsNumber
      }, id);
      return 'Saldo actualizado.';
    });
  }

  function treasury() {
    const office = fetchData(officePath);
    const accounts = (office.value || lastOffice)?.accounts;
    subtitle('Saldos actualizados a mano');
    actions(actionButton('Agregar caja o cuenta', () => accountEditor(), true));
    if (accounts?.length) {
      const currencies = [...new Set(accounts.map(row => row.currency))];
      metrics(currencies.map(currency => ['Total disponible · ' + currency, money(accounts
        .filter(row => row.currency === currency).reduce((sum,row) => sum + row.balance_cents, 0) / 100, currency)]));
      const balances = list();
      for (const account of accounts) row(balances, account.name, money(account.balance_cents / 100, account.currency), {
        note: accountTypes[account.type] + ' · ' + account.currency + ' · ✎ Editar',
        action: () => accountEditor(account)
      });
    } else paragraph(accounts ? 'Agregá las cajas, bancos y billeteras que quieran seguir.' : unavailable(office, 'saldos de caja'));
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

  function meetingEditor(meeting = {}) {
    const name = field('Nombre de la reunión', 'title', 'text', [], { required: true, maxLength: 120, value: meeting.title || '' });
    const start = field('Fecha y hora (Argentina)', 'start_local', 'datetime-local', [], { required: true, value: meeting.start_local || '' });
    const duration = field('Duración (minutos)', 'duration', 'number', [],
      { required: true, value: meeting.duration || 45, min: 5, max: 720, step: 1 });
    const meetLink = field('Enlace de Google Meet', 'meet', 'url', [], { maxLength: 1200, value: meeting.meet || '',
      placeholder: 'https://meet.google.com/…' });
    const id = meeting.id || crypto.randomUUID();
    editDialog(meeting.id ? 'Editar reunión' : 'Agendar reunión', [name.wrapper, start.wrapper, duration.wrapper, meetLink.wrapper], async () => {
      await saveWorkspace('meetings', meeting, {
        title: name.control.value, start_local: start.control.value, duration: duration.control.valueAsNumber, meet: meetLink.control.value
      }, id);
      return 'Reunión agendada.';
    });
  }

  function syncMeeting() {
    const now = Date.now();
    const active = (lastOffice?.meetings || []).find(row => Date.parse(row.start_at) <= now && now < Date.parse(row.end_at));
    const id = active?.id || '';
    const changed = meetingActive !== id;
    meetingActive = id;
    window.PurWorldMap?.setMeeting(Boolean(id));
    document.querySelector('.world-pin[data-open=reuniones]').dataset.active = String(Boolean(id));
    return changed;
  }

  function meetings() {
    const state = fetchData(officePath);
    actions(actionButton('Agendar reunión', () => meetingEditor(), true));
    const agenda = (state.value || lastOffice)?.meetings;
    if (!agenda) return paragraph(unavailable(state, 'agenda'));
    const upcoming = agenda.filter(item => Date.parse(item.end_at) > Date.now())
      .sort((a,b) => a.start_at.localeCompare(b.start_at));
    if (!upcoming.length) return paragraph('No hay reuniones agendadas.');
    for (const meeting of upcoming) {
      const card = element('article', '', 'world-meeting');
      const active = meeting.id === meetingActive;
      if (active) card.classList.add('world-meeting-active');
      card.append(element('strong', meeting.title),
        element('p', (active ? 'En reunión · ' : '') + meetingDate.format(new Date(meeting.start_at)) +
          ' · ' + meeting.duration + ' min', 'world-dialog-note'));
      const buttons = element('div', '', 'world-panel-actions');
      if (meeting.meet) {
        const link = element('a', 'Entrar a Google Meet', 'world-action world-primary');
        link.href = meeting.meet;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        buttons.append(link);
      }
      buttons.append(actionButton('✎ Editar reunión', () => meetingEditor(meeting)));
      card.append(buttons);
      content.append(card);
    }
  }

  function render() {
    if (!current) return;
    fetchData(officePath);
    syncMeeting();
    const focused = content.contains(document.activeElement) && document.activeElement;
    const focusHref = focused?.getAttribute?.('href');
    const focusZone = focused?.dataset?.open;
    content.replaceChildren();
    if (current === 'deposito') depot();
    else if (current === 'tiendas') shop();
    else if (current === 'marketing') marketing();
    else if (current === 'fabrica') factory();
    else if (current === 'caja') treasury();
    else if (current === 'reuniones') meetings();
    else if (current === 'importaciones') imports();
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
  setInterval(() => { if (syncMeeting() && current === 'reuniones') render(); }, 1000);
  setInterval(() => {
    if (!document.hidden) { sources.delete(officePath); fetchData(officePath); }
  }, 45000);
  const today = new Date();
  byId('worldDate').dateTime = iso.format(today);
  byId('worldDate').textContent = dayLabel.format(today);
  choose(location.hash.slice(1));
})();
